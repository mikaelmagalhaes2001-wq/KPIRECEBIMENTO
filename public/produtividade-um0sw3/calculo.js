// Produtividade · CGE: regras e contas. Vieram da extensão; o que mudou está marcado com VERSAO. Sem rede e sem gravação: quem lê e guarda é o motor.js.
const BLOCO = 10 * 60000, ATRASO = 4 * 60000, HORA = 3600000, DIAS_HIST = 30;
const DIAS_PISO = 3, LOTE_PISO = 35, RECONFERIR = HORA, ESPERA_FORA = 3 * HORA;   // piso agora: hoje, ontem e anteontem; 35 remessas por consulta: a resposta tem de caber em uma página
const TARDE = HORA;                // coletor sem rede envia o bipe depois: uma hora após o bloco, confere se o total do JMS mudou
const PAGINA = 100, ALVO = 70;      // o JMS embaralha as páginas (repete uns bipes e some com outros): só é confiável a janela que cabe em UMA página
// 2: recebido no 1º bipe e bipes atrasados. 3: recebido inclui o sorter e as balanças, sem repetir o que já veio no dia anterior; leitura sem páginas
const VERSAO = 3;
const p2 = (n) => String(n).padStart(2, '0');
const cache = new Map();           // 'd:<t>' | 'c:<t>' -> { final, em, r: [[remessa, ms, conta]], exato }
const diaTxt = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
let TURNOS = { t1: 6, t2: 13, t3: 22 };      // hora cheia de início de cada turno (aba Configuração); o T3 vira o dia
const turno = (ms) => { const h = new Date(ms).getHours(); return h >= TURNOS.t1 && h < TURNOS.t2 ? 'T1' : h >= TURNOS.t2 && h < TURNOS.t3 ? 'T2' : 'T3'; };
const hCheia = (ms) => { const d = new Date(ms); d.setMinutes(0, 0, 0); return d.getTime(); };

// ---------- cálculo ----------
const ehBalanca = (e) => /BALAN[CÇ]A|LAIANE/.test(e);
const numConta = (e) => { if (/LAIANE/.test(e)) return 90; const m = /(\d+)\s*$/.exec(e); return m ? +m[1] : 0; };
const ehSaca = (b) => /^BR/i.test(b);
const REJ_MANUAL = [23, 24, 25, 31, 32, 33, 90];

function agrupar(mapaUnico, horas) {      // mapaUnico: remessa -> [ms, conta]
  const r = { total: 0, remessas: 0, sacas: 0, horas: {}, turnos: { T1: 0, T2: 0, T3: 0 }, contas: new Map() };
  for (const h of horas) r.horas[h] = { n: 0, rem: 0, sac: 0 };
  for (const [b, [ms, e]] of mapaUnico) {
    const h = hCheia(ms), sac = ehSaca(b);
    r.total++; sac ? r.sacas++ : r.remessas++; r.turnos[turno(ms)]++;
    const o = r.horas[h]; if (o) { o.n++; sac ? o.sac++ : o.rem++; }
    r.contas.set(e, (r.contas.get(e) || 0) + 1);
  }
  const top = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 12);
  r.contas = top(r.contas);
  r.contasT = { T1: new Map(), T2: new Map(), T3: new Map() };
  for (const [, [ms, e]] of mapaUnico) { const m = r.contasT[turno(ms)]; m.set(e, (m.get(e) || 0) + 1); }
  for (const t of ['T1', 'T2', 'T3']) r.contasT[t] = top(r.contasT[t]);
  return r;
}

