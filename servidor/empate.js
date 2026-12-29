'use strict';
/* BIPES DO MESMO SEGUNDO. O JMS grava dois ou três bipes do pacote no mesmo segundo ("Chegadas ao centro" e "Digitalização de descarga", por exemplo) e devolve os empates em ordem qualquer, que muda de uma
   consulta para a outra: o "último bipe" de 23 pacotes trocava de nome a cada leitura (28/12/2026). Aqui o empate segue a ordem do serviço (chega, descarrega, ensaca, carrega, expede e, por fim, o registro de problema)
   e, no mesmo tipo, o texto do próprio bipe: a mesma pergunta dá sempre a mesma resposta. */
const PASSOS = [/chegadas ao centro/i, /descarga/i, /inserid|lote|ensac/i, /carregamento/i, /expedi/i], t = (v) => (v === null || v === undefined ? '' : String(v)), cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const peso = (tipo) => { if (/problem/i.test(tipo)) return 9; const i = PASSOS.findIndex((r) => r.test(tipo)); return i < 0 ? 5 : i; };
/** tipos e textos de dois bipes do mesmo segundo */
const empate = (ta, tb, xa = '', xb = '') => peso(t(ta)) - peso(t(tb)) || cmp(t(ta), t(tb)) || cmp(t(xa), t(xb));
const texto = (x) => [x.inputDept, x.transferCode, x.belongNo, x.upOrNextStation, x.scanEmp].map(t).join('|');
/** registros do JMS (scanDate, scanType, …) em ordem de hora, sempre a mesma */
const emOrdem = (a, b) => cmp(t(a.scanDate), t(b.scanDate)) || empate(a.scanType, b.scanType, texto(a), texto(b));
module.exports = { empate, emOrdem };
