'use strict';
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { criarServidor } = require('../servidor/app.js'), { cifrar, decifrar, montar } = require('../servidor/docas.js'), { subirTv, TOKEN } = require('./falsotv.js');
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

/** viagem de ontem que saiu: prova que a linha roda */
const ontem = (para, h, mais) => viagem('O' + para + h, para, '2026-12-22 ' + h + ':00', Object.assign({ saiu: '2026-12-22 ' + h + ':10' }, mais)), vai = (de, b, linha, sai, ate, mais) => Object.assign({ b, de, cge: de === 'MG CGE', linha, sai, ate }, mais);
test('saídas: a viagem manda no horário; sem viagem vale o cadastro, marcado; linha que não roda mais não conta', () => {
  const o = { linhas: [linha('DC AAA', '14:00'), linha('DC BBB', '15:00'), linha('DC CCC', '11:00'), linha('DC DDD', '16:00'), linha('DC EEE', '09:00'), linha('DC MORTA', '10:00')], saidas: [viagem('V1', 'DC AAA', '2026-12-23 14:30:00'), ontem('DC BBB', '15:00'), ontem('DC CCC', '11:00'), viagem('V4', 'DC DDD', '2026-12-23 16:00:00', { cancel: true }), viagem('V5', 'DC EEE', '2026-12-23 09:00:00', { saiu: '2026-12-23 09:10:00' }), viagem('V6', 'DC FFF', '2026-12-23 18:00:00')] };
  const js = O.janelas(o, AG), de = (p, dia = '2026-12-23') => js.filter((j) => j.para === p && j.t.startsWith(dia)); const [a] = de('DC AAA'); assert.deepEqual([a.st, a.t.slice(11, 16), a.dif, a.id], ['confirmada', '14:30', 30, 'V1']); assert.equal(de('DC AAA').length, 1, 'cadastro e viagem viram uma saída só');
  assert.equal(de('DC BBB')[0].st, 'cadastro'); assert.equal(de('DC CCC')[0].st, 'semviagem'); assert.equal(de('DC DDD')[0].st, 'cancelada'); assert.equal(de('DC EEE')[0].st, 'saiu'); assert.equal(de('DC FFF')[0].semLinha, true); assert.equal(de('DC AAA', '2026-12-24')[0].st, 'cadastro');
  assert.ok(js.filter((j) => j.para === 'DC MORTA').every((j) => j.parada && !O.aberta(j, AG)), 'habilitada e sem nenhuma viagem: parada'); assert.ok(js.filter((j) => j.para !== 'DC MORTA').every((j) => !j.parada));
  assert.deepEqual(js.filter((j) => O.aberta(j, AG) && j.t < '2026-12-24').map((j) => j.para), ['DC AAA', 'DC BBB', 'DC FFF']);
});