/** listas: dia -> { b: [[remessa, ms, tipo, saca, conferida em, destino, último processamento]] }; faltam: dias que ainda não foram lidos até o fim */
function somarPiso(listas, dias, hoje, faltam) {
  const r = { at: Date.now(), total: 0, conferidas: 0, porTipo: { saca: 0, dws: 0, rej: 0 }, porTurno: { T1: 0, T2: 0, T3: 0 }, porDia: [], porBase: {}, sacas: 0, faltamDias: faltam };
  const vistas = new Set(), sacas = new Set();
  for (const d of dias) {
    const l = listas[d]; let n = 0;
    for (const [b, ms, tipo, saca, conf, dest, ult] of (l && l.b) || []) {
      if (vistas.has(b)) continue; vistas.add(b); n++; r.total++; r.porTipo[tipo]++; r.porTurno[turno(ms)]++; if (saca) sacas.add(saca); if (conf || r.at - ult < ESPERA_FORA) r.conferidas++; r.porBase[dest || ''] = (r.porBase[dest || ''] || 0) + 1;
    }
    r.porDia.push({ dia: d, idade: d === hoje ? 0 : d === somaDia(hoje, -1) ? 1 : 2, n });
  }
  r.sacas = sacas.size; return r;
}
// IDs dos veículos (número da tarefa no bipe): [id, remessas, sacas, 1º bipe, último bipe, parada anterior/próxima]
function porViagem(mapa) {
  const m = new Map();
  for (const [b, [ms1, , id, parada, msV]] of mapa) {
    const ms = msV || ms1;
    let v = m.get(id || ''); if (!v) m.set(id || '', (v = [id || '', 0, 0, ms, ms, parada || '']));
    v[ehSaca(b) ? 2 : 1]++; if (ms < v[3]) v[3] = ms; if (ms > v[4]) v[4] = ms; if (!v[5] && parada) v[5] = parada;
  }
  return [...m.values()].sort((a, b) => b[3] - a[3]);
}

// ---------- recebido ----------
const origemDe = (e) => (ehBalanca(e) ? 'bal' : /EQUIPAMENTO/.test(e) ? 'sorter' : 'coletor');
/** Recebido = remessa ou saca com bipe de descarga no CGE, por qualquer conta (sorter, coletor ou balança), uma vez, na hora do 1º bipe.
    lista: [remessa, ms, conta, veículo, parada, msVeículo] de um dia; antes: as que já tinham descarga no dia anterior (bipe repetido, não é chegada) */
function recebido(lista, antes, horas, bipes) {
  const m = new Map(), vazio = () => ({ T1: 0, T2: 0, T3: 0 }), conf = { bipes, sorter: vazio(), coletor: vazio(), bal: vazio(), semVeic: vazio(), repetidas: vazio() };
  for (const [b, ms, e, viagem, parada, msV] of lista) {
    const t = turno(ms);
    if (antes && antes.has(b)) { conf.repetidas[t]++; continue; }
    m.set(b, [ms, e, viagem, parada, msV]); conf[origemDe(e)][t]++; if (!viagem) conf.semVeic[t]++;
  }
  const R = agrupar(m, horas); R.conf = conf; R.viagens = porViagem(m); R.semAnterior = !antes;
  return R;
}

