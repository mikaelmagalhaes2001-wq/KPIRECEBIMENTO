'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const A = require('../public/analiserecebcore.js');

const paradas = (o, c) => [{ sortNum: 1, networkCode: '1', networkName: 'SP BRE', lockTime: '2026-12-20 08:00:00', actualDepartureTime: '2026-12-20 08:10:59', ...o },
  { sortNum: 2, networkCode: A.BASE, networkName: 'MG CGE', plannedArrivalTime: '2026-12-20 18:00:00', actualArrivalTime: '2026-12-20 18:00:00', unlockTime: '2026-12-20 19:00:00', optUnloadEndTime: '2026-12-20 22:00:00', ...c }];
const viagem = (o, c) => A.montar({ shipmentNo: 'V1', shipmentState: 4 }, paradas(o, c));

test('limites: 10 min na saída, horário planejado na chegada e 3 h na descarga', () => {
  const v = viagem(); assert.deepEqual([v.s, v.c, v.p, v.d], [{ min: 10, sit: 'ok' }, { min: 0, sit: 'ok' }, { min: 60, sit: 'med' }, { min: 180, sit: 'ok' }]);
  const f = viagem({ actualDepartureTime: '2026-12-20 08:11:00' }, { actualArrivalTime: '2026-12-20 18:01:00', optUnloadEndTime: '2026-12-20 22:01:00' }); assert.deepEqual([f.s.sit, f.c.sit, f.d.sit], ['fora', 'fora', 'fora']);
});
test('viagem que sai do CGE ou não para nele fica fora', () => {
  assert.equal(A.montar({}, [{ sortNum: 1, networkCode: A.BASE }, { sortNum: 2, networkCode: '9' }]), null); assert.equal(A.montar({}, [{ sortNum: 1, networkCode: '1' }]), null);
});
test('planilha só completa o que o JMS não tem, e não vale quando os horários se cruzam', () => {
  const m = (n, o, t) => A.horarios([{ C: 'v1', N: n, O: o, T: t }]);
  assert.equal(A.comPlanilha(viagem(), m('20/12/2026 10:00', '20/12/2026 11:00', '20/12/2026 12:00')).fim, '2026-12-20 22:00:00');
  const v = A.comPlanilha(viagem({}, { optUnloadEndTime: null }), m('', '', '20/12/2026 21:00')); assert.equal(v.fim, '2026-12-20 21:00:00'); assert.equal(v.fimPlanilha, true); assert.equal(v.d.min, 120);
  assert.equal(A.comPlanilha(viagem({}, { optUnloadEndTime: null }), m('', '', '20/12/2026 18:30')).d.sit, 'sem');
});
test('término da planilha a menos de 5 min do deslacre não conta como descarga; o término da operação no JMS vale sempre', () => {
  const v = A.valer(viagem({}, { optUnloadEndTime: null }), A.horarios([{ C: 'v1', T: '20/12/2026 19:02' }])); assert.deepEqual([v.fim, v.fimPlanilha, v.d], ['2026-12-20 19:02:00', true, { min: 2, sit: 'inv', curta: true }], 'o horário aparece e o veículo está encerrado, mas não mede');
  assert.equal(A.valer(viagem({}, { optUnloadEndTime: null }), A.horarios([{ C: 'v1', T: '20/12/2026 19:05' }])).d.sit, 'ok'); assert.deepEqual(viagem({}, { optUnloadEndTime: '2026-12-20 19:03:00' }).d, { min: 3, sit: 'ok' });
  const r = A.resumo([viagem({}, { optUnloadEndTime: '2026-12-20 23:30:00' }), v], 'd'); assert.deepEqual([r.pct, r.media, r.medidos], [0, 270, 1]);
});
test('check-in da planilha copiado do deslacre serve de chegada, mas não mede atraso nem espera', () => {
  const v = (n, o) => A.valer(viagem({}, { actualArrivalTime: null }), A.horarios([{ C: 'v1', N: n, O: o }]));
  for (const x of [v('20/12/2026 19:00', '20/12/2026 19:00'), v('20/12/2026 18:59', '20/12/2026 18:59')]) assert.deepEqual([x.chegPlanilha, x.c.sit, x.p.sit], [true, 'sem', 'sem']);
  const y = v('20/12/2026 18:30', '20/12/2026 19:00'); assert.deepEqual([y.c, y.p], [{ min: 30, sit: 'fora' }, { min: 30, sit: 'med' }]);
});
test('servidor do KPI: horário corrigido no JMS depois da viagem pronta aparece em minutos, mesmo sem a lista acusar', async () => {
  const { criarKpi } = require('../servidor/prontos.js'); let t = Date.parse('2026-12-20T23:00:00-03:00'), fim = '2026-12-20 22:00:00', pedidos = 0; const linha = { shipmentNo: 'V1', shipmentState: 4, startCode: '1', plannedDepartureTime: '2026-12-20 08:00:00', actualArrivalTime: '2026-12-20 18:00:00' };
  const api = async (c) => { if (/traceDetail/.test(c)) { pedidos++; return { shipmentDetail: { tmsShipmentStopVOList: paradas({}, { optUnloadEndTime: fim }) } }; } return { records: [linha], total: 1 }; }, K = criarKpi({ api, techis: null, relogio: () => t }), le = () => new Map(JSON.parse(K.ver()).m).get('v:V1').fim;
  await K.volta(); assert.equal(le(), '2026-12-20 22:00:00'); fim = '2026-12-20 22:50:00'; t += 60e3; await K.volta(); assert.equal(pedidos, 1); t += 150e3; await K.volta(); assert.deepEqual([pedidos, le()], [2, '2026-12-20 22:50:00']);
});
test('percentual ignora quem está sem registro', () => {
  const r = A.resumo([viagem(), viagem({}, { optUnloadEndTime: '2026-12-20 23:30:00' }), viagem({}, { optUnloadEndTime: null })], 'd'); assert.equal(r.pct, 0.5); assert.equal(r.sem, 1);
});

