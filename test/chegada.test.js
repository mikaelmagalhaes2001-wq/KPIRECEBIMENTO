'use strict';
// Chegada (Techis, depois check-in do JMS, depois planilha), controle do check-in, "Recebendo" do deslacre ao fim da operação, e a tela de carregamento. Dados inventados.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const H = require('../public/chegada.js'), R = require('../public/tv-q7m4xk/regras.js'), A = require('../public/analiserecebcore.js'), O = require('../public/ordem-descarga/regras.js'), PUB = path.join(__dirname, '../public');
const D = '2026-12-23 ', h = (x) => (x ? D + x + ':00' : ''), ID = 'AAAA00000001';

test('chegada: Techis, depois o check-in do JMS, depois a planilha; hora impossível não vale', () => {
  const v = (o) => H.vale(Object.assign({ saiu: h('01:00'), teto: h('12:00'), techis: [], jms: '', planilha: '' }, o));
  assert.deepEqual(v({ techis: [h('09:05')], jms: h('07:00'), planilha: h('06:00') }), { h: h('09:05'), f: 'Techis' }); assert.deepEqual(v({ jms: h('07:00'), planilha: h('06:00') }), { h: h('07:00'), f: 'JMS' }); assert.deepEqual(v({ planilha: h('06:00') }), { h: h('06:00'), f: 'planilha' });
  assert.equal(v({ techis: [h('00:30'), h('14:00')], jms: h('07:00') }).f, 'JMS', 'antes da saída da origem ou depois do deslacre a Techis não vale'); assert.deepEqual(v({ techis: [h('00:30')] }), { h: '', f: '' });
  assert.deepEqual(H.daTechis([h('14:00')], h('01:00'), h('12:00')), { hora: '', ruim: h('14:00') }); assert.equal(H.daTechis([D + '12:00:40'], h('01:00'), h('12:00')).hora, h('12:00'), 'nunca passa do deslacre');
});

test('check-in: feito antes de chegar é acusado com quanto tempo antes; sem a hora da Techis, usa o GPS ou diz que não dá para comparar', () => {
  const c = (o) => H.controle(Object.assign({ checkin: h('07:00'), checkinP: '', techis: '', ruim: '', gps: null, pos: null }, o));
  const a = c({ techis: h('09:05') }); assert.deepEqual([a.sit, a.dif, H.pego(a), H.diz(a)], ['antes', 125, true, 'Check-in 2h05 antes de chegar']);
  assert.equal(c({ techis: h('07:08') }).sit, 'ok'); assert.equal(c({ techis: h('06:00') }).sit, 'depois'); assert.equal(c({ checkin: '', techis: h('06:00') }).sit, 'sem'); assert.equal(c({ checkin: '' }).sit, '');
  const l = c({ pos: { em: h('08:00'), km: 34.7 } }); assert.deepEqual([l.sit, l.km, H.pego(l)], ['longe', 35, true]); assert.equal(c({ pos: { em: h('06:00'), km: 300 } }).sit, 'semTechis', 'posição de antes do check-in não prova nada'); assert.equal(c({ pos: { em: h('20:45'), km: 220 }, aberto: h('07:20') }).sit, 'semTechis', 'deslacrado aqui: a posição de depois não acusa'); assert.equal(H.pego(c({ techis: h('09:05'), aberto: h('09:30') })), true, 'a hora da Techis continua acusando quem fez o check-in antes');
  const g = c({ gps: { h: h('08:00'), certo: true } }); assert.deepEqual([g.sit, g.fReal], ['antes', 'GPS']); assert.equal(c({ gps: { h: h('06:50'), certo: false } }).sit, 'ok'); assert.match(H.diz(c({})), /não dá para comparar/);
  const s = H.selo(a, h('10:00')); assert.match(s, /Check-in JMS<\/small><b>07:00/); assert.match(s, /Chegada Techis<\/small><b>09:05/); assert.equal(H.selo(c({ checkin: '' })), '');
});

