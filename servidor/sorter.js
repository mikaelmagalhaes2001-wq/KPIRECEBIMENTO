'use strict';
/* SORTER PELO JMS (somente leitura): Dispositivo inteligente > Sistema Polar Dia. Conferido em 25/12/2026 com a planilha que o sorter exporta (23/12, das 00h às 08h):
   triados, rejeito e chute block iguais, hora a hora. O JMS fecha estes números depois; enquanto uma hora não vem, a tela conta os bipes ao vivo da conta EQUIPAMENTO CGE.
   Por dia do calendário (o turno que vira a noite usa dois). Uma leitura serve a todos que estão com a página aberta.
   AO VIVO (pedido de 26/12/2026: "deve ser em tempo real"): o resultado de cada pacote (Classificando informações de resultados: porta normal ou o motivo do rejeito) sai no JMS em cerca de 3 minutos.
   Para as horas que o oficial ainda não tem, pergunta o resultado dos pacotes que a conta do sorter bipou em cada bloco de 10 minutos. A hora do bipe é a mesma da entrada no sorter (304 de 305 iguais ao segundo),
   então cada passada conta uma vez, no bloco dela. Conferido com o oficial: 23/12 às 04h, rejeito 31 e 31; 24/12 às 07h, 87 e 88. */
const { BASE } = require('../public/analiserecebcore.js'), { txt, soma } = require('../public/tv-q7m4xk/regras.js');
const zlib = require('node:zlib'), TOTAIS = 'sdp_equipment_sorting_total', ERROS = 'sdp_scan_abnormal_sort_total', RESULTADO = 'sdp_ass_scan_small_upper_detail', LOTE = 400, NORMAL = /^(正常|normal)$/i, VOLTAS = /超最大循环/, BLOCO = 600e3, VALE_VIVO = 40e3, PRONTO = 40 * 60e3, MAX_VIVOS = 400, PARALELO = 6, VALE = 2 * 60e3, FECHA_MIN = 36 * 60, MAX_DIAS = 80;
const num = (x) => Number(x) || 0, linhas = (d) => (d && d.records) || [], p2 = (n) => String(n).padStart(2, '0'), junta = (l, c) => l.reduce((n, x) => n + num(x[c]), 0);