// ---------- gestão: check-in, meses, carta de controle ----------
const chegou = (det, r) => A.montar({ shipmentNo: 'V1', shipmentState: 4, driverName: 'JOÃO PEREIRA DA SILVA', ...r }, paradas(), det);
const evento = (x) => ({ eventList: [{ eventType: 6, networkCode: A.BASE, eventDate: '2026-12-20 18:00:00', operatorCode: '-1', ...x }] });
const patioDiz = (chegada, deslacre = '2026-12-20 19:00:00') => ({ chegada, deslacre });

test('check-in: nome do motorista com acento ou sobrenome a menos é normal; outra pessoa é anomalia', () => {
  const quem = (x) => A.conferir(chegou(evento(x)), patioDiz('2026-12-20 18:03:00'), 10);
  assert.deepEqual([quem({ createByName: 'Joao Silva' }).quem, quem({ createByName: 'Joao Silva' }).anomalia], ['igual', false]);
  assert.deepEqual([quem({ createByName: 'Carlos Lima' }).quem, quem({ createByName: 'Carlos Lima' }).anomalia], ['outro', true]);
  assert.ok(A.mesmoNome('JO*** SILVA', 'João Pereira')); assert.ok(!A.mesmoNome('Maria Souza', 'João Souza'));
});
test('check-in: ninguém é acusado quando o JMS não diz quem fez', () => {
  for (const x of [{}, { createByName: null }, { createByName: 'SYSTEM' }, { createByName: 'Carlos' }, { operatorCode: '12345678' }, { createByName: 'APP Motorista' }]) { const r = A.conferir(chegou(evento(x)), patioDiz('2026-12-20 18:03:00'), 10); assert.deepEqual([r.quem, r.anomalia], ['sem', false], JSON.stringify(x)); }
  assert.equal(A.conferir(chegou(evento({ createByName: 'Carlos Lima' }), { driverName: null }), null, 10).anomalia, false, 'sem o nome do motorista também não dá para comparar');
});
test('check-in: telefone igual não prova quem fez, e não fica guardado; o código diz se foi pelo app', () => {
  const v = chegou({ ...evento({ createByName: 'Carlos Lima', operatorCode: '000001', phone: '31999990000' }), shipmentDetail: { driverContact: '31999990000' } }); assert.equal(A.conferir(v, null, 10).quem, 'outro'); assert.doesNotMatch(JSON.stringify(v), /31999990000/);
  assert.deepEqual([v.chk.app, chegou(evento({})).chk.app, chegou(evento({ operatorCode: null })).chk.app], [false, true, null]);
});
test('check-in: hora é comparada com a chegada anotada no pátio, e cópia do deslacre não serve', () => {
  const v = chegou(evento({ createByName: 'João Silva' })), c = (h, tol = 10) => A.conferir(v, patioDiz(h), tol);
  assert.deepEqual([c('2026-12-20 17:20:00').hora, c('2026-12-20 17:20:00').dif, c('2026-12-20 17:20:00').anomalia], ['dif', 40, true]);
  assert.equal(c('2026-12-20 17:20:00', 60).hora, 'igual'); assert.equal(c('2026-12-20 18:10:00').hora, 'igual'); assert.equal(c('2026-12-20 19:00:00').hora, 'sem'); assert.equal(A.conferir(v, null, 10).hora, 'sem');
  assert.deepEqual([A.conferir(chegou({ eventList: [] }), null, 10).feito, A.conferir(chegou({ eventList: [] }), null, 10).anomalia], [false, true]);
});
test('meses e semanas', () => {
  assert.deepEqual([A.somaMes('2026-01', -1), A.fimMes('2026-02'), A.fimMes('2026-12')], ['2025-12', '2026-02-28', '2026-12-31']);
  assert.deepEqual(A.porSemana([], '2026-12-01', '2026-12-16').map((s) => [s.de, s.ate]), [['2026-12-01', '2026-12-06'], ['2026-12-07', '2026-12-13'], ['2026-12-14', '2026-12-16']]);
});
test('carta de controle: limites da carta p e da carta de individuais', () => {
  const dia = (i, ok, base) => ({ dia: A.somaDia('2026-12-01', i), s: { pct: base ? ok / base : null, ok, base } }), dias = [...Array.from({ length: 10 }, (_, i) => dia(i, i % 2 ? 40 : 60, 100)), dia(10, 0, 0), dia(11, 10, 100)];
  const c = A.carta(dias, 's'), m = 510 / 1100; assert.ok(Math.abs(c.media - m) < 1e-9); assert.equal(c.pontos.length, 11, 'dia sem viagem não entra');
  assert.ok(Math.abs(c.pontos[0].lsc - (m + 3 * Math.sqrt(m * (1 - m) / 100))) < 1e-9); assert.equal(c.pontos.at(-1).sinal, 'baixo'); assert.equal(c.pontos[1].sinal, '');
  const p = A.carta([60, 70, 60, 70].map((media, i) => ({ dia: A.somaDia('2026-12-01', i), p: { media, medidos: 5 } })), 'p'); assert.deepEqual([p.media, p.pontos[0].lsc, p.pontos[0].lic], [65, 65 + 26.6, 65 - 26.6]);
});
test('carta de controle: 8 dias seguidos do mesmo lado viram uma sequência só', () => {
  const v = [...Array(9).fill(70), ...Array(5).fill(50), 90, ...Array(3).fill(50)], c = A.carta(v.map((ok, i) => ({ dia: A.somaDia('2026-12-01', i), d: { pct: ok / 100, ok, base: 100 } })), 'd');
  assert.deepEqual(c.seqs, [{ lado: 1, de: '2026-12-01', ate: '2026-12-09', dias: 9, n: 900 }]); assert.equal(A.carta([], 'd').media, null);
});

