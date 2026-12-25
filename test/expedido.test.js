'use strict';
/* Página Expedido e Não Chegou: consultas de carga e descarga pelo servidor, regra de cada viagem e endereço fora das outras páginas. */
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { criarServidor } = require('../servidor/app.js'), { subir, expedicao, TOKEN } = require('./falso.js');
const PUB = path.join(__dirname, '..', 'public'), PASTA = fs.readdirSync(PUB).find((n) => n.startsWith('expedido-')), E = require(path.join(PUB, PASTA, 'core.js'));

let falso, srv, base;
before(async () => { falso = await subir(0, 5, true); srv = criarServidor({ jms: falso.url }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port; });
after(() => { falso.fechar(); srv.closeAllConnections(); srv.close(); });
const pede = async (caminho, { q, corpo } = {}, token = TOKEN) => (await fetch(base + '/api/jms/' + caminho + (q ? '?' + new URLSearchParams(q) : ''), { method: corpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token && { authToken: token }) }, body: corpo && JSON.stringify(corpo) })).json();
const api = async (caminho, rota, op) => { const j = await pede(caminho, op); assert.equal(j.code, 1, caminho + ': ' + (j.erro || j.msg)); assert.equal(falso.pedidos.at(-1).cab.routename, rota, 'a rota que a extensão mandava'); return j.data; };

test('desconsiderados: a viagem some, e a remessa ou a saca da lista sai da falta e do planejado', () => {
  const t = { id: 'V1', pernas: [{ dir: 'chega', carregado: 10, grupos: [{ destino: 'MG CGE', deslacre: '2026-12-23 08:00:00', fim: '', itens: [['a', ''], ['b', 'BR1'], ['c', 'BR1'], ['d', 'BR2']] }] }] }, sem = (...l) => E.semExpurgo(t, (x) => l.includes(x));
  assert.equal(sem('V1'), null); assert.equal(sem('z'), t); const r = sem('a', 'BR1').pernas[0]; assert.deepEqual([r.carregado, r.expurgadas, r.grupos[0].itens], [7, 3, [['d', 'BR2']]]); assert.equal(t.pernas[0].grupos[0].itens.length, 4, 'o que foi lido não muda');
});

test('lê principais e secundárias e fecha a conta de cada veículo: planejado = recebido + em descarga + não chegou', async () => {
  const hoje = E.agoraBR().slice(0, 10), l = await E.listar(api, E.somaDia(hoje, -3), hoje), casos = expedicao(); assert.deepEqual(l.map((v) => v.id).sort(), casos.map((c) => c.id).sort());
  const t = {}; for (const v of l) t[v.id] = await E.ler(api, v);
  const conta = (id) => { const p = t[id].pernas; return p.map((x) => { const c = E.conta(t[id], x); assert.equal(c.carregado, c.recebido + c.aberto + c.falta); return [x.dir, c.carregado, c.aberto, c.falta, E.linhas([{ ...t[id], pernas: [x] }])[0].sit.chave]; }); };
  assert.deepEqual(conta('DKGXTESTE1'), [['chega', 300, 40, 0, 'prazo']]); assert.deepEqual(conta('DKGXTESTE2'), [['chega', 200, 25, 0, 'alerta']]); assert.deepEqual(conta('DKGXTESTE3'), [['chega', 500, 0, 80, 'vencido']]); assert.deepEqual(conta('SRTRTESTE4'), [['chega', 150, 0, 0, 'ok']]);
  assert.deepEqual(conta('DKGXTESTE5'), [['chega', 0, 0, 0, 'transito']], 'sem deslacre fica fora da conta'); assert.deepEqual(conta('SRTRTESTE6'), [['sai', 250, 30, 0, 'prazo']]); assert.deepEqual(conta('SRTRTESTE7'), [['sai', 120, 0, 0, 'ok']]);
  assert.deepEqual(conta('DKGXTESTE9'), [['chega', 90, 30, 0, 'prazo']], 'na que passa pelo CGE, só conta o que tem o CGE como próxima parada');
  assert.deepEqual(conta('DKGXTESTE10'), [['chega', 220, 0, 12, 'concluido']], 'descarga concluída no JMS: o que falta já não chegou');
  assert.deepEqual(conta('SRTRTESTE11'), [['chega', 160, 9, 0, 'prazo']], 'secundária não traz o término no JMS'); t.SRTRTESTE11.fimPlan = casos.find((c) => c.id === 'SRTRTESTE11').fimPlanilha; assert.deepEqual(conta('SRTRTESTE11'), [['chega', 160, 0, 9, 'concluido']], 'com o término da planilha, fecha');
  assert.ok(Object.values(t).every((x) => x.completa));
  // deslacre só na planilha: fora da conta sem ela; com ela, entra e fecha com o término da planilha
  assert.deepEqual(conta('DKGXTESTE16'), [['chega', 0, 0, 0, 'transito']]); const so = casos.find((c) => c.id === 'DKGXTESTE16'); t.DKGXTESTE16 = E.comPlanilha({ ...t.DKGXTESTE16, deslPlan: so.deslPlanilha, fimPlan: so.fimPlanilha }); assert.deepEqual(conta('DKGXTESTE16'), [['chega', 130, 0, 10, 'concluido']]);
  assert.deepEqual(conta('DKGXTESTE12'), [['chega', 260, 0, 15, 'concluido']], 'concluída continua concluída depois das 5 h'); assert.deepEqual(conta('DKGXTESTE13'), [['chega', 100, 0, 20, 'concluido']], 'término antes do deslacre registrado: já terminou');
  assert.deepEqual(conta('DKGXTESTE14'), [['sai', 140, 0, 11, 'concluido']], 'saída principal: término na parada do destino'); assert.deepEqual(conta('SRTRTESTE15'), [['sai', 170, 0, 14, 'vencido']], 'saída secundária: 5 h do deslacre no destino');
  // o término é procurado até aparecer, mesmo depois das 5 h; achado, não pede as paradas de novo
  const paradas = async (id, antiga) => { const n = falso.pedidos.length, x = await E.ler(api, l.find((v) => v.id === id), antiga); return [falso.pedidos.slice(n).filter((p) => p.caminho.endsWith('/traceDetail')).length, x.pernas[0].grupos[0].fim]; };
  assert.deepEqual(await paradas('DKGXTESTE3', t.DKGXTESTE3), [1, '']); const [n, fim] = await paradas('DKGXTESTE12', t.DKGXTESTE12); assert.equal(n, 0); assert.ok(fim);
});

