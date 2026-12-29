'use strict';
/* Módulos de indicadores: o motor (o que lê, quando relê, quem passa na frente) e as contas de cada um. */
const { test } = require('node:test'), assert = require('node:assert/strict');
const { criarModulos } = require('../servidor/modulos.js'), semmov = require('../servidor/mod/semmov.js');
class Falha extends Error { constructor(s, m) { super(m); this.status = s; } }
const passa = () => new Promise((ok) => setTimeout(ok, 5)), HOJE = '2026-03-10 09:00:00';

test('bipes do mesmo segundo ficam sempre na mesma ordem, venha como vier do JMS: chega, descarrega, ensaca, carrega, expede, problema', () => {
  const { emOrdem } = require('../servidor/empate.js'), h = '2026-12-26 08:00:00', b = (scanType, scanDate = h, extra = {}) => ({ scanDate, scanType, inputDept: 'MG CGE', ...extra });
  const l = [b('Bipe de pacote problemático'), b('bipe de expedição'), b('Digitalização de carregamento'), b('Encomenda inserida em lote'), b('Digitalização de descarga', h, { scanEmp: 'B' }), b('Digitalização de descarga', h, { scanEmp: 'A' }), b('Chegadas ao centro'), b('Digitalização de descarga', '2026-12-26 07:59:59')], certo = [7, 6, 5, 4, 3, 2, 1, 0].map((i) => l[i]);
  for (let i = 0; i < 40; i++) assert.deepEqual(l.map((x) => [Math.random(), x]).sort((x, y) => x[0] - y[0]).map((x) => x[1]).sort(emOrdem), certo);
  const E = require('../servidor/mod/extravios.js'), r = [l[6], l[4]]; assert.deepEqual([r, r.slice().reverse()].map((x) => E.rastrear(x.sort(emOrdem), '').tipo), ['descarga', 'descarga'], 'o último bipe não troca de nome a cada leitura');
});

test('motor: lê cada dia uma vez, não relê se o JMS não mudou, e a tela inicial não passa na frente', async () => {
  let t = 1e6, marca = 'a', valor = 2; const lidos = [], m = { nome: 'x', periodo: { max: 5, padrao: () => ['2026-03-08', '2026-03-09'] }, marca: async () => marca, ler: async (_, dia) => { lidos.push(dia); return { dia, n: valor }; }, partes: { p: async (_, dia) => { lidos.push('p' + dia); return { ok: 1 }; } }, adiantar: ['p'], precisa: (aba) => (aba === 'p' ? ['p'] : []), montar: ({ dias, aba }) => ({ frase: 'f', cards: [{ t: 'n', v: dias.reduce((s, d) => s + d.abrir().n, 0) }], blocos: aba === 'p' ? dias.map((d) => d.abrir('p').ok) : [] }) };
  const M = criarModulos({ api: null, agora: () => HOJE, relogio: () => t, lista: [m] }, Falha);
  assert.deepEqual(M.ver('x', { resumo: true }), { pronta: false, feito: 0, de: 2, erro: undefined }); await passa(); assert.deepEqual(lidos, [], 'só pergunta, não manda ler'); assert.equal(M.volta(), false); for (let i = 0; i < 5; i++) await passa(); assert.deepEqual([...lidos].sort(), ['2026-03-08', '2026-03-09']);
  assert.equal(M.volta(), true); await passa(); M.volta(); await passa(); assert.deepEqual(lidos.slice(2), ['p2026-03-09', 'p2026-03-08'], 'com tudo em dia, adianta a parte pesada, do dia mais novo para o mais antigo');
  const r = M.ver('x', { resumo: true }); assert.deepEqual([r.pronta, r.frase, r.cards[0].v], [true, 'f', 4]); const c = JSON.parse(M.ver('x', { aba: 'p' }).texto); assert.deepEqual(c.tela.blocos, [1, 1]); assert.equal(M.ver('x', { aba: 'p', v: c.v }).igual, true);
  let n = lidos.length; const anda = async (min) => { t += min * 60e3; for (let i = 0; i < 6; i++) { M.volta(); await passa(); } }; await anda(20); assert.equal(lidos.length, n, 'perguntou de novo e o JMS não mudou: não relê'); marca = 'b'; await anda(6); assert.ok(lidos.length >= n + 2, 'mudou no JMS: relê');
  valor = 3; n = lidos.length; await anda(10); assert.equal(M.ver('x', { resumo: true }).cards[0].v, 4); await anda(25); assert.equal(M.ver('x', { resumo: true }).cards[0].v, 5, 'corrigido no JMS sem mudar a contagem: a releitura inteira traz em até meia hora o que é de ontem para cá'); await anda(90); assert.equal(M.ver('x', { resumo: true }).cards[0].v, 6, 'e em até duas horas os dias anteriores');
  assert.throws(() => M.ver('nada'), { status: 404 }); for (const [de, ate] of [['2026-03-09', '2026-03-08'], ['2026-03-01', '2026-03-09'], ['2026-03-09', '2026-03-11'], ['x', '2026-03-09']]) assert.throws(() => M.ver('x', { de, ate }), { status: 400 });
});

