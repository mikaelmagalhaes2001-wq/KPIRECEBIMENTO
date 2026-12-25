'use strict';
/* TV DE RECEBIMENTO (servidor). Lê a planilha a cada 15 s, os bipes de descarga a cada 30 s e as viagens do JMS e a Techis a cada 60 s, só enquanto há uma tela
   aberta, e entrega tudo junto em /api/tv/estado.
   Quem abre a tela precisa de um token do JMS aceito agora pelo JMS (o repositório é público e a tela mostra motoristas, placas e a posição dos caminhões): o
   aparelho recebe um cookie, assinado com TV_CHAVE, que nenhum script lê. O link com a chave (…/#chave) também libera. As prioridades marcadas nas etiquetas também ficam só na memória.
   O token do JMS muda e vence: fica só na memória do servidor, só entra colado à mão numa das telas e nunca é gravado nem devolvido.
   Fonte que falha não apaga a última leitura: a tela recebe a hora dela e o motivo da falha. */
const { createHash, createHmac, timingSafeEqual } = require('node:crypto');
const R = require('../public/tv-q7m4xk/regras.js'), { criarViagens } = require('./viagens.js'), { criarDescargas } = require('./descargas.js'), { criarMapbox } = require('./mapbox.js'), { ID } = require('./techis.js');
const A_CADA = { planilha: 15e3, techis: 60e3, jms: 60e3, bipes: 30e3 }, DESCANSO_FALHA = 30e3, ANO = 31536000, MAX_RASTRO = 600;
const resumo = (s) => createHash('sha256').update(String(s)).digest();