test('o que falta só vira "expedido e não chegou" com a descarga concluída, 5 h do deslacre ou ENC lançado', () => {
  const D = '2026-12-23 10:00:00', ve = (hora, { fim = '', plan = '', deslPlan = '', enc = 0, dir = 'chega' } = {}) => {
    const t = { id: 'X', enc, fimPlan: plan, deslPlan, pernas: [{ dir, origem: 'SP BRE', carregado: 100, grupos: [{ destino: 'MG CGE', deslacre: D, fim, itens: Array.from({ length: 7 }, (_, i) => ['r' + i]) }] }] };
    const agora = '2026-12-23 ' + hora + ':00', s = E.somar([t], dir, agora), x = E.linhas([t], agora)[0]; assert.equal(s.carregado, s.recebido + s.aberto + s.falta); assert.equal(s.prazo + s.alerta + s.concluido + s.vencido + s.enc, 7); assert.equal(s.completos + s.emDescarga + s.comFalta, 1);
    return [s.aberto, s.falta, x.sit.chave, x.sit.fase];
  };
  assert.deepEqual(ve('12:00'), [7, 0, 'prazo', 'prazo']); assert.deepEqual(ve('14:30'), [7, 0, 'alerta', 'alerta']); assert.deepEqual(ve('14:59'), [7, 0, 'alerta', 'alerta']); assert.deepEqual(ve('15:00'), [0, 7, 'vencido', 'vencido']);
  assert.deepEqual(ve('12:00', { fim: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'prazo']); assert.deepEqual(ve('14:40', { fim: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'alerta'], 'concluído com falta segue com o cronômetro e o alerta até lançar o ENC');
  assert.deepEqual(ve('17:00', { fim: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'vencido'], 'passar das 5 h não desfaz a conclusão'); assert.deepEqual(ve('17:00', { plan: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'vencido']);
  assert.deepEqual(ve('12:00', { plan: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'prazo']); assert.deepEqual(ve('12:00', { enc: 1 }), [0, 7, 'enc', undefined]);
  assert.deepEqual(ve('12:00', { fim: '2026-12-23 09:00:00' }), [0, 7, 'concluido', 'prazo'], 'o término do JMS vale mesmo com o deslacre registrado depois'); assert.deepEqual(ve('12:00', { plan: '2026-12-23 09:00:00' }), [7, 0, 'prazo', 'prazo'], 'na planilha, término antes do deslacre é erro de digitação'); assert.deepEqual(ve('12:00', { plan: '2026-12-23 13:00:00' }), [7, 0, 'prazo', 'prazo'], 'término no futuro também');
  assert.deepEqual(ve('12:00', { plan: '2026-12-23 09:20:00', deslPlan: '2026-12-23 08:10:00' }), [0, 7, 'concluido', 'prazo'], 'deslacre do JMS atrasado: vale o término que combina com o deslacre da própria planilha'); assert.deepEqual(ve('12:00', { plan: '2026-12-23 07:00:00', deslPlan: '2026-12-23 08:10:00' }), [7, 0, 'prazo', 'prazo'], 'término antes dos dois deslacres é erro');
  const sai = (hora, op) => ve(hora, { dir: 'sai', ...op }); assert.deepEqual(sai('10:30'), [7, 0, 'prazo', undefined]); assert.deepEqual(sai('14:40'), [7, 0, 'prazo', undefined], 'na expedição não há pré-alerta'); assert.deepEqual(sai('15:00'), [0, 7, 'vencido', undefined]);
  assert.deepEqual(sai('11:00', { fim: '2026-12-23 10:50:00' }), [0, 7, 'concluido', undefined]); assert.deepEqual(sai('11:00', { plan: '2026-12-23 10:50:00', enc: 1 }), [7, 0, 'prazo', undefined], 'planilha e ENC são do recebimento');
});

test('o deslacre da planilha só vale no que chega, sem deslacre no JMS e com horário possível', () => {
  const agora = '2026-12-23 12:00:00', ve = (deslPlan, { desl = '', dir = 'chega', fimPlan = '' } = {}) => {
    const t = { id: 'X', saida: '2026-12-23 04:00:00', deslPlan, fimPlan, pernas: [{ dir, origem: 'SP BRE', carregado: 100, grupos: [{ destino: 'MG CGE', deslacre: desl, fim: '', itens: [['r1'], ['r2']] }] }] }, x = E.comPlanilha(t, agora), c = E.conta(x, x.pernas[0], agora);
    assert.equal(t.pernas[0].grupos[0].deslacre, desl, 'a viagem lida do JMS não muda'); return [c.deslacre, c.deslPlanilha, c.aberto, c.falta];
  };
  assert.deepEqual(ve('2026-12-23 09:48:00'), ['2026-12-23 09:48:00', true, 2, 0]); assert.deepEqual(ve('2026-12-23 09:48:00', { fimPlan: '2026-12-23 11:42:00' }), ['2026-12-23 09:48:00', true, 0, 2]); assert.deepEqual(ve('2026-12-23 06:30:00'), ['2026-12-23 06:30:00', true, 0, 2], '5 h do deslacre da planilha também fecham');
  assert.deepEqual(ve('2026-12-23 09:48:00', { desl: '2026-12-23 10:00:00' }), ['2026-12-23 10:00:00', false, 2, 0], 'o do JMS manda');
  for (const [d, op] of [['', {}], ['2026-12-23 13:00:00', {}], ['2026-12-23 03:00:00', {}], ['2026-12-23 09:48:00', { dir: 'sai' }]]) assert.deepEqual(ve(d, op), ['', false, 0, 0]);
  const v = (deslPlan) => ({ deslPlan, r: { startCode: '1', endCode: E.BASE } }), p = (d) => E.prioridade(v(d), '2026-12-23', '2026-12-23', '2026-12-23'); assert.deepEqual([p('2026-12-23 09:48:00'), p('2026-12-20 09:48:00'), p('')], [0, 3, 3]);
});

test('o servidor só deixa passar os campos usados, exige token e recusa o que não é consulta', async () => {
  const lista = await pede('tmsBranchTrackingDetail/page', { corpo: { current: 1, size: 1000, startDepartureTime: '2020-01-01 00:00:00', endDepartureTime: '2099-01-01 00:00:00' } }); assert.equal(lista.data.records.length, 5); assert.doesNotMatch(JSON.stringify(lista), /não usa/);
  const itens = await pede('trackingDeatil/loading/scan/page', { q: { shipmentNo: 'DKGXTESTE1', scanNetworkCode: '1', size: 60000, current: 1, from: 1 } }); assert.equal(itens.data.records.length, 40); assert.equal(itens.data.total, 40); assert.doesNotMatch(JSON.stringify(itens), /não usa/);
  const n = falso.pedidos.length; assert.match((await pede('trackingDeatil/loading/scan/list', { q: { shipmentNo: 'x' } }, '')).erro, /falta o token/); assert.match((await pede('tmsBranchTrackingDetail/page', { q: {} })).erro, /só consulta/); assert.match((await pede('trackingDeatil/loading/scan/save', { q: {} })).erro, /não permitida/); assert.equal(falso.pedidos.length, n);
});

test('a página abre só pelo endereço dela e nenhuma outra aponta para ela', async () => {
  const r = await fetch(base + '/' + PASTA); assert.equal(r.url, base + '/' + PASTA + '/'); assert.match(r.headers.get('x-robots-tag'), /noindex/); const html = await r.text(); assert.match(html, /Expedido e Não Chegou · CGE/);
  for (const [, a] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.equal((await fetch(new URL(a, r.url))).status, 200, a);
  const lista = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === PASTA ? [] : lista(path.join(d, e.name))) : /\.(html|js|css)$/.test(e.name) ? [path.join(d, e.name)] : []));
  for (const f of lista(PUB).concat(path.join(__dirname, '..', 'README.md'))) assert.ok(!fs.readFileSync(f, 'utf8').includes('expedido-'), f);
});
