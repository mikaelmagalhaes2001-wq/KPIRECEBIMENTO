'use strict';
/* PRODUTIVIDADE E PISO PRONTOS (somente leitura; pedido de 29/12/2026: "quero abrir e já ter os dados prontos e atualizados").
   Antes o servidor deixava os bipes lidos, mas a conta era feita em cada aparelho: 9 MB e uns 10 segundos num celular novo, mais no 4G. Agora ele faz a conta e entrega só o resultado, com poucos KB.
   As regras são as da página (public/produtividade-um0sw3/calculo.js, o mesmo arquivo). A soma pacote a pacote é que muda de forma: a da página guarda cada bipe num objeto, e três dias não cabem
   na memória desta hospedagem. Aqui cada pacote é uma linha de números (Tabela), e só o bloco de 10 minutos que mudou é lido de novo. O teste confere que as duas dão o mesmo resultado.
   PISO = processado (sorter, saca, DWS 1 a 8 ou rejeito manual) e sem carregamento depois disso, da remessa nem da saca dela, em três dias, mais o que o backlog oficial do JMS mostra de antes.
   O que está parado há mais de 12 h é conferido no histórico de todas as bases (bipes.js, fichas): sai do piso o que já apareceu em outra base. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), zlib = require('node:zlib'), { numero } = require('./descargas.js'), { criarConta, criarContaSC, ehSC } = require('./expedir.js'), O = require('../public/ordem-descarga/regras.js');
const FUSO = 3 * 3600e3, HORA = 3600e3, BLOCO = 600e3, DIA = 864e5, TIPOS = ['d', 'c', 'e'], ADIANTA = 20 * 60e3, FECHA = 65 * 60e3, FRESCO = 5 * 60e3, FAIXAS = [6, 12, 24, 48], CARGA = 'Digitalização de carregamento', CGE = 'MG CGE', VALE_LISTA = 45e3;
const texto = (t) => new Date(t - FUSO).toISOString().slice(0, 19).replace('T', ' '), msDe = (s) => Date.parse(s.slice(0, 19).replace(' ', 'T') + 'Z') + FUSO, respirar = () => new Promise((ok) => setImmediate(ok));

/** as contas da página, com a hora de Brasília em qualquer servidor (a hospedagem roda em UTC) */
function contas(relogio) {
  class Data {
    constructor(...a) { const x = a[0]; this.t = !a.length ? relogio() : a.length > 1 ? Date.UTC(...a) + FUSO : typeof x === 'string' ? Date.parse(x.length === 10 ? x + 'T00:00:00Z' : x.length === 16 ? x + ':00Z' : x + 'Z') + FUSO : Number(x); }
    static now() { return relogio(); }
    getTime() { return this.t; } valueOf() { return this.t; } get u() { return new Date(this.t - FUSO); } por(f, a) { const d = this.u; d[f](...a); this.t = d.getTime() + FUSO; return this.t; }
    getFullYear() { return this.u.getUTCFullYear(); } getMonth() { return this.u.getUTCMonth(); } getDate() { return this.u.getUTCDate(); } getHours() { return this.u.getUTCHours(); } getMinutes() { return this.u.getUTCMinutes(); } getSeconds() { return this.u.getUTCSeconds(); }
    setMinutes(...a) { return this.por('setUTCMinutes', a); } setHours(...a) { return this.por('setUTCHours', a); } setDate(...a) { return this.por('setUTCDate', a); }
  }
  return vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/produtividade-um0sw3/calculo.js'), 'utf8') + ';({ VERSAO, PEND, REGRA, DIAS_PISO, ESPERA_FORA, LARGA, REJ_MANUAL, ehBalanca, ehSorter, numConta, turno, janelaDia, isoDia, somaDia, diaAtualOp, chaveTurnos, sorterDoJms, aplicarSorter, resumir, cache })', { Date: Data });
}

/** número do pacote -> linha, sem um objeto por pacote. ints começam em -1 (não houve) e curtas em 0 (sem nome) */
class Indice {
  constructor(ints, curtas, cap = 1 << 14) { this.ints = ints; this.curtas = curtas; this.n = 0; this.cap = cap; this.chave = new Float64Array(cap); for (const c of ints) this[c] = new Int32Array(cap).fill(-1); for (const c of curtas) this[c] = new Uint16Array(cap); this.mapa = new Int32Array(cap * 2); }
  lugar(n) { const x = Math.abs(n); let h = Math.imul((x >>> 0) ^ Math.imul((x / 4294967296) >>> 0, 0x9e3779b1), 0x85ebca6b); h ^= h >>> 15; const m = this.mapa.length - 1; let i = h & m; for (let r; (r = this.mapa[i]) && this.chave[r - 1] !== n;) i = (i + 1) & m; return i; }
  achar(n) { return this.mapa[this.lugar(n)] - 1; }
  linha(n) { let i = this.lugar(n); if (this.mapa[i]) return this.mapa[i] - 1; if (this.n === this.cap) { this.crescer(); i = this.lugar(n); } const r = this.n++; this.chave[r] = n; this.mapa[i] = r + 1; return r; }
  crescer() {
    const cap = this.cap * 2, maior = (a, vazio) => { const b = new a.constructor(cap); if (vazio) b.fill(vazio, this.cap); b.set(a); return b; };
    this.chave = maior(this.chave); for (const c of this.ints) this[c] = maior(this[c], -1); for (const c of this.curtas) this[c] = maior(this[c]); this.cap = cap; this.mapa = new Int32Array(cap * 2); for (let r = 0; r < this.n; r++) this.mapa[this.lugar(this.chave[r])] = r + 1;
  }
}
/* um dia operacional, pacote a pacote. Horas em segundos desde as 22h. 1 = primeiro bipe, L = último; r = descarga (S = o do veículo escolhido, T = o último com veículo), c = carregamento, w = DWS, m = rejeito manual, s = sorter, e = ensacamento, u = último processamento, eS = linha da saca.
   Aplicar o mesmo bloco de novo não muda nada: tudo é "o mais cedo" ou "o mais tarde". O que é contagem de bipes fica por bloco, em bl */
