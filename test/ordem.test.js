'use strict';
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { criarServidor } = require('../servidor/app.js'), { cifrar, decifrar, horas, montar } = require('../servidor/docas.js'), { subirTv, TOKEN } = require('./falsotv.js');
const R = require('../public/tv-q7m4xk/regras.js'), O = require('../public/ordem-descarga/regras.js'), PUB = path.join(__dirname, '..', 'public');
const AG = '2026-12-23 12:00:00', em = (m) => R.soma(AG, m), linha = (para, h, mais) => Object.assign({ nome: 'CGE-' + para, tipo: 'S', hora: h, para, serve: [para], dias: '1,2,3,4,5,6,7', ini: '', fim: '' }, mais), viagem = (id, para, t, mais) => Object.assign({ id, nome: 'CGE-' + para, tipo: 'S', para, serve: [para], t, saiu: '', cancel: false, qtd: 0 }, mais);
const cam = (id, mais) => Object.assign({ id, sit: 'patio', naFila: true, partiu: true, plan: em(-60), chegou: em(-50), esperada: '', eta: { h: '', f: '' }, placas: [], origem: 'SP BRE', rota: 'BRE-CGE', prev: 100, fim: '', ini: '', desl: '', receb: { q: 0 }, cru: { lido: false, techis: '', jms: '', deslP: '', deslJ: '', fimJ: '', etaT: '', etaJ: '', placasT: [], placasJ: [] } }, mais);

test('nomes: junta o mesmo lugar escrito diferente e não mistura bases diferentes', () => {
  assert.equal(O.norm('DC TFL- MG'), O.norm('DC TFL -MG')); for (const [a, b] of [['DC TFL- MG', 'DC TFL 001'], ['IPN -MG', 'DC IPN 001-MG'], ['DC NSR-MG', 'DC NSR 001-MG'], ['DC VAG', 'VAG -MG'], ['MG CHV', 'DC CHV 001']]) assert.equal(O.lugar(a), O.lugar(b), a + ' = ' + b);
  assert.notEqual(O.lugar('BTM -MG'), O.lugar('F BTM-MG')); assert.notEqual(O.lugar('F BTM-MG'), O.lugar('F BTM 02-MG'));
});

test('linha: só vale no dia da semana em que roda e dentro da vigência', () => {
  assert.equal(O.roda({ dias: '3' }, '2026-12-23'), true, '23/12/2026 é quarta'); assert.equal(O.roda({ dias: '1,2,4,5,6,7' }, '2026-12-23'), false); assert.equal(O.roda({ dias: '1234567' }, '2026-12-23'), true); assert.equal(O.roda({ dias: '7' }, '2026-12-27'), true, 'domingo é 7');
  assert.equal(O.roda({ dias: '', fim: '2026-12-22' }, '2026-12-23'), false); assert.equal(O.roda({ dias: '', ini: '2026-12-24' }, '2026-12-23'), false);
});

test('saídas: a viagem manda no horário; sem viagem vale o cadastro, marcado; nada some e nada é inventado', () => {
  const o = { linhas: [linha('DC AAA', '14:00'), linha('DC BBB', '15:00'), linha('DC CCC', '11:00'), linha('DC DDD', '16:00'), linha('DC EEE', '09:00')], saidas: [viagem('V1', 'DC AAA', '2026-12-23 14:30:00'), viagem('V4', 'DC DDD', '2026-12-23 16:00:00', { cancel: true }), viagem('V5', 'DC EEE', '2026-12-23 09:00:00', { saiu: '2026-12-23 09:10:00' }), viagem('V6', 'DC FFF', '2026-12-23 18:00:00')] };
  const js = O.janelas(o, AG), de = (p, dia = '2026-12-23') => js.filter((j) => j.para === p && j.t.startsWith(dia)); const [a] = de('DC AAA'); assert.deepEqual([a.st, a.t.slice(11, 16), a.dif, a.id], ['confirmada', '14:30', 30, 'V1']); assert.equal(de('DC AAA').length, 1, 'cadastro e viagem viram uma saída só');
  assert.equal(de('DC BBB')[0].st, 'cadastro'); assert.equal(de('DC CCC')[0].st, 'semviagem'); assert.equal(de('DC DDD')[0].st, 'cancelada'); assert.equal(de('DC EEE')[0].st, 'saiu'); assert.equal(de('DC FFF')[0].semLinha, true); assert.equal(de('DC AAA', '2026-12-24')[0].st, 'cadastro');
  assert.deepEqual(js.filter((j) => O.aberta(j, AG) && j.t < '2026-12-24').map((j) => j.para), ['DC AAA', 'DC BBB', 'DC FFF']);
});