test('Recebendo: começa no deslacre do JMS e sai com o fim da descarga da operação: o do JMS ou, sem ele, o término da planilha', () => {
  const ag = h('12:00'), pl = (o) => R.daPlanilha([Object.assign({ A: 'AGUARDANDO DESCARGA', C: ID, E: 'SP BRE', G: 1000, J: h('09:00') }, o)]).get(ID), j = (o) => Object.assign({ partiu: true, chegou: h('09:00'), deslacre: '', fim: '' }, o), b = (q, ult) => ({ q, t: {}, ini: h('09:30'), ult: h(ult) });
  const s = (x, jj, bb) => R.situar(x, jj, bb);
  assert.equal(s(pl(), j(), null).sit, 'patio'); assert.deepEqual([s(pl(), j({ deslacre: h('11:00') }), null).sit, s(pl(), j({ deslacre: h('11:00') }), null).fSit], ['descg', 'JMS'], 'deslacrou no JMS, mesmo com a planilha atrasada');
  assert.deepEqual([s(pl(), j({ deslacre: h('09:30'), fim: h('11:00') }), b(990, '10:50')).sit, s(pl(), j({ deslacre: h('09:30'), fim: h('11:00') }), b(990, '10:50')).fim], ['feito', h('11:00')]);
  const p = s(pl({ A: 'FINALIZADO', T: h('10:55') }), j({ deslacre: h('09:30') }), b(990, '10:50')); assert.deepEqual([p.sit, p.fSit, p.fim], ['feito', 'planilha', h('10:55')], 'o JMS não trouxe o fim: vale o término da planilha'); assert.equal(s(pl({ A: 'FINALIZADO', T: h('09:55') }), j({ deslacre: h('09:30'), fim: h('11:00') }), null).fim, h('11:00'), 'com os dois, vale o JMS');
  assert.equal(s(pl(), j({ deslacre: h('09:30') }), b(990, '10:50')).sit, 'descg', 'parou de bipar e não tem término em lugar nenhum: continua em Recebendo'); assert.equal(s(pl({ T: h('08:00') }), j({ deslacre: h('09:30') }), b(400, '10:50')).sit, 'descg', 'término antes do deslacre não vale');
  assert.equal(s(pl({ A: 'FINALIZADO', T: h('10:55') }), null, null).sit, 'feito', 'sem nada no JMS responde a planilha');
  const l = R.juntar({ planilha: [pl({ A: 'FINALIZADO', T: h('10:55'), Y: 1000 })], jms: { [ID]: j({ deslacre: h('09:30'), plan: h('09:00') }) }, techis: {}, bipes: { [ID]: { q: 990, t: { '2026-12-23 T1': 990 }, ini: h('09:30'), ult: h('10:50') } }, cargas: { [ID]: 1000 }, naoChegou: { [ID]: [7, 3, 0] }, foraIds: [] }, ag), c = R.cartoes(l, '2026-12-23', 'DIA', '2026-12-23');
  assert.deepEqual([c.previsto, c.recebido, c.naoChegou, c.outroBipe, c.pendente], [1000, 990, 7, 3, 0], 'recebido são os bipes do JMS; o que falta é o expedido e não chegou, e não fica pendente para sempre'); assert.equal(O.estagio(l[0]), 'feito');
});