// ---------- resumo de um dia operacional (T3 da noite anterior + T1 + T2) ----------
function resumir(ini, fim, horas, sor, erroSorter, antes) {
    // junta os blocos da janela
    const rec = new Map(), car = new Map(), dws = new Map(), rejM = new Map(), ens = new Map(), inex = { n: 0 };
    const bipes = { T1: 0, T2: 0, T3: 0 }, saiu = new Map(), ult = new Map();   // último carregamento e último processamento de cada remessa
    const processou = (b, ms) => { if (!(ult.get(b) >= ms)) ult.set(b, ms); }, foi = (b) => saiu.get(b) >= ult.get(b);   // foi = carregada depois de processada
    for (let t = Math.floor(ini / BLOCO) * BLOCO; t < fim; t += BLOCO) {
      const bd = cache.get('d:' + t), bc = cache.get('c:' + t), be = cache.get('e:' + t);
      for (const [b, ms, e, , dest, viagem, parada] of (bd && bd.r) || []) {
        if (ms < ini || ms >= fim) continue;
        bipes[turno(ms)]++;
        if (ehBalanca(e)) {
          const n = numConta(e);
          if (/BALAN[CÇ]A/.test(e) && n >= 1 && n <= 8 && !ehSaca(b)) { processou(b, ms); const a = dws.get(b); if (!a || ms < a[0]) dws.set(b, [ms, e, '', dest]); }
          if (REJ_MANUAL.includes(n)) { processou(b, ms); const a = rejM.get(b); if (!a || ms < a[0]) rejM.set(b, [ms, e, '', dest]); }
        }
        const a = rec.get(b); if (!a) { rec.set(b, [ms, e, viagem, parada, ms]); continue; }   // hora e conta do 1º bipe; veículo do 1º bipe que tiver ID
        if (ms < a[0]) { a[0] = ms; a[1] = e; }
        if (viagem ? !a[2] || ms < a[4] : !a[2] && ms < a[4]) { a[2] = viagem; a[3] = parada; a[4] = ms; }
      }
      for (const [b, ms, e, , , viagem, parada] of (bc && bc.r) || []) { if (ms < ini || ms >= fim) continue; const a = car.get(b); if (!a || ms < a[0]) car.set(b, [ms, e, viagem, parada]); if (!(saiu.get(b) >= ms)) saiu.set(b, ms); }
      for (const [b, ms, e, sc, dest] of (be && be.r) || []) { if (ms < ini || ms >= fim || ehSaca(b)) continue; processou(b, ms); const a = ens.get(b); if (!a || ms < a[0]) ens.set(b, [ms, e, sc, dest]); }
      if ((bd && !bd.exato) || (bc && !bc.exato) || (be && !be.exato)) inex.n++;
    }
    // PISO = tudo que foi processado (em saca no sorter/ensacamento, nos DWS 1–8 ou como rejeito manual) e não teve bipe de carregamento depois disso
    const piso = new Map(), pisoTipo = { saca: 0, dws: 0, rej: 0 }, sacasPiso = new Set();
    for (const [b, v] of ens) if (!foi(b)) { piso.set(b, [v[0], v[1], '', v[3]]); pisoTipo.saca++; if (v[2]) sacasPiso.add(v[2]); }
    for (const [b, v] of dws) if (!foi(b) && !piso.has(b)) { piso.set(b, v); pisoTipo.dws++; }
    for (const [b, v] of rejM) if (!foi(b) && !piso.has(b)) { piso.set(b, v); pisoTipo.rej++; }
    const nProc = new Set([...ens.keys(), ...dws.keys(), ...rejM.keys()]).size;
    const veio = [...rec].map(([b, v]) => [b, ...v]), R = recebido(veio, antes, horas, bipes), C = agrupar(car, horas), P = agrupar(piso, horas), D = agrupar(dws, horas), M = agrupar(rejM, horas);
    // produção: sorter (já inclui o rejeito dele) + processamento manual (BALANÇA CGE 01–08 = DWS 1–8) + rejeito manual
    const prod = { horas: {}, turnos: { T1: 0, T2: 0, T3: 0 } };
    let sTot = 0, sAbn = 0, sBlk = 0;
    for (const h of horas) {
      const s = (sor && sor.get(h)) || { tot: 0, abn: 0, blk: 0 }, m = D.horas[h].n, rm = M.horas[h].n;
      prod.horas[h] = { blk: s.blk, sorter: s.tot - s.abn, rejSorter: s.abn, manual: m, rejManual: rm, total: s.tot + m + rm };
      prod.turnos[turno(h)] += s.tot + m + rm; sTot += s.tot; sAbn += s.abn; sBlk += s.blk;
    }
    prod.sorterTotal = sTot; prod.sorterNormal = sTot - sAbn; prod.rejSorter = sAbn; prod.bloqueio = sBlk; prod.manual = D.total; prod.rejManual = M.total;
    prod.total = sTot + D.total + M.total; prod.sorterOk = !!sor; prod.erroSorter = erroSorter;
      const turnosDe = (bill) => turno(bill);
  P.tipo = pisoTipo; P.sacas = sacasPiso.size; P.processados = nProc;
  // números do piso separados por turno (pela hora em que foi processado)
  const vazio = () => ({ T1: 0, T2: 0, T3: 0 }), tipoT = { T1: { saca: 0, dws: 0, rej: 0 }, T2: { saca: 0, dws: 0, rej: 0 }, T3: { saca: 0, dws: 0, rej: 0 } };
  const sacasT = { T1: new Set(), T2: new Set(), T3: new Set() }, procT = vazio(), visto = new Set();
  for (const [b, v] of ens) { const t = turnosDe(v[0]); visto.add(b); procT[t]++; if (!foi(b)) { tipoT[t].saca++; if (v[2]) sacasT[t].add(v[2]); } }
  for (const [mapa, c] of [[dws, 'dws'], [rejM, 'rej']]) for (const [b, v] of mapa) { if (visto.has(b)) continue; visto.add(b); const t = turnosDe(v[0]); procT[t]++; if (!foi(b)) tipoT[t][c]++; }
  // piso por base de destino (a tela liga a base ao segmento)
  P.porBase = {}; P.porBaseT = { T1: {}, T2: {}, T3: {} };
  for (const [, v] of piso) { const k = v[3] || '', t = turno(v[0]); P.porBase[k] = (P.porBase[k] || 0) + 1; P.porBaseT[t][k] = (P.porBaseT[t][k] || 0) + 1; }
  C.viagens = porViagem(car);
  P.tipoT = tipoT; P.procT = procT; P.sacasT = { T1: sacasT.T1.size, T2: sacasT.T2.size, T3: sacasT.T3.size };
  const pend = [...piso].map(([b, v]) => [b, v[0], ens.has(b) ? 'saca' : dws.has(b) ? 'dws' : 'rej', (ens.get(b) || [])[2] || '', v[3] || '', ult.get(b)]);
  return { ini, fim, horas, rec: R, car: C, piso: P, prod, manualDet: { dws: D, rej: M }, inexatos: inex.n, pend, veio, saiu };
}
const isoDia = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const diaAtualOp = () => { const d = new Date(); if (d.getHours() >= TURNOS.t3) d.setDate(d.getDate() + 1); return isoDia(d.getTime()); };
const somaDia = (dia, n) => { const d = new Date(dia + 'T12:00'); d.setDate(d.getDate() + n); return isoDia(d.getTime()); };
function janelaDia(dia) { const em = (off) => { const d = new Date(dia + 'T00:00'); d.setDate(d.getDate() + off); d.setHours(TURNOS.t3); return d.getTime(); }; return [em(-1), em(0)]; }
/** leituras do JMS que ainda faltam em cada hora (18 por hora cheia: 3 tipos de bipe x 6 blocos). Sem isso, número pela metade parece final */
function faltaPorHora(horas, fim) {
  const f = {};
  for (const h of horas) { let n = 0; for (let t = h; t < h + HORA && t < fim; t += BLOCO) for (const ty of ['d', 'c', 'e']) if (!cache.has(`${ty}:${t}`)) n++; if (n) f[h] = n; }
  return f;
}
const chaveTurnos = () => `${TURNOS.t1}-${TURNOS.t2}-${TURNOS.t3}`;