test('saída de cada base: embarque real, linha, plano de docas e MG CHV, nessa ordem; sem prova não presume', () => {
  const o = { linhas: [linha('DC AAA', '14:00'), linha('DC BBB', '15:00'), linha('MG CHV', '21:00')], saidas: [], embarques: [{ para: 'DC AAA', d: { 'X1 -MG': 90, 'X9 -MG': 2 } }, { para: 'DC BBB', d: { 'X1 -MG': 5 } }], docas: { bases: { 'X1 -MG': { g: 'DC BBB' }, 'X2 -MG': { g: 'DC BBB' }, 'X3 -MG': { g: 'DC SEMSAIDA' } }, grupos: {} } }, f = O.roteador(o, O.janelas(o, AG));
  assert.deepEqual([f('X1 -MG').f, f('X1 -MG').para, f('X1 -MG').pct], ['embarque', ['AAA'], 95]); assert.deepEqual([f('AAA -MG').f, f('AAA -MG').para], ['linha', ['AAA']]); assert.deepEqual([f('X2 -MG').f, f('X2 -MG').para], ['plano', ['BBB']]); assert.deepEqual([f('X3 -MG').f, f('X3 -MG').para], ['chv', ['MG CHV']]); assert.equal(f('X9 -MG'), null, 'dois pacotes não provam rota'); assert.equal(f('NADA'), null);
});

test('começar até, folga, janela perdida e ordem', () => {
  const o = { linhas: [linha('DC AAA', '11:30'), linha('DC AAA', '14:30', { nome: 'CGE-AAA-2' }), linha('DC BBB', '20:00')], saidas: [viagem('V0', 'DC AAA', '2026-12-23 11:30:00', { saiu: '2026-12-23 11:35:00' })], cargas: { C1: { q: 100, d: { 'AAA -MG': 100 } }, C2: { q: 100, d: { 'BBB -MG': 100 } }, C3: { q: 100, d: { 'NADA': 100 } }, C4: { erro: true } } };
  const l = [cam('C2', { plan: em(-400), chegou: em(-300) }), cam('C3'), cam('C4'), cam('C1')], r = O.calcular(l, o, AG, {}, []), t = Object.fromEntries(r.patio.map((x) => [x.v.id, x]));
  assert.deepEqual(r.patio.map((x) => x.v.id), ['C1', 'C2', 'C3', 'C4']); assert.deepEqual([t.C1.nivel, t.C1.limite, t.C1.grupos[0].folga], ['priorizar', '2026-12-23 12:30:00', 30]); assert.equal(t.C1.perdeu[0].perdeu.t, '2026-12-23 11:30:00', 'era para pegar a das 11:30'); assert.equal(t.C2.nivel, 'normal'); assert.equal(t.C3.nivel, 'semjan'); assert.equal(t.C4.nivel, 'semcarga');
  assert.match(O.conselho(t.C1, (s) => s.slice(11, 16)), /Comece até 12:30: 100 pacotes pegam a saída das 14:30 para DC AAA/); assert.match(O.conselho(t.C3, String), /Nenhuma saída confirmada/);
  assert.equal(O.calcular(l, o, AG, { por: 'atraso' }, []).patio[0].v.id, 'C2', 'por atraso: o que chegou mais tarde que o plano'); assert.equal(O.calcular(l, o, AG, {}, ['C3']).patio[0].v.id, 'C3', 'prioridade marcada vem antes');
  assert.equal(O.calcular(l, o, AG, { tempo: 200 }, []).patio.find((x) => x.v.id === 'C1').grupos[0].alvo.t, '2026-12-24 11:30:00', 'não dá tempo: vai para a próxima');
});

