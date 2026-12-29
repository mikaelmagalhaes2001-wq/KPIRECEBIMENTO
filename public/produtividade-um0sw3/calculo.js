// Produtividade · CGE: regras e contas. Vieram da extensão; o que mudou está marcado com VERSAO. Sem rede e sem gravação: quem lê e guarda é o motor.js.
const BLOCO = 10 * 60000, ATRASO = 4 * 60000, HORA = 3600000, DIAS_HIST = 30;
// piso agora: lê hoje, ontem e anteontem; as listas dos dias anteriores ficam guardadas até DIAS_GUARDA. O histórico de cada remessa é pedido 12 h depois do processamento e de novo a cada hora (era a cada 6 h: em 28/12/2026 dois aparelhos mostravam 118 de diferença, tudo saída sem bipe; agora o servidor deixa os históricos prontos e renova antes de 1 h).
// (medido em 25/12/2026: das 2.568 que sobraram de 23/12, 741 tinham saído sem bipe de carregamento; só o histórico em todas as bases mostra, e 90% delas demoram mais de 10 h para aparecer em outra base)
const DIAS_PISO = 3, DIAS_GUARDA = 10, LOTE_PISO = 100, RECONFERIR = 65 * 60e3, ESPERA_FORA = 12 * HORA, PEND = 5, LARGA = 30 * 24 * HORA;
const TARDE = HORA;                // coletor sem rede envia o bipe depois: uma hora após o bloco, confere se o total do JMS mudou
// os blocos chegam prontos do servidor (servidor/bipes.js), que divide o tempo até cada consulta caber em uma página
// 2: recebido no 1º bipe e bipes atrasados. 3: recebido inclui o sorter e as balanças, sem repetir o que já veio no dia anterior; leitura sem páginas. 4: piso com a peça do sorter que ainda não entrou em saca e sem a remessa cuja saca foi carregada
const VERSAO = 4;
const REGRA = 2;                      // 2 (28/12/2026): o servidor passou a achar as linhas que o JMS esconde nos segundos com mais de 100 bipes (48 em 1 milhão). Dia dos três últimos lido antes disso é lido de novo, uma vez
const p2 = (n) => String(n).padStart(2, '0');
const cache = new Map();           // 'd:<t>' | 'c:<t>' -> { final, em, r: [[remessa, ms, conta]], exato }
const diaTxt = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
let TURNOS = { t1: 6, t2: 13, t3: 22 };      // hora cheia de início de cada turno (aba Configuração); o T3 vira o dia
const turno = (ms) => { const h = new Date(ms).getHours(); return h >= TURNOS.t1 && h < TURNOS.t2 ? 'T1' : h >= TURNOS.t2 && h < TURNOS.t3 ? 'T2' : 'T3'; };
const hCheia = (ms) => { const d = new Date(ms); d.setMinutes(0, 0, 0); return d.getTime(); };

// ---------- cálculo ----------
const ehBalanca = (e) => /BALAN[CÇ]A|LAIANE/.test(e);
const ehSorter = (e) => /EQUIPAMENTO/.test(e);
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

/* linha do piso: [remessa, ms, tipo, saca, conferida em, destino, último processamento, detalhe]. tipo: saca = ensacada, sor = passou no sorter e ainda está sem saca, dws = processamento manual,
   rej = rejeito manual, des = só chegou: ainda sem processamento (não entra no piso; é contada à parte). detalhe: { q: conta, c: [ms, veículo, parada anterior], f: [ms, tipo, base] último bipe, p: [motivo, ms, base] } */