test('pacote bipado na descarga de dois caminhões entra no recebido do dia uma vez só, pelo primeiro bipe', () => {
  const { criarDobros } = require('../servidor/descargas.js'), D = criarDobros(), m = (l) => new Map(l);
  D.por('AAAA00000001', m([['888000000000001', h('08:00')], ['888000000000002', h('08:01')], ['ABC123XYZ', h('08:02')]])); D.por('AAAA00000002', m([['888000000000002', h('15:00')], ['ABC123XYZ', h('07:00')], ['ABC123XYW', h('07:01')]]));
  assert.deepEqual(D.repetidos(), { AAAA00000002: { '2026-12-23 T2': 1 }, AAAA00000001: { '2026-12-23 T1': 1 } }); D.por('AAAA00000003', m([['888000000000002', h('16:00')]])); assert.equal(D.repetidos().AAAA00000003['2026-12-23 T2'], 1, 'em três caminhões, conta em um');
  D.tirar('AAAA00000001'); assert.deepEqual(D.repetidos(), { AAAA00000003: { '2026-12-23 T2': 1 } }); D.por('AAAA00000002', m([['888000000000009', h('15:00')]])); assert.deepEqual(D.repetidos(), {}, 'lista relida troca a antiga');
  const pl = (id, q) => R.daPlanilha([{ A: 'FINALIZADO', C: id, E: 'SP', G: q, J: h('06:00'), T: h('15:30'), Y: q }]).get(id), j = { deslacre: h('07:00'), fim: h('15:30'), plan: h('06:00'), partiu: true };
  const l = R.juntar({ planilha: [pl('AAAA00000001', 100), pl('AAAA00000002', 50)], jms: { AAAA00000001: j, AAAA00000002: j }, techis: {}, bipes: { AAAA00000001: { q: 100, t: { '2026-12-23 T1': 100 }, ini: h('08:00'), ult: h('08:30') }, AAAA00000002: { q: 45, t: { '2026-12-23 T2': 45 }, rep: { '2026-12-23 T2': 5 }, ini: h('14:30'), ult: h('15:20') } }, cargas: { AAAA00000001: 100, AAAA00000002: 50 }, naoChegou: { AAAA00000001: [0, 0, 0], AAAA00000002: [5, 0, 0] }, foraIds: [] }, h('18:00'));
  const c = R.cartoes(l, '2026-12-23', 'DIA', '2026-12-23'); assert.deepEqual([c.previsto, c.recebido, c.antes, c.naoChegou, c.pendente, c.repetidos], [150, 140, 5, 5, 0, 5]); assert.equal(c.previsto, c.recebido + c.antes + c.naoChegou + c.pendente); assert.equal(l.find((v) => v.id === 'AAAA00000002').receb.q, 45, 'no caminhão aparece tudo o que ele trouxe');
});

test('KPI: a chegada que vale é a da Techis e o check-in do JMS continua ao lado', () => {
  const par = [{ sortNum: 1, networkCode: '1', networkName: 'SP X', lockTime: D + '01:00:00', actualDepartureTime: D + '01:05:00' }, { sortNum: 2, networkCode: '53102', networkName: 'MG CGE', plannedArrivalTime: D + '10:00:00', actualArrivalTime: D + '07:00:00', unlockTime: D + '11:00:00' }], m = (o) => A.montar({ shipmentNo: ID, shipmentState: 3 }, [par[0], Object.assign({}, par[1], o)], { eventList: [{ eventType: 6, networkCode: '53102', eventDate: D + '07:00:00', operatorCode: '-1' }] });
  const v = A.valer(m(), null, { chegadas: [D + '10:30:00'] }); assert.deepEqual([v.chegada, v.chegTechis, v.chegJms, v.c.sit, v.c.min, v.p.min, v.ponto.sit, v.ponto.dif], [D + '10:30:00', true, D + '07:00:00', 'fora', 30, 30, 'antes', 210]);
  const s = A.valer(m(), null, { chegadas: [] }); assert.deepEqual([s.chegada, !!s.chegTechis, s.c.sit, s.ponto.sit], [D + '07:00:00', false, 'ok', 'semTechis']); assert.equal(A.valer(m(), null, { chegadas: [D + '12:00:00'] }).chegada, D + '07:00:00', 'depois do deslacre não vale');
  const f = A.valer(m({ actualArrivalTime: '', unlockTime: '' }), null, { chegadas: [D + '10:30:00'] }); assert.deepEqual([f.dia, f.c.sit], ['2026-12-23', 'fora'], 'só a Techis viu chegar: entra'); assert.equal(A.valer(m({ actualArrivalTime: '', unlockTime: '' }), new Map([[ID, { chegada: D + '09:00:00', deslacre: '', fim: '' }]]), null).dia, '', 'só a planilha diz que chegou: não entra');
  assert.equal(A.valer(m({ unlockTime: '' }), null, { chegadas: [], pos: { em: D + '08:00:00', km: 400 } }).dia, '', 'fez o check-in a 400 km daqui: ainda não chegou');
  const foi = A.valer(m(), null, { chegadas: [], pos: { em: D + '20:45:00', km: 220 } }); assert.deepEqual([foi.dia, foi.chegada, foi.ponto.sit, H.pego(foi.ponto)], ['2026-12-23', D + '07:00:00', 'semTechis', false], 'deslacrado aqui e visto longe horas depois: chegou e foi embora, não acusa o check-in');
});