test('motor: "hoje" vira às 22:00; relatório que o JMS só fecha por data segue o calendário; e a tela recebe qual dia é', async () => {
  let hora = '2026-03-10 21:59:59'; const faz = (nome, mais) => ({ nome, periodo: { max: 5, padrao: (h) => [h, h] }, marca: async () => 'a', ler: async (_, dia) => dia, montar: ({ hoje }) => ({ frase: hoje }), ...mais }), M = criarModulos({ api: null, agora: () => hora, relogio: () => 1e6, lista: [faz('op'), faz('data', { publicado: true, dia: 'data' })] }, Falha);
  const tela = async (n) => { M.ver(n); await passa(); await passa(); const t = JSON.parse(M.ver(n).texto).tela; return [t.de, t.hoje, t.frase, t.dia]; };
  assert.deepEqual([await tela('op'), await tela('data')], [['2026-03-10', '2026-03-10', '2026-03-10', ''], ['2026-03-10', '2026-03-10', '2026-03-10', 'data']]); hora = '2026-03-10 22:00:00';
  assert.deepEqual([await tela('op'), await tela('data')], [['2026-03-11', '2026-03-11', '2026-03-11', ''], ['2026-03-10', '2026-03-10', '2026-03-10', 'data']]); assert.throws(() => M.ver('data', { de: '2026-03-11', ate: '2026-03-11' }), { status: 400 });
});

test('motor: na publicação, módulo mudado sem mudar a versão abre com o que já tinha e relê; versão nova recomeça; dado antigo que não serve é relido', async () => {
  const feitos = [], faz = (nome, v, mais) => ({ nome, periodo: { vivo: true }, marca: async () => 'a', ler: async () => { feitos.push(nome + v); return { v }; }, montar: ({ dias }) => { const d = dias[0].abrir(); if (nome === 'quebra' && v === 'B' && d.v === 'A') throw new Error('dado antigo'); return { frase: d.v }; }, ...mais });
  const cria = (l) => criarModulos({ api: null, agora: () => HOJE, relogio: () => 1e6, lista: l }, Falha), nomes = ['igual', 'mudou', 'versao', 'quebra'], A = cria(nomes.map((n) => faz(n, 'A'))); for (const n of nomes) A.ver(n); for (let i = 0; i < 6; i++) await passa();
  const B = cria(nomes.map((n) => faz(n, 'B', n === 'versao' ? { versao: 2 } : {}))); for (const x of [...A.sair((m) => m.nome + '1')]) B.entrar(JSON.parse(JSON.stringify(x), (k, v) => (v && v.type === 'Buffer' ? Buffer.from(v.data) : v)), (m) => m.nome + (m.nome === 'igual' ? '1' : '2')); feitos.length = 0;
  const f = (n) => { const r = B.ver(n); return r.texto ? JSON.parse(r.texto).tela.frase : 'lendo'; }; assert.deepEqual(nomes.map(f), ['A', 'A', 'lendo', 'lendo'], 'só a versão nova e o que não serve esperam'); for (let i = 0; i < 8; i++) await passa(); assert.deepEqual(nomes.map(f), ['A', 'B', 'B', 'B']); assert.deepEqual(feitos.sort(), ['mudouB', 'quebraB', 'versaoB']);
});

test('motor: a tela é montada uma vez só e guardada comprimida; muda de hora sem montar de novo', async () => {
  let t = 1e6, hora = HOJE, vezes = 0; const m = { nome: 'x', periodo: { vivo: true }, marca: async () => 'a', ler: async () => ({ n: 7 }), montar: ({ dias }) => { vezes++; return { frase: 'f', cards: [], blocos: [dias[0].abrir().n] }; } }, M = criarModulos({ api: null, agora: () => hora, relogio: () => t, lista: [m] }, Falha);
  M.ver('x'); await passa(); await passa(); const a = M.ver('x'); assert.equal(M.ver('x'), a, 'a mesma resposta serve para todos'); const v = JSON.parse(a.texto).v; a.texto = null; a.gz = 'pronta'; assert.equal(M.ver('x').gz, 'pronta'); assert.equal(vezes, 1);
  t += 60e3; hora = '2026-03-10 09:01:00'; M.volta(); await passa(); await passa(); const b = JSON.parse(M.ver('x').texto); assert.deepEqual([b.lidoEm, b.v, b.tela.blocos, vezes], [hora, v, [7], 1]);
});

test('motor: conferir se mudou não espera a leitura longa dos outros', async () => {
  let t = 1e6, solta, vezes = 0, marca = 'a', lidas = 0; const curto = { nome: 'curto', periodo: { vivo: true }, marca: async () => { vezes++; return marca; }, ler: async () => ++lidas, montar: () => ({ frase: 'f' }) }, longo = { nome: 'longo', periodo: { max: 5, padrao: () => ['2026-03-07', '2026-03-09'] }, marca: async () => 'a', ler: () => new Promise((ok) => { solta = ok; }), montar: () => ({ frase: 'g' }) };
  const M = criarModulos({ api: null, agora: () => HOJE, relogio: () => t, lista: [curto, longo] }, Falha); M.ver('curto'); await passa(); await passa(); assert.equal(vezes, 1); M.ver('longo'); await passa(); assert.equal(M.estado().lendo, 2);
  t += 31e3; M.ver('curto'); await passa(); assert.equal(vezes, 2, 'conferiu com as duas vagas de leitura ocupadas'); assert.equal(lidas, 1); marca = 'b'; t += 31e3; M.ver('curto'); await passa(); await passa(); assert.equal(lidas, 2, 'mudou: releu sem esperar vaga'); solta(1);
});

test('motor: a aba curta de um não espera todos os dias da aba longa de outro', async () => {
  const solta = [], lidos = [], faz = (nome) => ({ nome, periodo: { max: 5, padrao: () => ['2026-03-06', '2026-03-09'] }, marca: async () => 'a', ler: (_, dia) => { lidos.push(nome + dia.slice(8)); return new Promise((ok) => solta.push(ok)); }, montar: () => ({ frase: 'f' }) }), M = criarModulos({ api: null, agora: () => HOJE, relogio: () => 1e6, lista: [faz('longa'), faz('curta')] }, Falha);
  M.ver('longa'); M.ver('curta', { de: '2026-03-09', ate: '2026-03-09' }); await passa(); assert.deepEqual(lidos, ['longa06', 'longa07']); solta[0](1); await passa(); await passa(); assert.equal(lidos[2], 'curta09');
});