test('Tempo de Distribuição: a base sai pelo caminho do JMS; com dois caminhos, o que embarcou; sem ele, embarque, linha, plano e MG CHV', () => {
  const prazos = [vai('MG CGE', 'DC AAA', 'CGE-AAA', '14:00', '13:00'), vai('MG CGE', 'DC BBB', 'CGE-BBB', '20:00', '19:00'), vai('DC AAA', 'X1 -MG', 'AAA-X1', '18:00', '19:30'), vai('DC BBB', 'X1 -MG', 'BBB-X1', '23:00', '00:30'), vai('DC BBB', 'X2 -MG', 'BBB-X2', '23:00', '01:00'), vai('MG CGE', 'X4 -MG', 'CGE-MORTA', '10:00', '09:00')];
  const o = { prazos, linhas: [linha('DC AAA', '14:00', { nome: 'CGE-AAA' }), linha('DC BBB', '20:00', { nome: 'CGE-BBB' }), linha('X4 -MG', '10:00', { nome: 'CGE-MORTA' }), linha('MG CHV', '21:00')], saidas: [ontem('DC AAA', '14:00', { nome: 'CGE-AAA' }), ontem('DC BBB', '20:00', { nome: 'CGE-BBB' }), ontem('MG CHV', '21:00')], embarques: [{ para: 'DC BBB', nome: 'CGE-BBB', d: { 'X1 -MG': 95 } }, { para: 'DC AAA', nome: 'CGE-AAA', d: { 'X1 -MG': 5 } }], docas: { bases: { 'X2 -MG': { g: 'DC AAA' }, 'X3 -MG': { g: 'DC SEMSAIDA' } }, grupos: { 'DC AAA': {}, 'DC BBB': {}, 'DC SEMSAIDA': {} } } };
  const f = O.roteador(o, O.janelas(o, AG)), g = (b) => f.grupo(b); assert.deepEqual([f('X1 -MG').f, g('X1 -MG').g, f('X1 -MG').pct, f('X1 -MG').centro], ['jms', 'DC BBB', 95, 'DC BBB'], 'dois caminhos no JMS: vale o que embarcou'); assert.equal(f('X1 -MG').trecho.sai, '23:00');
  assert.deepEqual([g('X2 -MG').g, g('X2 -MG').mudou], ['DC BBB', true], 'a regra diz DC AAA, o JMS leva por DC BBB: vale o JMS'); assert.deepEqual([f('X4 -MG').f, g('X4 -MG').g], ['parada', O.DIRETAS], 'só linha direta, sem viagem nenhuma'); assert.deepEqual([f('X3 -MG').f, f('X3 -MG').para], ['chv', ['MG CHV']]); assert.equal(f('NADA'), null); assert.equal(g('GRU -SP').g, O.OUTROS);
  assert.deepEqual(f.saidas('X2 -MG').map((j) => j.lugar).filter((x, i, l) => l.indexOf(x) === i), ['BBB']);
  // sem o Tempo de Distribuição
  const p = { linhas: [linha('DC AAA', '14:00'), linha('DC BBB', '15:00'), linha('MG CHV', '21:00')], saidas: [ontem('DC AAA', '14:00'), ontem('DC BBB', '15:00'), ontem('MG CHV', '21:00')], embarques: [{ para: 'DC AAA', d: { 'X1 -MG': 90, 'X9 -MG': 2 } }, { para: 'DC BBB', d: { 'X1 -MG': 5 } }], docas: { bases: { 'X1 -MG': { g: 'DC BBB' }, 'X2 -MG': { g: 'DC BBB' }, 'X3 -MG': { g: 'DC SEMSAIDA' } }, grupos: {} } }, h = O.roteador(p, O.janelas(p, AG));
  assert.deepEqual([h('X1 -MG').f, h('X1 -MG').para, h('X1 -MG').pct], ['embarque', ['AAA'], 95]); assert.deepEqual([h('AAA -MG').f, h('AAA -MG').para], ['linha', ['AAA']]); assert.deepEqual([h('X2 -MG').f, h('X2 -MG').para], ['plano', ['BBB']]); assert.deepEqual([h('X3 -MG').f, h('X3 -MG').para], ['chv', ['MG CHV']]); assert.equal(h('X9 -MG'), null, 'dois pacotes não provam rota');
});

test('horário ideal: a primeira saída que ainda recebe carga na chegada planejada, 60 min antes; perdeu, vale a próxima', () => {
  const j = (t, mais) => Object.assign({ t: '2026-12-23 ' + t + ':00', st: 'confirmada', margem: 60, parada: false }, mais), js = [j('10:00', { st: 'saiu' }), j('14:30'), j('20:00'), j('23:00', { st: 'cadastro' })], de = (plan, pronta) => { const i = O.ideal(js, '2026-12-23 ' + plan + ':00', '2026-12-23 ' + pronta + ':00', AG); return [i.t.slice(11, 16), i.s, i.fecha.slice(11, 16), i.prox && i.prox.t.slice(11, 16), i.alvo.slice(11, 16)]; };
  assert.deepEqual(de('13:30', '13:30'), ['14:30', 'ok', '13:30', null, '14:30'], 'no limite dos 60 min ainda vai'); assert.deepEqual(de('13:31', '13:31'), ['20:00', 'ok', '19:00', null, '20:00'], 'um minuto depois já é a próxima');
  assert.deepEqual(de('08:00', '12:00'), ['10:00', 'perdeu', '09:00', '14:30', '14:30'], 'o atrasado continua devendo a das 10:00'); assert.deepEqual(de('13:00', '13:45'), ['14:30', 'risco', '13:30', '20:00', '14:30']); assert.equal(O.ideal(js, '2026-12-23 23:30:00', '2026-12-23 23:30:00', AG), null, 'nenhuma saída depois: não inventa');
});