test('desconsiderados: separa o que foi colado, soma a planilha e volta atrás', () => {
  const loja = new Map(), w = { localStorage: { getItem: (k) => loja.get(k) ?? null, setItem: (k, v) => loja.set(k, v) }, addEventListener() {} };
  new Function('window', require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/expurgo.js'), 'utf8'))(w); const X = w.Expurgo;
  assert.deepEqual(X.separar('dkgx00000000001, oi;\n88812345678901 BR000000001 dkgx00000000001'), { itens: ['DKGX00000000001', '88812345678901', 'BR000000001'], ruins: ['OI'] });
  X.adicionar(['DKGX00000000001'], ' quebrou '); X.daPlanilha([{ item: 'JBGX00000000002 / srtr00000000003', motivo: 'm', quem: 'q' }]);
  assert.ok(X.tem('dkgx00000000001') && X.tem('JBGX00000000002') && X.tem('SRTR00000000003')); assert.deepEqual([X.todos().get('DKGX00000000001').motivo, X.todos().get('JBGX00000000002').fonte, X.tipo('BR000000001'), X.tipo('SRTR1')], ['quebrou', 'planilha', 'pacote', 'viagem']);
  X.tirar('DKGX00000000001'); X.daPlanilha([]); assert.equal(X.todos().size, 0);
});

test('chegada apurada: vale a da Techis; hora impossível não vale e volta para a do pátio', () => {
  const v = { chk: { quando: '2026-01-10 10:00:00', nome: 'João Silva', app: true }, motoristas: ['JOAO SILVA'], chegada: '2026-01-10 10:00:00', deslacre: '2026-01-10 11:00:00', saida: '2026-01-09 20:00:00' }, patio = { chegada: '2026-01-10 10:05:00', deslacre: '2026-01-10 11:00:00' }, c = (...h) => A.conferir(v, patio, 10, { chegadas: h }), so = (r) => [r.apurado.slice(11, 16), r.fonte, r.hora, r.techisRuim];
  assert.deepEqual(so(c('2026-01-10 09:20:00')), ['09:20', 'Techis', 'dif', false]); assert.deepEqual(so(c('2026-01-10 11:30:00')), ['10:05', 'planilha', 'igual', true]);
  assert.deepEqual(so(c('2026-01-09 10:00:00', '2026-01-10 09:55:00')), ['09:55', 'Techis', 'igual', false]); assert.deepEqual(so(A.conferir(v, patio, 10)), ['10:05', 'planilha', 'igual', false]);
  assert.equal(A.conferir({ ...v, chk: null }, patio, 10, { chegadas: ['2026-01-10 09:20:00'] }).apurado, '2026-01-10 09:20:00');
});
test('Techis: os três nomes do mesmo pátio valem, os outros locais e viagem cancelada não', () => {
  const { resumir } = require('../servidor/techis.js'), um = (destino, mais) => ({ status: { descricao: 'Finalizado' }, rota: { destino }, dataChegadaNoDestino: '10/01/2026 09:20', dataFim: '10/01/2026 15:00', ...mais }), h = (...l) => resumir(l).chegadas;
  for (const d of ['MG CGE', 'PA MELI-CGE-MG', 'VIA VEREADOR JOAQUIM COSTA']) assert.deepEqual(h(um(d)), ['2026-01-10 09:20:00']);
  assert.deepEqual(h(um('MG CHV'), um('CHECKPOINT ACÁCIAS (SENTIDO CGE)'), um('MG CGE', { status: { descricao: 'Cancelado' } }), um('MG CGE', { dataChegadaNoDestino: '' })), []);
  assert.deepEqual(h(um('MG CGE', { dataChegadaNoDestino: '', checkpointsExecutados: [{ tipo: 'Origem', local: 'MG CGE', chegadaExecutada: '10/01/2026 01:00' }, { tipo: 'Destino', local: 'MG CGE', chegadaExecutada: '10/01/2026 08:00' }] })), ['2026-01-10 08:00:00']);
});

test('fontes: horário que JMS e planilha têm e não batem é mostrado, e continua valendo o do JMS', () => {
  const v = { id: 'AB1', chegada: '2026-12-23 09:00:00', deslacre: '2026-12-23 10:00:00', fim: '2026-12-23 11:00:00' }, m = (x) => new Map([['AB1', Object.assign({ chegada: '', deslacre: '', fim: '' }, x)]]);
  assert.equal(A.diferente(v, m({ chegada: '2026-12-23 09:10:00', deslacre: '2026-12-23 10:00:00' })), null); assert.deepEqual(A.diferente(v, m({ deslacre: '2026-12-23 10:40:00' })), { deslacre: '2026-12-23 10:40:00' });
  assert.equal(A.diferente(Object.assign({}, v, { fimPlanilha: true }), m({ fim: '2026-12-23 14:00:00' })), null, 'o que veio da planilha não difere dela'); assert.equal(A.diferente(v, null), null);
});

test('expedido e não chegou de outros dias: o servidor lê uma vez, para todos, e manda só os totais, com a mesma conta das listas inteiras', async () => {
  const { criarExp } = require('../servidor/prontos.js'), E = require('../public/expedido-n5qnad/core.js'); let agora = Date.parse('2026-12-29T11:30:00-03:00'), lidas = 0, procuradas = 0, fora = []; const R = (n) => '88800000000' + n;
  const via = (id, sai, des) => ({ shipmentNo: id, shipmentState: 4, startCode: '1', startName: 'SP GRU', endCode: '53102', endName: 'MG CGE', plannedDepartureTime: sai, actualUnlockTime: des }), VS = [via('HOJE1', '2026-12-28 10:00:00', '2026-12-29 02:00:00'), via('DIA25', '2026-12-24 10:00:00', '2026-12-25 03:00:00'), via('DIA24', '2026-12-23 10:00:00', '2026-12-23 23:00:00'), via('DIA20', '2026-12-19 10:00:00', '2026-12-20 03:00:00')], pend = { HOJE1: [R(1)], DIA25: [R(2), R(3), R(4)], DIA24: [R(5)], DIA20: [R(6)] };
  const api = async (c, q) => { if (c === 'tmsShipment/page') { const l = VS.filter((v) => v.plannedDepartureTime >= q.startDateTime && v.plannedDepartureTime <= q.endDateTime); return { total: l.length, records: l }; } if (c === 'tmsBranchTrackingDetail/page') return { total: 0, records: [] }; if (c.endsWith('scan/list')) { lidas++; return [{ loadingTypeName: 1, scanNetworkCode: '1', scanNetworkName: 'SP GRU', scanWaybillNum: 100 }]; } if (c.endsWith('scan/page')) return { total: pend[q.shipmentNo].length, records: pend[q.shipmentNo].map((b) => ({ billCode: b, scanTime: '2026-12-19 09:00:00', nextStation: 'MG CGE' })) }; return { shipmentDetail: { tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '1' }, { sortNum: 2, networkCode: '53102', optUnloadEndTime: VS.find((v) => v.shipmentNo === q.shipmentNo).actualUnlockTime.replace(/..:..$/, '55:00') }] } }; };
  const x = criarExp({ api, relogio: () => agora, planilha: async () => new Map(), fora: () => fora, chegou: async (base, l) => { procuradas += l.length; return Object.fromEntries(l.map(([b]) => [b, b === R(3) ? ['c', '2026-12-25 05:00:00'] : ['', '', '', '']])); } });
  assert.equal(JSON.parse(x.leve([], '2026-12-24', '2026-12-25')).pronta, false, 'antes da leitura de hoje, nada'); await x.volta(); const pega = (...p) => JSON.parse(x.leve(...p)), espera = async (...p) => { for (let i = 0; i < 100; i++) { const j = pega(...p); if (j.pronta) return j; await new Promise((ok) => setTimeout(ok, 5)); } assert.fail('não leu'); };
  const j0 = pega([], '2026-12-24', '2026-12-25'); assert.equal(j0.pronta, false); assert.deepEqual(j0.leve, []); const j = await espera([], '2026-12-24', '2026-12-25'), ids = j.leve.map((t) => t.id).sort(); assert.deepEqual(ids, ['DIA24', 'DIA25', 'HOJE1'], 'os do período e os de hoje, por causa dos alertas'); assert.ok(!JSON.stringify(j).includes(R(2)), 'nenhuma remessa listada');
  // a mesma conta das listas inteiras
  const br = E.agoraBR(agora), conta = (l) => E.somar(l.map((t) => E.recorte(t, '2026-12-24', '2026-12-25', '2026-12-29')).filter(Boolean), 'chega', br), inteiras = ids.map((id) => { const m = new Map(JSON.parse(x.um(id)).m); return E.comConferencia(m.get('v:' + id), m.get('c:' + id)); }), c = conta(j.leve.map(E.daLeve)); assert.deepEqual(c, conta(inteiras)); assert.equal(c.falta, 3); assert.deepEqual(JSON.parse(x.acha(R(5), '2026-12-24', '2026-12-25')).ids, ['DIA24']);
  // outro aparelho no mesmo período: nada é lido de novo; dia único já lido também não relê o veículo
  const n = lidas, q = procuradas; pega([], '2026-12-24', '2026-12-25'); await espera([], '2026-12-25', '2026-12-25'); assert.deepEqual([lidas, procuradas], [n, q]); assert.equal(x.leve([], '2026-12-01', '2026-12-29'), null, 'longo demais'); assert.equal(x.leve([], '2026-12-25', 'x'), null);
  const falta = (l) => l.leve.find((t) => t.id === 'DIA25').pernas[0].grupos[0].itens; assert.deepEqual([falta(pega([], '2026-12-24', '2026-12-25')), falta(pega([R(2)], '2026-12-24', '2026-12-25'))], [2, 1], 'desconsiderado só naquele aparelho'); fora = [R(2), R(4)]; assert.equal(falta(pega([], '2026-12-24', '2026-12-25')), 0, 'desconsiderado na planilha');
  // a troca de servidor leva os períodos lidos: o novo responde na hora, sem perguntar de novo
  const y = criarExp({ api, relogio: () => agora, planilha: async () => new Map(), fora: () => fora, chegou: async () => assert.fail('já foi procurada') }), n2 = lidas; for (const p of x.sair()) y.entrar(p); const z = JSON.parse(y.leve([], '2026-12-24', '2026-12-25')); assert.equal(z.pronta, true); assert.deepEqual([z.leve, lidas], [pega([], '2026-12-24', '2026-12-25').leve, n2]);
  // os 7 dias da página são lidos sozinhos, atrás de tudo; com a hospedagem pedindo economia, não
  for (const [ritmo, tem] of [[3, 0], [1, 1]]) { let atras = []; const t0 = agora, a = criarExp({ api, calma: () => ritmo, relogio: () => agora, planilha: async () => new Map(), chegou: async (b, l, porTras, antigo) => { if (antigo) atras.push(porTras); return Object.fromEntries(l.map(([k]) => [k, ['', '', '', '']])); } }); await a.volta(); assert.equal(a.periodos()[0], 0, 'na partida, primeiro o de hoje'); agora += 30 * 60e3; await a.volta(); await new Promise((ok) => setTimeout(ok, 60)); assert.equal(a.periodos()[0], tem); if (tem) { assert.ok(atras.length && atras.every(Boolean)); assert.equal(JSON.parse(a.leve([], '2026-12-23', '2026-12-29')).pronta, true, 'quem abre já encontra pronto'); } agora = t0; }
  // mais de um dia sem ninguém olhar: sai da memória
  agora += 27 * 3600e3; await espera([], '2026-12-29', '2026-12-29'); assert.deepEqual(x.periodos().slice(0, 2), [1, 0]);
});