/** api(consulta, dados) -> data do JMS. ler(api, dia, agora) -> { dia, em, fechado, h: { '00': { tot, abn, blk } } }: só as horas em que o sorter rodou */
function criarSorter(relogio = Date.now) {
  const dias = new Map(), indo = new Map();
  const totais = async (api, dia) => { const l = linhas(await api(TOTAIS, { countryId: '1', current: 1, size: 100, dateType: '2', startTime: dia + ' 00:00:00', endTime: dia + ' 23:59:59', netCode: BASE })), h = {}; for (let i = 0; i < 24; i++) { const n = junta(l, 'cnt' + i); if (n) h[p2(i)] = n; } if (Object.values(h).reduce((a, b) => a + b, 0) !== junta(l, 'sortingTotal')) throw new Error('as horas do sorter no JMS não somam o total do dia'); return h; };
  const erros = async (api, de, ate) => { const l = linhas(await api(ERROS, { countryId: '1', current: 1, size: 100, timePage: 'day', countPage: 'equipment', startTime: de, endTime: ate, networkCodeNew: BASE })); return { abn: junta(l, 'abnormalVotes'), blk: junta(l, 'overLoopVotes') }; };
  async function buscar(api, dia, agora) {
    const velho = dias.get(dia), t = await totais(api, dia), hs = Object.keys(t), r = { dia, em: relogio(), fechado: agora >= soma(dia + ' 23:59:59', FECHA_MIN), h: {} }; if (!hs.length) return r;
    const todo = await erros(api, dia + ' 00', dia + ' 23'), v = velho ? Object.values(velho.h) : []; for (const h of hs) if (velho && velho.h[h] && velho.h[h].tot === t[h]) r.h[h] = velho.h[h];
    const bate = () => { const l = Object.values(r.h); return l.length === hs.length && l.reduce((n, x) => n + x.abn, 0) === todo.abn && l.reduce((n, x) => n + x.blk, 0) === todo.blk; };
    if (v.length && bate()) return r; let i = 0; await Promise.all(Array.from({ length: PARALELO }, async () => { while (i < hs.length) { const h = hs[i++]; r.h[h] = Object.assign({ tot: t[h] }, await erros(api, dia + ' ' + h, dia + ' ' + h)); } }));
    if (!bate()) r.fechado = false; return r;   // o JMS mudou no meio da leitura: a próxima acerta
  }
  const vivos = new Map(), msBR = (s) => Date.parse(s.replace(' ', 'T') + 'Z'), texto = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');   // início do bloco -> { em, total, final, tot, abn, blk }
  async function resultados(api, l) { const d = (await api(RESULTADO, { current: 1, size: 1000, countryId: '1', waybillNo: l })) || {}, r = d.records || []; if (r.length >= num(d.total) || l.length < 2) return r; const m = l.length >> 1; return (await resultados(api, l.slice(0, m))).concat(await resultados(api, l.slice(m))); }
  /** um bloco de 10 minutos: { tot: passadas pelo sorter, abn: rejeito, blk: ciclo máximo excedido }. O pacote que ainda está na esteira conta no total */
  async function bloco(api, bipes, t, agora) {
    const g = vivos.get(t); if (g && (g.final || relogio() - g.em < VALE_VIVO)) return g;
    const b = await bipes.ler(api, 'd', texto(t)), j = JSON.parse(zlib.gunzipSync(b.gz).toString()), velho = agora - t - BLOCO > PRONTO; if (g && g.total === b.total && g.falta === 0 && !(g.espera && agora - t < 2 * BLOCO)) { g.em = relogio(); g.final = velho; if (velho) delete g.sabe; return g; }
    const quer = [], de = texto(t), ate = texto(t + BLOCO), sabe = (g && g.sabe) || new Map(), quando = new Map(), r = { em: relogio(), total: b.total, final: velho, tot: 0, abn: 0, blk: 0, falta: 0, espera: 0, sabe };
    j.b.forEach((x, i) => { if (!/EQUIPAMENTO/.test(j.t[j.e[i]]) || /^BR/i.test(x)) return; const l = quando.get(x); if (l) l.add(j.s[i]); else quando.set(x, new Set([j.s[i]])); });
    /* sabe: pacote -> [bipes que tinha, passadas, rejeito, ciclo máximo, sem resultado]. Só se pergunta por quem ainda não tem o resultado de todas as passadas: antes ia o bloco inteiro a cada 40 s, uns 7 KB por 400 pacotes (30/12/2026) */
    for (const [n, h] of quando) { const x = sabe.get(n); if (!x || x[0] !== h.size || x[4] || (x[1] < h.size && agora - t < 2 * BLOCO)) quer.push(n); } const partes = []; for (let i = 0; i < quer.length; i += LOTE) partes.push(quer.slice(i, i + LOTE));
    const vistos = new Set(), novo = new Map(); for (const n of quer) novo.set(n, [quando.get(n).size, 0, 0, 0, 0]);
    for (const l of await Promise.all(partes.map((p) => resultados(api, p)))) for (const x of l) { const h = txt(x.scanTime), n = txt(x.waybillNo), k = n + h, y = novo.get(n); if (!y || h < de || h >= ate || vistos.has(k)) continue; vistos.add(k); const porta = txt(x.gridCode); y[1]++; if (!porta) y[4]++; else if (!NORMAL.test(porta)) { y[2]++; if (VOLTAS.test(porta)) y[3]++; } }
    for (const [n, y] of novo) { if (!y[1]) y[1] = y[4] = 1; sabe.set(n, y); } for (const [n, y] of sabe) if (!quando.has(n)) sabe.delete(n); else { r.tot += y[1]; r.abn += y[2]; r.blk += y[3]; r.falta += y[4]; if (y[1] < y[0]) r.espera++; }
    if (velho) delete r.sabe; vivos.delete(t); vivos.set(t, r); if (vivos.size > MAX_VIVOS) vivos.delete(vivos.keys().next().value); return r;
  }
  let andando = null;
  return {
    sair: () => [{ dias, vivos }], entrar(x) { for (const [k, v] of x.dias) dias.set(k, v); for (const [k, v] of x.vivos) vivos.set(k, v); },   // passagem.js
    /** horas de um dia que o oficial ainda não tem, ao vivo: { '07': { tot, abn, blk } }. Não segura a resposta: devolve o que já está contado e segue contando por trás; falta = blocos por ler */
    vivo(api, bipes, dia, agora, oficiais) {
      const t0 = msBR(dia + ' 00:00:00'), a = msBR(agora), h = {}, ler = []; let falta = 0;
      for (let i = 0; i < 24 && t0 + i * 3600e3 < a; i++) { if (oficiais[p2(i)]) continue; const x = { tot: 0, abn: 0, blk: 0 }; let sem = 0; for (let t = t0 + i * 3600e3; t < t0 + (i + 1) * 3600e3 && t < a; t += BLOCO) { const g = vivos.get(t); if (!g || !(g.final || relogio() - g.em < VALE_VIVO)) ler.push(t); if (!g) { if (a - t > 2 * 60e3) sem++; continue; } x.tot += g.tot; x.abn += g.abn; x.blk += g.blk; } if (sem) falta += sem; else if (x.tot) h[p2(i)] = x; }
      if (ler.length && !andando) andando = (async () => { let i = 0; await Promise.all(Array.from({ length: 3 }, async () => { while (i < ler.length) await bloco(api, bipes, ler[ler.length - ++i], a); })); })().catch(() => {}).finally(() => { andando = null; });
      return { h, falta };
    },
    async ler(api, dia, agora) {
      const g = dias.get(dia); if (g && relogio() - g.em < (g.fechado ? 12 * 3600e3 : VALE)) return g; if (indo.has(dia)) return indo.get(dia);
      const p = buscar(api, dia, agora).then((r) => { dias.delete(dia); dias.set(dia, r); if (dias.size > MAX_DIAS) dias.delete(dias.keys().next().value); return r; }).finally(() => indo.delete(dia)); indo.set(dia, p); return p;
    }
  };
}
module.exports = { criarSorter, TOTAIS, ERROS, RESULTADO };