test('veículos do dia: os planejados para hoje, os adiantados que já chegaram e os que continuam por terminar', () => {
  const HOJE = '2026-12-23', d = (mais) => O.doDia(cam('X', Object.assign({ sit: 'viaj', naFila: false, chegou: '', plan: '2026-12-23 15:00:00' }, mais)), HOJE), chegou = { naFila: true, chegou: em(-30) };
  assert.equal(d({}), 'plano'); assert.equal(d({ partiu: false }), 'plano', 'planejado e ainda na origem também entra'); assert.equal(d({ sit: 'feito', fim: em(-60) }), 'plano'); assert.equal(d({ plan: '2026-12-22 22:00:00' }), 'plano', 'o dia começa às 22h da véspera'); assert.equal(d({ plan: '2026-12-23 22:00:00' }), 'depois');
  assert.equal(d(Object.assign({ plan: '2026-12-24 10:00:00' }, chegou)), 'adiantado'); assert.equal(d(Object.assign({ plan: '2026-12-21 10:00:00' }, chegou)), 'atrasado'); assert.equal(d(Object.assign({ plan: '' }, chegou)), 'aqui'); assert.equal(d({ plan: '2026-12-22 10:00:00' }), 'atrasado', 'de ontem e ainda vindo'); assert.equal(d({ plan: '2026-12-22 10:00:00', partiu: false }), '', 'de ontem e nunca saiu da origem'); assert.equal(d({ plan: '2026-12-10 10:00:00' }), '');
  assert.equal(d({ plan: '2026-12-22 10:00:00', eta: { h: '2026-12-24 08:00:00', f: 'Techis', vencida: false } }), 'depois', 'o rastreador diz que só chega amanhã'); assert.equal(d({ sit: 'feito', plan: '2026-12-21 10:00:00', fim: em(-60) }), 'atrasado'); assert.equal(d({ sit: 'feito', plan: '2026-12-21 10:00:00', fim: '2026-12-22 10:00:00' }), ''); assert.equal(d({ cancelada: true }), '');
});

test('ordem: prioridade da operação, depois quem tem carga que precisa sair antes; cada pacote com o horário dele', () => {
  const o = { linhas: [linha('DC AAA', '14:30'), linha('DC BBB', '20:00')], saidas: [ontem('DC AAA', '14:30'), ontem('DC BBB', '20:00')], cargas: { C1: { q: 100, d: { 'AAA -MG': 100 } }, C2: { q: 100, d: { 'BBB -MG': 95, 'AAA -MG': 5 } }, C3: { q: 100, d: { NADA: 100 } }, C4: { erro: true } } };
  const l = [cam('C2', { plan: em(-400), chegou: em(-300) }), cam('C3'), cam('C4'), cam('C1')], r = O.calcular(l, o, AG, {}, []), t = Object.fromEntries(r.patio.map((x) => [x.v.id, x])), ids = (op, m) => O.calcular(l, o, AG, op, m || []).patio.map((x) => x.v.id);
  assert.deepEqual(ids({}), ['C1', 'C2', 'C3', 'C4']); assert.deepEqual(t.C1.prazo, { t: '2026-12-23 14:30:00', q: 100 }); assert.deepEqual(t.C2.prazo, { t: '2026-12-23 20:00:00', q: 100 }, 'cinco pacotes não mandam no caminhão'); assert.equal(t.C3.prazo, null); assert.deepEqual([t.C4.lida, t.C4.erro], [false, true]);
  assert.equal(ids({ por: 'chegada' })[0], 'C2'); assert.equal(ids({ por: 'atraso' })[0], 'C2'); assert.equal(ids({}, ['C3'])[0], 'C3', 'prioridade marcada vem antes'); { const k = [...l, cam('C9', { origem: 'MG CHV' })], q = (m) => O.calcular(k, o, AG, {}, m).patio.map((t) => t.v.id); assert.equal(q([])[0], 'C9', 'origem CHV passa na frente'); assert.deepEqual(q(['C3']).slice(0, 2), ['C3', 'C9'], 'menos do que uma pessoa marcou'); } assert.equal(O.calcular([...l, cam('C5', { prio: true })], o, AG, {}, ['C3']).patio[0].v.id, 'C5', 'e a do controle de pátio, antes dela');
});