test('motor: leitura incompleta é refeita sozinha, com espera cada vez maior, mesmo sem mudar no JMS', async () => {
  let t = 1e6, lidos = 0, faltam = 3; const m = { nome: 'x', periodo: { vivo: true }, marca: async () => 'a', ler: async () => { lidos++; return { faltam }; }, montar: ({ dias }) => ({ frase: dias[0].abrir().faltam + ' a menos' }) }, M = criarModulos({ api: null, agora: () => HOJE, relogio: () => t, lista: [m] }, Falha), anda = async (min) => { t += min * 60e3; M.volta(); for (let i = 0; i < 4; i++) await passa(); return lidos; };
  assert.equal(await anda(0), 1); assert.equal(await anda(4), 1); assert.equal(await anda(2), 2, 'refez aos 5 minutos'); assert.equal(await anda(6), 2); faltam = 9; assert.equal(await anda(5), 3); assert.equal(M.ver('x').texto.includes('3 a menos'), true, 'a nova veio pior: fica a anterior'); faltam = 0; assert.equal(await anda(21), 4); assert.equal(await anda(25), 4, 'completa: não insiste'); assert.equal(await anda(10), 5, 'completa: relida inteira de tempos em tempos');
});

test('leitura longa: a consulta que o JMS não respondeu é refeita, sem perder as outras; token recusado não insiste', async () => {
  const { insistir } = require('../servidor/relatorios.js'), falha = (status) => Object.assign(new Error('x'), { status }), conta = (l) => { let n = 0; const f = insistir(async () => { const e = l[n++]; if (e) throw falha(e); return n; }, 0); return f; };
  assert.equal(await conta([502, 502, 0])(), 3); assert.equal(await conta([504, 0])(), 2); await assert.rejects(conta([502, 502, 502, 502, 0])(), { status: 502 }); await assert.rejects(conta([504, 504, 0])(), { status: 504 }); await assert.rejects(conta([401, 0])(), { status: 401 });
});

test('motor: falha do JMS aparece na tela de quem espera; token recusado pede token', async () => {
  let t = 1e6, status = 502; const m = { nome: 'x', periodo: { vivo: true }, marca: async () => 'a', ler: async () => { throw Object.assign(new Error('fora do ar'), { status }); }, montar: () => ({}) }, M = criarModulos({ api: null, agora: () => HOJE, relogio: () => t, lista: [m] }, Falha);
  M.ver('x'); await passa(); await passa(); assert.equal(M.ver('x').passos[0].erro, 'fora do ar'); status = 401; t += 60e3; M.ver('x'); await passa(); await passa(); assert.throws(() => M.ver('x'), { status: 401 });
});

test('sem movimento: cada pacote entra num lugar só, e as partes somam o total', () => {
  const r = (operateType, scanName, nextStation, over, mais) => ({ billcode: '888000000000', operateType, scanName, nextStation, overType: `Exceed ${over} day`, operateTime: '2026-03-08 14:00:00', operateUser: '', ...mais });
  const casos = [[r('Bipe de expedição', 'SP GRU', 'MG CGE', 2), 'caminho'], [r('Chegadas ao centro', 'MG CGE', '', 1), 'recebido'], [r('Digitalização de descarga', 'MG CGE', '', 8), 'recebido'], [r('Encomenda inserida em lote', 'MG CGE', 'F X', 3), 'ensacado'], [r('Bipe de pacote problemático', 'MG CGE', '', 15), 'tratativa'], [r('Bipe de pacote problemático', 'F Y', '', 1), 'fora'], [r('Entrega', 'F Y', '', 1), 'outro']];
  for (const [x, f] of casos) assert.equal(semmov.fluxo(x), f, x.operateType); const l = casos.map(([x], i) => semmov.compacta({ ...x, billcode: String(888000000000 + i) })); assert.deepEqual(l.map((x) => x[2]), [2, 1, 8, 3, 15, 1, 1]);
  const t = semmov.montar({ dias: [{ dia: 'agora', abrir: () => ({ l, v: [], em: '2026-03-10 08:00:00', faltam: 0 }) }], aba: '', f: {}, hoje: '2026-03-10', agora: HOJE, ctx: {} }), v = Object.fromEntries(t.cards.map((c) => [c.t, c.v])), onde = t.blocos.find((b) => b.t === 'Onde está parado');
  assert.deepEqual([v['Sem movimento'], v['Parado no CGE'], v['A caminho do CGE'], v['Parado fora'], v['7 dias ou mais']], [7, 4, 1, 1, 2]); assert.equal(onde.l.reduce((s, x) => s + x[2], 0), 7); assert.equal(onde.tot[2], 7);
});

