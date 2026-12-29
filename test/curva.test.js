'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const C = require('../public/curva-chegada/regras.js'), O = require('../public/ordem-descarga/regras.js'), { criarCurva, lerDescarga } = require('../servidor/curva.js'), { criarServidor } = require('../servidor/app.js');
const { subirTv, TOKEN } = require('./falsotv.js'), PUB = path.join(__dirname, '..', 'public'), AG = '2026-03-10 18:00:00', D = '2026-03-10';
const H = (h) => C.HORAS.indexOf(h);
const viagem = (id, mais) => Object.assign({ id, st: 3, o: 'AA SC', t: 'D', plan: D + ' 08:00:00', cheg: '', desl: '', fim: '', sai: '', car: 100, fora: 0, dc: 0, b1: '', k: 'k' }, mais), ver = (id, mais) => C.ver(viagem(id, mais), AG);

test('chegada: JMS, depois deslacre, depois o bipe de descarga, e bipe solto não é chegada', () => {
  let x = ver('A', { cheg: D + ' 07:50:00', desl: D + ' 08:10:00' }); assert.deepEqual([x.ch, x.por, x.de, x.rec, x.estado], [D + ' 07:50:00', 'jms', D + ' 08:10:00', '', 'Descarregando']);
  x = ver('B', { desl: D + ' 08:10:00', fim: D + ' 10:00:00' }); assert.deepEqual([x.ch, x.por, x.rec, x.estado, x.desvio], [D + ' 08:10:00', 'deslacre', D + ' 10:00:00', 'Descarga finalizada', 0.2]);
  x = ver('C', { dc: 5, b1: D + ' 06:00:00' }); assert.deepEqual([x.ch, x.estado], ['', 'Em trânsito'], 'aberta: bipe solto no CGE não prova nada');
  x = ver('E', { st: 4, dc: 60, b1: D + ' 06:00:00' }); assert.deepEqual([x.ch, x.por, x.rec, x.estado], [D + ' 06:00:00', 'bipe', '', 'Descarregando'], 'concluída no JMS não quer dizer descarregada'); assert.equal(ver('F', { st: 4, dc: 5, b1: D + ' 06:00:00' }).ch, '', 'menos de 10% da carga');
});

test('atraso e adiantamento: o plano do JMS contra a chegada da Techis; o check-in fica guardado ao lado', () => {
  const v = (cg, mais) => ver('T', Object.assign({ plan: D + ' 08:00:00', cheg: D + ' 07:50:00', cg }, mais)); let x = v([D + ' 08:40:00', 'Techis']); assert.deepEqual([x.ch, x.por, x.cheg, x.desvio, C.noHorarioDe(x), C.semHora(x)], [D + ' 08:40:00', 'techis', D + ' 07:50:00', 0.7, false, false], 'fez o check-in antes de chegar: atrasou');
  x = v([D + ' 06:00:00', 'Techis'], { cheg: D + ' 08:30:00' }); assert.deepEqual([x.desvio, C.noHorarioDe(x)], [-2, true], 'check-in feito tarde não é atraso'); assert.match(C.situacao(x), /^Chegou no horário ou antes \(Techis\)$/);
  x = v(['', 'longe', 180]); assert.deepEqual([x.ch, x.estado], ['', 'Em trânsito']); assert.equal(C.situacao(x), 'Check-in feito a 180 km daqui: ainda não chegou'); assert.equal(v(['', '']).ch, '');
  x = v([D + ' 09:00:00', 'deslacre'], { cheg: '' }); assert.deepEqual([x.por, x.de, x.estado, C.semHora(x)], ['deslacre', D + ' 09:00:00', 'Descarregando', true], 'deslacre lançado só no controle de pátio'); assert.equal(v(undefined, { desl: D + ' 07:00:00' }).ch, D + ' 07:00:00', 'check-in depois do deslacre é impossível');
  x = v(['', ''], { plan: D + ' 20:00:00', prev: D + ' 21:10:00' }); assert.equal(C.preve(x), 70, 'a Techis prevê: deve atrasar'); assert.deepEqual([C.noDiaDe(x, D, D, AG).sit, C.vaoAtrasar(C.doDia([x], D, D, AG))], ['A caminho, deve atrasar', ' · 1 deve atrasar']); assert.equal(C.preve(v([D + ' 08:40:00', 'Techis'], { prev: D + ' 09:00:00' })), null); assert.equal(C.doDia([v([D + ' 08:40:00', 'Techis'])], D, D, AG).atrasadas.ids, 1);
});