test('grupo de embarque: o da regra, mesmo escrito de outro jeito; quem embarca em outro aparece onde embarca', () => {
  const bases = { 'AAA -MG': { g: 'DC AAA- MG' }, 'X1 -MG': { g: 'DC AAA' }, 'X2 -MG': { g: 'DC BBB' }, 'DUP -MG': { g: 'DC BBB', gs: ['DC BBB', 'DC AAA- MG'] }, 'PPY -MG': { g: 'F DC PPY' } }, grupos = Object.fromEntries(['MG CHV', 'DC AAA- MG', 'DC BBB', 'F DC PPY'].map((g, i) => [g, {}]));
  const o = { linhas: [linha('DC AAA 001', '14:30'), linha('DC BBB', '20:00'), linha('MG CHV', '21:00'), linha('DC NOVO', '18:00')], saidas: [ontem('DC AAA 001', '14:30'), ontem('DC BBB', '20:00'), ontem('MG CHV', '21:00'), ontem('DC NOVO', '18:00')], embarques: [{ para: 'DC AAA 001', d: { 'X2 -MG': 50, 'DUP -MG': 40 } }, { para: 'DC NOVO', d: { 'NOVA -MG': 30 } }], docas: { bases, grupos } }, f = O.roteador(o, O.janelas(o, AG)), g = (b) => f.grupo(b);
  assert.equal(g('AAA -MG').g, 'DC AAA- MG'); assert.equal(g('X1 -MG').g, 'DC AAA- MG', 'DC AAA é o DC AAA- MG'); assert.deepEqual([g('X2 -MG').g, g('X2 -MG').mudou], ['DC AAA- MG', true], 'embarca em outro grupo'); assert.equal(g('DUP -MG').g, 'DC AAA- MG', 'está em dois: vale aquele em que embarca');
  assert.deepEqual([g('PPY -MG').g, f('PPY -MG').para, f.lugares('F DC PPY').via], ['F DC PPY', ['MG CHV'], true]); assert.deepEqual([g('NOVA -MG').g, !!g('NOVA -MG').fora], ['DC NOVO', true]); assert.equal(g('NADA').g, ''); assert.equal(g('—').g, '');
  const m = montar([{ GRUPODEEMBARQUE: 'G1', BASEDESTINO: 'A -MG', DOCA: '1', HEXPED: '' }, { GRUPODEEMBARQUE: 'G2', BASEDESTINO: 'A-MG', DOCA: '2', HEXPED: '' }, { GRUPODEEMBARQUE: 'G2', BASEDESTINO: 'A -MG', DOCA: '2', HEXPED: '' }], []).bases; assert.deepEqual([m['A -MG'].g, m['A -MG'].gs], ['G1', ['G1', 'G2']]);
});