/** op = { chave, lerPlanilha, techis, api(consulta, dados, token), conferirToken(token), tokenInicial?, mapbox?, mapa?, relogio? }; lerPlanilha() -> linhas da aba REC. Falha(status, msg) = erro que vai para a tela */
function criarTv(op, Falha) {
  const agoraMs = op.relogio || Date.now, lerViagens = criarViagens(agoraMs), descargas = criarDescargas(agoraMs), mapbox = criarMapbox({ token: op.mapbox, base: op.mapa, relogio: agoraMs }, Falha), certo = op.chave && op.chave.length >= 16 ? createHmac('sha256', op.chave).update('tv').digest('hex') : '';
  const fontes = { planilha: { em: 0, erro: '' }, techis: { em: 0, erro: '' }, jms: { em: 0, erro: '' }, bipes: { em: 0, erro: '' } }, dados = { planilha: new Map(), techis: new Map(), jms: new Map() }, dentro = new Map(), fora = new Set(), rastros = new Map();
  let prior = { l: [], em: 0 }, token = null, texto = '', versao = '';   // token = { valor, ok, desde, venceu }
  if (op.tokenInicial) token = { valor: op.tokenInicial, ok: true, desde: agoraMs() };

  const agoraBR = () => R.agoraBR(agoraMs());
  /** lê a fonte se já passou a hora; uma leitura por vez */
  function manter(nome, ler) {
    const f = fontes[nome], t = agoraMs(); if (f.lendo || t < (f.proxima || 0)) return;
    f.lendo = ler().then(() => { f.em = agoraMs(); f.erro = ''; f.proxima = t + A_CADA[nome]; }, (e) => { f.erro = String((e && e.message) || e); f.proxima = agoraMs() + DESCANSO_FALHA; }).finally(() => { f.lendo = null; montar(); });
  }
  async function lerPlanilha() { dados.planilha = R.daPlanilha(await op.lerPlanilha()); }

  /** consulta na Techis quem está aberto na planilha, quem finalizou há pouco (chegada apurada) e quem vem e falta na planilha */
  async function lerTechis() {
    const agora = agoraBR(), hoje = agora.slice(0, 10), ids = [...dados.planilha.values()].filter((x) => x.sit !== 'feito' && R.interessa(x, hoje)).map((x) => x.id).concat([...dados.jms].filter(([, v]) => v.fora).map(([id]) => id)).filter((id) => ID.test(id));
    const l = await op.techis.veiculos([...new Set(ids)]);
    for (const [id, v] of Object.entries(l)) {
      dados.techis.set(id, v); rastrear(id, v.pos);
      // GPS no pátio: até 5 km com sinal de até 45 min ou, com sinal mais velho, só dentro do pátio. A hora é a da primeira posição vista lá dentro
      const x = dados.planilha.get(id), j = dados.jms.get(id); if (!v.pos || v.situacao !== 'viagem') continue;
      const km = R.km(v.pos, R.CGE), idade = R.entre(v.pos.em, agora), origem = (x && x.origem) || (j && j.origem) || '';
      if (km > R.RAIO_KM) { fora.add(id); if (idade <= 45) dentro.delete(id); continue; }
      if (dentro.has(id) || !(idade <= 45 || (km <= R.RAIO_BASE_KM && idade <= 24 * 60)) || (!fora.has(id) && /^MG\b/i.test(origem))) continue;   // origem vizinha (MG CHV fica a 220 m): só depois de visto longe
      dentro.set(id, { h: v.pos.em, certo: fora.has(id) });
    }
    for (const id of [...dados.techis.keys()]) if (!ids.includes(id)) { dados.techis.delete(id); dentro.delete(id); fora.delete(id); rastros.delete(id); }
  }
  /** por onde o caminhão passou desde que a TV o acompanha: um ponto a cada quilômetro andado */
  function rastrear(id, p) { if (!p) return; const l = rastros.get(id) || [], u = l[l.length - 1]; if (u && (p.em <= u.em || R.km(p, u) < 1)) return; l.push({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5), em: p.em }); if (l.length > MAX_RASTRO) l.splice(1, 1); rastros.set(id, l); }

  /** f(api) com o token de agora; token recusado fica marcado como vencido */
  async function comToken(f) {
    const t = token; if (!t) throw new Error('falta o token do JMS'); if (!t.ok) throw new Error('o token do JMS venceu');
    try { return await f((c, d) => op.api(c, d, t.valor)); } catch (e) { if (e.status !== 401) throw e; if (token === t && t.ok) { t.ok = false; t.venceu = agoraMs(); } throw new Error('o token do JMS venceu'); }
  }
  async function lerJms() {
    const agora = agoraBR(), hoje = agora.slice(0, 10), abertas = new Set(), fechadas = new Set();
    for (const x of dados.planilha.values()) (x.sit === 'feito' || x.sit === 'cancel' || !R.interessa(x, hoje) ? fechadas : abertas).add(x.id);
    const r = await comToken((api) => lerViagens(api, agora, abertas, fechadas));
    // quem acabou de fechar na planilha continua com motorista e placa, para o aviso de "veículo concluído"
    for (const [id, v] of dados.jms) if (!r.viagens.has(id) && fechadas.has(id) && R.interessa(dados.planilha.get(id), hoje)) r.viagens.set(id, Object.assign({}, v, { fora: undefined }));
    if ([...r.viagens].some(([id, v]) => v.fora && !dados.techis.has(id))) fontes.techis.proxima = 0;   // caminhão novo: a posição dele não espera o próximo minuto
    dados.jms = r.viagens; if (r.falhas) console.log('TV: ' + r.falhas + ' viagens sem detalhe no JMS nesta leitura');
  }
  /** bipes de descarga: quem está na base (pela planilha ou pelo JMS) e quem terminou há até 2 dias. Lido primeiro quem está na doca */
  async function lerBipes() {
    const agora = agoraBR(), hoje = agora.slice(0, 10), alvos = [], j = (id) => dados.jms.get(id) || {};
    for (const x of dados.planilha.values()) if (R.interessa(x, hoje) && ID.test(x.id)) { if (x.sit === 'feito') { if (x.fim) alvos.push({ id: x.id, sit: 'feito', fim: x.fim }); } else if (x.sit === 'descg' || x.sit === 'patio' || x.checkin || j(x.id).chegou || j(x.id).deslacre) alvos.push({ id: x.id, sit: x.sit === 'descg' ? 'descg' : 'patio', fim: '' }); }
    for (const [id, v] of dados.jms) if (v.fora && !dados.planilha.has(id) && (v.chegou || v.deslacre) && ID.test(id)) alvos.push({ id, sit: 'patio', fim: '' });
    const falhas = await comToken((api) => descargas.ler(api, alvos, agora, montar)); if (falhas) console.log('TV: ' + falhas + ' viagens sem leitura dos bipes nesta volta');
  }

  function montar() {
    const hoje = agoraBR().slice(0, 10), planilha = [...dados.planilha.values()].filter((x) => R.interessa(x, hoje)), techis = {}, jms = {};
    for (const [id, v] of dados.techis) techis[id] = dentro.has(id) ? Object.assign({ dentro: dentro.get(id) }, v) : v;
    for (const [id, v] of dados.jms) jms[id] = v.fora && dados.planilha.has(id) ? Object.assign({}, v, { fora: undefined }) : v;   // acabou de ser lançada na planilha
    const bipes = descargas.todas(); for (const [id, b] of Object.entries(bipes)) { const x = dados.planilha.get(id); if (x && x.sit === 'feito' && x.fim && b.visto >= x.fim) b.fechado = true; if (!b.velho) delete b.visto; }   // fechado: conferido depois do fim da descarga, então está completo
    texto = JSON.stringify({ planilha, jms, techis, bipes, foraIds: Object.keys(jms).filter((id) => jms[id].fora) }); versao = resumo(texto).toString('hex').slice(0, 16);
  }
  const estadoDe = (f) => ({ em: f.em, erro: f.erro, lendo: !!f.lendo });

  const situacaoToken = () => (!token ? 'falta' : token.ok ? 'ok' : 'vencido');
  async function darToken(valor) {
    const v = R.txt(valor).replace(/^["']+|["']+$/g, ''); if (!v || v.length > 4096 || /\s/.test(v)) throw new Falha(400, 'token inválido');
    if (token && token.valor === v && token.ok) return;
    await op.conferirToken(v);   // só fica o que o JMS aceita agora
    token = { valor: v, ok: true, desde: agoraMs() }; for (const k of ['jms', 'bipes']) { fontes[k].proxima = 0; fontes[k].erro = ''; }
  }

  /** caminho de um caminhão: o que falta pela estrada com o trânsito de agora, o provável desde a origem, o visto pelo GPS e a cidade onde está. Só para viagem que a TV acompanha */
  async function caminho(id) {
    const t = dados.techis.get(id), quieto = (p) => p.catch(() => null); if (!t || !t.pos) throw new Falha(404, 'caminhão sem posição');
    const cge = (t.paradas || []).findIndex((p) => R.km(p, R.CGE) <= R.RAIO_KM), ps = cge < 0 ? t.paradas || [] : t.paradas.slice(0, cge), k = ps.reduce((n, p, i) => (p.feita ? i : n), -1), reta = R.km(t.pos, R.CGE);
    // parada sem baixa só entra se estiver à frente: a que ficou para trás faria a rota voltar (visto: caminhão a 41 km do CGE com 1.700 km "restantes")
    const falta = ps.slice(k + 1).filter((p) => R.km(p, t.pos) > 2 && R.km(p, R.CGE) < reta && R.km(t.pos, p) + R.km(p, R.CGE) <= reta * 1.3 + 20), passou = ps.filter((p, i) => (i <= Math.max(0, k) || !falta.includes(p)) && R.km(p, t.pos) > 2);
    const [resta, feito, lugar] = await Promise.all([quieto(mapbox.rota([t.pos, ...falta, R.CGE], true)), passou.length ? quieto(mapbox.rota([...passou, t.pos], false)) : null, quieto(mapbox.lugar(t.pos))]);
    return { id, em: t.pos.em, resta, feito, lugar: lugar || t.pos.lugar || '', rastro: rastros.get(id) || [], paradas: ps.map((p) => ({ n: p.n, lat: p.lat, lng: p.lng, plano: p.plano, feita: p.feita, frente: falta.includes(p) })) };
  }

  const igual = (a, b) => timingSafeEqual(resumo(a), resumo(b));
  function liberado(req) {
    const c = (/(?:^|;\s*)tv=([a-f0-9]{64})/.exec(req.headers.cookie || '') || [])[1], h = req.headers['x-tv-chave'];
    return !!certo && ((!!c && igual(c, certo)) || (!!h && igual(h, op.chave)));
  }

  /** responde os pedidos de /api/tv/. s = { json(status, texto, cabecalhos?), corpo(), bruto(status, cabecalhos, corpo) } */
  async function tratar(req, u, s) {
    if (!certo) throw new Falha(503, 'a TV ainda não está ligada neste servidor: falta TV_CHAVE (16 letras ou mais)');
    const rota = u.pathname.slice('/api/tv/'.length), post = rota === 'entrar' || rota === 'token' || rota === 'prioridades'; if (post ? req.method !== 'POST' : req.method !== 'GET') throw new Falha(405, 'só consulta');
    const liberar = () => s.json(200, '{"ok":true}', { 'Set-Cookie': `tv=${certo}; Path=/api/tv; HttpOnly; SameSite=Strict; Max-Age=${ANO}${/https/.test(req.headers['x-forwarded-proto'] || '') ? '; Secure' : ''}` });
    if (rota === 'token') { await darToken((await s.corpo()).token); return liberar(); }   // só passa daqui o token que o JMS aceitou
    if (rota === 'entrar') {
      const { chave } = await s.corpo(); if (typeof chave !== 'string' || !igual(chave, op.chave)) { await new Promise((ok) => setTimeout(ok, 800)); throw new Falha(403, 'chave da TV errada'); }
      return liberar();
    }
    if (!liberado(req)) throw new Falha(401, 'cole o token do JMS para liberar este aparelho');
    if (rota === 'jms') return s.json(200, JSON.stringify({ token: situacaoToken() }));   // a tela pergunta antes de pedir o token a alguém
    if (rota === 'prioridades') {
      const { l, em } = await s.corpo(); if (!Array.isArray(l) || l.length > 100 || !l.every((i) => typeof i === 'string' && ID.test(i)) || !Number.isFinite(em) || em > agoraMs() + 6e4) throw new Falha(400, 'pedido inválido');
      if (em > prior.em) prior = { l: [...new Set(l)], em }; return s.json(200, '{"ok":true}');
    }
    if (rota.startsWith('mapa/')) {
      const m = /^mapa\/([a-z]+)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})$/.exec(rota); if (!m) throw new Falha(400, 'pedido inválido');
      const g = await mapbox.quadro(m[1], +m[2], +m[3], +m[4]); return s.bruto(200, { 'Content-Type': g.tipo, 'Cache-Control': 'private, max-age=' + g.segundos }, g.corpo);
    }
    if (rota === 'caminho') { const id = R.up(u.searchParams.get('id')); if (!ID.test(id)) throw new Falha(400, 'pedido inválido'); return s.json(200, JSON.stringify(await caminho(id))); }
    if (rota === 'rastros') return s.json(200, JSON.stringify(Object.fromEntries([...rastros].map(([id, l]) => [id, l.map((p) => [p.lat, p.lng])]))));
    if (rota !== 'estado') throw new Falha(404, 'consulta não permitida');
    if (op.lerPlanilha) manter('planilha', lerPlanilha); else fontes.planilha.erro = 'planilha do Feishu desligada no servidor';
    if (!fontes.planilha.em && fontes.planilha.lendo) await fontes.planilha.lendo;
    if (fontes.planilha.em || !op.lerPlanilha) { if (op.techis) manter('techis', lerTechis); if (token && token.ok) { manter('jms', lerJms); manter('bipes', lerBipes); } }   // quem são os veículos vem da planilha: ela é lida primeiro, e o mesmo pedido já põe as outras para ler
    const f = { planilha: estadoDe(fontes.planilha), techis: op.techis ? estadoDe(fontes.techis) : { em: 0, erro: 'Techis desligada no servidor' }, jms: Object.assign(estadoDe(fontes.jms), { token: situacaoToken(), venceu: (token && token.venceu) || 0 }), bipes: estadoDe(fontes.bipes) };
    const igualV = u.searchParams.get('v') === versao && versao; if (!versao) montar();
    s.json(200, `{"agora":${agoraMs()},"app":${JSON.stringify(op.versaoApp || '')},"versao":"${versao}","mapa":${mapbox.ligado},"prior":${JSON.stringify(prior)},"fontes":${JSON.stringify(f)}${igualV ? '' : ',"dados":' + texto}}`);
  }
  return { tratar };
}

module.exports = { criarTv };