test('expedido e não chegou: o deslacrado antes das 22h, que a TV conta hoje porque terminou depois, também é conferido, e a TV recebe o número dele', async () => {
  const { criarExp } = require('../servidor/prontos.js'), DIA = ['2026-12-29', 'T3'], agora = Date.parse('2026-12-29T11:30:00-03:00'), R = (n) => '88800000000' + n, via = (id, des) => ({ shipmentNo: id, shipmentState: 4, startCode: '1', startName: 'SP GRU', endCode: '53102', endName: 'MG CGE', plannedDepartureTime: '2026-12-28 10:00:00', actualUnlockTime: des });
  const VS = [via('NOITE', '2026-12-28 21:00:00'), via('HOJE', '2026-12-29 09:00:00'), via('DOCA', '2026-12-28 21:50:00')], pend = { NOITE: [R(1), R(2), R(3)], HOJE: [R(4)], DOCA: [R(5)] }, fim = { NOITE: '2026-12-29 03:00:00', HOJE: '', DOCA: '' }, pedidas = [];
  const api = async (c, q) => c === 'tmsShipment/page' ? { total: 3, records: VS } : c === 'tmsBranchTrackingDetail/page' ? { total: 0, records: [] } : c.endsWith('scan/list') ? [{ loadingTypeName: 1, scanNetworkCode: '1', scanNetworkName: 'SP GRU', scanWaybillNum: 100 }] : c.endsWith('scan/page') ? { total: pend[q.shipmentNo].length, records: pend[q.shipmentNo].map((b) => ({ billCode: b, scanTime: '2026-12-28 09:00:00', nextStation: 'MG CGE' })) } : { shipmentDetail: { tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '1' }, { sortNum: 2, networkCode: '53102', optUnloadEndTime: fim[q.shipmentNo] }] } };
  const novo = (daTv) => criarExp({ api, relogio: () => agora, planilha: async () => new Map(), daTv, chegou: async (base, l) => { pedidas.push(...l.map((x) => x[0])); return Object.fromEntries(l.map(([b]) => [b, b === R(2) ? ['c', '2026-12-29 02:00:00'] : ['', '', '', '']])); } });
  const x = novo(() => [['NOITE', DIA], ['DOCA', DIA]]); assert.deepEqual(x.paraTv(), {}); assert.equal(await x.volta(), true); assert.deepEqual(x.paraTv(), { NOITE: [2, 1, 0, 0, 0], DOCA: [1, 0, 0, 0, 0] }, 'a que passou das 5 h sem término também é do Expedido'); assert.deepEqual(pedidas.sort(), [R(1), R(2), R(3), R(5)], 'a de hoje ainda descarrega: não se procura');
  pedidas.length = 0; const s = novo(); await s.volta(); assert.deepEqual([s.paraTv(), pedidas.sort()], [{}, [R(1), R(2), R(3), R(5)]], 'sem a TV, a mesma regra de dia: quem terminou depois das 22:00 e quem segue aberto são de hoje');
  // a primeira tela: as remessas contadas, com a mesma conta da lista inteira
  const E = require('../public/expedido-n5qnad/core.js'), br = '2026-12-29 11:30:00', l = JSON.parse(x.leve()), zlib = require('node:zlib'), tudo = JSON.parse(zlib.gunzipSync(await x.gz())), v = new Map(tudo.m), soma = (z) => [E.somar(z, 'chega', br), E.linhas(z, br).map((y) => [y.chave, y.pend, y.falta, y.sit])];
  const inteiras = tudo.ids.map((id) => E.comConferencia(v.get('v:' + id), v.get('c:' + id))), leves = l.leve.map(E.daLeve); assert.equal(l.pronta, true); assert.equal(leves.length, 3); assert.deepEqual(soma(leves), soma(inteiras)); assert.ok(!x.leve().includes(R(1)), 'nenhuma remessa listada'); assert.equal(E.comConferencia(leves[0], { b: {}, em: {} }), leves[0]);
  const f = criarExp({ api, relogio: () => agora, planilha: async () => new Map(), daTv: () => [['NOITE', DIA], ['DOCA', DIA]], chegou: async () => ({}), fora: () => [R(1), 'HOJE'] }); await f.volta(); const g = JSON.parse(f.leve()).leve; assert.deepEqual(g.map((t) => [t.id, t.pernas[0].grupos[0].itens, t.pernas[0].carregado]), [['NOITE', 2, 99], ['DOCA', 1, 100]], 'o que a planilha desconsidera sai no servidor');
});

