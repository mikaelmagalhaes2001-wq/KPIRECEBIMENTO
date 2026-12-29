'use strict';
/* O DIA DA OPERAÇÃO, uma regra só para o sistema inteiro (pedido de 29/12/2026): começa às 22:00 da véspera, com o T3, e termina às 21:59, com o T2. Os turnos aparecem sempre nesta ordem: T3, T1, T2.
   A página põe <dia-op></dia-op> no cabeçalho e, quando tem período escolhido, chama Dia.por({ de, ate, tipo }). Sem isso a faixa mostra o dia de agora e acompanha o relógio.
   tipo: '' dia da operação | 'agora' situação de agora | 'data' relatório que o JMS só fecha por data | 'misto' os dois na mesma tela */
(function (root) {
  const VIRA = 22, HORAS = Array.from({ length: 24 }, (_x, i) => (i + VIRA) % 24), TURNOS = [['T3', '22:00', '05:59'], ['T1', '06:00', '12:59'], ['T2', '13:00', '21:59']];
  const somaDia = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10), agoraBR = (t = Date.now()) => new Date(t - 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  /** 'AAAA-MM-DD HH:MM:SS' no horário de Brasília -> o dia da operação em que caiu ('' sem hora) */
  const diaOp = (s) => (!s ? '' : s.slice(11, 13) >= String(VIRA) ? somaDia(s.slice(0, 10), 1) : s.slice(0, 10)), inicio = (d) => somaDia(d, -1) + ' 22:00:00', fim = (d) => d + ' 21:59:59', hoje = (t) => diaOp(agoraBR(t));
  const turno = (s) => { const h = Number(String(s || '').slice(11, 13)); return String(s || '').length < 13 || !Number.isFinite(h) ? '' : h >= 6 && h < 13 ? 'T1' : h >= 13 && h < VIRA ? 'T2' : 'T3'; };
  const br = (d) => d.slice(8, 10) + '/' + d.slice(5, 7), frase = (de, ate = de) => `das 22:00 de ${br(somaDia(de, -1))} às 21:59 de ${br(ate)}`, nome = (de, ate = de) => (de === ate ? 'Dia ' + br(de) : `${br(de)} a ${br(ate)}`);
  const API = { VIRA, HORAS, TURNOS, somaDia, agoraBR, diaOp, inicio, fim, hoje, turno, br, frase, nome };
  if (typeof module === 'object' && module.exports) { module.exports = API; return; }

  let v = { de: '', ate: '', tipo: '' };
  function pintar() {
    const el = document.querySelector('dia-op'); if (!el) return; const h = agoraBR(), d = diaOp(h), de = v.de || d, ate = v.ate || de, agora = d >= de && d <= ate && v.tipo !== 'data' ? turno(h) : '';
    const t = v.tipo === 'data' ? ['Por data, de 0h às 24h', 'o JMS só fecha este relatório assim'] : v.tipo === 'misto' ? [nome(de, ate), `${frase(de, ate)} nos indicadores marcados 22h às 22h; nos outros o JMS só fecha por data`] : v.tipo === 'agora' ? ['Agora, dia ' + br(d), frase(d)] : [nome(de, ate), frase(de, ate)];
    const x = `<b>${t[0]}</b><span>${t[1]}</span><ol title="O dia da operação: T3 das 22:00 às 05:59, T1 das 06:00 às 12:59, T2 das 13:00 às 21:59">${TURNOS.map(([k, a, z]) => `<li${k === agora ? ' class="on" aria-current="time"' : ''}><b>${k}</b> ${a} às ${z}</li>`).join('')}</ol>`; if (el.__h !== x) { el.innerHTML = x; el.__h = x; }
  }
  root.Dia = Object.assign(API, { por(x) { v = Object.assign({ de: '', ate: '', tipo: '' }, x); pintar(); }, pintar });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintar); else pintar(); setInterval(pintar, 20e3);
})(typeof self !== 'undefined' ? self : this);
