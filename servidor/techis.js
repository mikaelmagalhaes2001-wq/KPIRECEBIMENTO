'use strict';
/* Rastreamento da Techis (somente leitura). Roda só no servidor: usuário e senha nunca chegam ao navegador.
   A resposta da Techis traz documento e telefone do motorista. Daqui saem: para o check-in, só os horários de chegada no CGE e se a viagem terminou;
   para a TV de Recebimento (que tem chave própria), também a posição, a distância, a previsão, as placas e o nome do motorista.
   Medido em 96 viagens reais de 19 a 25/12/2026: "MG CGE", "PA MELI-CGE-MG" e "VIA VEREADOR JOAQUIM COSTA" são o mesmo ponto no mapa; 27 tinham chegada
   possível, 16 só com hora depois do deslacre e 53 sem chegada. O fim da viagem (dataFim) NÃO serve de chegada: costuma vir horas depois. */
const { pedir: direto } = require('./pedir.js');
const { km, CGE } = require('../public/tv-q7m4xk/regras.js');
const LOCAL_CGE = /^\s*(MG CGE|PA MELI-CGE-MG|VIA VEREADOR JOAQUIM COSTA)\s*$/i, ID = /^[A-Z0-9]{8,24}$/;
const PARALELO = 5, VALE_LOGIN = 20 * 3600e3, VALE_FIM = 8 * 60e3, MAX_GUARDADAS = 5000;
/** de quanto em quanto tempo perguntar de novo por um caminhão: chegando, a cada volta (é a hora da chegada que importa); longe, a posição muda pouco a previsão, e cada pergunta gasta a saída da hospedagem (30/12/2026). [até quantos km do CGE, validade] */
const PERTO = [[40, 25e3], [120, 60e3], [300, 2 * 60e3], [Infinity, 4 * 60e3]], SEM_LUGAR = 2 * 60e3;
const validade = (v, r) => { if (r.fim || (v.achou && v.situacao === 'fim')) return VALE_FIM; if (r.chegadas.length || !v.achou || v.situacao === 'espera') return 3 * 60e3; const d = r.pos ? r.pos.km : v.pos ? Math.round(km(v.pos, CGE)) : null; return d === null ? SEM_LUGAR : PERTO.find(([x]) => d <= x)[1]; };