test('expedido e não chegou: o dia do veículo é o da TV (fim da descarga; aberto, hoje), o turno também, e o que foi bipado depois da leitura sai do que falta', () => {
  const E = require('../public/expedido-n5qnad/core.js'), H = '2026-12-29', v = (des, fim, mais) => ({ id: 'V1', lidoEm: H + ' 11:00:00', saida: '2026-12-27 10:00:00', pernas: [{ dir: 'chega', origem: 'SP GRU', carregado: 100, grupos: [{ destino: 'MG CGE', deslacre: des, fim: fim || '', itens: 40, achou: 0, leve: { outra: 0, registro: 0, semVer: 0, foraLancar: 0, chegouLanc: 0, prim: '', ult: '' } }] }], leve: true, ...mais }), dia = (t) => { const x = E.daLeve(t); return E.diaDe(x, x.pernas[0], H); };
  assert.equal(dia(v('2026-12-28 21:00:00', '2026-12-28 23:10:00')), H, 'deslacrado antes das 22:00 e terminado depois: é do dia do fim'); assert.equal(dia(v('2026-12-28 10:00:00', '2026-12-28 12:00:00')), '2026-12-28'); assert.equal(dia(v('2026-12-28 21:00:00')), H, 'aberto conta hoje'); assert.equal(dia(v('2026-12-20 21:00:00')), '2026-12-20', 'aberto há dias e fora da TV: o período antigo não o perde'); assert.equal(dia(v('2026-12-20 21:00:00', '', { diaTv: H })), H, 'a TV conta hoje: aqui também');
  const p = v('2026-12-28 21:00:00', '2026-12-29 07:00:00').pernas[0], c = E.conta(E.daLeve(v('2026-12-28 21:00:00', '2026-12-29 07:00:00')), E.daLeve(v('2026-12-28 21:00:00', '2026-12-29 07:00:00')).pernas[0]); assert.equal(E.turnoDe({}, p, c), 'T1'); assert.equal(E.turnoDe({ turnoTv: 'T3' }, p, c), 'T3');
  const ag = E.agoraBR().slice(0, 14) + '00:00', anda = (q0, agora) => { const x = E.daLeve(v(ag, '', { q0 }), { V1: agora }), y = E.conta(x, x.pernas[0]); return [y.recebido, y.aberto, y.carregado]; }; assert.deepEqual([anda(60, 60), anda(60, 75), anda(60, 500), anda(undefined, 75)], [[60, 40, 100], [75, 25, 100], [100, 0, 100], [60, 40, 100]]);
  const R = require('../public/tv-q7m4xk/regras.js'), tv = (sit, q, exp) => R.partesDe({ sit, prev: 100, receb: { q }, exp }); assert.deepEqual(tv('descg', 75, [0, 0, 0, 40, 60]), { veio: 75, outroBipe: 0, pendente: 25, emDescarga: 25, naoChegou: 0, conferindo: 0 }, 'a TV reparte igual'); assert.deepEqual(tv('feito', 90, [7, 5, 3, 0, 90]), { veio: 85, outroBipe: 5, pendente: 0, emDescarga: 0, naoChegou: 7, conferindo: 3 });
});