const recenteDe = (x, agora) => agora - x[6] < ESPERA_FORA, idadeDe = (dia, hoje) => Math.round((new Date(hoje + 'T12:00') - new Date(dia + 'T12:00')) / (24 * HORA));
/** remessa processada que saiu sem o bipe de carregamento daqui. x = linha de fora: [remessa, saída, tipo do bipe, base, processada em, tipo, saca, destino, conta] */
const semCarga = (x) => x[5] !== 'des' && !(x[2] === 'Digitalização de carregamento' && x[3] === 'MG CGE');
/** as linhas que valem, sem repetir remessa, do dia mais novo para o mais antigo: { dia, idade, l }. A de dia mais antigo que a leitura só vale depois de conferida no histórico */
function linhasPiso(listas, hoje, agora) {
  const vistas = new Set(), out = []; for (const dia of Object.keys(listas).sort().reverse()) { const idade = idadeDe(dia, hoje), l = []; for (const x of listas[dia].b) { if (vistas.has(x[0]) || (idade >= DIAS_PISO && !x[4])) continue; vistas.add(x[0]); l.push(x); } out.push({ dia, idade, l }); } return out;
}
/** listas: dia -> { b: linhas, fora }; faltam: dias que ainda não foram lidos até o fim */
function somarPiso(listas, dias, hoje, faltam) {
  const r = { v: PEND, at: Date.now(), total: 0, conferidas: 0, porTipo: { saca: 0, sor: 0, dws: 0, rej: 0 }, porTurno: { T1: 0, T2: 0, T3: 0 }, porDia: dias.map((dia, idade) => ({ dia, idade, n: 0 })), antigas: 0, porBase: {}, porBaseE: {}, lotes: [], sacas: 0, faltamDias: faltam, semProc: 0, problema: 0, semBipe: 0 }, sacas = new Map();   // porBaseE = das remessas de cada base, as ensacadas (em lote BR…), o resto está solto; lotes = as bases que cada saca traz
  for (const { idade, l } of linhasPiso(listas, hoje, r.at)) for (const x of l) {
    const [, ms, tipo, saca, conf, dest, , o] = x; if (tipo === 'des') { r.semProc++; continue; }
    r.total++; r.porTipo[tipo]++; r.porTurno[turno(ms)]++; if (idade < DIAS_PISO) r.porDia[idade].n++; else r.antigas++; if (tipo === 'saca') r.porBaseE[dest || ''] = (r.porBaseE[dest || ''] || 0) + 1; if (saca) (sacas.get(saca) || sacas.set(saca, new Set()).get(saca)).add(dest || ''); if (conf || recenteDe(x, r.at)) r.conferidas++; if (o && o.p) r.problema++; r.porBase[dest || ''] = (r.porBase[dest || ''] || 0) + 1;
  }
  for (const d in listas) for (const x of listas[d].fora) if (semCarga(x)) r.semBipe++; r.sacas = sacas.size; r.lotes = [...sacas.values()].map((s) => [...s]); return r;
}
// IDs dos veículos (número da tarefa no bipe): [id, remessas, sacas, 1º bipe, último bipe, parada anterior/próxima]
/** caminhões de verdade do dia: 50 bipes ou mais. Em 24/12/2026 havia 258 viagens nos bipes de descarga, e 227 delas eram antigas, com 1 a 41 pacotes soltos */
const MIN_CAMINHAO = 50, caminhoes = (viagens) => (viagens || []).filter((v) => v[0] && v[1] + v[2] >= MIN_CAMINHAO);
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
const origemDe = (e) => (ehBalanca(e) ? 'bal' : ehSorter(e) ? 'sorter' : 'coletor');
/** Recebido = remessa ou saca com bipe de descarga no CGE, por qualquer conta (sorter, coletor ou balança), uma vez, na hora do 1º bipe.
    lista: [remessa, ms, conta, veículo, parada, msVeículo] de um dia; antes: as que já estavam no CGE (descarga no dia anterior, ou antes disso pela lista do servidor: ver recebidos.js). São bipe repetido, não chegada */
function recebido(lista, antes, horas, bipes) {
  const m = new Map(), vazio = () => ({ T1: 0, T2: 0, T3: 0 }), conf = { bipes, sorter: vazio(), coletor: vazio(), bal: vazio(), semVeic: vazio(), repetidas: vazio() };
  for (const [b, ms, e, viagem, parada, msV] of lista) {
    const t = turno(ms);
    if (antes && antes.has(b)) { conf.repetidas[t]++; continue; }
    m.set(b, [ms, e, viagem, parada, msV]); conf[origemDe(e)][t]++; if (!viagem) conf.semVeic[t]++;
  }
  const R = agrupar(m, horas); R.conf = conf; R.viagens = porViagem(m); R.semAnterior = !antes; R.semAqui = !!(antes && antes.semAqui);
  return R;
}

