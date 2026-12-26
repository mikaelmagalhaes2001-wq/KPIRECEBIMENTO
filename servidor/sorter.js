'use strict';
/* SORTER PELO JMS (somente leitura): Dispositivo inteligente > Sistema Polar Dia. Conferido em 25/12/2026 com a planilha que o sorter exporta (23/12, das 00h às 08h):
   triados, rejeito e chute block iguais, hora a hora. O JMS fecha estes números depois; enquanto uma hora não vem, a tela conta os bipes ao vivo da conta EQUIPAMENTO CGE.
   Por dia do calendário (o turno que vira a noite usa dois). Uma leitura serve a todos que estão com a página aberta. */
const { BASE } = require('../public/analiserecebcore.js'), { txt, soma } = require('../public/tv-q7m4xk/regras.js');
const TOTAIS = 'sdp_equipment_sorting_total', ERROS = 'sdp_scan_abnormal_sort_total', PARALELO = 6, VALE = 2 * 60e3, FECHA_MIN = 36 * 60, MAX_DIAS = 80;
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
  return {
    async ler(api, dia, agora) {
      const g = dias.get(dia); if (g && (g.fechado || relogio() - g.em < VALE)) return g; if (indo.has(dia)) return indo.get(dia);
      const p = buscar(api, dia, agora).then((r) => { dias.delete(dia); dias.set(dia, r); if (dias.size > MAX_DIAS) dias.delete(dias.keys().next().value); return r; }).finally(() => indo.delete(dia)); indo.set(dia, p); return p;
    }
  };
}
module.exports = { criarSorter, TOTAIS, ERROS };