test('tela de carregamento: cobre até tudo estar lido, e a leitura nova só entra inteira', async () => {
  const ouvidos = {}, L = (completa, feito) => ({ passos: [{ n: 'x', feito, de: 2 }], completa }), estados = []; let resposta;
  const root = { TV: R, Carga: { por: (k, p, ok) => { estados.push(ok); root.aberta = root.aberta || ok; }, cobrir: () => { root.aberta = false; }, motivo: () => {}, aberta: () => !!root.aberta } };
  const ctx = vm.createContext({ window: root, document: { getElementById: () => null }, localStorage: { getItem: () => null, setItem: () => {} }, fetch: async () => ({ ok: true, status: 200, json: async () => resposta }), AbortSignal, Date, JSON, Object, Number, String, Math, Array, Promise, Error, console, ouvidos });
  vm.runInContext(fs.readFileSync(path.join(PUB, 'tv-q7m4xk/comum.js'), 'utf8'), ctx); const C = root.TVC, r = (n, l) => ({ agora: Date.now(), app: 'a', versao: 'v' + n, mapa: false, prior: { l: [], em: 0 }, fontes: { jms: { em: n } }, leitura: l, dados: { n, techis: {} } });
  resposta = r(1, L(false, 1)); await C.atualizar(); assert.equal(root.Carga.aberta(), false); resposta = r(2, L(true, 2)); const a = await C.atualizar(); assert.equal(root.Carga.aberta(), true); assert.equal(C.dados().n, 2); assert.equal(a.completa, true);
  resposta = r(3, L(false, 0)); const b = await C.atualizar(); assert.equal(C.dados().n, 2, 'servidor reiniciado: ficam os últimos números completos'); assert.equal(b.fontes.jms.em, 2); assert.equal(root.Carga.aberta(), true); resposta = r(4, L(true, 2)); await C.atualizar(); assert.equal(C.dados().n, 4); assert.deepEqual(estados, [false, true, true]);
});

test('toda página cobre o conteúdo antes de mostrar qualquer coisa e carrega a regra de chegada antes das outras', () => {
  const paginas = ['index.html', 'kpi/index.html', 'expedido-n5qnad/index.html', 'produtividade-um0sw3/index.html', 'tv-q7m4xk/index.html', 'tv-q7m4xk/etiquetas.html', 'ordem-descarga/index.html'];
  for (const p of paginas) { const s = fs.readFileSync(path.join(PUB, p), 'utf8'); assert.ok(s.indexOf('/carga.js') > 0 && s.indexOf('/carga.js') < s.indexOf('<body'), p + ': a tela de carregamento vem antes do conteúdo'); assert.ok(/\/menu\.css/.test(s) && /\/menu\.js/.test(s), p); if (/regras\.js|analiserecebcore\.js/.test(s) && !p.startsWith('expedido')) assert.ok(s.indexOf('/chegada.js') < s.search(/"(\/tv-q7m4xk\/)?regras\.js"|analiserecebcore\.js/), p); }
  const css = fs.readFileSync(path.join(PUB, 'menu.css'), 'utf8'), z = (n) => Number(new RegExp(n + '\\{position:fixed;z-index:(\\d+)').exec(css)[1]); assert.ok(z('menu-lateral') > z('tela-carga'), 'o menu fica por cima da tela de carregamento');
});

test('horário da planilha: número do Feishu e texto de vários jeitos dão a mesma hora; o que não é data não vira data', () => {
  const D = H.dataPlanilha, c = '2026-12-28 14:30:00'; for (const x of [46384.604166666664, 46384.6041667, '28/12/2026 14:30', '28/12/26 14:30', '28-12-2026 14:30:45', '28.12.2026 às 14h30', '28/12/2026, 14:30', '2026-12-28 14:30', '2026-12-28T14:30:00']) assert.equal(D(x).slice(0, 16), c.slice(0, 16), String(x));
  const a = new Date(), p = (n) => String(n).padStart(2, '0'); assert.equal(D(`${p(a.getUTCDate())}/${p(a.getUTCMonth() + 1)} 10:05`), a.toISOString().slice(0, 10) + ' 10:05:00', 'sem o ano vale o mais perto de hoje');
  for (const x of ['', null, undefined, '-', 'OK', 12, 0.5, '31/02/2026 10:00', '28/13/2026 10:00', '28/12/2026 25:00', '14:30', 'FEC-CGE-0235-1']) assert.equal(D(x), '', String(x));
});
