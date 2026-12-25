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
test('percentual ignora quem está sem registro', () => {
  const r = A.resumo([viagem(), viagem({}, { optUnloadEndTime: '2026-12-20 23:30:00' }), viagem({}, { optUnloadEndTime: null })], 'd'); assert.equal(r.pct, 0.5); assert.equal(r.sem, 1);
});

// ---------- gestão: check-in, meses, carta de controle ----------
const chegou = (det, r) => A.montar({ shipmentNo: 'V1', shipmentState: 4, driverName: 'JOÃO PEREIRA DA SILVA', ...r }, paradas(), det);
const evento = (x) => ({ eventList: [{ eventType: 6, networkCode: A.BASE, eventDate: '2026-12-20 18:00:00', operatorCode: '-1', ...x }] });
const patioDiz = (chegada, deslacre = '2026-12-20 19:00:00') => ({ chegada, deslacre });

test('check-in: nome do motorista com acento ou sobrenome a menos é normal; outra pessoa é anomalia', () => {
  const quem = (x) => A.conferir(chegou(evento(x)), patioDiz('2026-12-20 18:03:00'), 10);
  assert.deepEqual([quem({ operatorName: 'Joao Silva' }).quem, quem({ operatorName: 'Joao Silva' }).anomalia], ['igual', false]);
  assert.deepEqual([quem({ operatorName: 'Carlos Lima' }).quem, quem({ operatorName: 'Carlos Lima' }).anomalia], ['outro', true]);
  assert.ok(A.mesmoNome('JO*** SILVA', 'João Pereira')); assert.ok(!A.mesmoNome('Maria Souza', 'João Souza'));
});
test('check-in: ninguém é acusado quando o JMS não diz quem fez', () => {
  for (const x of [{}, { operatorName: null }, { operatorName: 'SYSTEM' }, { operatorName: 'Carlos' }, { operatorCode: '12345678' }, { createByName: 'APP Motorista' }]) { const r = A.conferir(chegou(evento(x)), patioDiz('2026-12-20 18:03:00'), 10); assert.deepEqual([r.quem, r.anomalia], ['sem', false], JSON.stringify(x)); }
  assert.equal(A.conferir(chegou(evento({ operatorName: 'Carlos Lima' }), { driverName: null }), null, 10).anomalia, false, 'sem o nome do motorista também não dá para comparar');
});
test('check-in: código igual ao do motorista vale, e telefone não fica guardado', () => {
  const v = chegou(evento({ operatorCode: '31999990000' }), { driverPhone: '31999990000' }); assert.equal(A.conferir(v, null, 10).quem, 'igual'); assert.doesNotMatch(JSON.stringify(v), /31999990000/);
});
test('check-in: hora é comparada com a chegada anotada no pátio, e cópia do deslacre não serve', () => {
  const v = chegou(evento({ operatorName: 'João Silva' })), c = (h, tol = 10) => A.conferir(v, patioDiz(h), tol);
  assert.deepEqual([c('2026-12-20 17:20:00').hora, c('2026-12-20 17:20:00').dif, c('2026-12-20 17:20:00').anomalia], ['dif', 40, true]);
  assert.equal(c('2026-12-20 17:20:00', 60).hora, 'igual'); assert.equal(c('2026-12-20 18:10:00').hora, 'igual'); assert.equal(c('2026-12-20 19:00:00').hora, 'sem'); assert.equal(A.conferir(v, null, 10).hora, 'sem');
  assert.deepEqual([A.conferir(chegou({ eventList: [] }), null, 10).feito, A.conferir(chegou({ eventList: [] }), null, 10).anomalia], [false, true]);
});
test('formato do check-in sai sem nenhum dado', () => {
  const t = A.formato({ driverName: 'JOÃO SILVA', driverPhone: '31999990000' }, evento({ operatorName: 'Ana Rocha' })); assert.match(t, /operatorCode=-1/); assert.match(t, /driverName=AAAA AAAAA/); assert.doesNotMatch(t, /JO|Ana|319|2026/);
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