class Tabela extends Indice {
  constructor(ini, C) { super(['r1', 'rL', 'rS', 'rT', 'c1', 'cL', 'w1', 'm1', 's1', 'e1', 'eL', 'eS', 'u'], ['rE', 'rV', 'rU', 'rD', 'cE', 'cV', 'cP', 'wE', 'mE', 'sE', 'eE', 'eD']); this.ini = ini; this.C = C; this.t = ['']; this.ti = new Map([['', 0]]); this.nomes = new Map(); this.parada = new Map(); this.bl = new Map(); this.contas = new Map(); }
  nome(s) { let i = this.ti.get(s); if (i === undefined) { i = this.t.length < 65535 ? this.t.push(s) - 1 : 0; this.ti.set(s, i); } return i; }
  /** a linha do pacote; saca (BR…) tem código com letras, e o nome dela fica guardado */
  de(b) { const n = numero(b), r = this.linha(n); if (n < 0 && !this.nomes.has(n)) this.nomes.set(n, b); return r; }
  codigo(r) { const n = this.chave[r]; return n < 0 ? this.nomes.get(n) : String(n); }
  /** de que tipo é a conta do bipe: s = sorter, b = balança, w = DWS 1 a 8, m = rejeito manual */
  conta(i) { let k = this.contas.get(i); if (k) return k; const { C } = this, e = this.t[i], b = C.ehBalanca(e), n = b ? C.numConta(e) : 0; this.contas.set(i, (k = { s: C.ehSorter(e), b, w: b && /BALAN[CÇ]A/.test(e) && n >= 1 && n <= 8, m: b && C.REJ_MANUAL.includes(n) })); return k; }
  aplicar(tipo, t, j) {
    const base = (t - this.ini) / 1000, g = j.t.map((x) => this.nome(x)); let vivo = 0;
    for (let i = 0; i < j.b.length; i++) {
      const b = j.b[i], s = base + j.s[i], e = g[j.e[i]], saca = /^BR/i.test(b);
      if (tipo === 'e') {
        if (saca) continue; const sc = j.t[j.c[i]], ls = sc ? this.de(sc) : -1, r = this.de(b); if (this.u[r] < s) this.u[r] = s;
        if (this.e1[r] < 0 || s < this.e1[r]) { this.e1[r] = s; this.eE[r] = e; this.eD[r] = g[j.d[i]]; } if (s >= this.eL[r]) { this.eL[r] = s; this.eS[r] = ls; } continue;
      }
      const r = this.de(b), v = g[j.v[i]], p = g[j.p[i]]; if (v && p && !this.parada.has(v)) this.parada.set(v, p);
      if (tipo === 'c') { if (this.c1[r] < 0 || s < this.c1[r]) { this.c1[r] = s; this.cE[r] = e; this.cV[r] = v; this.cP[r] = p; } if (s > this.cL[r]) this.cL[r] = s; continue; }
      const k = this.conta(e), antes = (c, q) => { if (this[c][r] < 0 || s < this[c][r]) { this[c][r] = s; this[q][r] = e; } if (this.u[r] < s) this.u[r] = s; };
      if (k.s) { vivo++; if (!saca) antes('s1', 'sE'); } if (k.w && !saca) antes('w1', 'wE'); if (k.m) antes('m1', 'mE');
      if (this.r1[r] < 0 || s < this.r1[r]) { this.r1[r] = s; this.rE[r] = e; } if (s > this.rL[r]) this.rL[r] = s; if (!this.rD[r]) this.rD[r] = g[j.d[i]];   // hora e conta do 1º bipe; veículo do 1º bipe que tiver ID
      if (v && (!this.rV[r] || s < this.rS[r])) { this.rV[r] = v; this.rS[r] = s; } if (v && s >= this.rT[r]) { this.rT[r] = s; this.rU[r] = v; }
    }
    this.bl.set(tipo + t, { n: tipo === 'd' ? j.b.length : 0, vivo, exato: j.exato });
  }
  /** carregada, ela ou a saca em que está, depois do segundo s deste dia (s pode ser negativo: processada em dia anterior) */
  saiu(r, s) { return r >= 0 && this.cL[r] >= 0 && this.cL[r] >= s; }
  foi(r) { return this.saiu(r, this.u[r]) || (this.eS[r] >= 0 && this.saiu(this.eS[r], this.u[r])); }
  /** 0 = nada; 1 saca, 2 dws, 3 rej, 4 sor: processado e não foi carregado; 5 = só chegou, sem processamento */
  piso(r) { if (this.u[r] < 0) return this.r1[r] >= 0 && !(this.chave[r] < 0 && /^BR/i.test(this.nomes.get(this.chave[r]))) && !(this.cL[r] >= this.rL[r]) ? 5 : 0; return this.foi(r) ? 0 : this.e1[r] >= 0 ? 1 : this.w1[r] >= 0 ? 2 : this.m1[r] >= 0 ? 3 : 4; }
  /** quem teve descarga neste dia, para o dia seguinte não contar de novo: só o necessário */
  chegadas() { const o = new Indice(['s', 'l'], ['v', 'w'], 1 << Math.max(10, Math.ceil(Math.log2(this.n + 1)))); for (let r = 0; r < this.n; r++) if (this.r1[r] >= 0) { const i = o.linha(this.chave[r]); o.s[i] = this.rV[r] ? this.rS[r] : this.r1[r]; o.v[i] = this.rV[r]; o.l[i] = this.rU[r] ? this.rT[r] : this.r1[r]; o.w[i] = this.rU[r]; } o.ini = this.ini; o.t = this.t; o.parada = this.parada; return o; }
}
const TIPO = ['', 'saca', 'dws', 'rej', 'sor', 'des'], COLS = [['', ''], ['e1', 'eE'], ['w1', 'wE'], ['m1', 'mE'], ['s1', 'sE'], ['r1', 'rE']];

