'use strict';
/* TV DE RECEBIMENTO (servidor). Lê a planilha a cada 15 s, os bipes de descarga a cada 30 s e as viagens do JMS e a Techis a cada 60 s, só enquanto há uma tela
   aberta, e entrega tudo junto em /api/tv/estado. /api/tv/ordem acrescenta o que a Composição do recebimento usa: linhas e saídas do CGE,
   o destino dos pacotes de cada caminhão e a regra dos grupos de embarque; essas leituras só andam com aquela página ou a principal aberta.
   Lê o JMS com o token do sistema (cofre.js): colado por uma pessoa, abre para todos; sem nenhum que valha não sai nada, nem a última leitura. As prioridades marcadas nas etiquetas ficam só na memória.
   Fonte que falha não apaga a última leitura: a tela recebe a hora dela e o motivo da falha. */
const { createHash } = require('node:crypto');
const R = require('../public/tv-q7m4xk/regras.js'), { criarViagens } = require('./viagens.js'), { criarDescargas } = require('./descargas.js'), { criarMapbox } = require('./mapbox.js'), { ID } = require('./techis.js'), { criarSaidas, lerLinhas } = require('./saidas.js'), { lerPrazos } = require('./prazos.js'), { criarCargas } = require('./cargas.js'), { criarRecebidos, casar } = require('./recebidos.js'), O = require('../public/ordem-descarga/regras.js');
const ESPERA_PLANILHA = 2 * 60e3, A_CADA = { planilha: 28e3, techis: 30e3, jms: 30e3, bipes: 28e3, recebidos: 15e3, linhas: 10 * 60e3, prazos: 10 * 60e3, saidas: 30e3, cargas: 30e3, embarques: 30e3, docas: 3 * 60e3 }, VALE = { linhas: 60 * 60e3, prazos: 60 * 60e3, docas: 60 * 60e3, bipes: 8 * 60e3, recebidos: 8 * 60e3, cargas: 8 * 60e3, embarques: 10 * 60e3 }, VALE_RAPIDA = 5 * 60e3, VALE_RECUSADA = 7 * 864e5, JMS_PARADO = 5 * 60e3, PESADAS = 3, DESCANSO_FALHA = 30e3, VEZES = 3, MAX_RASTRO = 600, NOMES_POR_VEZ = 60;
const resumo = (s) => createHash('sha256').update(String(s)).digest();

