'use strict';
/* A leitura única das viagens (servidor/fonte.js): quem pergunta primeiro lê no JMS, e os outros módulos recebem a mesma resposta */
const { test } = require('node:test'), assert = require('node:assert/strict'), { criarFonte } = require('../servidor/fonte.js'), { BASE } = require('../public/analiserecebcore.js'), R = require('../public/tv-q7m4xk/regras.js');
const HORA = '2026-03-10 12:00:00', MIN = 60e3;
/** um JMS de mentira, com relógio próprio */
function mundo(linhas, detalhes = {}) {
  let t = Date.parse(HORA.replace(' ', 'T') + '-03:00'), lento = null; const pedidos = [], m = {
    pedidos, linhas, detalhes, anda: (ms) => { t += ms; }, espera: (p) => { lento = p; }, calma: 1,
    api: async (c, d) => { pedidos.push([c, d]); if (lento) await lento; if (c.endsWith('traceDetail')) return detalhes[d.shipmentNo]; if (c.endsWith('scan/page') || c.endsWith('scan/list')) return { total: 7, records: [] };
      const de = d.startDateTime || d.startDepartureTime, ate = d.endDateTime || d.endDepartureTime, sec = c.startsWith('tmsBranch'), l = m.linhas.filter((r) => /^SRTR/.test(r.shipmentNo) === sec && r.plannedDepartureTime >= de && r.plannedDepartureTime <= ate); return { total: l.length, records: l }; } };
  m.fonte = criarFonte({ agora: () => R.agoraBR(t), relogio: () => t, calma: () => m.calma }); m.ler = m.fonte.envolver(m.api); return m;
}
const v = (id, dia, mais) => ({ shipmentNo: id, shipmentState: 3, startCode: '900', endCode: BASE, plannedDepartureTime: dia + ' 08:00:00', actualDepartureTime: dia + ' 08:10:00', plannedArrivalTime: '2026-03-10 14:00:00', vazio: null, lista: [], ...mais });
const pri = (de, ate) => ['tmsShipment/page', { current: 1, size: 1000, searchType: 'manage', pointNetworkCode: BASE, startDateTime: de + ' 00:00:00', endDateTime: ate + ' 23:59:59' }], sec = (de, ate, mais) => ['tmsBranchTrackingDetail/page', { current: 1, size: 1000, startDepartureTime: de + ' 00:00:00', endDepartureTime: ate + ' 23:59:59', countryId: '1', ...mais }];
const det = (p) => ({ shipmentDetail: { tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '900' }, { sortNum: 2, networkCode: BASE, ...p }] } });

