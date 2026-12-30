'use strict';
/* Do lado do servidor, o que public/rede.js explica: guarda os últimos textos que saíram e responde só com a diferença para quem ainda tem um deles.
   As pessoas costumam ter o mesmo texto e pedir o mesmo novo: a diferença é feita uma vez só para todas. Fica tudo comprimido, com teto de memória. */
const zlib = require('node:zlib'), { dif, resumo } = require('../public/rede.js');
const TETO = 5 * 2 ** 20, MIN = 1500, MAX_GZ = 1.5e6, PARES = 60, aperta = (t) => zlib.gzipSync(t, { level: t.length > 1e6 ? 3 : 6 });

function criarDif() {
  const textos = new Map(), pares = new Map(), n = { inteiras: 0, difs: 0, poupou: 0 }; let usado = 0;   // textos: resumo -> gzip
  function guardar(h, gz) { const v = textos.get(h); if (v) { textos.delete(h); textos.set(h, v); return; } textos.set(h, gz); usado += gz.length; for (const [k, x] of textos) { if (usado <= TETO || k === h) break; usado -= x.length; textos.delete(k); } }
  /** g = a resposta, com lugar para guardar o resumo: { texto } ou { gz } (gz = ela comprimida, se já está). tenho = o que o aparelho diz que tem. Devolve { gz, dif? }: a resposta inteira, ou a diferença e o resumo do texto que ela monta. null = pequena ou grande demais para isto */
  function para(g, gz, tenho) {
    if (gz && gz.length > MAX_GZ) return null; let aberto = null; const texto = () => aberto || (aberto = g.texto ?? zlib.gunzipSync(gz).toString());
    if (!g.h) { const t = texto(); if (t.length < MIN) return null; g.h = resumo(t); if (!gz) { g.gz = aperta(t); g.texto = null; } } const h = g.h, pronto = gz || g.gz; let x = null;
    if (/^[0-9a-z]{4,12}$/.test(tenho || '') && textos.has(tenho)) {
      const k = tenho + '>' + h; guardar(tenho, textos.get(tenho)); if (pares.has(k)) x = pares.get(k);
      else { if (tenho === h) x = aperta('[0,' + texto().length + ']'); else { const d = JSON.stringify(dif(zlib.gunzipSync(textos.get(tenho)).toString(), texto())); x = aperta(d); if (x.length > 0.7 * pronto.length) x = null; } pares.set(k, x); if (pares.size > PARES) pares.delete(pares.keys().next().value); }
    }
    guardar(h, pronto); if (!x) { n.inteiras++; return { gz: pronto }; } n.difs++; n.poupou += pronto.length - x.length; return { gz: x, dif: h };
  }
  return { para, medida: () => ({ ...n, guarda: usado }) };
}
module.exports = { criarDif };
