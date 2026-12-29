'use strict';
/* Base de destino -> grupo de embarque e doca. A regra é a do servidor (a mesma da Composição do recebimento); aqui só o jeito de procurar a base e o nome do que não tem grupo. Usado pelo Piso, pela Produtividade e pelo servidor. */
(function (root, f) { if (typeof module === 'object' && module.exports) module.exports = f(); else root.GRUPOS = f(); })(typeof self !== 'undefined' ? self : this, function () {
  const limpa = (b) => String(b || '').replace(/\s+/g, ' ').trim(), chave = (b) => limpa(b).toUpperCase().replace(/\s*-\s*/g, '-');
  /** { base: [grupo, doca] } -> Map pela chave */
  const mapa = (o) => new Map(Object.entries(o || {}).map(([b, x]) => [chave(b), x]));
  /** m = mapa(…) -> [grupo, doca] */
  const de = (m, b) => m.get(chave(b)) || [!limpa(b) ? 'Destino não informado' : /-(?!MG$)[A-Z]{2}$/.test(chave(b)) ? 'Outros estados' : 'Sem grupo de embarque', '—'];
  const doca = (d) => (d === '05,06,07,08' ? '5 a 8' : String(d || '—').replace('-', ' e ').replace('A DEFINIR', 'a definir'));
  return { limpa, chave, mapa, de, doca };
});
