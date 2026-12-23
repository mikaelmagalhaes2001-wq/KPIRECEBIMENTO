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