const { scsc, schub } = require('../servidor/mod/prazos.js'), P = (d, h) => `2026-03-${d} ${h}:00`, abre = (D) => ({ dias: [{ dia: '2026-03-08', abrir: () => JSON.parse(JSON.stringify(D)) }], de: '2026-03-08', ate: '2026-03-08', hoje: '2026-03-10', agora: HOJE, ctx: {} });
test('prazo SC-SC: a causa é a primeira etapa que passou do corte', () => {
  const r = (x) => ({ billCode: '888000000000', arriveShipmentNo: 'V1', startTime: P('08', '11:00'), plannedArrivalTime: P('08', '08:00'), actualArrivalTime: P('08', '08:10'), arrivalScanTime: P('08', '09:00'), sendTime: P('08', '10:00'), actualDispatchTime: P('08', '11:30'), sendShipmentNo: 'S9', nextStation: 'MG X', untimelycause: 'Fora do prazo', ...x }), V = { V1: ['LINHA', 'SP Y', P('08', '08:00'), P('08', '08:10'), P('08', '08:30'), '', '', '', ''] };
  const S = [{ id: 'S1', n: 'SAI-1', d: 'MG X', plan: P('08', '12:00'), real: P('08', '12:05') }, { id: 'S2', n: 'SAI-2', d: 'MG X', plan: P('08', '13:00'), real: '', cancelada: true }], c = (x, v = V, s = S) => scsc.causaSc(r(x), v, s);
  assert.equal(c({}).c, 'saida'); assert.equal(c({ arrivalScanTime: P('08', '12:00') }).c, 'descarga'); assert.equal(c({ actualArrivalTime: '', arrivalScanTime: P('08', '12:00'), untimelycause: 'Sem horário de chegada' }).c, 'semChegada'); assert.equal(c({ startTime: '' }).c, 'semHora');
  const a = c({ sendTime: P('08', '14:00') }); assert.equal(a.c, 'perdeu'); assert.deepEqual(a.perdidas, ['SAI-1'], 'viagem cancelada não conta como perdida'); assert.equal(c({ sendTime: P('08', '11:30') }).c, 'semViagem'); assert.equal(c({ sendTime: P('08', '14:00') }, V, []).t, 'T1');
  const tarde = { V1: ['LINHA', 'SP Y', P('08', '08:00'), P('08', '15:00'), '', '', '', '', ''] }; assert.equal(c({ arrivalScanTime: P('08', '16:00') }, tarde).c, 'veiculo'); assert.equal(c({ arrivalScanTime: P('08', '16:00'), plannedArrivalTime: P('08', '14:00') }, tarde).c, 'plano');
});
test('prazo SC-HUB: causa na ordem do caminho, e as abas contam o mesmo total do JMS', () => {
  const r = (x) => ({ waybillNo: '888000000000', arrivalShipmentNo: 'V1', bulkTime: P('08', '20:00'), plannedArrivalTime: P('08', '08:00'), actualArrivalTime: P('08', '08:10'), systemArrivalTime: P('08', '08:10'), arrivalScanTime: P('08', '10:00'), dispatchTime: P('09', '02:00'), isTimely: 'Fora do prazo', ...x }), v = (des) => ({ V1: ['L', 'O', '', P('08', '08:10'), des, '', '', '', ''] }), c = (x, V = v(P('08', '09:00'))) => schub.causaHub(r(x), V)[0];
  assert.equal(c({}), 'retencao'); assert.equal(c({ dispatchTime: P('09', '11:00') }), 'parado'); assert.equal(c({ arrivalScanTime: P('08', '21:00') }), 'descarga'); assert.equal(c({ arrivalScanTime: P('08', '23:00') }, v(P('08', '22:00'))), 'deslacre'); assert.equal(c({ bulkTime: null }), 'semHora'); assert.equal(c({ actualArrivalTime: null, systemArrivalTime: null }, {}), 'semChegada'); assert.equal(c({ isTimely: 'Sem rota secundária' }), 'semRota');
  assert.equal(schub.fase(['', '', P('08', '08:00'), P('08', '10:00'), '', '', P('07', '20:00'), P('07', '21:00'), '']), 'Saiu atrasado e atrasou na estrada'); assert.equal(schub.fase(['', '', P('08', '08:00'), P('08', '08:20'), '', '', P('07', '20:00'), P('07', '20:10'), '']), 'No horário'); assert.equal(schub.fase(['', '', P('08', '08:00'), P('08', '05:00'), '', '', P('07', '20:00'), P('07', '14:00'), '']), 'No horário', 'saiu cedo, demorou mais e ainda chegou antes do plano');
  const D = { tot: 100, fora: 9, sem: 1, faltam: 0, V: v(''), G: [['V1', P('08', '20:00'), 'deslacre', 'T1', 3, 'O', '', 6, 3000], ['V1', P('08', '22:00'), 'parado', 'T3', 5, 'O', '', 3, 6000], ['', '', 'semRota', 'T2', 6, 'O', 'L2', 1, 0]], P: [['DC A', 'deslacre', 'T1', 6, 3000], ['DC B', 'parado', 'T3', 3, 6000], ['DC B', 'semRota', 'T2', 1, 0]], O: [['Loja', 'deslacre', 'T1', 6, 3000], ['Loja', 'parado', 'T3', 3, 6000], ['Loja', 'semRota', 'T2', 1, 0]], H: { 2: 10 }, L: [], porV: { V1: 40 }, porP: { 'DC A': 20, 'DC B': 30 } };
  const t = schub.montar({ ...abre(D), aba: '', f: {} }), k = Object.fromEntries(t.cards.map((x) => [x.t, x.v])); assert.deepEqual([k.Expedidos, k['Saíram no prazo'], k['Fora do prazo'], k['Sem rota']], [100, 90, 9, 1]); assert.equal(k['No prazo'], 90 / 99);
  const plano = (b) => b.flatMap((x) => (x.k === 'dupla' ? plano(x.l) : [x])), tabela = (aba, nome, f = {}) => plano(schub.montar({ ...abre(D), aba, f }).blocos).find((b) => b.t === nome); for (const [aba, nome, col] of [['', 'Por que saiu fora do prazo', 2], ['cortes', 'Horário de corte', 1], ['veiculos', 'Viagens que trouxeram os pacotes', 3], ['paradas', 'Próxima parada', 1], ['paradas', 'Origem do pedido', 1]]) assert.equal(tabela(aba, nome).l.reduce((s, x) => s + x[col], 0), 10, nome);
  assert.equal(tabela('paradas', 'Próxima parada').l[0][3][0], 14 / 20); assert.equal(tabela('paradas', 'Próxima parada', { turno: 'T1' }).l.length, 1);
});