// ---------- sorter: planilha Sort Trace Data, uma linha por peça ----------
const diaOpDe = (ms) => { const d = new Date(ms); if (d.getHours() >= TURNOS.t3) d.setDate(d.getDate() + 1); return isoDia(d.getTime()); };
/** soma um arquivo por dia operacional. Conta a peça que saiu do sorter, na hora em que entrou; com mensagem de exceção é rejeito (vai para a
    calha de rejeito). A que entrou e não saiu não foi triada. Cada passada pela máquina conta. */
function somadorTrace() {
  const dias = new Map(); let de = Infinity, ate = -Infinity;
  return {
    peca({ entrada: t, saida, erro }) {
      if (t < de) de = t; if (t > ate) ate = t;
      const dia = diaOpDe(t), k = hCheia(t); let h = dias.get(dia); if (!h) dias.set(dia, (h = {}));
      if (!saida) return;
      const s = (h[k] || (h[k] = { s: {} })).s, i = (t - k) / 1000, v = s[i] || (s[i] = [0, 0, 0]);
      v[0]++; if (erro) v[1]++; if (/chute block/i.test(erro)) v[2]++;
    },
    /** dia -> { em, t3, de, ate, h }: em = quando o arquivo foi exportado; de e ate = período do arquivo inteiro */
    fim: (em) => new Map([...dias].map(([dia, h]) => [dia, { em, t3: TURNOS.t3, de, ate, h }]))
  };
}
/** junta um arquivo ao que o dia já tinha. As peças ficam por segundo de entrada e vale o segundo mais cheio: arquivo repetido, fora de ordem
    ou que se sobrepõe a outro não conta nada duas vezes, e a peça que ainda estava na máquina entra no arquivo seguinte */