test('grade: cada pacote aparece uma vez só, na coluna do grupo ou da base, e as somas fecham', () => {
  const o = { linhas: [linha('DC AAA', '14:30', { serve: ['DC AAA', 'X1 -MG'] }), linha('DC BBB', '20:00')], saidas: [ontem('DC AAA', '14:30'), ontem('DC BBB', '20:00')], docas: { bases: { 'AAA -MG': { g: 'DC AAA' }, 'X1 -MG': { g: 'DC AAA' }, 'BBB -MG': { g: 'DC BBB' } }, grupos: { 'DC AAA': { doca: '9' }, 'DC BBB': { doca: '10' }, 'DC VAZIO': { doca: '11' } } }, cargas: { C1: { q: 160, d: { 'AAA -MG': 100, 'X1 -MG': 40, '—': 20 } }, C2: { q: 100, d: { 'BBB -MG': 70, 'AAA -MG': 25, NADA: 5 } }, C4: { erro: true } } };
  const r = O.calcular([cam('C1'), cam('C2', { sit: 'viaj', naFila: false, chegou: '', esperada: em(60) }), cam('C4')], o, AG, {}, []), soma = (m) => [...m].reduce((n, [, x]) => n + (x.q === undefined ? x : x.q), 0);
  for (const por of ['base', 'grupo']) for (const lim of [99, 2]) {
    const g = O.grade(r, por, { lim }); assert.equal(soma(g.q), 260, por + lim); assert.deepEqual([g.total, g.sem], [260, 100], 'o que não tem destino lido fica à parte'); for (const s of g.secoes) assert.equal(soma(s.q), s.total); assert.equal(g.cols.reduce((n, c) => n + c.q, 0), 260); assert.equal(g.grupos.reduce((n, c) => n + c.q, 0), 260);
    for (const s of g.secoes) { for (const x of s.l) { assert.equal(soma(x.cel), x.t.total); for (const y of x.cel.values()) assert.equal(y.bases.reduce((n, b) => n + b.n, 0), y.q); } for (const k of s.q.keys()) assert.ok(g.cols.some((c) => c.k === k), 'toda soma tem coluna'); }
  }
  assert.deepEqual(O.grade(r, 'grupo', { vazios: true }).cols.map((c) => [c.nome, c.q]), [['DC AAA', 165], ['DC BBB', 70], ['DC VAZIO', 0], ['', 25]], 'na ordem da regra; o grupo aparece mesmo sem carga'); assert.deepEqual(O.grade(r, 'base').grupos.map((g) => [g.nome, g.cols.length, g.doca]), [['DC AAA', 2, '9'], ['DC BBB', 1, '10'], ['', 2, '']]);
  assert.equal(O.grade(r, 'base', { lim: 2 }).resto, 3); assert.deepEqual(O.grade(r, 'base', { serve: (t) => t.v.id === 'C2' }).cols.map((c) => c.q).sort((a, b) => a - b), [5, 25, 70], 'com filtro, soma só o que aparece'); assert.equal(O.doDestino(r.patio[0], 'gDC AAA'), 140); assert.equal(O.doDestino(r.caminho[0], 'bBBB -MG'), 70);
  assert.equal(O.grade(O.calcular([cam('C1'), cam('C2')], o, AG, {}, []), 'grupo', { foco: 'gDC BBB' }).secoes[0].l[0].t.v.id, 'C2', 'escolheu um destino: quem traz mais para ele vem primeiro');
});

test('conferência: diz qual fonte vale e o que fazer; tudo igual não gera aviso', () => {
  const o = { linhas: [linha('DC AAA', '14:00'), linha('DC BBB', '15:00')], saidas: [viagem('V1', 'DC AAA', '2026-12-23 14:00:00'), viagem('V2', 'DC BBB', '2026-12-23 15:00:00'), ontem('DC AAA', '14:00'), ontem('DC BBB', '15:00')], docas: { bases: {}, grupos: { 'DC AAA': {}, 'DC BBB': {} } } };
  const conf = (x) => O.conferir(O.calcular([], x, AG), x, AG, (s) => s.slice(11, 16)); assert.deepEqual(conf(o), []);
  o.docas.grupos['DC ZZZ'] = {}; o.saidas[1].t = '2026-12-23 15:40:00'; o.linhas.push(linha('DC MORTA', '10:00')); const l = conf(o), de = (t) => l.find((x) => x.tipo === t);
  assert.equal(de('Grupo sem saída própria').onde, 'DC ZZZ'); assert.deepEqual(de('Horário mudou').vs.map((x) => x[1]), ['15:00', '15:40']); assert.match(de('Linha parada').vs[0][1], /DC MORTA 10:00/); for (const x of l) assert.ok(x.vale && x.causa && x.acao);
});

