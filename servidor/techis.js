'use strict';
/* Chegada no CGE pelo rastreamento da Techis (somente leitura). Roda só no servidor: usuário e senha nunca chegam ao navegador.
   A resposta da Techis traz documento e telefone do motorista; daqui saem apenas os horários de chegada no CGE e se a viagem terminou.
   Medido em 96 viagens reais de 19 a 25/12/2026: "MG CGE", "PA MELI-CGE-MG" e "VIA VEREADOR JOAQUIM COSTA" são o mesmo ponto no mapa; 27 tinham chegada
   possível, 16 só com hora depois do deslacre e 53 sem chegada. O fim da viagem (dataFim) NÃO serve de chegada: costuma vir horas depois. */
const LOCAL_CGE = /^\s*(MG CGE|PA MELI-CGE-MG|VIA VEREADOR JOAQUIM COSTA)\s*$/i, ID = /^[A-Z0-9]{8,24}$/;
const PARALELO = 5, VALE_LOGIN = 20 * 3600e3, VALE_FIM = 12 * 3600e3, VALE_ANDANDO = 3 * 60e3, MAX_GUARDADAS = 5000;

/** "24/12/2026 11:13" -> "2026-12-24 11:13:00" */
function data(s) { const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})(:\d{2})?/.exec(String(s || '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}${m[5] || ':00'}` : ''; }
const nomeDe = (l) => (l && typeof l === 'object' ? l.nome || l.descricao : l) || '';

/** registros da Techis de uma viagem -> { chegadas: horários no CGE em ordem, fim: todos terminados?, achou } */
function resumir(viagens) {
  const l = (viagens || []).filter((v) => v && !/cancel/i.test((v.status && v.status.descricao) || '')), hs = new Set();
  for (const v of l) {
    const h = LOCAL_CGE.test((v.rota && v.rota.destino) || '') ? data(v.dataChegadaNoDestino) : '';
    if (h) hs.add(h); else for (const p of v.checkpointsExecutados || []) if (/^destino$/i.test(p.tipo || '') && LOCAL_CGE.test(nomeDe(p.local)) && data(p.chegadaExecutada)) hs.add(data(p.chegadaExecutada));
  }
  return { chegadas: [...hs].sort(), fim: l.length > 0 && l.every((v) => /finaliz/i.test((v.status && v.status.descricao) || '')), achou: l.length > 0 };
}

/** cfg = { usuario, senha, base? }. Devolve chegadas(ids) -> { ID: { chegadas, fim, achou } }; viagem que não deu para ler fica de fora */
function criarTechis(cfg) {
  const BASE = (cfg.base || 'https://portal.techis.com.br') + '/SosFirstWebService/rest';
  let acesso = null, entrando = null, recusado = 0, livres = PARALELO; const espera = [], guardadas = new Map(), emCurso = new Map();

  async function pedir(caminho, op, seg = 30) {
    try { const r = await fetch(BASE + caminho, Object.assign({ redirect: 'manual', signal: AbortSignal.timeout(seg * 1000) }, op)); return { status: r.status, ok: r.ok, texto: await r.text() }; }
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
      return resumir(j && j.viagens);
    }
    throw new Error('a Techis recusou o acesso');
  }
  async function comVaga(f) { if (livres) livres--; else await new Promise((ok) => espera.push(ok)); try { return await f(); } finally { const p = espera.shift(); if (p) p(); else livres++; } }
  function uma(id) {
    const g = guardadas.get(id); if (g && g.ate > Date.now()) return Promise.resolve(g.v);
    if (!emCurso.has(id)) emCurso.set(id, comVaga(() => consultar(id)).then((v) => {
      if (guardadas.size >= MAX_GUARDADAS) guardadas.delete(guardadas.keys().next().value);
      guardadas.delete(id); guardadas.set(id, { v, ate: Date.now() + (v.fim ? VALE_FIM : VALE_ANDANDO) }); return v;
    }).finally(() => emCurso.delete(id)));
    return emCurso.get(id);
  }
  return async function chegadas(ids) {
    const saida = {}; let erro = null, lidas = 0;
    await Promise.all(ids.map((id) => uma(id).then((v) => { saida[id] = v; lidas++; }, (e) => { erro = e; })));
    if (!lidas && erro) throw erro; return saida;
  };
}

module.exports = { criarTechis, resumir, data, ID };