test('recebida só quando a descarga termina: JMS, depois o controle de pátio, depois a saída; sem nenhum, continua descarregando', () => {
  const r = (m) => { const x = ver('R', Object.assign({ st: 4, cheg: '2026-03-09 22:00:00', desl: D + ' 07:00:00' }, m)); return [x.rec, x.fonteFim, x.estado]; };
  assert.deepEqual(r({ fim: D + ' 09:00:00', fimP: D + ' 09:20:00', sai: D + ' 10:00:00' }), [D + ' 09:00:00', 'jms', 'Concluído']); assert.deepEqual(r({ fimP: D + ' 09:20:00', sai: D + ' 10:00:00' }), [D + ' 09:20:00', 'patio', 'Concluído']); assert.deepEqual(r({ sai: D + ' 10:00:00' }), [D + ' 10:00:00', 'saida', 'Concluído']);
  assert.deepEqual(r({}), ['', '', 'Descarregando']); assert.deepEqual(r({ desl: '' }), ['', '', 'No pátio']); assert.equal(ver('R', { st: 4, cheg: D + ' 07:00:00' }).de, '', 'chegou e segue lacrada'); assert.deepEqual(r({ fimP: '2026-03-09 23:00:00' })[0], '', 'término antes do deslacre é erro de digitação'); assert.deepEqual(r({ fimP: D + ' 23:00:00' })[0], '', 'no futuro também');
  assert.deepEqual(r({ fimP: D + ' 09:20:00|F' }), [D + ' 09:20:00', 'patio', 'Concluído']); assert.deepEqual(r({ fimP: '|F' }), [D + ' 07:00:00', 'semHora', 'Concluído'], 'FINALIZADO sem a hora do término: vale o deslacre'); assert.deepEqual(r({ fimP: '|F', desl: '' })[0], '2026-03-09 22:00:00', 'e, sem deslacre, a chegada'); assert.deepEqual(r({ fimP: '|F', fim: D + ' 11:00:00' }).slice(0, 2), [D + ' 11:00:00', 'jms'], 'o JMS sempre ganha'); assert.equal(ver('N', { fimP: '|F' }).rec, '', 'sem chegada não há o que encerrar');
  assert.deepEqual(r({ cheg: '2026-03-05 10:00:00', desl: '2026-03-06 08:00:00' }), ['2026-03-06 08:00:00', 'prazo', 'Concluído'], '4 dias sem ninguém lançar: vale o deslacre, nunca a chegada'); assert.equal(ver('N', { fimP: D + ' 09:00:00' }).rec, '', 'sem chegada nem deslacre no JMS o término digitado não prova nada');
});

test('linha secundária: chega no 1º bipe e fecha 5 h depois, porque o JMS não conclui', () => {
  assert.equal(ver('S1', { t: 'S', dc: 40, b1: D + ' 12:00:00' }).rec, D + ' 12:00:00'); const x = ver('S2', { t: 'S', dc: 40, b1: D + ' 14:00:00' }); assert.deepEqual([x.ch, x.rec, x.estado], [D + ' 14:00:00', '', 'Descarregando']);
});

test('pacotes: carga menos o que desceu antes; sem bipe na origem, o que foi descarregado; parada conta o que desceu aqui', () => {
  assert.equal(ver('A', { fora: 30 }).q, 70); assert.equal(ver('B', { car: 0, dc: 45, cheg: D + ' 08:00:00' }).q, 45); assert.equal(ver('C', { car: 0, dc: 45 }).q, 0, 'não chegou e ninguém bipou na origem');
  assert.equal(ver('P', { t: 'P', certo: 60, dc: 10, cheg: D + ' 08:00:00' }).q, 60, 'para aqui e segue: vale o que ela traz para cá'); assert.equal(ver('Q', { t: 'P', certo: 60, dc: 55, cheg: D + ' 08:00:00', sai: D + ' 09:00:00' }).q, 60, 'e continua valendo depois de descarregar, como na TV'); assert.equal(ver('Q', { t: 'P', dc: 55, cheg: D + ' 08:00:00', sai: D + ' 09:00:00' }).q, 55, 'ainda não contada: o que desceu');
});