/** op = { chave, cofre, lerPlanilha, techis, api(consulta, dados, token), mapbox?, mapa?, relogio? }; lerPlanilha() -> { linhas da aba REC, aviso }. Falha(status, msg) = erro que vai para a tela */
function criarTv(op, Falha) {
  const agoraMs = op.relogio || Date.now, nasceu = agoraMs(), viagens = criarViagens(agoraMs), descargas = criarDescargas(agoraMs), mapbox = criarMapbox({ token: op.mapbox, base: op.mapa, relogio: agoraMs }, Falha), ligada = !!op.chave && op.chave.length >= 16, cofre = op.cofre, recebidos = op.bipes && criarRecebidos(op.bipes, agoraMs, descargas.listas, descargas.primeira);
  const fontes = Object.fromEntries(Object.keys(A_CADA).map((k) => [k, { em: 0, erro: '' }])), dados = { planilha: new Map(), techis: new Map(), prontas: new Map(), jms: new Map(), linhas: null, prazos: null, saidas: null, docas: null }, saidas = criarSaidas(agoraMs), cargas = criarCargas(agoraMs), dentro = new Map(), fora = new Set(), rastros = new Map();
  let prior = { l: [], em: 0 }, texto = '', versao = '', ordem = { texto: '', versao: '' };

  const agoraBR = () => R.agoraBR(agoraMs()), DA_ORDEM = new Set(['linhas', 'prazos', 'saidas', 'embarques', 'docas']);
  /** listas de bipes são grandes: no máximo PESADAS ao mesmo tempo, somando todas as leituras, para não faltar memória */
  let livres = PESADAS; const espera = [];
  async function comVaga(f) { if (livres) livres--; else await new Promise((ok) => espera.push(ok)); try { return await f(); } finally { const p = espera.shift(); if (p) p(); else livres++; } }
  /** lê a fonte se já passou a hora; uma leitura por vez */
  function manter(nome, ler) {
    const f = fontes[nome], t = agoraMs(); if (f.lendo || t < Math.min(f.proxima || 0, f.em && !f.erro ? f.em + A_CADA[nome] * (op.calma ? op.calma() : 1) : Infinity)) return;   // o ritmo melhorou desde a última leitura: vale o de agora (vigia.js)
    f.lendo = ler().then(() => { f.em = agoraMs(); f.erro = ''; f.falhou = 0; f.proxima = t + A_CADA[nome] * (op.calma ? op.calma() : 1); }, (e) => { f.erro = String((e && e.message) || e); f.falhou = (f.falhou || 0) + 1; f.proxima = agoraMs() + DESCANSO_FALHA; }).finally(() => { f.lendo = null; (DA_ORDEM.has(nome) ? montarOrdem : montar)(); });
  }
  /** a planilha não diz a que hora o caminhão foi lançado como finalizado: fica a hora em que o servidor viu a mudança (x.lanc). Na primeira leitura não há com o que comparar, e vale o TÉRMINO DESCARGA dela */
  const lancadas = new Map();
  async function lerPlanilha() {
    const lida = await op.lerPlanilha(), nova = R.daPlanilha(lida.linhas), antes = dados.planilha, agora = agoraBR();
    for (const [id, x] of nova) { if (x.sit !== 'feito') { lancadas.delete(id); continue; } if (!lancadas.has(id)) lancadas.set(id, antes.size && (!antes.has(id) || antes.get(id).sit !== 'feito') ? agora : ''); if (lancadas.get(id)) x.lanc = lancadas.get(id); }
    for (const id of lancadas.keys()) if (!nova.has(id)) lancadas.delete(id); dados.planilha = nova; fontes.planilha.aviso = lida.aviso || '';
  }
  /** os bipes de cada caminhão, com os pacotes dele que foram bipados sem o ID (recebidos.js) */
  const bipesDe = (dias = recebidos ? recebidos.ver().dias : {}) => { const l = casar(descargas.todas(), dias), agora = agoraBR(), blocos = recebidos ? recebidos.depois(new Map(Object.keys(l).map((id) => [id, (dados.jms.get(id) || {}).fim || ''])), agora) : new Map(); for (const id of Object.keys(l)) { const j = dados.jms.get(id) || null, b = blocos.get(id) || [0, 0, '']; if (b[2] > (l[id].ult || '')) l[id] = Object.assign({}, l[id], { ult: b[2] }); if (j && j.fim) { const x = descargas.depois(id, j.fim, agora), d = [Math.max(x[0], b[0]), Math.max(x[1], b[1])]; if (d[0] >= R.CEDO_BIPES) l[id] = Object.assign({}, l[id], { dep: d }); } if (l[id].q >= R.DOCA_BIPES && !(j && (j.deslacre || j.fim))) l[id] = Object.assign({}, l[id], { doca: descargas.doca(id, R.bipeDesde(dados.planilha.get(id) || null, j, comGps(id), agora), R.DOCA_BIPES) }); } return l; };
  const comGps = (id) => { const v = dados.techis.get(id) || null; return v && dentro.has(id) ? Object.assign({ dentro: dentro.get(id) }, v) : v; };
  /** em que pé está cada caminhão que interessa, pelo JMS e, no que ele não tem, pela planilha: Map id -> { x, j, s } */
  function situacoes() {
    const agora = agoraBR(), hoje = agora.slice(0, 10), bipes = bipesDe(), out = new Map();
    const por = (id, x) => { const j = dados.jms.get(id) || null; out.set(id, { x, j, s: R.situar(x, j, bipes[id] || null, agora) }); };
    for (const x of dados.planilha.values()) if (R.interessa(x, hoje)) por(x.id, x); for (const [id, v] of dados.jms) if (v.fora && !out.has(id)) por(id, null); return out;
  }

  /** consulta na Techis quem está vindo ou na base (posição) e, a cada 10 min, quem já terminou (só a hora em que chegou) */
  async function lerTechis() {
    const agora = agoraBR(), todas = [...situacoes()].filter(([id]) => ID.test(id)), ids = todas.filter(([, c]) => !R.acabou(c.s)).map(([id]) => id), t0 = agoraMs();
    const feitas = todas.filter(([, c]) => R.acabou(c.s)).map(([id]) => id), faltam = feitas.filter((id) => { const p = dados.prontas.get(id); return !p || t0 - p.em > 10 * 60e3; });
    const l = await op.techis.veiculos([...new Set(ids)]);
    for (const [id, v] of Object.entries(l)) {
      dados.techis.set(id, v); rastrear(id, v.pos);
      // GPS no pátio: até 5 km com sinal de até 45 min ou, com sinal mais velho, só dentro do pátio. A hora é a da primeira posição vista lá dentro
      const x = dados.planilha.get(id), j = dados.jms.get(id); if (!R.naEstrada(j, v)) continue;
      const km = R.km(v.pos, R.CGE), idade = R.entre(v.pos.em, agora), origem = (x && x.origem) || (j && j.origem) || '';
      if (km > R.RAIO_KM) { fora.add(id); if (idade <= 45) dentro.delete(id); continue; }
      if (dentro.has(id) || !(idade <= 45 || (km <= R.RAIO_BASE_KM && idade <= 24 * 60)) || (!fora.has(id) && /^MG\b/i.test(origem))) continue;   // origem vizinha (MG CHV fica a 220 m): só depois de visto longe
      dentro.set(id, { h: v.pos.em, certo: fora.has(id) });
    }
    for (const [id, c] of Object.entries(faltam.length ? await op.techis.chegadas(faltam) : {})) dados.prontas.set(id, { chegadas: c.chegadas, fim: c.fim, achou: c.achou, em: t0 }); for (const id of [...dados.prontas.keys()]) if (!feitas.includes(id)) dados.prontas.delete(id);
    for (const id of [...dados.techis.keys()]) if (!ids.includes(id)) { dados.techis.delete(id); dentro.delete(id); fora.delete(id); rastros.delete(id); }
  }
  /** por onde o caminhão passou desde que a TV o acompanha: um ponto a cada quilômetro andado */
  function rastrear(id, p) { if (!p) return; const l = rastros.get(id) || [], u = l[l.length - 1]; if (u && (p.em <= u.em || R.km(p, u) < 1)) return; l.push({ lat: +p.lat.toFixed(5), lng: +p.lng.toFixed(5), em: p.em }); if (l.length > MAX_RASTRO) l.splice(1, 1); rastros.set(id, l); }

  /** f(api) com o token do sistema: cada consulta vai com o que vale agora e, se ele venceu ou não tem acesso a ela, com o de outra pessoa */
  async function comToken(f) {
    if (!cofre.atual()) throw new Error(cofre.motivo()); const direta = (c, d) => cofre.usar((t) => op.api(c, d, t), undefined, c), api = op.fonte ? op.fonte.envolver(direta) : direta;
    return f((c, d) => (/scan\/page$/.test(c) && Number(d.size) > 1 ? comVaga(() => api(c, d)) : api(c, d)));
  }
  async function lerJms() {
    const agora = agoraBR(), hoje = agora.slice(0, 10), abertas = new Set(), feitas = new Set(), fechadas = new Set(), canceladas = new Set();
    for (const x of dados.planilha.values()) (x.sit === 'cancel' ? canceladas : !R.interessa(x, hoje) ? fechadas : x.sit === 'feito' ? feitas : abertas).add(x.id);
    const r = await comToken((api) => viagens.ler(api, agora, abertas, fechadas, feitas, canceladas));
    if ([...r.viagens].some(([id, v]) => v.fora && !dados.techis.has(id))) (fontes.techis.lendo || Promise.resolve()).then(() => { fontes.techis.proxima = 0; });   // caminhão novo: a posição dele não espera o próximo minuto
    if (!fontes.jms.em) for (const k of ['bipes', 'techis']) (fontes[k].lendo || Promise.resolve()).then(() => { fontes[k].proxima = 0; });   // agora se sabe quem são todos: lê já os que faltam
    dados.jms = r.viagens; dados.semDetalhe = r.falhas; if (r.falhas) console.log('TV: ' + r.falhas + ' viagens sem detalhe no JMS nesta leitura');
  }
  /** quem tem bipe de descarga para ler: quem está na base e quem terminou há até 2 dias */
  function alvosBipes(sits) {
    const alvos = []; for (const [id, { x, j, s }] of sits) if (ID.test(id)) {
      if (R.acabou(s)) { if (R.fimDe(s)) alvos.push({ id, sit: 'feito', fim: s.fSit === 'planilha' && j && j.deslacre ? '' : s.fim, ate: R.fimDe(s) }); }   // finalizada só na planilha: o que ainda for bipado continua entrando
      else if (s.sit === 'descg' || s.sit === 'patio' || (x && x.checkin) || (j && (j.chegou || j.deslacre))) alvos.push({ id, sit: s.sit === 'descg' ? 'descg' : 'patio', fim: '' });
    } return alvos;
  }
  /** bipes de descarga, lido primeiro quem está na doca */
  async function lerBipes() {
    const falhas = await comToken((api) => descargas.ler(api, alvosBipes(situacoes()), agoraBR(), montar)); if (falhas) console.log('TV: ' + falhas + ' viagens sem leitura dos bipes nesta volta');
  }

  /** o número único de recebidos do dia (recebidos.js), com as listas de bipes dos caminhões já lidas aqui, e o nome das viagens de fora que trouxeram pacotes */
  async function lerRecebidos() {
    await comToken(async (api) => {
      await recebidos.ler(api, descargas.quando, async () => { for (let i = 0; i < 3 && !fontes.bipes.em; i++) await (fontes.bipes.lendo || new Promise((ok) => setTimeout(ok, 2e3).unref())); }, montar, async (ids) => new Set([...(await viagens.quem(api, ids))].filter(([, v]) => v.cge).map(([id]) => id)));
      const soma = (s) => s.reduce((x, y) => x + y, 0), sem = new Map(); for (const g of Object.values(recebidos.ver().dias)) for (const [id, s] of Object.entries(g.v)) if (ID.test(id) && !viagens.nome(id)) sem.set(id, (sem.get(id) || 0) + soma(s));
      for (const dia of Object.keys(recebidos.ver().dias)) for (const id of recebidos.veiculos(dia)) if (ID.test(id) && !viagens.nome(id) && !sem.has(id)) sem.set(id, 0);
      if (sem.size) await viagens.quem(api, [...sem].sort((x, y) => y[1] - x[1]).slice(0, NOMES_POR_VEZ).map(([id]) => id));
    });
  }
  /** a conta do dia com o nome de cada viagem: vai junto com os caminhões, da mesma leitura, para tudo na tela somar igual */
  const nomesDe = (ids) => Object.fromEntries(ids.map((id) => [id, viagens.nome(id)]).filter(([, v]) => v).map(([id, v]) => [id, [v.n, v.o, v.d]]));
  function contaDoDia() { const dias = recebidos ? recebidos.ver().dias : {}; for (const g of Object.values(dias)) g.nomes = nomesDe(Object.keys(g.v)); return dias; }

  function montar() {
    const hoje = agoraBR().slice(0, 10), planilha = [...dados.planilha.values()].filter((x) => R.interessa(x, hoje)), techis = {}, jms = {}, sits = situacoes();
    for (const [id, c] of dados.prontas) techis[id] = { achou: c.achou, situacao: 'fim', chegadas: c.chegadas, placas: [], pos: null, km: null, eta: '' };
    for (const [id, v] of dados.techis) techis[id] = dentro.has(id) ? Object.assign({ dentro: dentro.get(id) }, v) : v;
    for (const [id, v] of [...dados.jms].sort((a, b) => (a[0] < b[0] ? -1 : 1))) jms[id] = v.fora && dados.planilha.has(id) ? Object.assign({}, v, { fora: undefined }) : v;   // acabou de ser lançada na planilha
    const conta = contaDoDia(), bipes = bipesDe(conta); for (const [id, b] of Object.entries(bipes)) { const c = sits.get(id), fim = c && R.acabou(c.s) ? R.fimDe(c.s) : ''; if (fim && b.visto >= fim) b.fechado = true; if (!b.velho) delete b.visto; }   // fechado: conferido depois do fim da descarga, então está completo
    const lidas = Object.fromEntries(Object.entries(cargas.cargas()).filter(([, c]) => c.d).map(([id, c]) => [id, c.q]));   // pacotes que descem no CGE, contados um a um na carga
    texto = JSON.stringify({ planilha, jms, techis, bipes, naoChegou: op.naoChegou ? op.naoChegou() : {}, recebidos: conta, cargas: lidas, outras: cargas.outras(), foraIds: Object.keys(jms).filter((id) => jms[id].fora).sort(), ...(agoraMs() - fontes.jms.em > JMS_PARADO * folga() && { jmsParado: true }) }); versao = resumo(texto).toString('hex').slice(0, 16);
  }
  // ---------- Composição do recebimento ----------
  async function lerCadastro() { dados.linhas = await comToken((api) => lerLinhas(api)); }
  async function lerIdeais() { dados.prazos = await comToken((api) => lerPrazos(api, agoraBR().slice(0, 10))); }
  async function lerSaidas() { dados.saidas = (await comToken((api) => saidas.ler(api, agoraBR()))).sort((a, b) => (a.t !== b.t ? (a.t < b.t ? -1 : 1) : a.id < b.id ? -1 : 1)); if (!fontes.embarques.em) fontes.embarques.proxima = 0; }
  /** carga dos veículos do dia, na ordem em que interessa: no pátio, na doca, quem chega antes, quem já terminou, quem ainda carrega na origem, quem vem outro dia e os finalizados de ontem.
      Os de ontem (a TV volta um dia) vêm por último e não seguram a tela */
  function alvosCargas() {
    const agora = agoraBR(), hoje = R.diaOp(agora), peso = (v) => { const d = O.doDia(v, hoje), e = O.estagio(v); return !d ? (e === 'feito' && (R.pertence(v, R.somaDia(hoje, -1), 'DIA', hoje) || (!R.fimDe(v) && v.naJms && !(v.bipes && v.bipes.q))) ? 7 : 0) : d === 'depois' ? (e === 'caminho' ? (v.fora ? 7 : 6) : 0) : { patio: 1, doca: 2, caminho: 3, feito: 4, previsto: 5 }[e]; };
    return R.juntar(JSON.parse(texto), agora, null, true).filter((v) => ID.test(v.id) && (v.naJms || v.partiu) && peso(v) && (O.estagio(v) !== 'previsto' || (dados.jms.get(v.id) || {}).qtd > 0)).map((v) => ({ v, p: peso(v) })).sort((a, b) => a.p - b.p || (a.v.esperada || '9').localeCompare(b.v.esperada || '9'));
  }
  async function lerCargas() {
    const alvos = alvosCargas().map(({ v }) => { const j = dados.jms.get(v.id) || {}; return { id: v.id, rota: j.rota, direto: !!j.direto }; }), leu = () => { montar(); montarOrdem(); };
    const falhas = await comToken((api) => cargas.ler(api, alvos, leu)); if (falhas) console.log('Ordem: ' + falhas + ' caminhões sem o destino dos pacotes nesta leitura');
  }
  /** caminhão que entrou na lista depois da última volta (o que se lê de uma fonte muda o que se pede a outra): é lido já, em vez de segurar a tela de carregamento até a volta seguinte */
  function adiantar() {
    if (!fontes.jms.em) return; const bs = descargas.todas(), cs = cargas.cargas(), falta = { cargas: () => alvosCargas().some((x) => x.p < 7 && !cs[x.v.id]), bipes: () => alvosBipes(situacoes()).some((a) => !bs[a.id] && !descargas.falhou(a.id)) };
    for (const k in falta) if (fontes[k].em && !fontes[k].lendo && fontes[k].proxima > agoraMs() && falta[k]()) fontes[k].proxima = 0;
  }
  /** o que já foi lido e o que falta para os números estarem completos, caminhão por caminhão: é o que a tela de carregamento mostra. Só com tudo lido as páginas abrem.
      A Techis e o controle de pátio só completam o JMS: fora do ar, não seguram a tela, que diz o que faltou. Um caminhão que o JMS recusou VEZES vezes também não segura.
      Leitura velha não conta: depois de um tempo sem ninguém na página, quem abre espera a renovação em vez de ver o número antigo */
  /* A ÚLTIMA LEITURA COMPLETA. Um caminhão que acaba de aparecer deixa a leitura incompleta até ser contado, e quem abria a página nesse instante esperava por ele (29/12/2026: Plano de docas e Gestão fechados por 1 de 32).
     Quem chega sem nada na tela recebe a última em que tudo estava lido e cruzado, de no máximo 4 min atrás (o mesmo que a página aberta segura), com a hora dela; a volta seguinte da página já traz o caminhão novo. rota 'ordem' com o recebido do dia (rec) tem tudo o que as outras têm */
  /** com a hospedagem perto do limite do mês as leituras são mais espaçadas de propósito: o que era velho deixa de ser na mesma medida */
  function folga() { return Math.max(1, (op.calma ? op.calma() : 1) / 3); } /* 31/12/2026: o cargo de quem colou o token pode não ter a tela dos horários ideais, e o Início e a Composição ficavam fechados por causa dela. Recusada, ou falhando VEZES vezes seguidas, vale a última lida (quase não muda) e, sem nenhuma, as telas abrem e dizem o que faltou */
  const recusou = (k) => (k === 'prazos' || k === 'linhas') && !!fontes[k].erro && (/não liberou/.test(fontes[k].erro) || fontes[k].falhou >= VEZES), valeAte = (k) => (recusou(k) ? VALE_RECUSADA : VALE[k] || VALE_RAPIDA) * folga();
  const boas = new Map(), VALE_BOA = 4 * 60e3, chaveBoa = (rota, rec) => rota + (rec ? 1 : 0);
  function ultimaBoa(rota, rec) { let b = null; for (const [k, x] of boas) if ((rota !== 'ordem' || k.startsWith('ordem')) && (!rec || k.endsWith('1')) && agoraMs() - x.em < VALE_BOA * folga() && (!b || x.em > b.em)) b = x; return b; }
  function leitura(rota, rec) {
    const x = passosDa(rota, rec); if (x.completa && versao && (rota !== 'ordem' || ordem.versao)) boas.set(chaveBoa(rota, rec), { em: agoraMs(), lidoEm: agoraBR(), texto, versao, ordem: { ...ordem }, passos: x.passos }); return x;
  }
  function passosDa(rota, rec) {
    const F = {}, velha = (k) => !!fontes[k].em && agoraMs() - fontes[k].em > valeAte(k), menos = (n, k) => (velha(k) ? Math.max(0, n - 1) : n); for (const k in fontes) F[k] = { em: velha(k) ? 0 : fontes[k].em, erro: fontes[k].erro };
    const sits = situacoes(), bs = descargas.todas(), cs = cargas.cargas(), lido = (k) => (F[k].em ? 1 : 0), passo = (n, feito, de, erro, livre, calado) => ({ n, feito, de, erro: feito < de ? erro || '' : '', livre: !!livre, ...(livre && calado && { calado: true }) }), quais = (l) => l.slice(0, 3).join(', ') + (l.length > 3 ? ` e mais ${l.length - 3}` : '');
    const ids = [...sits.keys()].filter((id) => ID.test(id)), tem = ids.filter((id) => dados.techis.has(id) || dados.prontas.has(id)), bp = alvosBipes(sits), okB = bp.filter((a) => bs[a.id] && !bs[a.id].velho && !(a.ate && bs[a.id].visto < a.ate)), ca = F.jms.em ? alvosCargas().filter((x) => x.p < 7).map((x) => x.v.id) : [], semC = ca.filter((id) => !cs[id] || cs[id].erro), ruins = semC.filter((id) => cs[id]), semB = bp.filter((a) => !okB.includes(a)).map((a) => a.id);
    const l = [passo('Viagens no JMS', F.jms.em && !dados.semDetalhe ? 1 : 0, 1, F.jms.erro || (dados.semDetalhe ? dados.semDetalhe + ' viagens sem detalhe, tentando de novo' : '')), passo('Controle de pátio', lido('planilha'), 1, F.planilha.erro, true), passo('Chegada e posição na Techis', op.techis && F.jms.em ? menos(tem.length, 'techis') : 0, F.jms.em && op.techis ? ids.length : 1, op.techis ? F.techis.erro : 'Techis desligada no servidor', true),
      passo('Pacotes carregados em cada caminhão', F.jms.em ? menos(ca.length - semC.length, 'cargas') : 0, F.jms.em ? ca.length : 1, F.cargas.erro || (ruins.length ? 'o JMS não entregou a carga de ' + quais(ruins) + ', tentando de novo' : ''), ruins.length && semC.every((id) => cargas.falhou(id) >= VEZES)), passo('Pacotes descarregados de cada caminhão', F.jms.em ? menos(okB.length, 'bipes') : 0, F.jms.em ? bp.length : 1, semB.length && semB.every((id) => descargas.falhou(id) >= VEZES) ? 'o JMS não entregou os bipes de ' + quais(semB) : F.bipes.erro, F.jms.em && semB.length && semB.every((id) => descargas.falhou(id) >= VEZES))];
    if (rota === 'ordem') l.push(passo('Saídas do CGE e horários ideais', lido('saidas') + lido('linhas') + lido('prazos'), 3, F.saidas.erro || F.linhas.erro || F.prazos.erro, lido('saidas') && ['linhas', 'prazos'].every((k) => lido(k) || recusou(k)), true), passo('Grupos de embarque', lido('docas') + (F.embarques.em && !dados.embFaltam ? 1 : 0), 2, F.docas.erro || F.embarques.erro));
    // só conta como lido depois da volta inteira, com os números já juntos: antes disso o Início abriu com 46.571 quando eram 50.398 (26/12/2026)
    if (rec) l.push(passo('Todos os bipes de descarga do CGE, de hoje e de ontem', menos(fontes.recebidos.em ? rec.lidos[0] : Math.min(rec.lidos[0], rec.lidos[1] - 1), 'recebidos'), rec.lidos[1], F.recebidos.erro, true));
    return { passos: l, completa: l.every((p) => p.feito >= p.de || (p.livre && p.erro)) };
  }
  async function lerEmbarques() {
    const M = O.malha({ prazos: dados.prazos && dados.prazos.l }), chave = (v) => (v.nome && M.paradas(v.nome).join('+')) || O.lugar(v.para);   // linhas diferentes podem terminar na mesma base: conta o caminho inteiro
    const faltam = await comToken((api) => cargas.aprender(api, dados.saidas, agoraBR(), chave, montarOrdem)); dados.embFaltam = faltam; if (faltam) setTimeout(() => { fontes.embarques.proxima = 0; }, 0).unref();
  }
  async function lerDocas() { dados.docas = await op.lerDocas(); }
  function montarOrdem() {
    ordem.texto = JSON.stringify({ linhas: dados.linhas && dados.linhas.linhas, falta: ((dados.linhas && dados.linhas.falta) || []).concat(dados.prazos && !dados.prazos.inteira ? 'horários ideais' : []), prazos: dados.prazos && dados.prazos.l, saidas: dados.saidas, cargas: cargas.cargas(), embarques: cargas.embarques(), docas: dados.docas }); ordem.versao = resumo(ordem.texto).toString('hex').slice(0, 16);
  }
  const estadoDe = (f) => ({ em: f.em, erro: f.erro, lendo: !!f.lendo, ...(f.aviso && { aviso: f.aviso }) });

  /** o sistema passou a usar outro token: lê tudo de novo já */
  /** chegou alguém depois de um tempo sem ninguém: a próxima leitura volta ao ritmo normal */
  function acordar() { for (const k in A_CADA) if (!fontes[k].erro && fontes[k].em) fontes[k].proxima = Math.min(fontes[k].proxima, fontes[k].em + A_CADA[k] * (op.calma ? op.calma() : 1)); }
  function recomecar() { for (const k of ['jms', 'bipes', 'recebidos', 'linhas', 'prazos', 'saidas', 'cargas', 'embarques']) { fontes[k].proxima = 0; fontes[k].erro = ''; } }

  /** caminho de um caminhão: o que falta pela estrada com o trânsito de agora, o provável desde a origem, o visto pelo GPS e a cidade onde está. Só para viagem que a TV acompanha */
  async function caminho(id) {
    const t = dados.techis.get(id), quieto = (p) => p.catch(() => null); if (!t || !t.pos) throw new Falha(404, 'caminhão sem posição');
    const cge = (t.paradas || []).findIndex((p) => R.km(p, R.CGE) <= R.RAIO_KM), ps = cge < 0 ? t.paradas || [] : t.paradas.slice(0, cge), k = ps.reduce((n, p, i) => (p.feita ? i : n), -1), reta = R.km(t.pos, R.CGE);
    // parada sem baixa só entra se estiver à frente: a que ficou para trás faria a rota voltar (visto: caminhão a 41 km do CGE com 1.700 km "restantes")
    const falta = ps.slice(k + 1).filter((p) => R.km(p, t.pos) > 2 && R.km(p, R.CGE) < reta && R.km(t.pos, p) + R.km(p, R.CGE) <= reta * 1.3 + 20), passou = ps.filter((p, i) => (i <= Math.max(0, k) || !falta.includes(p)) && R.km(p, t.pos) > 2);
    const [resta, feito, lugar] = await Promise.all([quieto(mapbox.rota([t.pos, ...falta, R.CGE], true)), passou.length ? quieto(mapbox.rota([...passou, t.pos], false)) : null, quieto(mapbox.lugar(t.pos))]);
    return { id, em: t.pos.em, resta, feito, lugar: lugar || t.pos.lugar || '', rastro: rastros.get(id) || [], paradas: ps.map((p) => ({ n: p.n, lat: p.lat, lng: p.lng, plano: p.plano, feita: p.feita, frente: falta.includes(p) })) };
  }

  function manterOrdem() {
    if (op.lerDocas) manter('docas', lerDocas); else fontes.docas.erro = 'grupos de embarque não configurados no servidor';
    if (cofre.atual()) { manter('linhas', lerCadastro); manter('prazos', lerIdeais); manter('saidas', lerSaidas); if (fontes.saidas.em) manter('embarques', lerEmbarques); }
  }

  /** põe para ler o que já passou da hora. Na partida a planilha é lida primeiro, e o mesmo pedido já põe as outras para ler. Não abriu em 2 minutos? A fonte principal é o JMS: segue sem ela, e a tela avisa */
  function girar(rec, ord) {
    if (op.lerPlanilha) manter('planilha', lerPlanilha); else fontes.planilha.erro = 'planilha do Feishu desligada no servidor';
    if (fontes.planilha.em || !op.lerPlanilha || (fontes.planilha.erro && agoraMs() - nasceu > ESPERA_PLANILHA)) { if (op.techis) manter('techis', lerTechis); if (cofre.atual()) { manter('jms', lerJms); adiantar(); if (fontes.jms.em) manter('cargas', lerCargas); if (fontes.jms.em || fontes.jms.erro) manter('bipes', lerBipes); if (rec && recebidos && fontes.jms.em) manter('recebidos', lerRecebidos); } }
    if (ord) { manterOrdem(); if (!ordem.versao) montarOrdem(); }
  }
  /** para o vigia: põe tudo para ler e diz se os números estão completos */
  function vigiar() { if (!ligada) return true; girar(true, true); return leitura('ordem', recebidos ? recebidos.ver() : null).completa; }

  /** responde os pedidos de /api/tv/. s = { json(status, texto, cabecalhos?), corpo(), bruto(status, cabecalhos, corpo) } */
  async function tratar(req, u, s) {
    if (!ligada) throw new Falha(503, 'a TV ainda não está ligada neste servidor: falta TV_CHAVE (16 letras ou mais)');
    const rota = u.pathname.slice('/api/tv/'.length), post = rota === 'prioridades'; if (post ? req.method !== 'POST' : req.method !== 'GET') throw new Falha(405, 'só consulta');
    if (!cofre.atual()) throw new Falha(401, cofre.motivo());   // sem token que valha não sai nada, nem a última leitura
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
    if (rota === 'grupos') {   // só o que decide em qual embarque vai cada base (o mesmo da Composição do recebimento), sem ligar a leitura dos caminhões
      manterOrdem(); const pede = ['docas', 'linhas', 'prazos', 'saidas', 'embarques'], ok = (k) => (fontes[k].em ? agoraMs() - fontes[k].em < valeAte(k) : recusou(k)) && !(k === 'embarques' && dados.embFaltam), n = pede.filter(ok).length, ruim = pede.find((k) => !ok(k) && fontes[k].erro);
      return s.json(200, JSON.stringify(n < pede.length ? { pronta: false, lidos: [n, pede.length], erro: ruim ? fontes[ruim].erro : '' } : { pronta: true, ordem: { linhas: dados.linhas ? dados.linhas.linhas : [], prazos: dados.prazos ? dados.prazos.l : [], saidas: dados.saidas, embarques: cargas.embarques(), docas: dados.docas } }));
    }
    if (rota !== 'estado' && rota !== 'ordem') throw new Falha(404, 'consulta não permitida'); const querRec = !!recebidos && u.searchParams.get('r') === '1';   // só a TV e o Início mostram o recebido do dia
    girar(querRec, rota === 'ordem'); if (!fontes.planilha.em && fontes.planilha.lendo) { await fontes.planilha.lendo; girar(querRec, rota === 'ordem'); }
    const f = { planilha: estadoDe(fontes.planilha), techis: op.techis ? estadoDe(fontes.techis) : { em: 0, erro: 'Techis desligada no servidor' }, jms: estadoDe(fontes.jms), bipes: estadoDe(fontes.bipes), cargas: estadoDe(fontes.cargas) }; if (rota === 'ordem') for (const k of DA_ORDEM) f[k] = estadoDe(fontes[k]);
    const maisDe = (o) => (rota !== 'ordem' ? '' : `,"versaoOrdem":"${o.versao}"` + (u.searchParams.get('o') === o.versao ? '' : ',"ordem":' + o.texto));
    const rec = querRec ? recebidos.ver() : null; if (rec) f.recebidos = estadoDe(fontes.recebidos);
    const igualV = u.searchParams.get('v') === versao && versao; if (!versao) montar(); const x = leitura(rota, rec), b = !x.completa && !u.searchParams.get('v') ? ultimaBoa(rota, rec) : null, y = b || { texto, versao, ordem };   // v vazio: a página ainda não tem nada
    s.json(200, `{"agora":${agoraMs()},"app":${JSON.stringify(op.versaoApp || '')},"versao":"${y.versao}","mapa":${mapbox.ligado},"prior":${JSON.stringify(prior)},"fontes":${JSON.stringify(f)},"leitura":${JSON.stringify(b ? { passos: b.passos, completa: true, lidoEm: b.lidoEm } : x)}${igualV ? '' : ',"dados":' + y.texto}${maisDe(y.ordem)}}`);
  }
  /** { pronto, l: [pacotes], nomes: { ID da viagem recebida: [nome, origem, destino] } }: ver recebidos.js. Se ninguém tem a TV nem o Início abertos, põe a leitura para andar */
  function jaEstavam(dia) { if (!recebidos) return { pronto: false, l: [], nomes: {} }; if (cofre.atual() && fontes.jms.em) manter('recebidos', lerRecebidos); const g = contaDoDia()[dia]; return { pronto: !!g, l: recebidos.jaEstavam(dia), nomes: g ? { ...nomesDe(recebidos.veiculos(dia)), ...g.nomes } : {} }; }
  /** a mesma leitura que a tela da TV recebe, para o módulo gerencial. Os dados só são abertos quando mudam */
  let aberto = { versao: '', dados: null }; function leituraDeAgora() { const rec = recebidos ? recebidos.ver() : null, x = leitura('estado', rec); if (cofre.atual() && fontes.jms.em) manter('recebidos', lerRecebidos); const b = x.completa ? null : ultimaBoa('estado', rec); if (!x.completa && !b) return x; if (!versao) montar(); const y = b || { versao, texto }; if (aberto.versao !== y.versao) aberto = { versao: y.versao, dados: JSON.parse(y.texto) }; return { completa: true, versao: y.versao, dados: aberto.dados, ...(b && { lidoEm: b.lidoEm }) }; }
  /** o que a Composição do recebimento usa (linhas, saídas, horários ideais, embarques e grupos), para o Plano de docas: nenhuma leitura a mais no JMS */
  let daOrdem = { versao: '', dados: null }; function ordemDeAgora() { const x = leitura('ordem', null); const b = x.completa ? null : ultimaBoa('ordem', null); if (!x.completa && !b) return x; if (!ordem.versao) montarOrdem(); const y = b ? b.ordem : ordem; if (daOrdem.versao !== y.versao) daOrdem = { versao: y.versao, dados: JSON.parse(y.texto) }; return { completa: true, versao: y.versao, dados: daOrdem.dados, ...(b && { lidoEm: b.lidoEm }) }; }
  /** para a conta da Produtividade (producao.js): o que já estava aqui antes do dia, e o nome de cada viagem dele */
  /* passagem.js: os bipes, viagens, cargas e saídas já lidos (o que demora), quem já se viu dentro do pátio, a hora em que cada caminhão foi lançado na planilha e a última leitura de cada fonte */
  const DELES = { viagens, descargas, cargas, saidas, ...(recebidos ? { recebidos } : {}) };
  function* sair() { yield { dentro, fora, rastros, dados, prior, fontes: Object.fromEntries(Object.entries(fontes).map(([k, f]) => [k, { em: f.em, proxima: f.erro ? 0 : f.proxima, aviso: f.aviso }])) }; }
  function entrar(x) {
    for (const [k, v] of x.dentro) dentro.set(k, v); for (const k of x.fora) fora.add(k); for (const [k, v] of x.rastros) rastros.set(k, v); prior = x.prior;
    Object.assign(dados, x.dados); for (const k in fontes) Object.assign(fontes[k], x.fontes[k]);
  }
  const passagem = { sair, entrar, fim() { montar(); montarOrdem(); }, deles: DELES, sairLancadas: () => [lancadas], entrarLancadas(m) { for (const [k, v] of m) lancadas.set(k, v); } };
  const velhasDe = (dia) => (recebidos ? recebidos.velhas(dia) : null), nomesDoDia = (dia) => { const g = recebidos && contaDoDia()[dia]; return g ? { ...nomesDe(recebidos.veiculos(dia)), ...g.nomes } : {}; };
  const bipou = (b, desde) => (recebidos ? recebidos.bipou(b, desde) : '');
  /** os deslacrados que a TV conta hoje e ontem, com o dia e o turno de cada um: [[ID, [dia, turno]]]. O Expedido usa os mesmos e confere cada um deles, e a TV mostra o número dele (naoChegou) */
  let visto = { k: '', nc: null, l: [] }; const juntos = () => { if (!fontes.jms.em) return []; if (!versao) montar(); const agora = agoraBR(), nc = op.naoChegou ? op.naoChegou() : {}, k = versao + agora.slice(0, 16); if (visto.k !== k || visto.nc !== nc) visto = { k, nc, l: R.juntar(Object.assign(JSON.parse(texto), { naoChegou: nc }), agora) }; return visto.l; };
  const descarregados = () => { const hoje = R.diaOp(agoraBR()), dias = [hoje, R.somaDia(hoje, -1)]; return juntos().filter((v) => ID.test(v.id) && (R.acabou(v) || v.sit === 'descg') && R.conta(v)).map((v) => [v.id, dias.find((d) => R.pertence(v, d, 'DIA', hoje)), v]).filter(([, d]) => d).map(([id, d, v]) => [id, [d, R.turnoDoDia(v, d, hoje)]]); };
  /** quantos bipes de descarga cada veículo aberto do dia tem agora: o Expedido relê cada um de minuto em minuto, e entre uma leitura e outra desconta o que já entrou */
  const bipesAgora = () => Object.fromEntries(juntos().filter((v) => v.receb.f === 'JMS' && v.receb.q && (v.sit === 'descg' || (v.cedo && v.cedo.segue))).map((v) => [v.id, v.receb.q]));
  /** A CONTA DO DIA, uma só para todos os módulos do recebimento: a mesma da TV (R.cartoes), do mesmo instante. Vai no cabeçalho das respostas (app.js), e a faixa do topo de cada página mostra (public/conta.js) */
  let doDia = { l: null, c: null, vs: [] }; function contaAgora() {
    const l = juntos(); if (!l.length) return null; if (doDia.l === l) return doDia.c; const agora = agoraBR(), x = R.contaDoDia(l, R.diaOp(agora), contaDoDia()); x.c.h = agora.slice(11, 16); x.c.k = resumo(JSON.stringify(x.c)).toString('hex').slice(0, 8); doDia = { l, ...x }; return doDia.c;
  }
  /** a conta do dia com os veículos dela, um a um, para o Expedido mostrar também quem ainda vem (regras.js: contaDoDia) */
  const diaInteiro = () => { const c = contaAgora(); return c && { c, vs: doDia.vs }; };
  /** finalizados no PDA com a descarga ainda em curso: para o Expedido, o que falta deles ainda não é "não chegou" */
  /** o que a TV diz desta viagem, para a Curva contar os mesmos veículos com a mesma quantidade: { q: carga prevista, m: por que não conta ('' = conta), k: o que ela é hoje }. null = a TV não a acompanha */
  let porId = { l: null, m: null };
  function veredito(id) {
    const l = juntos(); if (porId.l !== l) porId = { l, m: new Map(l.map((v) => [v.id, v])) }; const v = porId.m.get(id); if (v) return { q: v.prev, m: R.motivo(v), k: R.classe(v, R.diaOp(agoraBR())) };
    const x = dados.planilha.get(id); return x && /^(cancel|problema)$/.test(x.sit) ? { m: x.sit } : null;
  }
  function descendo() { return juntos().filter((v) => v.cedo && v.cedo.segue).map((v) => v.id); }
  /** o que se sabe da chegada de uma viagem, para a Curva usar a mesma regra: linha do controle de pátio, viagem do JMS e resposta da Techis (null = a TV não acompanha) */
  function rastro(id) { const p = dados.prontas.get(id); return { x: dados.planilha.get(id) || null, j: dados.jms.get(id) || null, t: comGps(id) || (p ? { achou: p.achou, situacao: 'fim', chegadas: p.chegadas, pos: null, km: null, eta: '' } : null) }; }
  return { atualizar: montar, rastro, fonteTechis: () => ({ em: fontes.techis.em, erro: fontes.techis.erro }), descarregados, descendo, veredito, bipesAgora, contaAgora, diaInteiro, tratar, acordar, recomecar, jaEstavam, velhasDe, nomesDoDia, bipou, passagem, vigiar, leituraDeAgora, ordemDeAgora };
}

module.exports = { criarTv };
