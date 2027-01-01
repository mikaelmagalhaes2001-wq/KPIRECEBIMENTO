'use strict';
/* APERTO DE MEMÓRIA: a hospedagem derruba o processo que passa de 512 MB, e o Node desiste com 300 MB de dados abertos (server.js). Cair custa caro: some tudo o que já foi lido e o token, que só fica na memória.
   Em 31/12/2026, às 21h24, o ritmo lento do fim do mês acabou, todas as leituras voltaram na mesma hora com a memória do dia inteiro já em 422 MB, e o processo caiu. Apertado, as pesadas andam uma de cada vez (vigia.js); a TV não espera.
   Os dados abertos são medidos logo depois de cada limpeza completa do Node: entre uma e outra, o número inclui o que já não serve. */
const { PerformanceObserver, constants } = require('node:perf_hooks');
const MB = 1048576, VIVA = 200 * MB, TOTAL = 430 * MB, CADA = 1000;

/** op = { ligada?: fora da hospedagem não há limite, relogio?, memoria?(): { heapUsed, rss } } */
function criarAperto({ ligada = true, relogio = Date.now, memoria = process.memoryUsage } = {}) {
  let viva = 0, em = -Infinity, ultima = false; const limpou = () => { viva = memoria().heapUsed; };
  if (ligada) { const o = new PerformanceObserver((l) => { if (l.getEntries().some((e) => e.detail && e.detail.kind === constants.NODE_PERFORMANCE_GC_MAJOR)) limpou(); }); o.observe({ entryTypes: ['gc'] }); }
  return {
    limpou, viva: () => Math.round(viva / MB),
    apertado() { if (!ligada) return false; const t = relogio(); if (t - em >= CADA) { em = t; ultima = viva > VIVA || memoria().rss > TOTAL; } return ultima; }
  };
}
module.exports = { criarAperto };