const L = () => [ver('A', { cheg: D + ' 07:50:00', desl: D + ' 08:10:00', fim: D + ' 10:20:00' }), ver('B', { plan: D + ' 14:00:00', car: 200 }), ver('X', { plan: '2026-03-09 21:00:00', desl: D + ' 01:30:00', fim: D + ' 03:00:00', car: 50, o: 'BB SC' }), ver('Y', { plan: '2026-03-11 02:00:00', cheg: D + ' 17:00:00', desl: D + ' 17:10:00', fimP: D + ' 17:50:00', st: 4, car: 30, o: 'BB SC' })];
test('curva e cartões: cada pacote numa hora só, separado por plano, dias anteriores e antecipação', () => {
  const l = L(), c = C.curva(l, 'hora', D, D), s = (k) => c[k].reduce((a, b) => a + b, 0); assert.deepEqual([s('planejado'), s('chegada'), s('plano'), s('anteriores'), s('posteriores'), s('recebido')], [300, 180, 100, 50, 30, 180]); assert.deepEqual([c.planejado[H(8)], c.planejado[H(14)], c.chegada[H(7)], c.plano[H(10)], c.anteriores[H(3)], c.posteriores[H(17)]], [100, 200, 100, 100, 50, 30]);
  const k = C.cartoes(l, false, D, D), q = k.itens.map((i) => i.q); assert.deepEqual(q, [300, 100, 100, 100]); assert.deepEqual([k.gap.planejamento[0], k.gap.volume, k.noHorario, k.planejadas], [-200, -200, 1, 2]); assert.deepEqual(k.itens[0].turnos, [0, 100, 200], 'T3, T1, T2');
  assert.deepEqual(C.cartoes(l, true, D, D).itens.map((i) => i.q), [300, 180, 180, 180], 'diária: tudo o que aconteceu no dia'); assert.deepEqual([C.turno(D + ' 12:59:59'), C.turno(D + ' 13:00:00'), C.turno(D + ' 21:59:00'), C.turno(D + ' 22:00:00'), C.turno(D + ' 05:59:00')], [1, 2, 2, 0, 0]); assert.deepEqual([c.rot[0], c.rot[2], c.rot[23]], [22, 0, 21], 'a primeira hora do dia é a das 22h');
  const [d] = C.porDia(l, D, D); assert.deepEqual([d.vp, d.pp, d.vr, d.pr, d.vf, d.pf, d.ant, d.pos, d.tot, d.desl], [2, 300, 1, 100, 2, 80, 50, 30, 180, 50]); assert.equal(C.lista(l, D, D).total, 380);
});

test('o dia inteiro: plano e pátio fecham, e quem ficou de antes não some', () => {
  const l = [ver('A', { cheg: D + ' 07:50:00', desl: D + ' 08:10:00', fim: D + ' 10:20:00' }), ver('B', { plan: D + ' 09:00:00', cheg: D + ' 09:30:00', car: 10 }), ver('C', { plan: D + ' 12:00:00', car: 20 }), ver('E', { plan: D + ' 21:00:00', car: 30 }), ver('F', { plan: '2026-03-09 10:00:00', car: 40 }),
    ver('G', { st: 4, plan: '2026-03-08 10:00:00', cheg: '2026-03-08 09:00:00', desl: D + ' 06:00:00', fim: D + ' 07:00:00', car: 50 }), ver('H', { st: 4, plan: '2026-03-09 10:00:00', cheg: '2026-03-09 09:00:00', desl: '2026-03-09 09:30:00', fim: '2026-03-09 11:00:00', car: 60 }), ver('I', { plan: '2026-03-11 02:00:00', cheg: D + ' 15:00:00', car: 70 }),
    ver('J', { st: 1, plan: '2026-03-09 10:00:00', car: 0 }), ver('K', { plan: '2026-02-20 10:00:00', car: 80 })], r = C.doDia(l, D, D, AG), n = (k) => [r[k].ids, r[k].q];
  assert.deepEqual([n('planejadas'), n('noHorario'), n('atrasadas'), n('venceu'), n('noPrazo')], [[4, 160], [1, 100], [1, 10], [1, 20], [1, 30]]); assert.deepEqual([n('estava'), n('chegou'), n('descarregou'), n('ficou')], [[1, 50], [3, 180], [2, 150], [2, 80]], 'já estava + chegou - descarregou = ficou');
  assert.deepEqual([n('deAntes'), n('doPlano'), n('velhas'), n('adiantadas')], [[1, 40], [2, 110], [0, 0], [1, 70]], 'nem a que nunca saiu e não tem pacote, nem a esquecida aberta há semanas'); assert.equal(r.todas.ids, 7); assert.deepEqual(l.filter((x) => C.doPeriodo(x, D, D)).map((x) => x.id), r.todas.viagens.map((x) => x.id), 'o servidor manda as mesmas que a conta usa');
  const o = C.doDia(l, '2026-03-09', '2026-03-09', AG); assert.deepEqual([o.planejadas.ids, o.venceu.ids, o.estava.ids, o.chegou.ids, o.descarregou.ids, o.ficou.ids], [3, 2, 1, 1, 1, 1], 'dia que passou: vale o que era verdade no fim dele'); assert.deepEqual(['A', 'B', 'C', 'E', 'F', 'I'].map((i) => { const d = C.noDiaDe(l.find((x) => x.id === i), D, D, AG); return [d.plano, d.sit, d.min]; }), [['Do dia', 'Descarregada', -10], ['Do dia', 'No pátio, lacrada', 30], ['Do dia', 'Atrasada, não chegou', 360], ['Do dia', 'A caminho, no prazo', null], ['De dia anterior', 'Atrasada, não chegou', 1920], ['De dia seguinte', 'No pátio, lacrada', -660]]);
  const m = ver('M', { dc: 60, b1: D + ' 06:00:00' }); assert.deepEqual([m.ch, m.por, m.estado], [D + ' 06:00:00', 'bipe', 'Descarregando'], 'metade da carga já desceu aqui: chegou, mesmo com o JMS dizendo em trânsito');
});

