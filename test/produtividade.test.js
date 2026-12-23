'use strict';
/* Página Produtividade: consulta de bipes pelo servidor, regras do dia e endereço fora da página principal. */
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { criarServidor } = require('../servidor/app.js'), { subir, TOKEN } = require('./falso.js');
const PUB = path.join(__dirname, '..', 'public'), PASTA = fs.readdirSync(PUB).find((n) => n.startsWith('produtividade-'));

let falso, srv, base;
before(async () => { falso = await subir(5); srv = criarServidor({ jms: falso.url }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port; });
after(() => { falso.fechar(); srv.closeAllConnections(); srv.close(); });
const BIPES = '/api/jms/scanRecordQuery/listPage';
const posta = async (corpo, token, url = BIPES) => { const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { authToken: token }) }, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) }); return { status: r.status, j: await r.json() }; };
const consulta = { current: 1, size: 100, startDates: '2026-01-10 10:00:00', endDates: '2026-01-10 10:09:59', scanSite: '53102', scanType: '卸车扫描', bilNos: [] };

test('bipes: repassa por POST com a tela e a origem do JMS, e devolve só os campos usados', async () => {
  const r = await posta(consulta, TOKEN); assert.equal(r.j.code, 1); assert.equal(r.j.data.records.length, 100); assert.ok(r.j.data.total > 100); assert.equal(r.j.data.pages, 2);
  assert.ok(r.j.data.records[0].billNo && r.j.data.records[0].scanDate); assert.doesNotMatch(JSON.stringify(r.j), /receiverPhone/);
  const p = falso.pedidos.at(-1); assert.equal(p.cab.routename, 'scanQueryConstantlyNew'); assert.equal(p.cab.origin, 'https://jmsbr.jtjms-br.com'); assert.deepEqual(p.corpo, consulta);
  assert.match((await posta(consulta, 'outro')).j.msg, /token/, 'a recusa do JMS chega à tela');
});

test('bipes: sem token, por GET, com corpo inválido ou grande demais não chega ao JMS', async () => {
  const antes = falso.pedidos.length;
  assert.equal((await posta(consulta)).status, 401); assert.equal((await fetch(base + BIPES, { headers: { authToken: TOKEN } })).status, 405);
  assert.equal((await posta('não é json', TOKEN)).status, 400); assert.equal((await posta('[1]', TOKEN)).status, 400); assert.equal((await posta({ x: 'a'.repeat(70000) }, TOKEN)).status, 413);
  assert.equal((await posta(consulta, TOKEN, '/api/jms/scanRecordQuery/delete')).status, 405);
  assert.equal(falso.pedidos.length, antes);
});

test('a página abre só pelo endereço dela, fica fora dos buscadores e nada na principal nem no README aponta para ela', async () => {
  const r = await fetch(base + '/' + PASTA); assert.equal(r.url, base + '/' + PASTA + '/'); assert.match(await r.text(), /Produtividade · CGE/); assert.match(r.headers.get('x-robots-tag'), /noindex/);
  assert.match((await fetch(base + '/' + PASTA + '/logo.svg')).headers.get('content-type'), /svg/);
  assert.equal((await fetch(base + '/produtividade')).status, 404);
  const outros = fs.readdirSync(PUB).filter((n) => /\.(html|js|css)$/.test(n)).map((n) => path.join(PUB, n)).concat(path.join(__dirname, '..', 'README.md'));
  for (const f of outros) assert.ok(!fs.readFileSync(f, 'utf8').includes('produtividade-'), f);
});

test('sorter colado: soma por hora, separa o rejeito e só fecha o dia quando cobre ele inteiro', () => {
  const c = vm.createContext({}); vm.runInContext(fs.readFileSync(path.join(PUB, PASTA, 'calculo.js'), 'utf8') + ';globalThis.api = { lerSorterColado, aplicarSorter, janelaDia };', c);
  const { api } = c, dia = '2026-01-10', [ini, fim] = api.janelaDia(dia), linha = (d, h, n) => ({ timearea: `${d} ${h}:00:00`, sorter_sorttotal: n, sorter_abnormaltotal: 10, sorter_chuteblocktotal: 3 });
  const horas = [ini, ini + 8 * 3600e3], novo = () => ({ dia, horas, prod: { manual: 5, rejManual: 2, horas: { [horas[0]]: { manual: 5, rejManual: 0 }, [horas[1]]: { manual: 0, rejManual: 2 } } } });
  const sc = api.lerSorterColado('x ' + JSON.stringify({ code: 1, data: [linha('2026-1-9', 22, 100), linha('2026-1-10', '06', '50')] }), dia);
  const d = api.aplicarSorter(novo(), sc); assert.equal(d.prod.total, 157); assert.equal(d.prod.sorterNormal, 130); assert.equal(d.prod.rejSorter, 20); assert.equal(d.prod.turnos.T3, 105); assert.equal(d.prod.turnos.T1, 52); assert.equal(d.sorterOk, true);
  assert.equal(api.aplicarSorter(novo(), { ...sc, em: fim - 1 }).sorterOk, false, 'colado antes de o dia acabar');
  const sem = api.aplicarSorter(novo(), undefined); assert.equal(sem.prod.total, 7); assert.equal(sem.sorterOk, false);
  assert.throws(() => api.lerSorterColado('<html>', dia), /não são os números/); assert.throws(() => api.lerSorterColado(JSON.stringify({ data: [linha('2026-1-20', 10, 1)] }), dia), /10\/01\/2026/);
});