test('expedido e não chegou: finalizado no PDA com a descarga em curso não vira falta, e o término é relido quando a operação finaliza de novo', async () => {
  const { criarExp } = require('../servidor/prontos.js'), E = require('../public/expedido-n5qnad/core.js'); let agora = Date.parse('2026-12-29T15:05:00-03:00'), fim = '2026-12-29 14:53:00', desce = ['CEDO'], pedidas = 0; const l = Array.from({ length: 5 }, (_, i) => '88800000000' + i);
  const api = async (c) => c === 'tmsShipment/page' ? { total: 1, records: [{ shipmentNo: 'CEDO', shipmentState: 4, startCode: '1', startName: 'SP GRU', endCode: '53102', endName: 'MG CGE', plannedDepartureTime: '2026-12-29 04:00:00', actualUnlockTime: '2026-12-29 14:09:00' }] } : c === 'tmsBranchTrackingDetail/page' ? { total: 0, records: [] } : c.endsWith('scan/list') ? [{ loadingTypeName: 1, scanNetworkCode: '1', scanNetworkName: 'SP GRU', scanWaybillNum: 100 }]
    : c.endsWith('scan/page') ? { total: 5, records: l.map((b) => ({ billCode: b, scanTime: '2026-12-29 03:00:00', nextStation: 'MG CGE' })) } : { shipmentDetail: { tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '1' }, { sortNum: 2, networkCode: '53102', optUnloadEndTime: fim }] } };
  const x = criarExp({ api, relogio: () => agora, planilha: async () => new Map(), daTv: () => [['CEDO', ['2026-12-29', 'T2']]], descendo: () => desce, chegou: async (b, q) => { pedidas += q.length; return Object.fromEntries(q.map(([k]) => [k, ['', '', '', '']])); } });
  const chave = () => { const t = JSON.parse(x.leve()).leve.map(E.daLeve); return E.linhas(t, E.agoraBR(agora)).map((y) => [y.sit.chave, y.sit.fechado, y.sit.fim, y.falta, y.sit.cedo || '']); };
  await x.volta(); assert.deepEqual(chave(), [['prazo', false, '', 0, '2026-12-29 14:53:00']]); assert.deepEqual([x.paraTv(), pedidas], [{ CEDO: [0, 0, 0, 5, 0] }, 0], 'ainda desce: nada a procurar, e a TV mostra os mesmos 5 em descarga');
  desce = []; fim = '2026-12-29 15:54:53'; agora += 70 * 60e3; await x.volta(); await new Promise((ok) => setTimeout(ok, 5)); await x.volta(); assert.deepEqual(chave(), [['concluido', true, '2026-12-29 15:54:53', 5, '']], 'os bipes pararam: vale o fim, e o novo'); assert.deepEqual([x.paraTv(), pedidas], [{ CEDO: [5, 0, 0, 0, 0] }, 5]);
});