const GR = (b) => ({ 'F AAA-MG': 'MG CHV', 'F BBB-MG': 'DC XXX', 'F CCC-SP': 'Outros estados' }[b] || C.SEM), CG = new Map([['A', { d: { 'F AAA-MG': 60, 'F BBB-MG': 40 } }], ['B', { d: { 'F BBB-MG': 150, 'F CCC-SP': 30, '—': 20 } }], ['X', { d: { 'F AAA-MG': 20 } }], ['Y', { d: { 'F AAA-MG': 1, 'F BBB-MG': 1, 'F CCC-SP': 1 } }]]);
test('embarque e base: a soma é sempre o volume da viagem, com qualquer filtro', () => {
  const l = L(), div = C.divisor(CG), e = (q, f, ids) => C.embarques(l, div, GR, D, D, q, f, ids), r = e('plano'); assert.deepEqual([r.total.plan, r.total.real], [300, 100]); assert.deepEqual(r.fluxos.map((x) => [x.k, x.plan]), [['SC-SC', 60], ['SC-DC', 190], [C.SEM, 50]]); assert.equal(r.grupos.reduce((n, g) => n + g.plan, 0), 300); assert.equal(r.grupos.at(-1).k, C.SEM);
  assert.equal(r.grupos.find((g) => g.k === 'MG CHV').horas[H(7)], 60, 'na hora da chegada'); assert.equal(e('tudo').total.real, 180); assert.equal(e('planejado').total.horas[H(14)], 200); assert.equal(e('plano', { grupo: 'DC XXX' }).total.plan, 190); assert.equal(e('plano', { fluxo: 'SC-SC' }).total.real, 60); assert.equal(e('plano', {}, ['B']).total.plan, 200);
  const m = C.repartir(100, { a: 1, b: 1, c: 1 }); assert.deepEqual([...m.values()].reduce((a, b) => a + b, 0), 100, 'nenhum pacote some na divisão'); assert.equal(C.pesoDe(div, GR, { base: 'F AAA-MG' })(l[2]), 50); assert.equal(div.tem(ver('Z')), false); assert.equal(div.tem(ver('Z', { car: 0 })), true);
  assert.deepEqual([0, 1, 3000, 3001, 8501, 15001, 20000, 20001, 28500, 39000, 41000].map(C.veiculo), ['', 'VUC', 'VUC', 'TK', 'TKA', 'CAR', 'CAR', '1 CAR + VUC', '1 CAR + TK', '2 CAR', '2 CAR + VUC']);
});

test('origem: planejado e chegado por unidade; sacas e batido só do que foi lido', () => {
  const l = L().map((x) => (x.id === 'A' ? Object.assign(x, { dc: 90 }) : x.id === 'X' ? Object.assign(x, { dc: 48 }) : x)), { linhas, total } = C.origens(l, new Map([['A', { sacas: 3, ens: 70, bat: 20, d: { 'F AAA-MG': 50, 'F BBB-MG': 30, '—': 10 } }]]), GR, D, D), [a, b] = linhas;
  assert.deepEqual([a.o, a.vp, a.pp, a.vr, a.pr, a.pd, a.sacas, a.ens, a.bat, a.ss, a.sd, a.un, a.ler], ['AA SC', 2, 300, 1, 100, 0, 3, 70, 20, 50, 30, 90, 0]); assert.deepEqual([b.o, b.vp, b.ler], ['BB SC', 0, 1], 'chegou e ainda não foi lida: a tela mostra traço, não zero'); assert.equal(total.pp, 300);
});