test('listas: guardadas por dia, um pedido só para todos os módulos, e cada um recebe os dias que pediu', async () => {
  const m = mundo([v('A', '2026-03-07'), v('B', '2026-03-09'), v('C', '2026-03-10'), v('SRTR1', '2026-03-09', { startCode: BASE }), v('SRTR2', '2026-03-10')]), ids = (d) => d.records.map((r) => r.shipmentNo).sort();
  let solta; m.espera(new Promise((ok) => { solta = ok; })); const juntos = Promise.all([m.ler(...pri('2026-03-01', '2026-03-12')), m.ler(...pri('2026-03-08', '2026-03-10')), m.ler(...pri('2026-03-09', '2026-03-09'))]); await new Promise((ok) => setTimeout(ok, 5)); solta(); m.espera(null);
  const [a, b, c] = await juntos; assert.deepEqual([ids(a), ids(b), ids(c)], [['A', 'B', 'C'], ['B', 'C'], ['B']]); assert.equal(m.pedidos.length, 1, 'três módulos ao mesmo tempo: uma pergunta'); assert.equal('vazio' in a.records[0], false, 'campo vazio não ocupa memória'); assert.equal(a.total, 3);
  assert.deepEqual(ids(await m.ler(...sec('2026-03-08', '2026-03-10'))), ['SRTR1', 'SRTR2']); assert.deepEqual(ids(await m.ler(...sec('2026-03-08', '2026-03-10', { startCode: BASE }))), ['SRTR1'], 'as que saem do CGE estão dentro da lista inteira'); assert.equal(m.pedidos.length, 2);
  m.linhas = m.linhas.filter((r) => r.shipmentNo !== 'C').concat(v('D', '2026-03-10')); m.anda(30e3); assert.deepEqual(ids(await m.ler(...pri('2026-03-01', '2026-03-12'))), ['A', 'B', 'D'], 'trinta segundos depois, o que mudou aparece e o que sumiu sai'); assert.equal(m.pedidos.length, 3); assert.equal(m.pedidos[2][1].startDateTime, '2026-03-06 00:00:00', 'os dias mais antigos são lidos com menos pressa');
});
test('listas: mês antigo e pedido diferente seguem direto para o JMS, sem encher a memória', async () => {
  const m = mundo([v('A', '2026-01-05')]); for (let i = 0; i < 2; i++) assert.equal((await m.ler(...pri('2026-01-01', '2026-01-10'))).records.length, 1); assert.equal(m.pedidos.length, 2); await m.ler('tmsShipment/page', { current: 1, size: 10, shipmentNo: 'A', searchType: 'manage', startDateTime: '2026-03-01 00:00:00', endDateTime: '2026-03-12 23:59:59' }); assert.equal(m.pedidos.length, 3);
});
test('viagem: quem descarrega é relido a cada volta; quem está na estrada, só quando a lista acusa; quem terminou, bem menos', async () => {
  const L = v('A', '2026-03-10'), m = mundo([L], { A: det({}) }), volta = async () => { await m.ler(...pri('2026-03-08', '2026-03-12')); const n = m.pedidos.length; await Promise.all([m.ler('tmsShipment/traceDetail', { shipmentNo: 'A' }), m.ler('tmsShipment/traceDetail', { shipmentNo: 'A' })]); return m.pedidos.length - n; };
  assert.equal(await volta(), 1, 'dois módulos, uma pergunta'); assert.equal(m.fonte.situacao('A'), 'vem'); m.anda(30e3); assert.equal(await volta(), 0, 'nada mudou na lista'); m.anda(5 * MIN); assert.equal(await volta(), 1, 'mesmo sem mudar, confere de 5 em 5 minutos');
  m.linhas = [{ ...L, shipmentState: 4, actualArrivalTime: '2026-03-10 11:50:00', actualUnlockTime: '2026-03-10 11:55:00' }]; m.detalhes.A = det({ actualArrivalTime: '2026-03-10 11:50:00', unlockTime: '2026-03-10 11:55:00' }); m.anda(30e3); assert.equal(await volta(), 1, 'chegou e foi deslacrada: a lista acusa, e o detalhe é lido na hora');
  assert.equal(m.fonte.situacao('A'), 'descarrega'); for (let i = 0; i < 3; i++) { m.anda(30e3); assert.equal(await volta(), 1, 'o término só aparece no detalhe: a cada volta'); }
  m.detalhes.A = det({ actualArrivalTime: '2026-03-10 11:50:00', unlockTime: '2026-03-10 11:55:00', optUnloadEndTime: '2026-03-10 12:06:00' }); m.anda(30e3); await volta(); assert.equal(m.fonte.situacao('A'), 'acabou'); m.anda(5 * MIN); assert.equal(await volta(), 0); m.anda(5 * MIN); assert.equal(await volta(), 1, 'a operação corrige o término depois: continua sendo conferido');
  m.anda(4 * 60 * MIN); await volta(); assert.equal(m.fonte.situacao('A'), 'fechada');
});
test('viagem: os totais de bipes seguem o mesmo ritmo, a lista inteira de pacotes nunca é guardada, e falha não fica guardada', async () => {
  const m = mundo([v('A', '2026-03-10', { actualArrivalTime: '2026-03-10 11:50:00', actualUnlockTime: '2026-03-10 11:55:00' })], { A: det({ unlockTime: '2026-03-10 11:55:00' }) }), P = 'trackingDeatil/unloading/scan/page'; await m.ler(...pri('2026-03-08', '2026-03-12')); await m.ler('tmsShipment/traceDetail', { shipmentNo: 'A' }); let n = m.pedidos.length;
  const um = () => m.ler(P, { current: 1, size: 1, shipmentNo: 'A', scanNetworkCode: BASE }); await um(); await um(); assert.equal(m.pedidos.length, n + 1); m.anda(30e3); await um(); assert.equal(m.pedidos.length, n + 2, 'o recebido de quem descarrega é de agora'); n = m.pedidos.length; for (let i = 0; i < 2; i++) await m.ler(P, { current: 1, size: 500, shipmentNo: 'A', scanNetworkCode: BASE }); assert.equal(m.pedidos.length, n + 2);
  m.anda(30e3); m.espera(Promise.reject(Object.assign(new Error('recusou'), { status: 401 }))); await assert.rejects(um(), { status: 401 }); m.espera(null); assert.equal((await um()).total, 7);
});
test('com a hospedagem perto do limite (calma), tudo é lido mais devagar; token novo lê tudo de novo', async () => {
  const m = mundo([v('A', '2026-03-10')]); m.calma = 4; await m.ler(...pri('2026-03-08', '2026-03-12')); m.anda(60e3); await m.ler(...pri('2026-03-08', '2026-03-12')); assert.equal(m.pedidos.length, 1); m.anda(40e3); await m.ler(...pri('2026-03-08', '2026-03-12')); assert.equal(m.pedidos.length, 2); m.fonte.esquecer(); await m.ler(...pri('2026-03-08', '2026-03-12')); assert.equal(m.pedidos.length, 3);
});
