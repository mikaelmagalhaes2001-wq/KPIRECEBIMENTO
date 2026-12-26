'use strict';
/* HORÁRIO IDEAL DE SAÍDA, lido só do JMS (somente leitura): Transporte > Planejamento de rotas > Tempo de Distribuição (tmsOcNewAssessment).
   Cada linha diz de onde a base recebe a carga, a que horas o caminhão TEM de sair e até que horas a carga precisa chegar para ir nele (é sempre 60 min antes).
   Só vem o que está valendo (situação 1). É daqui que sai também por qual centro passa cada base: base -> DC -> CGE. */
const { BASE } = require('../public/analiserecebcore.js'), { txt } = require('../public/tv-q7m4xk/regras.js'), { semHtml } = require('./viagens.js'), { paginas, hora } = require('./saidas.js');
const PRAZOS = 'tmsOcNewAssessment/page';
const dia = (s) => txt(s).slice(0, 10);

/** { l: [{ b, de, cge, sai, ate, dias, ini, fim, linha }], inteira }. cge = sai daqui; b = base ou centro que recebe; de = de onde sai */
async function lerPrazos(api, hoje) {
  const r = await paginas((current, size) => api(PRAZOS, { current, size, status: 1, queryDate: hoje })), vistos = new Set(), l = [];
  for (const x of r.l) {
    const b = semHtml(x.networkName), de = semHtml(x.beforeNetworkName), sai = hora(x.beforeDepartureTime), linha = semHtml(x.lineName); if (!b || !de || !sai || Number(x.status) === 2) continue;
    const y = { b, de, cge: String(x.beforeNetworkCode) === BASE, sai, ate: hora(x.latestArrivalTime), dias: txt(x.applyDay), ini: dia(x.effectiveDate), fim: dia(x.expirationDate), linha }, k = JSON.stringify(y); if (!vistos.has(k)) { vistos.add(k); l.push(y); }
  }
  if (!l.some((x) => x.cge)) throw new Error('o JMS não devolveu nenhum horário de saída do CGE'); return { l, inteira: r.inteira };
}
module.exports = { lerPrazos, PRAZOS };