/** "24/12/2026 11:13" -> "2026-12-24 11:13:00" */
function data(s) { const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})(:\d{2})?/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}${m[5] || ':00'}` : ''; }
/** paradas com lugar no mapa, em ordem: as executadas (têm horário) ou, sem elas, as planejadas da rota. feita = já passou por lá */
function paradas(v) {
  const l = (v.checkpointsExecutados || []).length ? v.checkpointsExecutados.map((p) => ({ n: nomeDe(p.local), lat: numero(p.latitude), lng: numero(p.longitude), plano: data(p.chegadaPrevista), feita: data(p.chegadaExecutada) || data(p.saidaExecutada), o: numero(p.sequencia) }))
    : ((v.rota && v.rota.checkpoints) || []).map((p) => ({ n: nomeDe(p.nome), lat: numero(p.lat), lng: numero(p.lon), plano: '', feita: '', o: numero(p.sequencia) }));
  return l.filter((p) => noBrasil(p.lat, p.lng)).sort((a, b) => a.o - b.o).slice(0, 20).map(({ o, ...p }) => p);
}
const noBrasil = (lat, lng) => lat !== null && lng !== null && lat > -34 && lat < 6 && lng > -74 && lng < -34;
const nomeDe = (l) => (l && typeof l === 'object' ? l.nome || l.descricao : l) || '';

/** registros da Techis de uma viagem -> { chegadas: horários no CGE em ordem, fim: todos terminados?, achou } */
function resumir(viagens) {
  const l = (viagens || []).filter((v) => v && !/cancel/i.test((v.status && v.status.descricao) || '')), hs = new Set();
  for (const v of l) {
    const h = LOCAL_CGE.test((v.rota && v.rota.destino) || '') ? data(v.dataChegadaNoDestino) : '';
    if (h) hs.add(h); else for (const p of v.checkpointsExecutados || []) if (/^destino$/i.test(p.tipo || '') && LOCAL_CGE.test(nomeDe(p.local)) && data(p.chegadaExecutada)) hs.add(data(p.chegadaExecutada));
  }
  // ainda em viagem: a que distância do CGE está. É o que prova o check-in feito longe daqui
  const anda = l.find((v) => situacao(v) === 'viagem' && paraCge(v)), p = (anda && anda.posicaoAtualVeiculo) || {}, lat = numero(p.latitude), lng = numero(p.longitude), pos = anda && noBrasil(lat, lng) && data(p.data) ? { pos: { em: data(p.data), km: Math.round(km({ lat, lng }, CGE)) } } : {};
  return { ...pos, chegadas: [...hs].sort(), fim: l.length > 0 && l.every((v) => /finaliz/i.test((v.status && v.status.descricao) || '')), achou: l.length > 0 };
}

const paraCge = (v) => LOCAL_CGE.test((v.rota && v.rota.destino) || '') || (v.checkpointsExecutados || []).some((p) => LOCAL_CGE.test(nomeDe(p.local)));
const situacao = (v) => { const s = (v.status && v.status.descricao) || ''; return /cancel/i.test(s) ? 'cancelada' : /finaliz/i.test(s) ? 'fim' : /em viagem/i.test(s) ? 'viagem' : 'espera'; };
const numero = (x) => (x == null || x === '' || !Number.isFinite(+x) ? null : +x);
/** o mesmo ID pode ter vários registros (medido: 25 de 96 viagens; em 8 o primeiro era cancelado ou de outro destino). Vale o que está em viagem e vem para o CGE.
    Devolve { situacao, cge, pos: { lat, lng, vel, em, lugar } | null, km, eta, saiu, inicio, chegadas, placas, motorista, transp, paradas, achou }. km e eta só valem se o destino do registro é o CGE */
function veiculo(viagens) {
  const l = (viagens || []).filter((v) => v && situacao(v) !== 'cancelada'), nota = (v) => ({ viagem: 4, espera: 2, fim: 0 })[situacao(v)] + (paraCge(v) ? 1 : 0);
  if (!l.length) return { achou: false, chegadas: [] };
  const v = l.slice().sort((a, b) => nota(b) - nota(a))[0], p = v.posicaoAtualVeiculo || {}, lat = numero(p.latitude), lng = numero(p.longitude), cge = LOCAL_CGE.test((v.rota && v.rota.destino) || '');
  return { achou: true, situacao: situacao(v), cge, pos: noBrasil(lat, lng) && data(p.data) ? { lat, lng, vel: numero(p.velocidade), em: data(p.data), lugar: [...new Set([p.municipio, p.uf].map((x) => String(x || '').trim()).filter(Boolean))].join(', ') } : null,
    km: cge ? numero(v.distanciaRestanteEmKM) : null, eta: cge ? data(v.previsaoDeChegadaCalculada) : '', saiu: data(v.dataSaidaOrigem), inicio: data(v.dataInicio), fimEm: data(v.dataFim), chegadas: resumir(l).chegadas,
    placas: [v.veiculo, v.carreta, v.carreta2].map((x) => (x && x.placaVeiculo) || '').filter(Boolean).slice(0, 2), motorista: (v.motorista && v.motorista.nomeMotorista) || '', transp: v.nomeTransportadora || '', paradas: paradas(v) };
}

/** cfg = { usuario, senha, base?, calma? }. Devolve chegadas(ids) -> { ID: { chegadas, fim, achou } } e veiculos(ids) -> { ID: veiculo }; viagem que não deu para ler fica de fora */
function criarTechis(cfg) {
  const BASE = (cfg.base || 'https://portal.techis.com.br') + '/SosFirstWebService/rest';
  let acesso = null, entrando = null, recusado = 0, livres = PARALELO; const espera = [];

  async function pedir(caminho, op, seg = 30) {
    try { const r = await direto(BASE + caminho, { ...op, headers: { 'User-Agent': 'node', ...op.headers }, prazo: seg * 1000 }); return { status: r.status, ok: r.status >= 200 && r.status < 300, texto: r.texto }; }
    catch (e) { throw new Error(e.name === 'TimeoutError' ? 'a Techis não respondeu em ' + seg + ' s' : 'o servidor da página não alcançou a Techis'); }
  }
  /** senha recusada não é tentada de novo por 15 min: tentativa repetida pode bloquear o usuário */
  function entrar(velho) {
    if (acesso && acesso.valor !== velho && acesso.ate > Date.now()) return Promise.resolve(acesso.valor);
    if (Date.now() - recusado < 15 * 60e3) return Promise.reject(new Error('a Techis recusou o usuário ou a senha'));
    return entrando || (entrando = (async () => {
      const r = await pedir('/autenticacao/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: cfg.usuario, password: cfg.senha }) }, 45);
      if (!r.ok) { if (r.status >= 400 && r.status < 500) recusado = Date.now(); throw new Error(r.status < 500 ? 'a Techis recusou o usuário ou a senha' : 'a Techis respondeu ' + r.status); }
      let t = r.texto; try { const j = JSON.parse(t); t = typeof j === 'string' ? j : j.token || j.authorization; } catch (_) { /* a resposta é o próprio acesso, em texto */ }
      if (!t || /[\s<]/.test(t)) throw new Error('a Techis não devolveu o acesso');
      acesso = { valor: t, ate: Date.now() + VALE_LOGIN }; return t;
    })().finally(() => { entrando = null; }));
  }
  async function consultar(id) {
    let velho = null;
    for (let i = 0; i < 2; i++) {
      const t = await entrar(velho), r = await pedir('/v1/viagens/' + encodeURIComponent(id), { headers: { authorization: t, Accept: 'application/json' } });
      if (r.status === 401 || r.status === 403) { velho = t; continue; }
      if (!r.ok) throw new Error('a Techis respondeu ' + r.status);
      let j; try { j = JSON.parse(r.texto); } catch (_) { throw new Error('a Techis respondeu sem dados'); }
      return (j && j.viagens) || [];
    }
    throw new Error('a Techis recusou o acesso');
  }
  async function comVaga(f) { if (livres) livres--; else await new Promise((ok) => espera.push(ok)); try { return await f(); } finally { const p = espera.shift(); if (p) p(); else livres++; } }
  /** leitura com memória: cada viagem é perguntada uma vez para todos os módulos, e da resposta ficam os dois resumos. qual = o que devolver dela: 'r' (chegadas) ou 'v' (posição) */
  const guardadas = new Map(), emCurso = new Map(), hora = cfg.relogio || Date.now, calma = cfg.calma || (() => 1);
  function uma(id) {
    const g = guardadas.get(id); if (g && hora() - g.em < g.vale * calma()) return Promise.resolve(g);
    if (!emCurso.has(id)) emCurso.set(id, comVaga(() => consultar(id)).then((l) => {
      const x = { r: resumir(l), v: veiculo(l), em: hora() }; x.vale = validade(x.v, x.r); if (guardadas.size >= MAX_GUARDADAS) guardadas.delete(guardadas.keys().next().value);
      guardadas.delete(id); guardadas.set(id, x); return x;
    }).finally(() => emCurso.delete(id)));
    return emCurso.get(id);
  }
  const leitor = (qual) => async (ids) => {
    const saida = {}; let erro = null, lidas = 0;
    await Promise.all(ids.map((id) => uma(id).then((x) => { saida[id] = x[qual]; lidas++; }, (e) => { erro = e; })));
    if (!lidas && erro) throw erro; return saida;
  };
  return { chegadas: leitor('r'), veiculos: leitor('v') };
}

module.exports = { criarTechis, resumir, veiculo, data, ID };