test('conferência: diz qual fonte vale e o que fazer; tudo igual não gera aviso', () => {
  const o = { linhas: [linha('DC AAA', '14:00'), linha('DC BBB', '15:00')], saidas: [viagem('V1', 'DC AAA', '2026-12-23 14:00:00'), viagem('V2', 'DC BBB', '2026-12-23 15:00:00')], docas: { bases: {}, grupos: { 'DC AAA': { doca: '1', h: ['14:00'] }, 'DC BBB': { doca: '2', h: ['15:00'] } } } };
  const conf = (x) => O.conferir(O.calcular([], x, AG), x, AG, (s) => s.slice(11, 16)); assert.deepEqual(conf(o), []);
  o.docas.grupos['DC AAA'].h = ['13:00']; o.docas.grupos['DC ZZZ'] = { doca: '9', h: ['10:00'] }; o.saidas[1].t = '2026-12-23 15:40:00'; const l = conf(o), de = (t) => l.find((x) => x.tipo === t);
  assert.match(de('Planilha diferente').acao, /Atualize o H EXPED de DC AAA para 14:00/); assert.equal(de('Só na planilha').vale, 'JMS'); assert.deepEqual(de('Horário mudou').vs.map((x) => x[1]), ['15:00', '15:40']); for (const x of l) assert.ok(x.vale && x.causa && x.acao);
});

test('leitura incompleta não vira acusação: sem as viagens não diz que falta viagem, sem o cadastro não diz que falta linha', () => {
  const l = [linha('DC AAA', '09:00')], st = (o) => O.janelas(o, AG).filter((j) => j.t.startsWith('2026-12-23')); assert.equal(st({ linhas: l, saidas: null })[0].st, 'cadastro'); assert.equal(O.aberta(st({ linhas: l, saidas: null })[0], AG), false, 'hora que passou não conta como saída'); assert.equal(st({ linhas: l, saidas: [] })[0].st, 'semviagem');
  const v = [viagem('V1', 'MG CHV', '2026-12-23 14:00:00', { tipo: 'P' })]; assert.equal(st({ linhas: l, saidas: v }).find((j) => j.id).semLinha, true); assert.equal(st({ linhas: l, saidas: v, falta: ['principais'] }).find((j) => j.id).semLinha, false); assert.equal(st({ linhas: null, saidas: v })[0].semLinha, false);
  const o = { linhas: l, saidas: [], falta: ['principais'], docas: { bases: {}, grupos: { 'DC ZZZ': { doca: '1', h: ['10:00'] } } } }; assert.equal(O.conferir(O.calcular([], o, AG), o, AG, String).some((x) => x.tipo === 'Só na planilha'), false);
});

test('plano de docas: horas escritas de vários jeitos, e o endereço só abre com o segredo do servidor', () => {
  assert.deepEqual(horas('09:00 H | 15:00 | 0:00'), ['00:00', '09:00', '15:00']); assert.deepEqual(horas('22:00:00 PM'), ['22:00']); assert.deepEqual(horas('7:00 PM'), ['19:00']); assert.deepEqual(horas('A DEFINIR'), []);
  const c = cifrar('endereco', 'um'); assert.equal(decifrar(c, 'um'), 'endereco'); assert.equal(decifrar(c, 'dois'), ''); assert.equal(decifrar('', 'um'), '');
  const m = montar([{ GRUPODEEMBARQUE: 'G1', BASEDESTINO: 'A -MG', DOCA: '1', HEXPED: '19:00' }, { GRUPODEEMBARQUE: 'G1', BASEDESTINO: 'B (FECHOU)', DOCA: '1', HEXPED: '' }], [{ BASEGERAL: 'C -MG', ORIGEM: 'DC X', GRUPODEEMBARQUECGE: 'NoInfo' }]); assert.deepEqual(m, { bases: { 'A -MG': { g: 'G1' }, 'C -MG': { g: 'DC X' } }, grupos: { G1: { doca: '1', h: ['19:00'] } } });
});

// ---------- pelo servidor, com um JMS de mentira ----------
let falso, srv, ck, base; const pedir = async (q = '') => (await fetch(base + '/api/tv/ordem' + q, { headers: { cookie: ck } })).json(), ate = async (f) => { for (let i = 0; i < 150; i++) { const r = await pedir(); if (f(r)) return r; await new Promise((ok) => setTimeout(ok, 60)); } throw new Error('a leitura não chegou a tempo: ' + JSON.stringify((await pedir()).fontes)); };
let cheio; before(async () => {
  falso = await subirTv(); srv = criarServidor(Object.assign({ chaveTv: 'chave-de-teste-da-tv-1234' }, falso.op)); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port;
  ck = (await fetch(base + '/api/tv/token', { method: 'POST', body: JSON.stringify({ token: TOKEN }) })).headers.get('set-cookie').split(';')[0]; cheio = await ate((r) => ['linhas', 'saidas', 'cargas', 'embarques', 'docas', 'techis'].every((k) => r.fontes[k].em));
});
after(() => { falso.fechar(); srv.closeAllConnections(); srv.close(); });