const { recebimento, expedicao } = require('../servidor/mod/faltas.js'), blocosDe = (b) => b.flatMap((x) => (x.k === 'dupla' ? blocosDe(x.l) : [x])), doBloco = (t, nome) => blocosDe(t.blocos).find((b) => b.t === nome), somaCol = (b, i) => b.l.reduce((s, r) => s + (Array.isArray(r[i]) ? r[i][0] : r[i]), 0), partes = (o) => ({ dias: [{ dia: '2026-03-08', abrir: (p = '') => JSON.parse(JSON.stringify(o[p])) }], de: '2026-03-08', ate: '2026-03-08', hoje: '2026-03-10', agora: HOJE, ctx: {} });
test('falta de bipe no recebimento: a viagem é a última que carregou para o CGE, e a saca igual na vinda e na ida é saca fechada', () => {
  const c = (inputDept, para, hora, viagem, saca) => ({ inputDept, upOrNextStation: para, scanDate: P('08', hora), transferCode: viagem, belongNo: saca }), sai = c('MG CGE', 'DC A', '15:00', 'V9', 'BR1');
  assert.deepEqual(recebimento.vinda([c('SP Y', 'MG CGE', '02:00', 'V1', 'BR1'), sai], P('08', '15:00')), ['SP Y', 'V1', P('08', '02:00'), 'BR1', 'BR1', 'fechada', 'V9']); assert.equal(recebimento.vinda([c('SP Y', 'MG CGE', '02:00', 'V1', 'BR7'), sai], P('08', '15:00'))[5], 'trocou'); assert.equal(recebimento.vinda([c('SP Y', 'MG CGE', '02:00', 'V1', ''), { ...sai, belongNo: '' }], P('08', '15:00'))[5], 'solto');
  assert.equal(recebimento.vinda([sai, c('SP Y', 'MG CGE', '18:00', 'V2', 'BR1')], P('08', '15:00'))[5], 'semVinda', 'carregamento para o CGE depois da saída não é a vinda');
  const l = [['888000000000', P('08', '15:00'), 'DC A', 'Loja'], ['888000000001', P('08', '15:01'), 'DC A', 'Loja'], ['888000000002', P('08', '16:00'), 'DC B', 'Loja']], v = { l: [['SP Y', 'V1', '', 'BR1', 'BR1', 'fechada', 'V9'], ['SP Y', 'V1', '', 'BR1', 'BR1', 'fechada', 'V9'], ['', '', '', '', '', 'semVinda', 'V9']], V: { V1: ['LINHA', 'SP Y', '', P('08', '04:00'), P('08', '05:30'), '', '', '', ''] } };
  const D = { '': { of: { base: 100, rec: 3, exp: 1 }, l, faltam: 0 }, vinda: v }, t = recebimento.montar({ ...partes(D), aba: '', f: {} }); assert.equal(t.cards[0].v, 0.03); assert.equal(doBloco(t, 'Turno que recebeu').l.find((x) => x[0] === 'T3')[1], 2, 'turno do deslacre'); assert.equal(somaCol(doBloco(t, 'Como o pacote passou'), 1), 3);
  const s = doBloco(recebimento.montar({ ...partes(D), aba: 'sacas', f: {} }), 'Sacas que passaram sem bipe'); assert.deepEqual([s.l.length, s.l[0][1]], [1, 2]); assert.equal(recebimento.montar({ ...partes({ ...D, '': { ...D[''], of: { base: 0, rec: 3, exp: 1 } } }), aba: '', f: {} }).cards[0].v, null, 'sem o total do JMS não tem %');
  for (const m of [recebimento, expedicao]) assert.equal(m.montar({ ...partes({ '': D[''] }), dias: [{ dia: '2026-03-08', abrir: (p) => { if (p) throw new Error('pediu a parte'); return D['']; } }], aba: '', f: {}, resumo: true }).cards.length, 3, 'o cartão do Início não depende da parte pesada');
});
test('falta de bipe na expedição: o que aconteceu depois da descarga', () => {
  const b = (inputDept, scanType, hora, mais) => ({ inputDept, scanType, scanDate: P('08', hora), ...mais }), d = b('MG CGE', 'Digitalização de descarga', '10:00'), fim = (h) => expedicao.destino(h, P('08', '10:00'));
  assert.equal(fim([d])[8], 'aqui'); assert.equal(fim([d, b('F X', 'bipe de recebimento', '20:00')])[8], 'apareceu'); assert.equal(fim([d, b('F X', 'bipe de recebimento', '20:00'), b('F X', 'assinatura de encomenda', '22:00')])[8], 'entregue'); assert.equal(fim([d, b('MG CGE', 'Digitalização de carregamento', '18:00')])[8], 'depois');
  const x = fim([d, b('MG CGE', 'Encomenda inserida em lote', '10:05', { belongNo: 'BR2' }), b('F X', 'bipe de recebimento', '20:00', { transferCode: 'V5' }), b('MG CGE', 'Encomenda inserida em lote', '23:00', { belongNo: 'BR3' })]); assert.deepEqual([x[0], x[2], x[4], x[6]], ['Encomenda inserida em lote', 'BR2', 'F X', 'V5'], 'o que houve no CGE depois de aparecer fora não conta');
  const linha = (n, dia) => [n, P(dia, '10:00'), '', '', 'CLIENTE', ''], onde = ['Digitalização de descarga', P('08', '10:00'), '', '', '', '', '', '', 'aqui'], dia = (d, of, ns) => ({ dia: '2026-03-' + d, abrir: (p = '') => (p ? { l: ns.map(() => onde) } : { l: ns.map((n) => linha(n, d)), of, faltam: 0 }) }), ver = (...dias) => expedicao.montar({ dias, de: '2026-03-07', ate: '2026-03-08', hoje: '2026-03-10', agora: HOJE, aba: 'geral', f: {}, ctx: {} });
  const D7 = dia('07', { base: 200, exp: 3 }, ['1', '2', '3']), frase = (t) => blocosDe(t.blocos).find((q) => q.k === 'frases' || (q.l && typeof q.l[0] === 'string')).l[0], t1 = ver(D7), t2 = ver(D7, dia('08', { base: 0, exp: 2 }, ['4', '5']));
  assert.match(frase(t1), /^3 pacotes .*, 1,50% dos que deviam ter\.$/); assert.deepEqual(doBloco(t1, 'Dia a dia').tot, ['Período', 200, 3, 0.015]);
  assert.match(frase(t2), /^5 pacotes .*\. Sem 08\/03, são 3 dos 200 que deviam ter: 1,50%\.$/, 'dia sem a base do JMS: a divisão que aparece tem de fechar'); assert.deepEqual(doBloco(t2, 'Dia a dia').tot, ['Sem 08/03', 200, 3, 0.015]);
});