function juntarSorter(a, b) {
  const h = { ...(a && a.h) };
  for (const k in b.h) {
    const x = h[k], s = { ...(x && x.s) }, o = { tot: 0, abn: 0, blk: 0, s };
    for (const i in b.h[k].s) if (!s[i] || b.h[k].s[i][0] >= s[i][0]) s[i] = b.h[k].s[i];
    for (const i in s) { o.tot += s[i][0]; o.abn += s[i][1]; o.blk += s[i][2]; }
    if (!x || x.s || o.tot >= x.tot) h[k] = o;             // hora sem detalhe veio do resumo da extensão: só perde para uma maior
  }
  return a ? { em: Math.max(a.em, b.em), t3: b.t3, de: Math.min(a.de, b.de), ate: Math.max(a.ate, b.ate), h } : { ...b, h };
}
/** os mesmos números, tirados de um dia já pronto (histórico da extensão), para não se perderem se o dia for lido de novo */
const sorterDoDia = (d) => ({ em: d.at, t3: TURNOS.t3, de: janelaDia(d.dia)[0], ate: d.at, h: Object.fromEntries(d.horas.map((h) => { const o = d.prod.horas[h]; return [h, { tot: o.sorter + o.rejSorter, abn: o.rejSorter, blk: o.blk || 0 }]; })) });
/** põe os números do sorter no resumo de um dia (sc = undefined: falta a planilha). Só está completo se cobre da primeira à última hora */
function aplicarSorter(d, sc) {
  const pr = d.prod, [ini, fimDia] = janelaDia(d.dia); let tot = 0, abn = 0, blk = 0; pr.turnos = { T1: 0, T2: 0, T3: 0 };
  for (const h of d.horas) {
    const x = (sc && sc.h[h]) || { tot: 0, abn: 0, blk: 0 }, o = pr.horas[h];
    Object.assign(o, { sorter: x.tot - x.abn, rejSorter: x.abn, blk: x.blk, total: x.tot + o.manual + o.rejManual });
    pr.turnos[turno(h)] += o.total; tot += x.tot; abn += x.abn; blk += x.blk;
  }
  Object.assign(pr, { sorterTotal: tot, sorterNormal: tot - abn, rejSorter: abn, bloqueio: blk, total: tot + pr.manual + pr.rejManual, sorterOk: !!sc && sc.em >= fimDia && sc.de < ini + HORA && sc.ate >= fimDia - HORA, sorterDe: sc ? sc.de : 0, sorterEm: sc ? sc.ate : 0, erroSorter: '' });
  d.sorterOk = pr.sorterOk;
  return d;
}

// ---------- histórico em CSV ----------
function arqCsv(dias) {
  const l = ['dia;turno;recebido;sorter_sem_rejeito;rejeito_sorter;processamento_manual;rejeito_manual;producao_total;carregado;piso;dia_fechado;sorter_lido'];
  for (const d of dias) for (const t of ['T3', 'T1', 'T2']) {
    let s = 0, rs = 0, m = 0, rm = 0, tot = 0;
    for (const h of d.horas) { const x = new Date(h).getHours(), [a, b, c] = d.turnosKey.split('-').map(Number), tu = x >= a && x < b ? 'T1' : x >= b && x < c ? 'T2' : 'T3';
      if (tu !== t) continue; const o = d.prod.horas[h]; s += o.sorter; rs += o.rejSorter; m += o.manual; rm += o.rejManual; tot += o.total; }
    l.push([d.dia, t, d.rec.turnos[t], s, rs, m, rm, tot, d.car.turnos[t], d.piso.turnos[t], d.completo ? 'sim' : 'nao', d.sorterOk ? 'sim' : 'nao'].join(';'));
  }
  return '\ufeff' + l.join('\r\n') + '\r\n';
}