test('KPI enxuto do Início: hoje, os dois dias antes e o que ainda corre; o que terminou há mais tempo fica de fora', () => {
  const { criarKpi } = require('../servidor/prontos.js'), A = require('../public/analiserecebcore.js'), k = criarKpi({ api: async () => ({}), relogio: () => Date.parse('2026-12-29T11:30:00-03:00') }), v = (id, dia, fim) => ['v:' + id, { v: { id, dia, partida: '2026-12-20 10:00:00', lacre: 'x', saida: 'x', chegada: 'x', deslacre: 'x', fim }, s: id, em: 1, z: null }];
  assert.deepEqual(JSON.parse(k.leve()).leve, [], 'antes da primeira leitura não vai número'); k.entrar({ bau: { ult: 5, idas: new Map(), m: null } }); k.entrar({ bau: { m: [v('HOJE', '2026-12-29', 'x'), v('ONTEM', '2026-12-28', 'x'), v('VELHA', '2026-12-25', 'x'), v('PARADA', '2026-12-25', ''), v('ESQUECIDA', '2026-10-01', ''), v('VEM', '', ''), ['t:HOJE', { v: { chegadas: ['y'] }, s: 't', em: 2, z: null }], ['t:VELHA', { v: { chegadas: [] }, s: 't', em: 2, z: null }]] } }); k.entrar({ lido: new Map(), tch: new Map(), meses: {}, hojeEm: 9, faltas: 0, listou: true, tcErro: '', tcEm: 3, inteiro: '', semana: [1, 1], tentou: 0, serie: 'a' });
  const j = JSON.parse(k.leve()); assert.equal(j.versao, A.VERSAO); assert.deepEqual(j.leve.map((x) => x[0]), ['v:HOJE', 't:HOJE', 'v:ONTEM', 'v:PARADA', 'v:VEM']);
});