const { sacas } = require('../servidor/mod/sacas.js'), { triagem } = require('../servidor/mod/triagem.js'), { matriz } = require('../servidor/mod/matriz.js');
test('sacas: só entram as unidades da lista do dia, com a grafia exata', () => {
  const u = { corte: '2026-03-08', nova: ['A', 'B'], antiga: ['A'] }; assert.deepEqual([...sacas.listaDe(u, '2026-03-07')], ['A']); assert.deepEqual([...sacas.listaDe(u, '2026-03-08')], ['A', 'B']);
  const r = (openSiteName, chipNo, hora, portName = '进港') => sacas.linha({ packageCode: 'BR' + hora, scanDateTime: P('08', hora), openSiteName, packageQty: 9, chipNo, portName }), l = [r('A', '1', '07:00'), r('B', '', '14:00', '出港'), r('b', '1', '15:00'), r('C', '', '23:00')], ver = (aba, f = {}) => sacas.montar({ ...partes({ '': { l, faltam: 0 }, rafia: { 'BR14:00': 'EQUIPAMENTO' }, quem: {} }), ctx: { unidades: u }, aba, f });
  const k = Object.fromEntries(ver('').cards.map((c) => [c.t, c.v])); assert.deepEqual([k['% com chip'], k['Sacas para autorizadas'], k['Com chip'], k['Ráfia']], [0.5, 2, 1, 1]); assert.equal(somaCol(doBloco(ver('destinos'), 'Destinos fora da lista'), 1), 2); assert.deepEqual(doBloco(ver('rafias'), 'Ráfias para unidades autorizadas').l.map((x) => [x[2], x[5], x[6]]), [['T2', 'Saída', 'EQUIPAMENTO']]); assert.equal(ver('', { turno: 'T3' }).cards[1].v, 0);
});
test('sacas: o JMS só filtra por data, então o dia da operação sai das duas datas, separadas às 22:00', async () => {
  const pedidos = [], r = (d, hora) => ({ packageCode: 'BR' + d + hora, scanDateTime: P(d, hora), openSiteName: 'A', packageQty: 1, chipNo: '1', portName: '进港' }), base = { '07': ['21:59', '22:00', '23:30'], '08': ['05:00', '21:59', '22:00'] };
  const api = async (n, c) => { const d = c.startTime.slice(8, 10), l = (base[d] || []).map((h) => r(d, h)); pedidos.push(d); return { total: l.length, records: c.current > 1 ? [] : l.slice(0, c.size) }; }, d = await sacas.ler(api, '2026-03-08', () => {});
  assert.deepEqual(d.l.map((x) => x[1].slice(8, 16)), ['07 22:00', '07 23:30', '08 05:00', '08 21:59']); assert.equal(await sacas.marca(api, '2026-03-08'), '3|3'); assert.deepEqual([...new Set(pedidos)].sort(), ['07', '08']);
});
test('triagem errada: conta o erro deste centro, e a taxa geral do JMS fica à parte', () => {
  assert.equal(triagem.tipoDe('末端人为错分一错扫|Erro humano'), 22); assert.equal(triagem.tipoDe('交叉带/翻板机错用包牌|x'), 23); assert.equal(triagem.tipoDe('交叉带飘格|x'), 31);
  const t0 = Object.fromEntries([...Object.keys(triagem.TIPO), ...Object.keys(triagem.FORA)].map((k) => [k, 0])), l = [['888000000000', 22, P('08', '14:00'), 'DC A', '', '', '', '', 'F B', '', 'BR1', 1, '', 'Loja', ''], ['888000000001', 31, P('08', '23:00'), 'DC A', '', '', '', '', 'F C', '', '', 0, '', 'Loja', '']], t = triagem.montar({ ...partes({ '': { of: { base: 1000, daqui: 2, todos: 700, t: { ...t0, 22: 1, 31: 1, 43: 698 } }, l, faltam: 0 } }), aba: '', f: {} });
  assert.equal(t.cards[0].v, 0.002); assert.equal(t.cards[2].v, 1); assert.deepEqual(doBloco(t, 'Dia a dia').l[0].slice(4), [1, 1, 0]); assert.equal(somaCol(doBloco(t, 'Tipo de erro'), 1), 2);
});
test('indicadores da matriz: período é soma ÷ soma, estoque é média, e dia sem número não vira zero', async () => {
  const i = (id) => matriz.LISTA.find((x) => x.id === id); assert.equal(matriz.juntar(i('scsc'), [[90, 100, {}], [10, 100, {}], null]).v, 0.5); assert.equal(matriz.juntar(i('recebido'), [[10, null, {}], [30, null, {}]]).v, 20); assert.equal(matriz.juntar(i('volume'), [[10, null, {}], [30, null, {}]]).v, 40); assert.equal(matriz.juntar(i('scsc'), [null]), null);
  const r = { faltaResumo: { sumBillcode: 30, billcodeArrive: 0, billcodeOut: 30 }, saidaTronco: { startcentercode: '53102', '8_total': 4, '8_isnotpunctuality': 1 } }, marcas = { hub: { '': 100, 2: 7, 3: 5 }, sc: { 3: 9, 4: 1, 2: 4 } }, janelas = [], ate = [], prazo = (n, c) => { const hub = n === 'hubDetalhe', p = hub ? c.startTime1 : Object.values(c).find((x) => /^\d{4}-.* 22:00:00$/.test(x)); if (hub && / 14:00:00$/.test(p)) { ate.push(c.endTime1); return { total: 3, records: [] }; } janelas.push(p); return { total: hub ? marcas.hub[c.isTimely || ''] : marcas.sc[c.arrivalTimely], records: [] }; }, d = await matriz.lerDia(async (n, c) => { if (n === 'pesagem') throw new Error('x'); if (/^(hub|sc)Detalhe$/.test(n)) return prazo(n, c); return { total: 1, records: r[n] ? [r[n]] : [] }; }, '2026-03-08');
  assert.equal(d.val.faltaexp, null, 'total igual às faltas: o JMS não publicou'); assert.deepEqual(d.val.scsc.slice(0, 2), [9, 10]); assert.deepEqual(d.val.schub.slice(0, 2), [88, 95], 'sem rota fica fora da divisão'); assert.deepEqual([janelas.length, ...new Set(janelas)], [6, '2026-03-07 22:00:00'], 'os prazos contam das 22:00 da véspera'); assert.deepEqual(d.val.saidaPri.slice(0, 2), [3, 4]); assert.deepEqual(d.erros, ['peso']);
});