test('servidor: só abre com o sistema tendo token, e nenhum número de pacote, motorista ou documento sai na ordem', async () => {
  assert.equal((await fetch(base + '/api/tv/ordem')).status, 200, 'quem não colou nada também vê'); const t = JSON.stringify(cheio.ordem); assert.doesNotMatch(t, /8880\d{6}|billCode|waybill|INVENTADO|000\.111/i); for (const c of ['tmsBranchLine/page', 'tmsVehicleLine/page']) assert.equal((await fetch(base + '/api/jms/' + c, { headers: { authToken: TOKEN } })).status, 404, 'o cadastro não sai pela consulta aberta');
  const r = await pedir(`?v=${cheio.versao}&o=${cheio.versaoOrdem}`); assert.equal(r.ordem, undefined, 'sem mudança não manda de novo'); assert.ok(falso.pedidos.filter((p) => p.caminho.startsWith('/transportation/')).every((p) => /\/(page|list|traceDetail)$/.test(p.caminho)), 'só leitura');
});
test('servidor: linhas do cadastro inteiro, sem as desligadas, e as que passam pelo CGE', () => {
  const l = cheio.ordem.linhas, n = l.map((x) => x.nome); assert.deepEqual(cheio.ordem.falta, []); assert.ok(!n.includes('CGE-OFF-0100') && !n.includes('BRE-DCX-0100-1')); assert.equal(l.find((x) => x.nome === 'RAO-CGE-CHV-0300-1').passa, true); assert.deepEqual(l.find((x) => x.nome === 'CGE-CHV-0900-1').serve, ['MG CHV']); assert.equal(l.length, 11);
});
test('servidor: carga por base sem repetido, sem saca, sem o que desceu antes nem o que segue viagem', () => {
  const q = (n) => cheio.ordem.cargas['TSTX26000000' + n]; assert.equal(q('005').q, 15800); assert.equal(q('010').q, 14200 - 1000 + 500, 'mil desceram na parada, quinhentos subiram, trezentos vão para outra base'); assert.equal(q('010').d['RJ DCX'], undefined); assert.equal(Object.values(q('005').d).reduce((a, b) => a + b, 0), 15800); assert.ok(q('001'), 'a finalizada de hoje entra na planilha por horário');
});
test('servidor: a tela inteira com as fontes juntas', () => {
  const ag = R.agoraBR(cheio.agora), r = O.calcular(R.juntar(cheio.dados, ag), cheio.ordem, ag, {}, []), j = (p) => r.js.filter((x) => x.para === p && Math.abs(R.entre(ag, x.t)) < 700); assert.ok(r.patio.length >= 4 && r.doca.length === 2 && r.caminho.length >= 6);
  assert.equal(j('DC TFL 001').find((x) => x.t > ag).st, 'confirmada'); assert.equal(j('DC GVR').find((x) => x.t > ag).dif, 30); assert.equal(j('DC IPN 001-MG')[0].st, 'cadastro'); assert.equal(j('VAG -MG')[0].st, 'semviagem'); assert.equal(j('DC NSR 001-MG')[0].st, 'cancelada'); assert.equal(j('DC QDF 001')[0].semLinha, true); assert.equal(r.js.some((x) => /DC (OFF|VEL)/.test(x.para)), false);
  assert.equal(r.rota('ARX -MG').para[0], 'TFL', 'a planilha diz DC GVR, mas embarcou no DC TFL'); const c = O.conferir(r, cheio.ordem, ag, String); for (const t of ['Saída cancelada', 'Linha sem viagem', 'Horário mudou', 'Viagem sem linha', 'Grupo diferente', 'Base sem saída']) assert.ok(c.some((x) => x.tipo === t), t);
  for (const t of [...r.patio, ...r.doca, ...r.caminho]) if (t.lida) assert.equal(t.grupos.reduce((s, g) => s + g.q, 0), t.total, t.v.id);
});
test('página: usa a mesma escala, os mesmos ícones e o mesmo menu', () => { const h = fs.readFileSync(path.join(PUB, 'ordem-descarga', 'index.html'), 'utf8'); assert.match(h, /\/menu\.css[\s\S]*\/icones\.js[\s\S]*\/menu\.js/); });
