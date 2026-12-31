'use strict';
/* A CONTA DO DIA, uma só para todos os módulos do recebimento (pedido de 31/12/2026: "se um fala que a previsão é 100 o outro não pode falar que é 90"). Quem faz a conta é o servidor, com a regra e a leitura da TV de Recebimento
   (servidor/tv.js: contaAgora), e ela vem no cabeçalho x-conta das respostas que a página já pede (rede.js): nenhuma tela soma por conta própria. A página põe <conta-dia></conta-dia> e carrega este arquivo.
   previsto = já entraram + em descarga + ainda por vir + expedidos e não chegaram + conferindo no JMS */
(function (root) {
  const nf = (n) => Number(n || 0).toLocaleString('pt-BR'), pl = (n, um, muitos) => `${nf(n)} ${n === 1 ? um : muitos}`;
  /** c = { k: selo, d: dia, h: hora, p: previsto, v: veículos, e: já entraram, x: em descarga, f: por vir, n: não chegaram, c: conferindo, vf, vd, vp, vv, vo: veículos descarregados, descarregando, no pátio, a caminho e na origem } */
  function html(c) {
    const partes = [['e', c.e, 'já entraram'], ['x', c.x, 'em descarga'], ['f', c.f, 'ainda por vir'], ['n', c.n, c.n === 1 ? 'expedido e não chegou' : 'expedidos e não chegaram'], ['c', c.c, 'conferindo no JMS']].filter(([k, q]) => q || k === 'e' || k === 'f');
    const vs = [[c.vf, 'descarregado', 'descarregados'], [c.vd, 'descarregando', 'descarregando'], [c.vp, 'no pátio', 'no pátio'], [c.vv, 'a caminho', 'a caminho'], [c.vo, 'na origem', 'na origem']].filter(([q]) => q).map((x) => pl(...x)).join(', ');
    return `<p><b>Previsão do dia ${c.d.slice(8, 10)}/${c.d.slice(5, 7)}</b><strong>${nf(c.p)}</strong><span>${c.p === 1 ? 'pacote' : 'pacotes'} em ${pl(c.v, 'veículo', 'veículos')}${vs ? ': ' + vs : ''}</span></p><ul>${partes.map(([k, q, t]) => `<li class="${k}"><b>${nf(q)}</b> ${t}</li>`).join('')}</ul><small title="A mesma conta da TV de Recebimento, da Gestão e do Início, feita uma vez só no servidor">igual em todos os módulos · ${c.h}</small>`;
  }
  if (typeof module === 'object' && module.exports) { module.exports = { html }; return; }
  const C = root.ContaDia = { k: '-', c: null, por(texto) { let c; try { c = JSON.parse(texto); } catch (_) { return; } C.k = c.k; C.c = c; C.pintar(); }, pintar() { const el = document.querySelector('conta-dia'); if (el && C.c) el.innerHTML = html(C.c); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', C.pintar);
})(typeof self !== 'undefined' ? self : this);