/** o mesmo que resumir() de calculo.js, tirado da tabela. antes = { has(n) } do que já estava no CGE, ou null */
function resumir(T, C, fim, antes) {
  const { ini } = T, horas = []; for (let h = ini; h < fim; h += HORA) horas.push(h); const nh = horas.length, ate = (fim - ini) / 1000, VT = ['T1', 'T2', 'T3'], th = horas.map((h) => VT.indexOf(C.turno(h))), hs = (s) => Math.floor(s / 3600), vazio = () => ({ T1: 0, T2: 0, T3: 0 });
  const grupo = () => ({ h: new Int32Array(nh * 2), c: new Map() }), por = (g, s, saca, e) => { const h = hs(s); g.h[h * 2 + (saca ? 1 : 0)]++; let c = g.c.get(e); if (!c) g.c.set(e, (c = [0, 0, 0])); c[th[h]]++; };
  const fechar = (g) => { const r = { total: 0, remessas: 0, sacas: 0, horas: {}, turnos: vazio() }, top = (f) => [...g.c].map(([e, c]) => [T.t[e], f(c)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 12); horas.forEach((h, i) => { const rem = g.h[i * 2], sac = g.h[i * 2 + 1]; r.horas[h] = { n: rem + sac, rem, sac }; r.remessas += rem; r.sacas += sac; r.total += rem + sac; r.turnos[VT[th[i]]] += rem + sac; }); r.contas = top((c) => c[0] + c[1] + c[2]); r.contasT = Object.fromEntries(VT.map((t, i) => [t, top((c) => c[i])])); return r; };
  const viagem = (m, v, s, saca) => { let x = m.get(v); if (!x) m.set(v, (x = [0, 0, s, s])); x[saca ? 1 : 0]++; if (s < x[2]) x[2] = s; if (s > x[3]) x[3] = s; }, viagens = (m) => [...m].map(([v, x]) => [T.t[v], x[0], x[1], ini + x[2] * 1000, ini + x[3] * 1000, v ? T.t[T.parada.get(v) || 0] : '']).sort((a, b) => b[3] - a[3]);
  const R = grupo(), K = grupo(), P = grupo(), D = grupo(), M = grupo(), vR = new Map(), vC = new Map(), conf = { bipes: vazio(), sorter: vazio(), coletor: vazio(), bal: vazio(), semVeic: vazio(), repetidas: vazio() };
  const conta = () => ({ saca: 0, sor: 0, dws: 0, rej: 0 }), tipo = conta(), tipoT = { T1: conta(), T2: conta(), T3: conta() }, procT = vazio(), sacasT = VT.map(() => new Set()), porBase = {}, porBaseT = { T1: {}, T2: {}, T3: {} }; let nProc = 0, inexatos = 0; const vivo = {}, bases = new Map();
  for (let i = 0; i < nh * 6; i++) { const t = ini + i * BLOCO, h = horas[Math.floor(i / 6)], d = T.bl.get('d' + t); if (d) { conf.bipes[VT[th[Math.floor(i / 6)]]] += d.n; if (d.vivo) vivo[h] = (vivo[h] || 0) + d.vivo; } if (TIPOS.some((k) => { const x = T.bl.get(k + t); return x && !x.exato; })) inexatos++; }
  for (let r = 0; r < T.n; r++) {
    const n = T.chave[r], saca = n < 0 && /^BR/i.test(T.nomes.get(n));
    if (T.r1[r] >= 0 && T.r1[r] < ate) { const s = T.r1[r], t = VT[th[hs(s)]]; if (antes && antes.has(n)) conf.repetidas[t]++; else { const e = T.rE[r], k = T.conta(e), v = T.rV[r]; por(R, s, saca, e); viagem(vR, v, v ? T.rS[r] : s, saca); conf[k.b ? 'bal' : k.s ? 'sorter' : 'coletor'][t]++; if (!v) conf.semVeic[t]++; } }
    if (T.c1[r] >= 0 && T.c1[r] < ate) { por(K, T.c1[r], saca, T.cE[r]); viagem(vC, T.cV[r], T.c1[r], saca); }
    if (T.w1[r] >= 0 && T.w1[r] < ate) por(D, T.w1[r], saca, T.wE[r]); if (T.m1[r] >= 0 && T.m1[r] < ate) por(M, T.m1[r], saca, T.mE[r]); if (T.u[r] < 0) continue;
    const q = T.e1[r] >= 0 ? 1 : T.w1[r] >= 0 ? 2 : T.m1[r] >= 0 ? 3 : 4, s = T[COLS[q][0]][r]; if (s >= ate) continue; const i = th[hs(s)]; nProc++; procT[VT[i]]++; if (T.foi(r)) continue;
    por(P, s, saca, T[COLS[q][1]][r]); tipo[TIPO[q]]++; tipoT[VT[i]][TIPO[q]]++; if (q === 1 && T.eS[r] >= 0) sacasT[i].add(T.eS[r]); const b = q === 1 ? T.eD[r] : T.rD[r]; let x = bases.get(b); if (!x) bases.set(b, (x = [0, 0, 0])); x[i]++;
  }
  for (const [b, x] of bases) { const k = T.t[b]; porBase[k] = x[0] + x[1] + x[2]; VT.forEach((t, i) => { if (x[i]) porBaseT[t][k] = x[i]; }); }
  const rec = Object.assign(fechar(R), { conf, viagens: viagens(vR), semAnterior: !antes, semAqui: !!(antes && antes.semAqui) }), dws = fechar(D), rej = fechar(M), prod = { horas: {}, turnos: vazio(), manual: dws.total, rejManual: rej.total, vivo };
  horas.forEach((h) => { const manual = dws.horas[h].n, rejManual = rej.horas[h].n; prod.horas[h] = { blk: 0, sorter: 0, rejSorter: 0, manual, rejManual, total: manual + rejManual }; });
  return { ini, fim, horas, rec, car: Object.assign(fechar(K), { viagens: viagens(vC) }), piso: Object.assign(fechar(P), { tipo, sacas: new Set(sacasT.flatMap((s) => [...s])).size, processados: nProc, porBase, porBaseT, tipoT, procT, sacasT: Object.fromEntries(VT.map((t, i) => [t, sacasT[i].size])) }), prod, manualDet: { dws, rej }, inexatos };
}

/** op = { pode() -> o servidor tem token e está lendo?, bipes, recebidos(dia) -> { pronto, velhas: Set } ou null, nomes(dia), regras() -> regras de saída (expedir.js) ou null, viagem(id) -> { plan, cheg } da viagem de chegada, sorter(dias, agora) -> { dia: resposta de /api/sorter }, backlog(), relogio } */
function criarProducao(op) {
  const relogio = op.relogio || Date.now, C = contas(relogio), dias = new Map(), partes = new Map(), serie = relogio().toString(36) + Math.random().toString(36).slice(2, 6); let marca = 0, velhas = [], cand = [], piso = null, exped = null, semData = [], doHist = Object.assign(new Map(), { v: new Map() }), sabidas = new Map(), em = 0, lista = null, montando = null, andando = null;
  /* dia -> { dia, ini, T: Tabela enquanto recebe bipes, cheg: chegadas do dia depois de fechado, linhas: piso do dia depois de fechado, sig: Map(bloco -> como estava), falta: { hora: leituras }, d } */
  const abrir = (dia) => { let x = dias.get(dia); if (!x) { const [ini, fim] = C.janelaDia(dia); dias.set(dia, (x = { dia, d1: C.somaDia(dia, -1), d2: C.somaDia(dia, -2), ini, fim, T: null, cheg: null, linhas: null, sig: new Map(), faltam: 1, falta: {}, blocos: 0, d: null, base: null, sc: null, vai: null, vaiEm: 0 })); } return x; };
  const por = (k, v) => { const t = JSON.stringify(v), g = partes.get(k); if (!g || g.t !== t) partes.set(k, { n: ++marca, t }); };

  /** passa para a tabela os blocos novos ou que mudaram. Devolve true se algo mudou */
  async function sincronizar(x, agora) {
    // bloco que começou há menos de 5 min e ainda não veio: não fecha a tela, e a hora da conta (x.ate) é a do começo dele
    let mudou = false, n = 0; const ver = () => { const l = []; x.faltam = 0; x.falta = {}; x.blocos = 0; x.ate = agora; for (let t = x.ini; t < Math.min(x.fim, agora); t += BLOCO) for (const tipo of TIPOS) { x.blocos++; const g = op.bipes.guardado(tipo, texto(t)); if (!g) { if (agora - t <= FRESCO) x.ate = Math.min(x.ate, t); else if (!x.sig.has(tipo + t)) { x.faltam++; const h = x.ini + Math.floor((t - x.ini) / HORA) * HORA; x.falta[h] = (x.falta[h] || 0) + 1; } continue; } const sig = [g.total, g.exato, g.gz.length].join() + (g.sd && g.sd.length ? '|' + g.sd.length : ''); if (x.sig.get(tipo + t) !== sig) l.push([tipo, t, g, sig]); } return l; };
    let l = ver(); if (x.faltam && x.dia !== C.diaAtualOp()) return false;   // dia anterior só é montado com tudo lido: senão ficaria aberto na memória à toa
    if ((l.length || (!x.sig.size && !x.cheg)) && !x.T) { x.T = new Tabela(x.ini, C); if (x.sig.size) { x.sig.clear(); l = ver(); } }   // dia já fechado e um bloco dele foi relido: a tabela é montada de novo
    for (const [tipo, t, g, sig] of l) { x.T.aplicar(tipo, t, JSON.parse(zlib.gunzipSync(g.gz).toString())); x.sig.set(tipo + t, sig); mudou = true; if (++n % 3 === 0) await respirar(); }
    return mudou;
  }
  /** o que já estava no CGE antes deste dia: teve descarga na véspera, ou a TV decidiu pelo histórico do pacote (recebidos.js) */
  function antesDe(x) {
    const v = dias.get(C.somaDia(x.dia, -1)), a = op.recebidos(x.dia), s = a && a.pronto ? a.velhas : null, T = v && v.T && !v.faltam ? v.T : null, c = v && v.cheg; if (!s && !T && !c) return null;
    const lin = (n) => (c ? c.achar(n) : T ? T.achar(n) : -1), tem = (n) => { const r = lin(n); return r >= 0 && (c || T.r1[r] >= 0) ? r : -1; };
    return { semAqui: !s, has: (n) => (!!s && s.has(n)) || tem(n) >= 0, get: (n) => { const r = tem(n); if (r < 0) return null; const o = c || T, i = c ? c.v[r] : T.rV[r]; return [o.ini + (c ? c.s[r] : i ? T.rS[r] : T.r1[r]) * 1000, o.t[i], i ? o.t[o.parada.get(i) || 0] : '']; } };
  }
  /** linha do piso, como a da página: [remessa, processada em, tipo, saca, conferida em, destino, último processamento, { q: conta, c: chegada }] */
  function linhaDe(T, r, q, antes) { const s = q === 1 && T.eS[r] >= 0 ? T.codigo(T.eS[r]) : '', v = T.rV[r]; return [T.codigo(r), T.ini + T[COLS[q][0]][r] * 1000, TIPO[q], s, 0, T.t[q === 1 ? T.eD[r] : T.rD[r]], T.ini + (q === 5 ? T.rL[r] : T.u[r]) * 1000, { q: T.t[T[COLS[q][1]][r]], c: (antes && antes.get(T.chave[r])) || (T.r1[r] >= 0 ? [T.ini + (v ? T.rS[r] : T.r1[r]) * 1000, T.t[v], v ? T.t[T.parada.get(v) || 0] : ''] : null), ...(T.rU[r] && T.rU[r] !== v ? { w: [T.ini + T.rT[r] * 1000, T.t[T.rU[r]]] } : {}) }]; }
  /** tira das listas dos dias anteriores o que esta tabela mostra carregado depois de processado */
  function carregadas(x) { const { T } = x; for (const y of dias.values()) if (y.dia < x.dia && y.linhas) y.linhas = y.linhas.filter((l) => !T.saiu(T.achar(l.n), (l.x[6] - T.ini) / 1000) && !(l.x[3] && T.saiu(T.achar(numero(l.x[3])), (l.x[6] - T.ini) / 1000))); velhas = velhas.filter((l) => !T.saiu(T.achar(l.n), (l.x[6] - T.ini) / 1000)); }

  function contar(x, agora) {
    const antes = antesDe(x), hoje = x.fim > agora, fechado = !x.faltam && agora > x.fim + FECHA && TIPOS.every((k) => { for (let t = x.ini; t < x.fim; t += BLOCO) { const g = op.bipes.guardado(k, texto(t)); if (g && g.exato && !g.final) return false; } return true; }), base = resumir(x.T, C, Math.min(x.fim, agora), antes); x.base = base;
    x.d = { v: C.VERSAO, falta: x.falta, dia: x.dia, at: x.ate, completo: fechado, turnosKey: C.chaveTurnos(), aoVivo: hoje, jms: { erro: '', faltam: x.faltam, blocos: x.blocos, inexatos: base.inexatos, regra: C.REGRA } };
    if (!hoje && !x.faltam) { const l = []; for (let r = 0; r < x.T.n; r++) { const q = x.T.piso(r); if (q) l.push({ n: x.T.chave[r], x: linhaDe(x.T, r, q, antes) }); } x.linhas = l; }
    carregadas(x); embarcados(x, agora); if (fechado) { x.cheg = x.T.chegadas(); x.T = null; }   // dia fechado: fica o resultado, a tabela sai da memória
  }
  /** números do sorter e nomes das viagens: entram por cima da conta, porque o JMS os muda sem bipe novo */
  function publicar(x, sj) { if (!x.base) return; const d = JSON.parse(JSON.stringify(Object.assign({}, x.base, x.d))); C.aplicarSorter(d, undefined, sj); x.pub = true; por('dia:' + x.dia, d); por('nomes:' + x.dia, op.nomes(x.dia) || {}); }

  // ---------- expedição ao vivo: a regra está em expedir.js. São centenas de milhares de pacotes por volta: nada aqui cria um objeto por pacote ----------
  const ach = { ms: 0, v: '' }, por2 = (ms, v) => { ach.ms = ms; ach.v = v; return true; };   // a última resposta de descargaEm, peloHistorico e chegadaDe
  /** a última descarga da remessa n neste dia, em ach. false = não teve */
  function descargaEm(y, n) { if (!y) return false; const c = y.cheg; if (c) { const r = c.achar(n); return r >= 0 && por2(c.ini + c.l[r] * 1000, c.t[c.w[r]]); } const { T } = y; if (!T) return false; const r = T.achar(n); return r >= 0 && T.r1[r] >= 0 && por2(T.ini + (T.rU[r] ? T.rT[r] : T.r1[r]) * 1000, T.t[T.rU[r]]); }
  /** a remessa chegou antes dos três dias: quando chegou está no histórico dela, que o servidor lê das paradas há mais de 12 h. false = ainda não se sabe; ms 0 = o histórico não tem nada aqui antes da saída */
  function peloHistorico(n) { let i = doHist.get(n); if (i === undefined) { const f = op.bipes.fichaCrua(String(n)); if (!f) return false; const c = JSON.parse(f).c; if (!c) return por2(0, ''); doHist.set(n, (i = msDe(c[0]))); if (c[1]) doHist.v.set(n, c[1]); } return por2(i, doHist.v.get(n) || ''); }
  /** quando a remessa chegou, em ach: a do próprio dia só vale se foi antes do carregamento. Bipada de novo sem o veículo, vale a descarga anterior que tem o veículo, como no JMS. false = ainda não se sabe */
  function chegadaDe(x, n, r) {
    const { T } = x, tem = r >= 0 && T.r1[r] >= 0, serve = tem && (T.c1[r] < 0 || T.r1[r] <= T.c1[r]), v = tem ? T.t[T.rU[r]] : '', ms = tem ? T.ini + (T.rU[r] ? T.rT[r] : T.r1[r]) * 1000 : 0; if (serve && v) return por2(ms, v);
    const a = descargaEm(dias.get(x.d1), n), am = ach.ms; if (a && ach.v) return true; const b = descargaEm(dias.get(x.d2), n), bm = ach.ms; if (b && ach.v) return true; const h = peloHistorico(n); if (h && ach.v) return true;
    return serve ? por2(ms, '') : a ? por2(am, '') : b ? por2(bm, '') : tem ? por2(ms, v) : h;
  }
  /** a chegada que o JMS usa na conta do prazo: a mais tarde entre a planejada e a real da viagem; sem isso, o bipe */
  const planos = new Map(), baseDe = (ms, id) => { if (!id) return ms; let v = planos.get(id); if (v === undefined) { const y = op.viagem ? op.viagem(id) : null; planos.set(id, (v = y ? [y.plan ? msDe(y.plan) : 0, y.cheg ? msDe(y.cheg) : 0] : null)); } return v ? Math.max(v[0], v[1] || ms) : ms; };
  /** guarda do dia o que a conta precisa depois que a tabela sai da memória: para onde cada base embarcou (de 10 em 10 min) e, em colunas, o que foi para outra SC, porque a viagem pode sair só no dia seguinte */
  function embarcados(x, agora) {
    const { T } = x, para = x.vai && agora - x.vaiEm < 600e3 && x.fim > agora ? null : new Map(), sc = { n: [], id: [], p: [], s: [], m: [], v: [] }, k = new Map([[0, '']]), fora = new Set();
    for (let r = 0; r < T.n; r++) {
      if (T.c1[r] < 0 || T.chave[r] < 0) continue; const q = T.cP[r]; if (!q) continue; if (!k.has(q)) { k.set(q, O.norm(T.t[q])); if (ehSC(k.get(q))) fora.add(q); }
      if (para) { const b = T.t[T.rD[r] || T.eD[r]]; if (b) { let g = para.get(b); if (!g) para.set(b, (g = new Map())); g.set(k.get(q), (g.get(k.get(q)) || 0) + 1); } }
      if (fora.has(q)) { const n = T.chave[r], tem = chegadaDe(x, n, r); sc.n.push(n); sc.id.push(T.t[T.cV[r]]); sc.p.push(T.t[q]); sc.s.push(T.ini + T.c1[r] * 1000); sc.m.push(tem ? ach.ms : -1); sc.v.push(tem ? ach.v : ''); }
    }
    x.sc = sc; if (para) { x.vai = para; x.vaiEm = agora; }
  }
  function visto() { const m = new Map(); for (const x of dias.values()) if (x.vai) for (const [b, g] of x.vai) { let y = m.get(b); if (!y) m.set(b, (y = new Map())); for (const [p, n] of g) y.set(p, (y.get(p) || 0) + n); } return m; }
  /** o que saiu hoje, no prazo e fora dele, pacote a pacote */
  function somarSaida(agora) {
    const R = op.regras && op.regras(), x = dias.get(C.diaAtualOp()), ontem = x && dias.get(x.d1), lido = [x, ontem, x && dias.get(x.d2)]; if (!R || !x || !x.T || !x.base || !x.sc || lido.some((y) => !y || y.faltam || !y.base)) return null;
    const { T } = x, c = criarConta(R, C.turno, x.ini), S = criarContaSC(R), falta = []; planos.clear(); if (doHist.dia !== x.dia) { doHist = new Map(); doHist.dia = x.dia; doHist.v = new Map(); } R.esquecer();
    for (let r = 0; r < T.n; r++) { if (T.c1[r] < 0 || T.chave[r] < 0) continue; const p = T.t[T.cP[r]]; if (!p || c.ehSC(p)) continue;   // a parada é a do bipe: numa viagem com várias, cada pacote tem a sua
      const n = T.chave[r], tem = chegadaDe(x, n, r), ms = tem ? ach.ms : 0; if (!tem) falta.push(n); c.por(p, T.t[T.cV[r]], T.ini + T.c1[r] * 1000, ms, tem ? (ms ? baseDe(ms, ach.v) : 0) : -1); }
    for (const l of [ontem.sc, x.sc]) if (l) for (let i = 0; i < l.n.length; i++) { let ms = l.m[i], v = l.v[i]; if (ms < 0 && peloHistorico(l.n[i])) { ms = ach.ms; v = ach.v; } if (ms < 0) falta.push(l.n[i]); S.por(l.id[i], l.p[i], l.s[i], ms > 0 ? baseDe(ms, v) : ms); }
    semData = falta; const o = c.fim(); return { em: agora, dia: x.dia, hub: o.hub, paradas: o.paradas, viagens: o.viagens.map((v) => { const s = R.saida(v.id) || {}; return { ...v, nome: s.nome || '', plan: msDe(s.t || ''), saiu: msDe(s.saiu || '') }; }), sc: S.fim(x.ini, x.fim, agora), piso: [], semParada: 0, semChegada: 0, R, visto: visto() };
  }

  // ---------- piso agora ----------
  /** o que o histórico do JMS diz desta remessa: { em, s: saída daqui em ms ou 0, carga: a saída foi o carregamento daqui, p: tem problema registrado }. Só é aberto de novo quando muda */
  function sabe(n, b, novas) { const f = op.bipes.fichaCrua(b); if (!f) return null; let a = sabidas.get(n); if (!a || a.f !== f) { const j = JSON.parse(f); a = { f, em: j.em, s: j.s ? msDe(j.s[0]) : 0, carga: !!(j.s && j.s[1] === CARGA && j.s[2] === CGE), p: !!j.p, b: j.b || '', c: j.c ? [msDe(j.c[0]), j.c[1]] : null }; } novas.set(n, a); return a; }
  /** candidata do backlog oficial: tudo vem do histórico dela */
  function daFicha(n, b, a) { const j = JSON.parse(a.f), r = j.r || (j.c && [j.c[0], 'des', '', '']); return r ? { n, x: [b, msDe(r[0]), r[1], r[2], a.em, a.b, msDe(r[0]), { q: r[3], c: j.c ? [msDe(j.c[0]), j.c[1], j.c[2]] : null }] } : null; }
  /** passa por cada remessa do piso uma vez, do dia mais novo para o mais antigo. f(linha ou null, idade, a, dados) */
  function percorrer(agora, novas, f, fora) {
    const hoje = C.diaAtualOp(), x = dias.get(hoje), T = x && x.T, vistas = new Set(), emPiso = T ? new Uint8Array(T.n) : null, recente = (ms) => agora - ms < C.ESPERA_FORA;
    if (T) for (let r = 0; r < T.n; r++) { const q = T.piso(r); if (!q) continue; const ult = T.ini + (q === 5 ? T.rL[r] : T.u[r]) * 1000; let a = null; if (!recente(ult)) { a = sabe(T.chave[r], T.codigo(r), novas); if (a && a.s && a.s >= ult) { fora(null, 0, a, T, r, q); emPiso[r] = 2; continue; } } emPiso[r] = 1; f(null, 0, a, T, r, q, ult); }
    const una = (l, idade, exige) => { const { n, x: y } = l, r = T ? T.achar(n) : -1; if (vistas.has(n) || (r >= 0 && emPiso[r])) return; let a = null; if (!recente(y[6])) { a = sabe(n, y[0], novas); if (a && a.s && a.s >= y[6]) { vistas.add(n); fora(l, idade, a); return; } } if (exige && !a) return; vistas.add(n); f(l, idade, a); };
    for (let i = 1; i < C.DIAS_PISO; i++) { const y = dias.get(C.somaDia(hoje, -i)); if (y && y.linhas) for (const l of y.linhas) una(l, i, false); }
    for (const l of velhas) una(l, C.DIAS_PISO, true); for (const [n, b] of cand) { if (vistas.has(n) || (T && T.achar(n) >= 0 && emPiso[T.achar(n)])) continue; const a = sabe(n, b, novas), l = a && daFicha(n, b, a); if (l) una(l, C.DIAS_PISO, true); }
  }
  function somarPiso(agora) {
    const hoje = C.diaAtualOp(), ds = Array.from({ length: C.DIAS_PISO }, (_, i) => C.somaDia(hoje, -i)), r = { v: C.PEND, at: agora, total: 0, conferidas: 0, porTipo: { saca: 0, sor: 0, dws: 0, rej: 0 }, porTurno: { T1: 0, T2: 0, T3: 0 }, porDia: ds.map((dia, idade) => ({ dia, idade, n: 0 })), antigas: 0, porBase: {}, porBaseE: {}, lotes: [], sacas: 0, faltamDias: ds.filter((d) => { const x = dias.get(d); return !x || x.faltam || !x.base; }), semProc: 0, problema: 0, semBipe: 0, bases: {}, faixas: [0, 0, 0, 0, 0], faixasE: [0, 0, 0, 0, 0], semPor: {} }, novas = new Map(), sacas = new Map();
    const E = somarSaida(agora), cortes = new Map(), hojeX = dias.get(hoje);   // E = a expedição de hoje; cortes = parada e horário ideal de cada pacote que ainda está aqui
    const prazo = (base, ms, v, tipo, u) => { const p = E.R.para(base, E.visto); if (!p || !E.R.horarios.tem(p)) { E.semParada++; return; } if (!ms) { E.semChegada++; return; } const z = E.R.horarios.ideal(p, baseDe(ms, v)), k = p + '|' + z; let y = cortes.get(k); if (!y) cortes.set(k, (y = [p, z, 0, 0, 0, u])); y[tipo === 'des' ? 4 : 2]++; if (tipo === 'saca') y[3]++; if (u < y[5]) y[5] = u; };
    percorrer(agora, novas, (l, idade, a, T, i, q, ult) => {
      const tipo = l ? l.x[2] : TIPO[q], ms = l ? l.x[1] : T.ini + T[COLS[q][0]][i] * 1000, base = l ? l.x[5] || (a && a.b) || '' : T.t[q === 1 ? T.eD[i] : T.rD[i]] || (a && a.b) || '', u = l ? l.x[6] : ult; if (E) { const d = l ? l.x[7].w || l.x[7].c || (a && a.c) : null; if (d) prazo(base, d[0], d[1], tipo, u); else if (!l && chegadaDe(hojeX, T.chave[i], i)) prazo(base, ach.ms, ach.v, tipo, u); else prazo(base, 0, '', tipo, u); } if (tipo === 'des') { r.semProc++; r.semPor[base] = (r.semPor[base] || 0) + 1; return; }
      r.total++; r.porTipo[tipo]++; r.porTurno[C.turno(ms)]++; if (idade < C.DIAS_PISO) r.porDia[idade].n++; else r.antigas++; r.porBase[base] = (r.porBase[base] || 0) + 1; if (tipo === 'saca') r.porBaseE[base] = (r.porBaseE[base] || 0) + 1;
      if (a || agora - u < C.ESPERA_FORA) r.conferidas++; if (a && a.p) r.problema++; const sc = l ? (l.x[3] ? numero(l.x[3]) : 0) : q === 1 && T.eS[i] >= 0 ? T.chave[T.eS[i]] : 0; if (sc) (sacas.get(sc) || sacas.set(sc, new Set()).get(sc)).add(base);
      const h = (agora - u) / HORA, k = FAIXAS.findIndex((z) => h < z), z = k < 0 ? 4 : k, y = r.bases[base] || (r.bases[base] = [0, 0, 0, 0, 0, 0, u]); r.faixas[z]++; if (tipo === 'saca') r.faixasE[z]++; y[z]++; if (a && a.p) y[5]++; if (u < y[6]) y[6] = u;   // por base: quantas em cada faixa de tempo parado, com problema e a parada há mais tempo
    }, (l, idade, a, T, i, q) => { if ((l ? l.x[2] : TIPO[q]) !== 'des' && !a.carga) r.semBipe++; });
    r.sacas = sacas.size; r.lotes = [...sacas.values()].map((s) => [...s]); sabidas = novas; piso = r; por('piso', r); if (E) { const { R: _, visto: __, ...e } = E; e.piso = [...cortes.values()].sort((a, b) => a[1] - b[1] || b[2] - a[2]); exped = e; }
  }
  /** as remessas do piso uma a uma, em colunas (uma saca, base ou conta escrita uma vez só): { dia de cada linha: idade; b: no piso ou só chegou; fora: saiu sem o bipe de carregamento } */
  async function montarLista(agora) {
    const col = () => ({ b: [], m: [], k: [], s: [], c: [], d: [], u: [], q: [], cm: [], cv: [], cp: [], i: [], fm: [], ft: [], fb: [], pm: [], pt: [] }), B = col(), F = col(), t = [''], ti = new Map([['', 0]]), nome = (x) => { const s = x || ''; let i = ti.get(s); if (i === undefined) { i = t.push(s) - 1; ti.set(s, i); } return i; }, seg = (ms) => (ms ? Math.round(ms / 1000) : 0), linhas = [], antes = dias.get(C.diaAtualOp()) && antesDe(dias.get(C.diaAtualOp()));
    percorrer(agora, new Map(), (l, idade, a, T, i, q) => linhas.push([B, l, idade, a, T, i, q]), (l, idade, a, T, i, q) => { if ((l ? l.x[2] : TIPO[q]) !== 'des' && !a.carga) linhas.push([F, l, idade, a, T, i, q]); }); let n = 0;
    for (const [o, l, idade, a, T, i, q] of linhas) {
      const x = l ? l.x : linhaDe(T, i, q, antes), c = x[7].c || [], j = a ? JSON.parse(a.f) : {}, f = o === F ? j.s : j.f, p = j.p || []; o.b.push(x[0]); o.m.push(seg(x[1])); o.k.push(nome(x[2])); o.s.push(nome(x[3])); o.c.push(a ? seg(a.em) : 0); o.d.push(nome(x[5] || (a && a.b))); o.u.push(seg(x[6])); o.q.push(nome(x[7].q)); o.i.push(idade);
      const ch = j.c ? [msDe(j.c[0]), j.c[1], j.c[2]] : c; o.cm.push(seg(ch[0])); o.cv.push(nome(ch[1])); o.cp.push(nome(ch[2])); o.fm.push(f ? seg(msDe(f[0])) : 0); o.ft.push(nome(f && f[1])); o.fb.push(nome(f && f[2])); o.pm.push(p[1] ? seg(msDe(p[1])) : 0); o.pt.push(nome(p[0])); if (++n % 2000 === 0) await respirar();
    }
    const gz = await new Promise((ok, no) => zlib.gzip(JSON.stringify({ v: C.PEND, em: agora, hoje: C.diaAtualOp(), t, b: B, fora: F }), { level: 4 }, (e, z) => (e ? no(e) : ok(z)))); lista = { em: agora, gz }; return lista;
  }

  async function volta() {
    const agora = relogio(), hoje = C.diaAtualOp(), ds = [C.somaDia(hoje, -2), C.somaDia(hoje, -1), hoje];
    for (const [d, x] of [...dias].sort()) if (!ds.includes(d)) { dias.delete(d); partes.delete('dia:' + d); partes.delete('nomes:' + d); if (d < hoje && x.linhas) for (const l of x.linhas) { const f = op.bipes.fichaCrua(l.x[0]); if (f) velhas.push(l); } }   // as conferidas do dia que saiu dos três continuam no piso até o histórico mostrar a saída
    velhas = velhas.filter((l) => agora - l.x[6] < C.LARGA); const X = ds.map(abrir), [a2, a1, h0] = X; let refaz = false;
    for (const x of [h0, a2, a1]) {   // hoje primeiro: é o que a tela abre. Os anteriores, em ordem: o de ontem tira do piso o que era de anteontem
      if (x === a1 && (a2.faltam || !a2.base)) break; const mudou = await sincronizar(x, agora); if (x === a2 && mudou) refaz = true; if (x === a1 && refaz && !mudou && !x.T) { x.sig.clear(); await sincronizar(x, agora); } if (x.faltam && (x !== h0 || !x.pub)) { if (x === h0) continue; break; }
      if (x.T && (mudou || refaz || x === h0 || !x.base || agora > x.fim + FECHA)) { await respirar(); contar(x, agora); await respirar(); }
    }
    if (h0.T && (a2.linhas || a1.linhas)) carregadas(h0); const cal = [...new Set(X.filter((x) => x.base).flatMap((x) => [C.isoDia(x.ini), C.isoDia(Math.min(x.fim, agora) - 1)]))].sort(), s = await op.sorter(cal, texto(agora)).catch(() => null);
    for (const x of X) if (x.base) { const ds2 = s && [...new Set([C.isoDia(x.ini), C.isoDia(x.fim - 1)])].filter((d) => s[d]); publicar(x, ds2 && ds2.length ? (x.sj = C.sorterDoJms(x.dia, Object.fromEntries(ds2.map((d) => [d, s[d]])))) : x.sj); await respirar(); }
    if (h0.base) somarPiso(agora); em = agora; return !h0.faltam;
  }
  return {
    volta: () => andando || (andando = volta().finally(() => { andando = null; })),
    /** remessas paradas que precisam do histórico: [remessa, 'desde quando' em texto]. As nunca conferidas primeiro */
    async paraConferir(buscar) {
      const agora = relogio(), T0 = agora - C.ESPERA_FORA + ADIANTA, m = new Map(); try { cand = (await buscar()).map(([b]) => [numero(b), b]); } catch (e) { if (e.status === 401) throw e; } const vai = (b, u) => { if (!(m.get(b) >= u)) m.set(b, u); };   // em mais de um dia: vale o último processamento
      const x = dias.get(C.diaAtualOp()), T = x && x.T; if (T) for (let r = 0; r < T.n; r++) { const q = T.piso(r); if (!q) continue; const u = T.ini + (q === 5 ? T.rL[r] : T.u[r]) * 1000; if (u < T0) vai(T.codigo(r), u); }
      for (const y of dias.values()) if (y.linhas) for (const l of y.linhas) if (l.x[6] < T0) vai(l.x[0], l.x[6]); for (const l of velhas) vai(l.x[0], l.x[6]); for (const [, b] of cand) if (!m.has(b)) m.set(b, 0); for (const n of semData) if (!op.bipes.fichaCrua(String(n))) m.set(String(n), 0);   // já saíram hoje: só falta saber quando chegaram
     
      const l = [...m].map(([b, u]) => [b, u ? texto(u) : '']), nova = (x) => !op.bipes.fichaCrua(x[0]); return l.filter(nova).concat(l.filter((x) => !nova(x)));
    },
    estado: () => [serie, marca, em].join(), pronta: () => { const x = dias.get(C.diaAtualOp()); return !!(x && x.pub && !x.faltam); },
    /** o que mudou desde a marca deste aparelho. pronta = o dia de hoje está lido inteiro */
    ver({ ate = 0, serie: s = '' } = {}) {
      const cheio = s !== serie || ate > marca, o = [...partes].filter(([, g]) => cheio || g.n > ate).map(([k, g]) => `${JSON.stringify(k)}:${g.t}`), x = dias.get(C.diaAtualOp()), and = op.bipes.andamento();
      return `{"versao":${C.VERSAO},"serie":${JSON.stringify(serie)},"ate":${marca},"cheio":${cheio},"pronta":${this.pronta()},"lendo":${!!op.pode()},"em":${em},"hoje":${JSON.stringify(C.diaAtualOp())},"lidas":${JSON.stringify(x && x.blocos && !x.faltam ? [x.blocos, x.blocos] : and)},"tem":${JSON.stringify([...partes.keys()])},"m":{${o.join()}}}`;
    },
    /** o piso remessa por remessa, comprimido. Uma montagem serve a todos por 45 s */
    async lista() { const agora = relogio(); if (lista && agora - lista.em < VALE_LISTA) return lista.gz; montando = montando || montarLista(agora).finally(() => { montando = null; }); return (await montando).gz; },
    /** o piso de agora, já contado (módulo Piso), ou null */
    agora: () => piso,
    /** o que saiu hoje e o que ainda está aqui, contra o horário ideal do JMS (módulo Expedição ao vivo), ou null */
    expedicao: () => exped,
    medida: () => ({ linhas: [...dias.values()].reduce((n, x) => n + (x.T ? x.T.n : 0) + (x.linhas ? x.linhas.length : 0), 0) + velhas.length, dias: [...dias.values()].filter((x) => x.base && !x.faltam).length, candidatas: cand.length, fichas: sabidas.size })
  };
}
module.exports = { criarProducao, Tabela, resumir, contas, texto };