test('embarque da base: a mesma regra da Composição do recebimento', () => {
  const o = { docas: { bases: { 'F AAA-MG': { g: 'DC XXX' } }, grupos: { 'DC XXX': { doca: '1' } } }, linhas: [], prazos: [], saidas: [], embarques: [] }, g = C.agrupador(O, o, AG); assert.equal(g('F AAA-MG'), 'DC XXX'); assert.equal(g('F QQQ-SP'), 'Outros estados'); assert.equal(g('F QQQ-MG'), C.SEM); assert.equal(g('—'), C.SEM); assert.equal(C.fluxo('Outros estados'), C.SEM);
});

test('semanas e meses: de segunda a domingo, sem passar do histórico', () => {
  assert.deepEqual(C.semanas('2026-03-04', '2026-03-10'), [['2026-03-09', '2026-03-15'], ['2026-03-04', '2026-03-08']]); assert.deepEqual(C.meses('2026-02-20', '2026-03-10').map((x) => x.slice(0, 2)), [['2026-03-01', '2026-03-31'], ['2026-02-20', '2026-02-28']]);
});

/** JMS de mentira: só o que curva.js pergunta. conta = quantas vezes cada consulta foi feita */
function jms() {
  const conta = {}, r = (id, st, mais) => Object.assign({ shipmentNo: id, shipmentState: st, startCode: '900', endCode: '53102', startName: 'AA SC', plannedArrivalTime: D + ' 08:00:00', plannedDepartureTime: '2026-03-09 20:00:00', scanMainWaybillNum: 1 }, mais);
  const pri = [r('AB1', 3), r('AB2', 5), r('AB3', 4, { endCode: '901' }), r('AB4', 3, { startCode: '53102', endCode: '900' }), r('AB5', 4, { plannedArrivalTime: '2026-03-02 08:00:00', actualArrivalTime: '2026-03-02 08:00:00', plannedDepartureTime: '2026-03-01 20:00:00' })], pacote = (n, b, mais) => Object.assign({ billCode: '99900000000000' + n, destsite: b }, mais);
  const paradas = { AB1: [['900', {}], ['53102', { plannedArrivalTime: D + ' 08:00:00', actualArrivalTime: D + ' 07:00:00', unlockTime: D + ' 07:30:00' }]], AB3: [['900', {}], ['53102', { plannedArrivalTime: D + ' 09:00:00', actualArrivalTime: D + ' 09:05:00', unlockTime: D + ' 09:10:00', actualDepartureTime: D + ' 11:00:00' }], ['901', {}]], AB5: [['900', {}], ['53102', { plannedArrivalTime: '2026-03-02 08:00:00', actualArrivalTime: '2026-03-02 08:00:00' }]] };
  const desc = [pacote(1, 'F AAA-MG', { packageCode: 'L1' }), pacote(1, 'F AAA-MG'), pacote(2, 'F BBB-MG', { packageCode: 'L1' }), pacote(3, 'F BBB-MG'), { billCode: 'BR12345678901', destsite: 'F BBB-MG' }], api = async (c, q) => {
    conta[c] = (conta[c] || 0) + 1; const pag = (l) => ({ records: l.slice(0, q.size), total: l.length });
    if (c === 'tmsShipment/page') return pag(pri.filter((x) => x.plannedDepartureTime >= q.startDateTime && x.plannedDepartureTime <= q.endDateTime)); if (c === 'tmsBranchTrackingDetail/page') return pag([]);
    if (c === 'tmsShipment/traceDetail') return { shipmentDetail: { tmsShipmentStopVOList: paradas[q.shipmentNo].map(([n, x], i) => Object.assign({ networkCode: n, networkName: n === '900' ? 'AA SC' : n, sortNum: i }, x)) } };
    if (c.endsWith('loading/scan/list')) return [{ loadingTypeName: '1', scanNetworkCode: '900', scanWaybillNum: 4 }, { loadingTypeName: '2', scanNetworkCode: '53102', scanWaybillNum: 2, scanStartTime: D + ' 07:40:00' }];
    if (c.endsWith('unloading/scan/page')) return pag(q.scanNetworkCode === '53102' ? desc : []); if (c.endsWith('loading/scan/page')) return pag([pacote(1, 'F AAA-MG', { nextStation: 'MG CGE' }), pacote(2, 'F BBB-MG', { nextStation: 'MG CGE' }), pacote(3, 'F BBB-MG', { nextStation: 'MG CGE' }), pacote(4, 'F CCC-SP', { nextStation: 'OUTRA' })]);
    throw new Error('consulta inesperada: ' + c);
  }; return { api, conta };
}
const ate = async (f, ok) => { for (let i = 0; i < 60; i++) { const r = await f(); if (ok(r)) return r; } throw new Error('não terminou'); };