test('leitura incompleta não vira acusação: sem as viagens não diz que falta viagem, sem o cadastro não diz que falta linha', () => {
  const l = [linha('DC AAA', '09:00')], st = (o) => O.janelas(o, AG).filter((j) => j.t.startsWith('2026-12-23')); assert.equal(st({ linhas: l, saidas: null })[0].st, 'cadastro'); assert.equal(O.aberta(st({ linhas: l, saidas: null })[0], AG), false, 'hora que passou não conta como saída'); assert.equal(st({ linhas: l, saidas: [] })[0].st, 'semviagem');
  const v = [viagem('V1', 'MG CHV', '2026-12-23 14:00:00', { tipo: 'P' })]; assert.equal(st({ linhas: l, saidas: v }).find((j) => j.id).semLinha, true); assert.equal(st({ linhas: l, saidas: v, falta: ['principais'] }).find((j) => j.id).semLinha, false); assert.equal(st({ linhas: null, saidas: v })[0].semLinha, false);
  const o = { linhas: l, saidas: [], falta: ['principais'], docas: { bases: {}, grupos: { 'DC ZZZ': {} } } }; assert.equal(O.conferir(O.calcular([], o, AG), o, AG, String).some((x) => x.tipo === 'Grupo sem saída própria'), false);
});