// ---------- resumo de um dia operacional (T3 da noite anterior + T1 + T2) ----------
function resumir(ini, fim, horas, sor, erroSorter, antes) {
    // junta os blocos da janela
    const rec = new Map(), car = new Map(), dws = new Map(), rejM = new Map(), sorM = new Map(), ens = new Map(), inex = { n: 0 }, vivo = {};   // vivo: bipes da conta do sorter em cada hora
    const bipes = { T1: 0, T2: 0, T3: 0 }, saiu = new Map(), ult = new Map();   // último carregamento e último processamento de cada remessa
    const processou = (b, ms) => { if (!(ult.get(b) >= ms)) ult.set(b, ms); }, foi = (b) => { const u = ult.get(b), e = ens.get(b); return saiu.get(b) >= u || !!(e && e[2] && saiu.get(e[2]) >= u); };   // foi = ela, ou a saca em que está, foi carregada depois de processada
    for (let t = Math.floor(ini / BLOCO) * BLOCO; t < fim; t += BLOCO) {
      const bd = cache.get('d:' + t), bc = cache.get('c:' + t), be = cache.get('e:' + t);
      for (const [b, ms, e, , dest, viagem, parada] of (bd && bd.r) || []) {
        if (ms < ini || ms >= fim) continue;
        bipes[turno(ms)]++; if (ehSorter(e)) { const h = hCheia(ms); vivo[h] = (vivo[h] || 0) + 1; if (!ehSaca(b)) { processou(b, ms); const a = sorM.get(b); if (!a || ms < a[0]) sorM.set(b, [ms, e, '', dest]); } }
        if (ehBalanca(e)) {
          const n = numConta(e);
          if (/BALAN[CÇ]A/.test(e) && n >= 1 && n <= 8 && !ehSaca(b)) { processou(b, ms); const a = dws.get(b); if (!a || ms < a[0]) dws.set(b, [ms, e, '', dest]); }
          if (REJ_MANUAL.includes(n)) { processou(b, ms); const a = rejM.get(b); if (!a || ms < a[0]) rejM.set(b, [ms, e, '', dest]); }
        }
        const a = rec.get(b); if (!a) { rec.set(b, [ms, e, viagem, parada, ms, ms, dest]); continue; }   // hora e conta do 1º bipe; veículo do 1º bipe que tiver ID
        if (ms < a[0]) { a[0] = ms; a[1] = e; } if (ms > a[5]) a[5] = ms; if (!a[6]) a[6] = dest;
        if (viagem ? !a[2] || ms < a[4] : !a[2] && ms < a[4]) { a[2] = viagem; a[3] = parada; a[4] = ms; }
      }
      for (const [b, ms, e, , , viagem, parada] of (bc && bc.r) || []) { if (ms < ini || ms >= fim) continue; const a = car.get(b); if (!a || ms < a[0]) car.set(b, [ms, e, viagem, parada]); if (!(saiu.get(b) >= ms)) saiu.set(b, ms); }
      for (const [b, ms, e, sc, dest] of (be && be.r) || []) { if (ms < ini || ms >= fim || ehSaca(b)) continue; processou(b, ms); const a = ens.get(b); if (!a) ens.set(b, [ms, e, sc, dest, ms]); else { if (ms < a[0]) { a[0] = ms; a[1] = e; } if (ms >= a[4]) { a[4] = ms; a[2] = sc; } } }   // hora do 1º ensacamento; a saca é a última
      if ((bd && !bd.exato) || (bc && !bc.exato) || (be && !be.exato)) inex.n++;
    }
    // PISO = tudo que foi processado (no sorter, em saca, nos DWS 1–8 ou como rejeito manual) e não teve bipe de carregamento depois disso
    const piso = new Map(), pisoTipo = { saca: 0, sor: 0, dws: 0, rej: 0 }, sacasPiso = new Set();
    for (const [b, v] of ens) if (!foi(b)) { piso.set(b, [v[0], v[1], '', v[3]]); pisoTipo.saca++; if (v[2]) sacasPiso.add(v[2]); }
    for (const [b, v] of dws) if (!foi(b) && !piso.has(b)) { piso.set(b, v); pisoTipo.dws++; }
    for (const [m, c] of [[rejM, 'rej'], [sorM, 'sor']]) for (const [b, v] of m) if (!foi(b) && !piso.has(b)) { piso.set(b, v); pisoTipo[c]++; }
    const nProc = new Set([...ens.keys(), ...dws.keys(), ...rejM.keys(), ...sorM.keys()]).size;
    const veio = [...rec].map(([b, v]) => [b, v[0], v[1], v[2], v[3], v[4]]), R = recebido(veio, antes, horas, bipes), C = agrupar(car, horas), P = agrupar(piso, horas), D = agrupar(dws, horas), M = agrupar(rejM, horas);
    // produção: sorter (já inclui o rejeito dele) + processamento manual (BALANÇA CGE 01–08 = DWS 1–8) + rejeito manual
    const prod = { horas: {}, turnos: { T1: 0, T2: 0, T3: 0 } };
    let sTot = 0, sAbn = 0, sBlk = 0;
    for (const h of horas) {
      const s = (sor && sor.get(h)) || { tot: 0, abn: 0, blk: 0 }, m = D.horas[h].n, rm = M.horas[h].n;
      prod.horas[h] = { blk: s.blk, sorter: s.tot - s.abn, rejSorter: s.abn, manual: m, rejManual: rm, total: s.tot + m + rm };
      prod.turnos[turno(h)] += s.tot + m + rm; sTot += s.tot; sAbn += s.abn; sBlk += s.blk;
    }
    prod.sorterTotal = sTot; prod.sorterNormal = sTot - sAbn; prod.rejSorter = sAbn; prod.bloqueio = sBlk; prod.manual = D.total; prod.rejManual = M.total;
    prod.total = sTot + D.total + M.total; prod.sorterOk = !!sor; prod.erroSorter = erroSorter; prod.vivo = vivo;
      const turnosDe = (bill) => turno(bill);
  P.tipo = pisoTipo; P.sacas = sacasPiso.size; P.processados = nProc;
  // números do piso separados por turno (pela hora em que foi processado)
  const vazio = () => ({ T1: 0, T2: 0, T3: 0 }), tipoT = Object.fromEntries(['T1', 'T2', 'T3'].map((t) => [t, { saca: 0, sor: 0, dws: 0, rej: 0 }]));
  const sacasT = { T1: new Set(), T2: new Set(), T3: new Set() }, procT = vazio(), visto = new Set();
  for (const [b, v] of ens) { const t = turnosDe(v[0]); visto.add(b); procT[t]++; if (!foi(b)) { tipoT[t].saca++; if (v[2]) sacasT[t].add(v[2]); } }
  for (const [mapa, c] of [[dws, 'dws'], [rejM, 'rej'], [sorM, 'sor']]) for (const [b, v] of mapa) { if (visto.has(b)) continue; visto.add(b); const t = turnosDe(v[0]); procT[t]++; if (!foi(b)) tipoT[t][c]++; }
  // piso por base de destino (a tela liga a base ao segmento)
  P.porBase = {}; P.porBaseT = { T1: {}, T2: {}, T3: {} };
  for (const [, v] of piso) { const k = v[3] || '', t = turno(v[0]); P.porBase[k] = (P.porBase[k] || 0) + 1; P.porBaseT[t][k] = (P.porBaseT[t][k] || 0) + 1; }
  C.viagens = porViagem(car);
  P.tipoT = tipoT; P.procT = procT; P.sacasT = { T1: sacasT.T1.size, T2: sacasT.T2.size, T3: sacasT.T3.size };
  // a chegada pode ter sido no dia anterior: antes traz a hora, o veículo e a parada de lá
  const chegou = (b) => { const a = rec.get(b), v = antes && antes.get && antes.get(b); return v || (a && [a[4], a[2], a[3]]) || null; }, linha = (b, ms, tipo, saca, dest, u, q) => [b, ms, tipo, saca, 0, dest, u, { q, c: chegou(b) }];
  const pend = [...piso].map(([b, v]) => linha(b, v[0], ens.has(b) ? 'saca' : dws.has(b) ? 'dws' : rejM.has(b) ? 'rej' : 'sor', (ens.get(b) || [])[2] || '', v[3] || '', ult.get(b), v[1]));
  for (const [b, a] of rec) if (!ehSaca(b) && !ult.has(b) && !(saiu.get(b) >= a[5])) pend.push(linha(b, a[0], 'des', '', a[6] || '', a[5], a[1]));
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

// ---------- sorter: oficial do JMS (sorterDoJms) e, se alguém importar, a planilha Sort Trace Data, uma linha por peça ----------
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
/** resposta de /api/sorter (dias do calendário) -> os números oficiais do JMS nas horas do dia operacional */
function sorterDoJms(dia, dias) {
  const [ini, fim] = janelaDia(dia), l = Object.values(dias), h = {}; for (const x of l) for (const k in x.h) { const ms = new Date(`${x.dia}T${k}:00`).getTime(); if (ms >= ini && ms < fim) h[ms] = x.h[k]; }
  const v = {}; for (const x of l) for (const k in (x.vivo || {}).h) { const ms = new Date(`${x.dia}T${k}:00`).getTime(); if (ms >= ini && ms < fim && !h[ms]) v[ms] = x.vivo.h[k]; }
  return { v, faltaVivo: l.reduce((n, x) => n + ((x.vivo || {}).falta || 0), 0), t3: TURNOS.t3, em: Math.min(...l.map((x) => x.em)), fechado: l.length === new Set([isoDia(ini), isoDia(fim - 1)]).size && l.every((x) => x.fechado), h };
}
/** números do sorter de uma hora e de onde vêm. O oficial do JMS (total, rejeito e chute block) manda; se ele ainda não veio, ou veio pela metade, vale a planilha importada;
    sem as duas, ao vivo: os bipes da conta EQUIPAMENTO CGE (total de 0 a 2% acima do oficial) com o resultado de cada pacote no JMS, que diz o rejeito (agora, de /api/sorter).
    'vivo' = o resultado desta hora ainda não foi lido: só o total */
const PARCIAL = 0.9;
function horaSorter(of, pl, vivo, fechado, agora) {
  const cheio = (x) => x && x.tot > 0 && x.tot >= PARCIAL * vivo; if (of && of.tot && (fechado || cheio(of))) return { ...of, f: 'jms' }; if (cheio(pl)) return { tot: pl.tot, abn: pl.abn, blk: pl.blk, f: 'planilha' };
  if (agora && agora.tot) return { tot: Math.max(vivo, agora.tot), abn: agora.abn, blk: agora.blk, f: 'agora' };
  return vivo ? { tot: vivo, abn: 0, blk: 0, f: 'vivo' } : { tot: 0, abn: 0, blk: 0, f: '' };
}
/** põe os números do sorter no resumo de um dia. sc = planilha importada, sj = oficial do JMS; os dois podem faltar */
function aplicarSorter(d, sc, sj) {
  const pr = d.prod, [ini, fimDia] = janelaDia(d.dia), F = { jms: 0, planilha: 0, agora: 0, vivo: 0 }; let tot = 0, abn = 0, blk = 0, de = 0, ate = 0, vivoDe = 0, vivoAte = 0; pr.turnos = { T1: 0, T2: 0, T3: 0 };
  for (const h of d.horas) {
    const x = horaSorter(sj && sj.h[h], sc && sc.h[h], (pr.vivo && pr.vivo[h]) || 0, !!sj && sj.fechado, sj && sj.v && sj.v[h]), o = pr.horas[h];
    Object.assign(o, { sorter: x.tot - x.abn, rejSorter: x.abn, blk: x.blk, total: x.tot + o.manual + o.rejManual, f: x.f }); if (x.f) { F[x.f]++; de = de || h; ate = h + HORA; } if (x.f === 'vivo' || x.f === 'agora') { vivoDe = vivoDe || h; vivoAte = h + HORA; }
    pr.turnos[turno(h)] += o.total; tot += x.tot; abn += x.abn; blk += x.blk;
  }
  const inteiro = (sj && sj.em >= fimDia) || (sc && sc.em >= fimDia && sc.de < ini + HORA && sc.ate >= fimDia - HORA);
  Object.assign(pr, { sorterTotal: tot, sorterNormal: tot - abn, rejSorter: abn, bloqueio: blk, total: tot + pr.manual + pr.rejManual, sorterOk: !!inteiro && !F.vivo && !F.agora, sorterDe: de, sorterEm: ate, sorterFontes: F, vivoDe, vivoAte, erroSorter: '' });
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
    l.push([d.dia, t, d.rec.turnos[t] - d.horas.reduce((n, h) => { const x = new Date(h).getHours(), [a, b, c] = d.turnosKey.split('-').map(Number); return n + ((x >= a && x < b ? 'T1' : x >= b && x < c ? 'T2' : 'T3') === t ? (d.rec.horas[h] || {}).sac || 0 : 0); }, 0), s, rs, m, rm, tot, d.car.turnos[t], d.piso.turnos[t], d.completo ? 'sim' : 'nao', d.sorterOk ? 'sim' : 'nao'].join(';'));
  }
  return '\ufeff' + l.join('\r\n') + '\r\n';
}
