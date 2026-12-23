/* VIAGENS DESCONSIDERADAS EM TUDO. Carregado antes dos outros scripts: toda resposta do JMS lida pela página sai sem os registros
   destas viagens, então elas não entram nos cartões, na tabela nem no Excel.
   Para desconsiderar outra viagem, acrescente o número abaixo. A planilha do Feishu não é mexida. */
(function (root) {
  if (root.VIAGENS_IGNORADAS) return;
  const IDS = new Set([
    'JBGX26120100053',
  ]);
  root.VIAGENS_IGNORADAS = IDS;
  const CAMPOS = ['shipmentNo', 'shipmentCode', 'taskCode', 'taskNo', 'carLoadNo', 'id'];
  const ignorada = (r) => { if (!r || typeof r !== 'object') return false; for (const c of CAMPOS) { const v = r[c]; if (typeof v === 'string' && IDS.has(v.trim().toUpperCase())) return true; } return false; };
  root.viagemIgnorada = (id) => IDS.has(String(id || '').trim().toUpperCase());
  const limpaLista = (a) => (a.some(ignorada) ? a.filter((r) => !ignorada(r)) : a);
  function tira(o) {
    try {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return o;
      const d = o.data;
      if (d && typeof d === 'object' && !Array.isArray(d) && Array.isArray(d.records)) {
        const n = d.records.length, l = limpaLista(d.records);
        if (l !== d.records) { d.records = l; if (typeof d.total === 'number') d.total -= n - l.length; else if (typeof d.total === 'string' && d.total !== '') d.total = String(Number(d.total) - (n - l.length)); }
      } else if (Array.isArray(d) && d.length && d[0] && typeof d[0] === 'object') o.data = limpaLista(d);
    } catch (_) { /* resposta fora do padrão: segue como veio */ }
    return o;
  }
  const parse0 = JSON.parse;
  JSON.parse = function (t, rv) { return tira(parse0.call(this, t, rv)); };
  if (root.Response && root.Response.prototype && root.Response.prototype.json) {
    const json0 = root.Response.prototype.json;
    root.Response.prototype.json = async function () { return tira(await json0.call(this)); };
  }
})(typeof self !== 'undefined' ? self : globalThis);