test('grupos de embarque: só base, grupo e doca saem do servidor, e o endereço só abre com o segredo dele', () => {
  const c = cifrar('endereco', 'um'); assert.equal(decifrar(c, 'um'), 'endereco'); assert.equal(decifrar(c, 'dois'), ''); assert.equal(decifrar('', 'um'), '');
  const m = montar([{ GRUPODEEMBARQUE: 'G1', BASEDESTINO: 'A -MG', DOCA: '1', HEXPED: '19:00' }, { GRUPODEEMBARQUE: 'G1', BASEDESTINO: 'B (FECHOU)', DOCA: '1', HEXPED: '' }], [{ BASEGERAL: 'C -MG', ORIGEM: 'DC X', GRUPODEEMBARQUECGE: 'NoInfo' }]); assert.deepEqual(m, { bases: { 'A -MG': { g: 'G1' }, 'C -MG': { g: 'DC X' } }, grupos: { G1: { doca: '1' } } });
});
test('nada na página fala em planilha, nem em H EXPED: os horários são do JMS', () => {
  for (const [a, b] of [['na planilha como VIAJANDO, a planilha não acompanhou', 'no controle de pátio como VIAJANDO, o controle de pátio não acompanhou'], ['planilha e JMS', 'controle de pátio e JMS'], ['Lance a viagem na planilha: já conta', 'Lance a viagem no controle de pátio: já conta'], ['Falta o check-in na planilha', 'Falta o check-in no controle de pátio'], ['JMS', 'JMS']]) assert.equal(O.dito(a), b);
  const semCodigo = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, ''), texto = (f) => semCodigo(fs.readFileSync(path.join(PUB, 'ordem-descarga', f), 'utf8'));
  for (const f of ['app.js', 'planilha.js']) assert.doesNotMatch(texto(f).replace(/F\.planilha|\['planilha', 'jms'|fontes\.planilha|planilha: 'o controle/g, ''), /planilha|H ?EXPED|plano de docas/i, f);
  assert.doesNotMatch(texto('index.html').replace(/data-ico="planilha"|src="planilha\.js"/g, ''), /planilha/i);
});

// ---------- pelo servidor, com um JMS de mentira ----------
let falso, srv, ck, base; const pedir = async (q = '') => (await fetch(base + '/api/tv/ordem' + q, { headers: { cookie: ck } })).json(), ate = async (f) => { for (let i = 0; i < 150; i++) { const r = await pedir(); if (f(r)) return r; await new Promise((ok) => setTimeout(ok, 60)); } throw new Error('a leitura não chegou a tempo: ' + JSON.stringify((await pedir()).fontes)); };
let cheio; before(async () => {
  falso = await subirTv(); srv = criarServidor(Object.assign({ chaveTv: 'chave-de-teste-da-tv-1234' }, falso.op)); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port;
  ck = (await fetch(base + '/api/tv/token', { method: 'POST', body: JSON.stringify({ token: TOKEN }) })).headers.get('set-cookie').split(';')[0]; cheio = await ate((r) => ['linhas', 'saidas', 'cargas', 'embarques', 'docas', 'techis', 'prazos'].every((k) => r.fontes[k].em));
});
after(() => { falso.fechar(); srv.closeAllConnections(); srv.close(); });

test('servidor: só abre com o sistema tendo token, e nenhum número de pacote, motorista ou documento sai na ordem', async () => {
  assert.equal((await fetch(base + '/api/tv/ordem')).status, 200, 'quem não colou nada também vê'); const t = JSON.stringify(cheio.ordem); assert.doesNotMatch(t, /8880\d{6}|billCode|waybill|INVENTADO|000\.111/i); for (const c of ['tmsBranchLine/page', 'tmsVehicleLine/page']) assert.equal((await fetch(base + '/api/jms/' + c, { headers: { authToken: TOKEN } })).status, 404, 'o cadastro não sai pela consulta aberta');
  const r = await pedir(`?v=${cheio.versao}&o=${cheio.versaoOrdem}`); assert.equal(r.ordem, undefined, 'sem mudança não manda de novo'); assert.ok(falso.pedidos.filter((p) => p.caminho.startsWith('/transportation/')).every((p) => /\/(page|list|traceDetail)$/.test(p.caminho)), 'só leitura');
});
test('servidor: cargo sem a tela dos horários ideais não fecha o Início nem a Composição, e quem já os leu continua com eles', async () => {
  const f = await subirTv(); f.estado.semPrazos = true; const s = criarServidor(Object.assign({ chaveTv: 'chave-de-teste-da-tv-1234' }, f.op)); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); const b = 'http://127.0.0.1:' + s.address().port;
  try {
    await fetch(b + '/api/tv/token', { method: 'POST', body: JSON.stringify({ token: TOKEN }) }); let r; for (let i = 0; i < 150; i++) { r = await (await fetch(b + '/api/tv/ordem')).json(); if (r.leitura.completa) break; await new Promise((ok) => setTimeout(ok, 60)); }
    assert.equal(r.leitura.completa, true, JSON.stringify(r.leitura.passos.filter((p) => p.feito < p.de))); assert.match(r.fontes.prazos.erro, /não liberou esta consulta/); const p = r.leitura.passos.find((x) => /ideais/.test(x.n)); assert.deepEqual([p.feito, p.de], [2, 3]); assert.match(p.erro, /não liberou/, 'a tela diz o que faltou');
    let g; for (let i = 0; i < 100; i++) { g = await (await fetch(b + '/api/tv/grupos')).json(); if (g.pronta) break; await new Promise((ok) => setTimeout(ok, 60)); } assert.equal(g.pronta, true); assert.deepEqual(g.ordem.prazos, []);
    const ag = R.agoraBR(r.agora), o = O.calcular(R.juntar(r.dados, ag, null, true), r.ordem, ag, { mais: true }, []); assert.ok(o.patio.length >= 4); for (const x of [...o.patio, ...o.doca, ...o.caminho]) if (x.lida) assert.equal(x.grupos.reduce((n, y) => n + y.q, 0), x.total, x.v.id);
  } finally { f.fechar(); s.closeAllConnections(); s.close(); }
});
test('servidor: linhas do cadastro inteiro, sem as desligadas, e as que passam pelo CGE', () => {
  const l = cheio.ordem.linhas, n = l.map((x) => x.nome); assert.deepEqual(cheio.ordem.falta, []); assert.ok(!n.includes('CGE-OFF-0100') && !n.includes('BRE-DCX-0100-1')); assert.equal(l.find((x) => x.nome === 'RAO-CGE-CHV-0300-1').passa, true); assert.deepEqual(l.find((x) => x.nome === 'CGE-CHV-0900-1').serve, ['MG CHV']); assert.equal(l.length, 11);
});
test('servidor: carga por base sem repetido, sem saca, sem o que desceu antes nem o que segue viagem', () => {
  const q = (n) => cheio.ordem.cargas['TSTX26000000' + n]; assert.equal(q('005').q, 15800); assert.equal(q('010').q, 14200 - 1000 + 500, 'mil desceram na parada, quinhentos subiram, trezentos vão para outra base'); assert.equal(q('010').d['RJ DCX'], undefined); assert.equal(Object.values(q('005').d).reduce((a, b) => a + b, 0), 15800); assert.ok(q('001'), 'a finalizada de hoje entra no Excel por horário');
});
test('servidor: a tela inteira com as fontes juntas', () => {
  const ag = R.agoraBR(cheio.agora), r = O.calcular(R.juntar(cheio.dados, ag, null, true), cheio.ordem, ag, { mais: true }, []), j = (p) => r.js.filter((x) => x.para === p && Math.abs(R.entre(ag, x.t)) < 700); assert.ok(r.patio.length >= 4 && r.doca.length === 2 && r.caminho.length >= 6);
  assert.equal(j('DC TFL 001').find((x) => x.t > ag).st, 'confirmada'); assert.equal(j('DC GVR').find((x) => x.t > ag).dif, 30); assert.equal(j('DC IPN 001-MG')[0].st, 'cadastro'); assert.equal(j('VAG -MG')[0].st, 'semviagem'); assert.equal(j('DC NSR 001-MG')[0].st, 'cancelada'); assert.equal(j('DC QDF 001')[0].semLinha, true); assert.equal(r.js.some((x) => /DC (OFF|VEL)/.test(x.para)), false);
  assert.equal(r.rota('ARX -MG').para[0], 'TFL', 'a regra diz DC GVR; o Tempo de Distribuição e o embarque dizem DC TFL'); const c = O.conferir(r, cheio.ordem, ag, String); for (const t of ['Saída cancelada', 'Linha sem viagem', 'Horário mudou', 'Viagem sem linha', 'Base sem grupo']) assert.ok(c.some((x) => x.tipo === t), t); assert.doesNotMatch(JSON.stringify(c), /planilha|h exped|plano de docas/i); assert.ok(Object.values(cheio.ordem.docas.grupos).every((x) => String(Object.keys(x)) === 'doca'), 'o horário do arquivo não sai do servidor');
  for (const t of [...r.patio, ...r.doca, ...r.caminho]) if (t.lida) assert.equal(t.grupos.reduce((s, g) => s + g.q, 0), t.total, t.v.id);
  const c5 = r.todos.find((t) => t.v.id.endsWith('005')); assert.equal(c5.v.prevF, 'JMS'); assert.equal(c5.v.prev, c5.total, 'a quantidade da TV, da fila e da ordem é a mesma: a carga do JMS'); assert.deepEqual(cheio.dados.cargas['TSTX26000000005'], 15800);
});
test('página: usa a mesma escala, os mesmos ícones e o mesmo menu', () => { const h = fs.readFileSync(path.join(PUB, 'ordem-descarga', 'index.html'), 'utf8'); assert.match(h, /\/menu\.css[\s\S]*\/icones\.js[\s\S]*\/menu\.js/); });
