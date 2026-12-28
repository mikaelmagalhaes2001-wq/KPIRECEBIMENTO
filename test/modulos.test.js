'use strict';
/* Módulos de indicadores: o motor (o que lê, quando relê, quem passa na frente) e as contas de cada um. */
const { test } = require('node:test'), assert = require('node:assert/strict');
const { criarModulos } = require('../servidor/modulos.js'), semmov = require('../servidor/mod/semmov.js');
class Falha extends Error { constructor(s, m) { super(m); this.status = s; } }
const passa = () => new Promise((ok) => setTimeout(ok, 5)), HOJE = '2026-03-10 09:00:00';

test('motor: lê cada dia uma vez, não relê se o JMS não mudou, e a tela inicial não passa na frente', async () => {
  let t = 1e6, marca = 'a'; const lidos = [], m = { nome: 'x', periodo: { max: 5, padrao: () => ['2026-03-08', '2026-03-09'] }, marca: async () => marca, ler: async (_, dia) => { lidos.push(dia); return { dia, n: 2 }; }, partes: { p: async (_, dia) => { lidos.push('p' + dia); return { ok: 1 }; } }, adiantar: ['p'], precisa: (aba) => (aba === 'p' ? ['p'] : []), montar: ({ dias, aba }) => ({ frase: 'f', cards: [{ t: 'n', v: dias.reduce((s, d) => s + d.abrir().n, 0) }], blocos: aba === 'p' ? dias.map((d) => d.abrir('p').ok) : [] }) };
  const M = criarModulos({ api: null, agora: () => HOJE, relogio: () => t, lista: [m] }, Falha);
  assert.deepEqual(M.ver('x', { resumo: true }), { pronta: false, feito: 0, de: 2, erro: undefined }); await passa(); assert.deepEqual(lidos, [], 'só pergunta, não manda ler'); assert.equal(M.volta(), false); for (let i = 0; i < 5; i++) await passa(); assert.deepEqual([...lidos].sort(), ['2026-03-08', '2026-03-09']);
  assert.equal(M.volta(), true); await passa(); M.volta(); await passa(); assert.deepEqual(lidos.slice(2), ['p2026-03-09', 'p2026-03-08'], 'com tudo em dia, adianta a parte pesada, do dia mais novo para o mais antigo');
  const r = M.ver('x', { resumo: true }); assert.deepEqual([r.pronta, r.frase, r.cards[0].v], [true, 'f', 4]); const c = JSON.parse(M.ver('x', { aba: 'p' }).texto); assert.deepEqual(c.tela.blocos, [1, 1]); assert.equal(M.ver('x', { aba: 'p', v: c.v }).igual, true);
  const n = lidos.length; t += 4 * 3600e3; M.volta(); await passa(); await passa(); assert.equal(lidos.length, n, 'perguntou de novo e o JMS não mudou: não relê'); marca = 'b'; t += 4 * 3600e3; M.volta(); await passa(); await passa(); assert.ok(lidos.length >= n + 2, 'mudou no JMS: relê');
  assert.throws(() => M.ver('nada'), { status: 404 }); for (const [de, ate] of [['2026-03-09', '2026-03-08'], ['2026-03-01', '2026-03-09'], ['2026-03-09', '2026-03-11'], ['x', '2026-03-09']]) assert.throws(() => M.ver('x', { de, ate }), { status: 400 });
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