test('saída de veículos: o dia começa às 22:00 da véspera, atraso sem tolerância, e a causa na ordem do pátio', () => {
  const S = require('../servidor/mod/saidas.js'), AG = '2026-03-10 09:00:00', v = (m) => ({ id: 'X1', nome: 'CGE-AAA', linha: 'CGE-AAA', t: 'S', st: 2, para: 'DC AAA', serve: [], plan: '2026-03-09 22:00:00', saiu: '', ini: '', fim: '', ole: '', lac: '', chk: '', pa: '', cheg: '', des: '', desc: '', q: 0, fora: [], ...m });
  assert.deepEqual([S.diaDe('2026-03-10 21:59:59'), S.diaDe('2026-03-10 22:00:00')], ['2026-03-10', '2026-03-11']);
  const cheio = { ini: '2026-03-09 20:00:00', fim: '2026-03-09 21:30:00', lac: '2026-03-09 21:40:00' }, a = (m) => S.analisa(v(m), AG);
  assert.deepEqual([a({ ...cheio, saiu: '2026-03-09 22:00:00' }).noHorario, a({ ...cheio, saiu: '2026-03-09 22:00:01' }).saiuTarde], [true, true]);
  const c = (m) => a({ ...cheio, saiu: '2026-03-09 23:30:00', ...m }).c; assert.deepEqual([c({}), c({ lac: '2026-03-09 22:40:00' }), c({ lac: '' }), c({ fim: '2026-03-09 22:10:00' }), c({ ini: '2026-03-09 22:05:00', fim: '2026-03-09 23:00:00' }), c({ saiu: '2026-03-10 11:00:00' })], ['saida', 'lacre', 'semLacre', 'bipe', 'inicio', 'baixa']);
  const s = (m, ag = AG) => S.situacao(v(m), ag)[0]; assert.equal(s({ st: 5 }), 'cancelada'); assert.equal(s({ cheg: '2026-03-10 01:00:00' }), 'destino'); assert.equal(s({ saiu: '2026-03-09 22:05:00' }), 'estrada'); assert.equal(s({ lac: cheio.lac }), 'lacrada'); assert.equal(s({ lac: cheio.lac }, '2026-03-10 11:00:00'), 'semSaida', 'mais de 12 h depois da hora'); assert.equal(s({ ini: '2026-03-10 08:00:00', fim: '2026-03-10 08:50:00', q: 9 }), 'carregando'); assert.equal(s({ ini: '2026-03-10 07:00:00', fim: '2026-03-10 08:00:00', q: 9 }), 'parada'); assert.equal(s({ chk: '2026-03-09 21:00:00' }), 'espera'); assert.equal(s({}), 'fora');
});

test('saída de veículos: cada linha do cadastro pega uma viagem só', () => {
  const S = require('../servidor/mod/saidas.js'), l = (nome, hora, m) => ({ nome, tipo: 'S', para: 'DC ' + nome, serve: ['DC ' + nome], hora, ini: '', fim: '', dias: '', ...m }), v = (id, linha, plan, m) => ({ id, linha, nome: linha + '(1)', para: 'DC ' + linha, serve: [], plan, st: 2, ...m });
  const r = S.linhasDoDia([l('AAA', '22:00'), l('BBB', '02:00'), l('CCC', '15:00'), l('DDD', '16:00', { fim: '2026-03-08' })], [v('V1', 'AAA', '2026-03-08 22:00:00', { st: 5 }), v('V2', 'AAA', '2026-03-08 22:00:00'), v('V3', 'BBB', '2026-03-09 02:10:00')], '2026-03-09');
  assert.deepEqual(r.map((x) => [x[0], x[3], x[4]]), [['AAA', '2026-03-08 22:00:00', 'V2'], ['BBB', '2026-03-09 02:00:00', 'V3'], ['CCC', '2026-03-09 15:00:00', '']], 'a viagem viva ganha da cancelada, a das 22:00 da véspera abre o dia e linha vencida não entra');
});