test('servidor: lê só o que passa pelo CGE, com o total que não atrasa, e não relê o que já não muda', async () => {
  const { api, conta } = jms(), s = criarCurva(() => AG), j = await ate(() => s.viagens(api, { de: D, ate: D, tenho: {} }), (r) => r.pronta); assert.deepEqual(j.v.map((v) => [v.id, v.t]).sort(), [['AB1', 'D'], ['AB3', 'P']], 'cancelada e a que sai daqui ficam de fora'); assert.deepEqual(j.sem, []);
  const a = j.v.find((v) => v.id === 'AB1'); assert.deepEqual([a.o, a.car, a.dc, a.cheg, a.desl], ['AA SC', 4, 5, D + ' 07:00:00', D + ' 07:30:00'], 'descarga em andamento: o total da lista (5), não o resumo (2)'); assert.ok(!('l' in a) && !('rota' in a));
  const n = conta['tmsShipment/traceDetail']; await s.viagens(api, { de: D, ate: D, tenho: {} }); assert.equal(conta['tmsShipment/traceDetail'], n, 'segunda pessoa aproveita a leitura');
  const v = await ate(() => s.viagens(api, { de: '2026-03-02', ate: '2026-03-02', tenho: {} }), (r) => r.pronta), f = v.v.find((x) => x.id === 'AB5'); assert.equal(f.firme, 1); const outro = jms(), s2 = criarCurva(() => AG), w = await ate(() => s2.viagens(outro.api, { de: '2026-03-02', ate: '2026-03-02', tenho: { AB5: f.s } }), (r) => r.pronta); assert.deepEqual(w.iguais, ['AB5']); assert.ok(!w.v.some((x) => x.id === 'AB5'));
  const g = await ate(() => s.viagens(api, { de: '2026-03-04', ate: '2026-03-04', guarda: true }), (r) => r.pronta); assert.equal(g.v.find((x) => x.id === 'AB5').firme, 1, 'para o aparelho guardar e não fazer ler de novo');
});

test('servidor: a chegada é a da TV e do KPI; pergunta à Techis só por quem eles não têm, e sem ela não trava', async () => {
  const tem = { AB1: { x: null, j: null, t: { chegadas: [D + ' 05:20:00'], fim: true }, saiu: '2026-03-09 20:00:00' }, AB5: { t: null, saiu: '' } }, pedidos = [], rastro = (id) => tem[id] || {}; let cai = false;
  const op = { rastro, techis: async (ids) => { pedidos.push(...ids); if (cai) throw new Error('a Techis respondeu 500'); return { AB3: { chegadas: [D + ' 08:50:00'], fim: false }, AB5: { chegadas: ['2026-03-02 03:00:00'], fim: true } }; }, fonte: () => ({ em: 5, erro: '' }) }, { api } = jms(), s = criarCurva(() => AG, Date.now, op);
  const j = await ate(() => s.viagens(api, { de: D, ate: D }), (r) => r.pronta), q = (id) => C.ver(j.v.find((v) => v.id === id), AG); assert.deepEqual([q('AB1').ch, q('AB1').por, q('AB1').cheg], [D + ' 05:20:00', 'techis', D + ' 07:00:00']); assert.deepEqual([q('AB3').ch, q('AB3').por], [D + ' 08:50:00', 'techis']); assert.deepEqual(pedidos, ['AB3'], 'quem a TV ou o KPI já têm não é perguntado'); assert.deepEqual(j.techis, { em: 5, erro: '' }); assert.deepEqual(s.chegada('AB1'), { plan: D + ' 08:00:00', cheg: D + ' 07:00:00' }, 'o prazo oficial segue com a hora do JMS');
  const v = await ate(() => s.viagens(api, { de: '2026-03-02', ate: '2026-03-02' }), (r) => r.pronta), f = v.v.find((x) => x.id === 'AB5'), w = await ate(() => s.viagens(api, { de: '2026-03-02', ate: '2026-03-02', tenho: { AB5: f.s } }), (r) => r.pronta); assert.deepEqual([w.iguais, w.cgs], [['AB5'], { AB5: ['2026-03-02 03:00:00', 'Techis'] }], 'a que o aparelho guarda também recebe a chegada');
  cai = true; const s2 = criarCurva(() => AG, Date.now, op), k = await ate(() => s2.viagens(api, { de: D, ate: D }), (r) => r.pronta && r.techis.erro), z = k.v.find((x) => x.id === 'AB3'); assert.deepEqual(z.cg, [D + ' 09:05:00', 'JMS'], 'com a Techis fora do ar vale o check-in'); assert.equal(k.techis.erro, 'a Techis respondeu 500');
  const novo = criarCurva(() => AG, Date.now, op); for (const x of s.sair()) novo.entrar(x); pedidos.length = 0; cai = false; await ate(() => novo.viagens(api, { de: D, ate: D }), (r) => r.pronta); assert.deepEqual(pedidos, [], 'passa adiante o que a Techis já respondeu');
});