test('expedido e não chegou: numa partida do zero, a procura demorada não segura as outras leituras e nada é entregue antes dela', async () => {
  const { criarExp } = require('../servidor/prontos.js'), via = { shipmentNo: 'V1', shipmentState: 3, startCode: '1', startName: 'SP GRU', endCode: '53102', endName: 'MG CGE', plannedDepartureTime: '2026-12-28 10:00:00', actualUnlockTime: '2026-12-29 02:00:00' }; let solta = null, listas = 0; const atras = [];
  const api = async (c) => c === 'tmsShipment/page' ? (listas++, { total: 1, records: [via] }) : c === 'tmsBranchTrackingDetail/page' ? { total: 0, records: [] } : c.endsWith('scan/list') ? [{ loadingTypeName: 1, scanNetworkCode: '1', scanNetworkName: 'SP GRU', scanWaybillNum: 100 }] : c.endsWith('scan/page') ? { total: 1, records: [{ billCode: '888000000001', scanTime: '2026-12-28 09:00:00', nextStation: 'MG CGE' }] } : { shipmentDetail: { tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '1' }, { sortNum: 2, networkCode: '53102', optUnloadEndTime: '2026-12-29 05:00:00' }] } };
  const x = criarExp({ api, relogio: () => Date.parse('2026-12-29T11:30:00-03:00'), planilha: async () => new Map(), chegou: async (base, l, porTras) => { atras.push(porTras); await new Promise((ok) => { solta = ok; }); return Object.fromEntries(l.map(([b]) => [b, ['', '', '', '']])); } });
  assert.equal(await x.volta(), false, 'devolve a vez sem esperar'); const n = listas, j = JSON.parse(x.leve()); assert.deepEqual([j.pronta, j.leve, j.listou, j.confere], [false, [], true, [1, 1]]); assert.equal(await x.volta(), false); assert.equal(listas, n, 'não relê a lista enquanto procura');
  solta(); await new Promise((ok) => setTimeout(ok, 10)); assert.equal(JSON.parse(x.leve()).pronta, true); assert.equal(await x.volta(), true); assert.deepEqual(atras, [false], 'a primeira anda junto com o dia de hoje');
});

test('expedido e não chegou: a procura de cada pacote anda por trás e não segura as voltas seguintes', async () => {
  const { criarExp } = require('../servidor/prontos.js'); let agora = Date.parse('2026-12-29T11:30:00-03:00'), pend = ['888000000001'], solta = null, pedidos = 0; const via = { shipmentNo: 'V1', shipmentState: 3, startCode: '1', startName: 'SP GRU', endCode: '53102', endName: 'MG CGE', plannedDepartureTime: '2026-12-28 10:00:00', actualUnlockTime: '2026-12-29 02:00:00' };
  const api = async (c, q) => c === 'tmsShipment/page' ? { total: 1, records: [via] } : c === 'tmsBranchTrackingDetail/page' ? { total: 0, records: [] } : c.endsWith('scan/list') ? [{ loadingTypeName: 1, scanNetworkCode: '1', scanNetworkName: 'SP GRU', scanWaybillNum: 100 }] : c.endsWith('scan/page') ? { total: pend.length, records: pend.map((b) => ({ billCode: b, scanTime: '2026-12-28 09:00:00', nextStation: 'MG CGE' })) } : { shipmentDetail: { tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '1' }, { sortNum: 2, networkCode: '53102', optUnloadEndTime: '2026-12-29 05:00:00' }] } };
  const x = criarExp({ api, relogio: () => agora, planilha: async () => new Map(), chegou: async (base, l) => { pedidos++; if (solta === null) return Object.fromEntries(l.map(([b]) => [b, ['', '', '', '']])); await new Promise((ok) => { solta = ok; }); return Object.fromEntries(l.map(([b]) => [b, ['c', '2026-12-29 03:00:00']])); } }), em = () => JSON.parse(x.leve()).em, falta = () => { const g = JSON.parse(x.leve()).leve[0].pernas[0].grupos[0]; return [g.itens, g.leve.semVer]; };
  assert.equal(await x.volta(), true); assert.deepEqual([pedidos, falta()], [1, [1, 0]], 'a primeira só entrega depois da procura'); const e0 = em(); pend = ['888000000001', '888000000002']; solta = false; via.shipmentState = 4; agora += 20 * 60e3; await x.volta(); assert.ok(em() > e0, 'a volta terminou com a procura no meio'); assert.deepEqual(falta(), [2, 1]); agora += 30e3; await x.volta(); assert.equal(pedidos, 2, 'uma procura por vez');
  for (let i = 0; i < 50 && typeof solta !== 'function'; i++) await new Promise((ok) => setTimeout(ok, 5)); solta(); await new Promise((ok) => setTimeout(ok, 20)); assert.deepEqual(falta(), [1, 0], 'achado na procura, sai do que falta');
});