test('plano de docas: o horário é do JMS, o plano só aparece ao lado, e o que difere vai para a conferência', () => {
  const D = require('../servidor/mod/docas.js'), AG = '2026-03-10 09:00:00', dias = ['2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11'], linha = (para, hora) => ({ nome: 'CGE-' + para, para, serve: [para], tipo: 'S', hora, ini: '', fim: '', dias: '' }), via = (id, para, t, m) => ({ id, nome: 'CGE-' + para, tipo: 'S', para, serve: [para], t, saiu: '', cancel: false, qtd: 0, ...m });
  const o = { falta: [], prazos: [], cargas: {}, embarques: [], linhas: [linha('DC AAA', '14:00'), linha('DC BBB', '20:00')], docas: { bases: { 'X1 -MG': { g: 'DC AAA' }, 'X2 -MG': { g: 'DC BBB' }, 'X3 -MG': { g: 'DC SEMSAIDA' } }, grupos: { 'DC AAA': { doca: '9' }, 'DC BBB': { doca: '10, 11' }, 'DC SEMSAIDA': { doca: '' } } },
    saidas: [...dias.slice(0, 2).flatMap((d) => [via('A' + d, 'DC AAA', d + ' 14:00:00', { saiu: d + ' 14:05:00' }), via('B' + d, 'DC BBB', d + ' 20:00:00', { saiu: d + ' 20:05:00' })]), via('A3', 'DC AAA', '2026-03-10 14:00:00', { qtd: 50 }), via('B3', 'DC BBB', '2026-03-10 20:00:00'), via('P1', 'DC BBB', '2026-03-08 23:00:00', { qtd: 700, tipo: 'P' })] };
  const ctx = { plano: { grupos: { 'DC AAA': { doca: '9', h: ['14:20'] }, 'DC BBB': { doca: '10-11', h: ['22:00'] }, 'DC SEMSAIDA': { doca: '', h: [] } }, seg: { 'X1 -MG': 'S1' }, linhas: { 9: '3', 10: '3', 11: '3', 12: '3', 1: 'RECEB' } } }, x = D.cruzar(o, ctx.plano, AG), g = (n) => x.grupos.find((k) => k.g === n);
  assert.deepEqual([g('DC AAA').conf, g('DC BBB').conf, g('DC SEMSAIDA').conf], ['confere', 'difere', 'sem saída']); assert.deepEqual([g('DC AAA').prox.id, g('DC BBB').prox.id], ['A3', 'B3']); assert.deepEqual(g('DC BBB').ns, [10, 11]); assert.deepEqual(x.livres, [[12, '3']], 'doca de recebimento não conta como livre'); assert.deepEqual(x.presas.map((j) => j.id), ['P1']);
  for (const aba of ['', 'bases', 'saidas', 'conferir']) { const t = D.montar({ dados: o, aba, f: {}, agora: AG, ctx }); assert.ok(t.blocos.length, aba); assert.doesNotMatch(JSON.stringify(t), /planilha|undefined|NaN/); }
  assert.match(JSON.stringify(D.montar({ dados: o, aba: 'conferir', f: {}, agora: AG, ctx }).blocos[0]), /sem saída no JMS há mais de 12 horas/); assert.equal(D.montar({ dados: o, aba: 'bases', f: { doca: '9' }, agora: AG, ctx }).blocos[0].l.length, 1);
});

test('consulta em massa: lê a lista colada de qualquer jeito, mostra todos os bipes e não leva dado pessoal', async () => {
  const C = require('../public/consulta-em-massa/regras.js'), { criarConsulta } = require('../servidor/consulta.js'); assert.deepEqual(C.lerPedidos('888000000001, 888000000002;888000000001\n"BR0000001"  abc  pedido'), ['888000000001', '888000000002', 'BR0000001']);
  for (const k of ['signUser', 'phone', 'sendCus', 'proxyContact', 'proxyAddress']) assert.ok(!(k in C.I), k);
  const bipe = (id, t, q, b) => ({ billNo: id, scanType: q, scanDate: t, inputDept: b, phone: '000', signUser: 'x', belongNo: 'BR1' }), base = [bipe('888000000001', '2026-03-09 10:00:00', '卸车扫描 Digitalização de descarga', 'MG CGE'), bipe('888000000001', '2026-03-09 08:00:00', 'Digitalização de carregamento', 'SP AAA')];
  const api = async (_, c) => { const l = base.filter((r) => c.bilNos.includes(r.billNo)); return { total: l.length, records: c.current === 1 ? l : [] }; }, ler = criarConsulta(api, Falha), { l } = await ler(['888000000001', '888000000002']);
  assert.deepEqual(l.map((x) => [x[0], x[1].length]), [['888000000001', 2], ['888000000002', 0]]); assert.equal(JSON.stringify(l).includes('"000"'), false);
  const r = C.resumir(...l[0]); assert.deepEqual([r.n, r.tipo, r.base, r.noCge, r.cge, r.saca], [2, 'Digitalização de descarga', 'MG CGE', true, 1, 'BR1']); assert.equal(C.resumir(...l[1]).n, 0);
  for (const ruim of [null, [], ['a b c d e f'], Array(31).fill('888000000001')]) await assert.rejects(ler(ruim), { status: 400 });
});