test('servidor: carga por base e descarga pacote a pacote, cada um uma vez', async () => {
  const { api } = jms(), s = criarCurva(() => AG), j = await ate(() => s.viagens(api, { de: D, ate: D, tenho: {} }), (r) => r.pronta), a = j.v.find((v) => v.id === 'AB1'), p = j.v.find((v) => v.id === 'AB3');
  const r = await ate(() => s.detalhes(api, { c: [[a.id, a.k], [p.id, p.k]], d: [[a.id, '5']] }), (x) => !x.faltam); assert.deepEqual(r.c.AB1.d, { 'F AAA-MG': 1, 'F BBB-MG': 2, 'F CCC-SP': 1 }); assert.deepEqual(r.c.AB3.d, { 'F AAA-MG': 1, 'F BBB-MG': 2 }, 'o que segue para a próxima parada não desce aqui');
  assert.deepEqual(r.d.AB1, { sacas: 1, ens: 2, bat: 1, d: { 'F AAA-MG': 1, 'F BBB-MG': 2 }, k: '5' }, 'saca não é pacote e pacote repetido conta uma vez'); assert.deepEqual(await lerDescarga(api, 'AB1', false), { sacas: 1, ens: 2, bat: 1, d: { 'F AAA-MG': 1, 'F BBB-MG': 2 } });
});

test('servidor: token recusado aparece como falta de token; falha seguida é dita, não escondida', async () => {
  const s = criarCurva(() => AG), nao = async () => { throw Object.assign(new Error('token'), { status: 401 }); }; await assert.rejects(ate(() => s.viagens(nao, { de: D, ate: D, tenho: {} }), (r) => r.pronta), (e) => e.status === 401);
  const f = jms(), falha = async (c, q) => { if (c === 'tmsShipment/traceDetail' && q.shipmentNo === 'AB1') throw new Error('fora do ar'); return f.api(c, q); }; let t = Date.now(); const s2 = criarCurva(() => AG, () => t), j = await ate(async () => { t += 15e3; return s2.viagens(falha, { de: D, ate: D, tenho: {} }); }, (r) => r.pronta); assert.deepEqual(j.sem, ['AB1']); assert.deepEqual(j.v.map((v) => v.id), ['AB3']);
});

