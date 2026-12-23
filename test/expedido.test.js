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

test('lê principais e secundárias e fecha a conta de cada veículo: planejado = recebido + não chegou', async () => {
  const hoje = E.agoraBR().slice(0, 10), l = await E.listar(api, E.somaDia(hoje, -3), hoje), casos = expedicao(); assert.deepEqual(l.map((v) => v.id).sort(), casos.map((c) => c.id).sort());
  const t = {}; for (const v of l) t[v.id] = await E.ler(api, v);
  const conta = (id) => { const p = t[id].pernas; return p.map((x) => { const c = E.conta(x); assert.equal(c.carregado, c.recebido + c.falta); return [x.dir, c.carregado, c.falta, E.linhas([{ ...t[id], pernas: [x] }])[0].sit.chave]; }); };
  assert.deepEqual(conta('DKGXTESTE1'), [['chega', 300, 40, 'prazo']]); assert.deepEqual(conta('DKGXTESTE2'), [['chega', 200, 25, 'alerta']]); assert.deepEqual(conta('DKGXTESTE3'), [['chega', 500, 80, 'vencido']]); assert.deepEqual(conta('SRTRTESTE4'), [['chega', 150, 0, 'ok']]);
  assert.deepEqual(conta('DKGXTESTE5'), [['chega', 0, 0, 'transito']], 'sem deslacre fica fora da conta'); assert.deepEqual(conta('SRTRTESTE6'), [['sai', 250, 30, 'falta']]); assert.deepEqual(conta('SRTRTESTE7'), [['sai', 120, 0, 'ok']]);
  assert.deepEqual(conta('DKGXTESTE9'), [['chega', 90, 30, 'prazo']], 'na que passa pelo CGE, só conta o que tem o CGE como próxima parada');
  assert.ok(Object.values(t).every((x) => x.completa));
});

test('o servidor só deixa passar os campos usados, exige token e recusa o que não é consulta', async () => {
  const lista = await pede('tmsBranchTrackingDetail/page', { corpo: { current: 1, size: 1000, startDepartureTime: '2020-01-01 00:00:00', endDepartureTime: '2099-01-01 00:00:00' } }); assert.equal(lista.data.records.length, 3); assert.doesNotMatch(JSON.stringify(lista), /não usa/);
  const itens = await pede('trackingDeatil/loading/scan/page', { q: { shipmentNo: 'DKGXTESTE1', scanNetworkCode: '1', size: 60000, current: 1, from: 1 } }); assert.equal(itens.data.records.length, 40); assert.equal(itens.data.total, 40); assert.doesNotMatch(JSON.stringify(itens), /não usa/);
  const n = falso.pedidos.length; assert.match((await pede('trackingDeatil/loading/scan/list', { q: { shipmentNo: 'x' } }, '')).erro, /falta o token/); assert.match((await pede('tmsBranchTrackingDetail/page', { q: {} })).erro, /só consulta/); assert.match((await pede('trackingDeatil/loading/scan/save', { q: {} })).erro, /não permitida/); assert.equal(falso.pedidos.length, n);
});

test('a página abre só pelo endereço dela e nenhuma outra aponta para ela', async () => {
  const r = await fetch(base + '/' + PASTA); assert.equal(r.url, base + '/' + PASTA + '/'); assert.match(r.headers.get('x-robots-tag'), /noindex/); const html = await r.text(); assert.match(html, /Expedido e Não Chegou · CGE/);
  for (const [, a] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.equal((await fetch(new URL(a, r.url))).status, 200, a);
  const lista = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === PASTA ? [] : lista(path.join(d, e.name))) : /\.(html|js|css)$/.test(e.name) ? [path.join(d, e.name)] : []));
  for (const f of lista(PUB).concat(path.join(__dirname, '..', 'README.md'))) assert.ok(!fs.readFileSync(f, 'utf8').includes('expedido-'), f);
});
