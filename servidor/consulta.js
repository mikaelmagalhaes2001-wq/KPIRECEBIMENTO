'use strict';
/* CONSULTA EM MASSA: o histórico de bipes dos pedidos que alguém colou, direto da Consulta de Registros do JMS (somente leitura). Nada fica guardado no servidor.
   A página manda de pouco em pouco; aqui só dois lotes andam por vez, para uma lista grande não atrasar a leitura dos outros módulos. */
const { historico } = require('./mod/comum.js'), { converter } = require('../public/consulta-em-massa/regras.js');
const LOTE = 30, JUNTOS = 2, ESPERA = 20;
function criarConsulta(api, Falha) {
  let andando = 0; const fila = [];
  const vez = async (f) => { if (andando >= JUNTOS) { if (fila.length >= ESPERA) throw new Falha(503, 'muita consulta ao mesmo tempo, tente em um minuto'); await new Promise((ok) => fila.push(ok)); } else andando++; try { return await f(); } finally { const p = fila.shift(); if (p) p(); else andando--; } };
  return async (ids) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > LOTE || !ids.every((x) => typeof x === 'string' && /^[A-Z0-9-]{6,40}$/.test(x))) throw new Falha(400, 'pedido inválido');
    const l = [...new Set(ids)], h = await vez(() => historico(api, l, null, { juntos: 3 })); return { l: l.map((id) => [id, h.get(id).map(converter)]) };
  };
}
module.exports = { criarConsulta, LOTE };