test('rota: pedido fora do combinado não passa, e sem token não sai nada', async (t) => {
  const f = await subirTv(), ap = criarServidor(Object.assign({ chaveTv: 'chave-de-teste-da-tv-1234' }, f.op)); await new Promise((ok) => ap.listen(0, '127.0.0.1', ok)); t.after(() => { f.fechar(); ap.closeAllConnections(); ap.close(); }); const U = 'http://127.0.0.1:' + ap.address().port, manda = (r, b, k = TOKEN) => fetch(U + r, { method: 'POST', headers: k ? { authToken: k, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  assert.equal((await manda('/api/curva', { de: D, ate: D }, '')).status, 401); assert.equal((await manda('/api/curva', { de: '2020-01-01', ate: '2020-01-02' })).status, 400); assert.equal((await manda('/api/curva', { de: 'x', ate: D })).status, 400); assert.equal((await manda('/api/curva/cargas', { c: [['../x', 'zz']], d: [] })).status, 400); assert.equal((await fetch(U + '/api/curva', { headers: { authToken: TOKEN } })).status, 405);
});

test('rota dos grupos: entrega a regra da Ordem sem ligar a leitura dos caminhões', async (t) => {
  const f = await subirTv(), ap = criarServidor(Object.assign({ chaveTv: 'chave-de-teste-da-tv-1234' }, f.op)); await new Promise((ok) => ap.listen(0, '127.0.0.1', ok)); t.after(() => { f.fechar(); ap.closeAllConnections(); ap.close(); }); const U = 'http://127.0.0.1:' + ap.address().port, pede = async (k) => { const r = await fetch(U + '/api/tv/grupos', { headers: { authToken: k } }); return { s: r.status, j: await r.json() }; };
  assert.equal((await fetch(U + '/api/tv/grupos')).status, 401); assert.equal((await fetch(U + '/api/token', { method: 'POST', body: JSON.stringify({ token: TOKEN }) })).status, 200); let r; for (let i = 0; i < 80; i++) { r = await pede('sistema'); if (r.j.pronta) break; await new Promise((ok) => setTimeout(ok, 50)); }
  assert.equal(r.j.pronta, true, JSON.stringify(r.j).slice(0, 200)); assert.deepEqual(Object.keys(r.j.ordem).sort(), ['docas', 'embarques', 'linhas', 'prazos', 'saidas']); const g = C.agrupador(O, r.j.ordem, new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' ')), nomes = Object.keys(r.j.ordem.docas.bases); assert.ok(nomes.length && nomes.some((b) => g(b) !== C.SEM));
});

test('página: tudo automático, na ordem do painel original, sem nada para digitar além dos filtros', () => {
  const h = fs.readFileSync(path.join(PUB, 'curva-chegada/index.html'), 'utf8'); assert.deepEqual([...h.matchAll(/<section id="(\w+)"/g)].map((m) => m[1]), ['dia', 'diaria', 'horaria', 'origem', 'embarque', 'base', 'viagens', 'dias']); assert.ok(h.includes('Como os números foram montados')); assert.ok(!/planilha|estimativa/i.test(h)); assert.ok(!/<(textarea|input type="file")/.test(h));
});

test('viagem que passa por outra base antes de terminar aqui: conta pacote a pacote o que é do CGE; na antiga isso chega depois, sem segurar a página', async () => {
  const L6 = (id, dia, st) => ({ shipmentNo: id, shipmentState: st, startCode: '900', endCode: '53102', startName: 'AA SC', plannedArrivalTime: dia + ' 08:00:00', actualArrivalTime: dia + ' 08:00:00', plannedDepartureTime: dia + ' 01:00:00', scanMainWaybillNum: 4 }), linhas = [L6('NOVA', D, 3), L6('VELHA', '2026-03-02', 4)];
  const { api: velha } = jms(), api = async (c, q) => { if (c === 'tmsShipment/page') return { records: linhas.filter((x) => x.plannedDepartureTime >= q.startDateTime && x.plannedDepartureTime <= q.endDateTime), total: 0 }; if (c === 'tmsShipment/traceDetail') { const x = linhas.find((y) => y.shipmentNo === q.shipmentNo); return { shipmentDetail: { tmsShipmentStopVOList: ['900', '777', '53102'].map((n, i) => ({ networkCode: n, networkName: n, sortNum: i, ...(n === '53102' && { plannedArrivalTime: x.plannedArrivalTime, actualArrivalTime: x.actualArrivalTime }) })) } }; } return velha(c, q); };
  const s = criarCurva(() => AG); let j; for (let i = 0; i < 20; i++) { j = await s.viagens(api, { de: '2026-03-01', ate: D }); if (j.pronta) break; } const acha = (id) => j.v.find((x) => x.id === id);
  assert.deepEqual([acha('NOVA').certo, C.ver(acha('NOVA'), AG).q], [3, 3], 'o 4º pacote tinha outra base como próxima parada'); assert.ok(acha('VELHA').car >= 4);
  for (let i = 0; i < 40 && acha('VELHA').certo === undefined; i++) { assert.equal(acha('VELHA').firme, undefined, 'enquanto não refina, o aparelho não guarda como definitiva'); await new Promise((ok) => setTimeout(ok, 20)); j = await s.viagens(api, { de: '2026-03-01', ate: D }); } assert.deepEqual([acha('VELHA').certo, acha('VELHA').firme], [3, 1]);
});
