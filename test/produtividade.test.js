'use strict';
/* Página Produtividade: consulta de bipes pelo servidor, regras do dia e endereço fora da página principal. */
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ExcelJS = require('../public/lib/exceljs.min.js');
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

/** planilha do sorter inventada: linhas = [entrada, saída, exceção] */
async function planilha(linhas, cab = ['No.', 'Waybill No.', 'feeding time', 'discharge time', 'Exception message']) {
  const w = new ExcelJS.Workbook(), a = w.addWorksheet('Sheet1'); a.addRow(cab); linhas.forEach(([e, d, x], i) => a.addRow([String(i + 1), '888' + i, e, d, x]));
  return new Blob([await w.xlsx.writeBuffer()]);
}
const c = vm.createContext({ Blob, DecompressionStream, TextDecoderStream, TextDecoder }); vm.runInContext(['calculo.js', 'planilha.js'].map((n) => fs.readFileSync(path.join(PUB, PASTA, n), 'utf8')).join('\n') + ';globalThis.api = { lerTrace, somadorTrace, juntarSorter, aplicarSorter, janelaDia };', c);
const { api } = c, DIA = '2026-01-10', [ini, fim] = api.janelaDia(DIA);
const ler = async (linhas, em = fim) => { const s = api.somadorTrace(); await api.lerTrace(await planilha(linhas), s.peca); return new Map([...s.fim(em)].map(([k, v]) => [k, api.juntarSorter(undefined, v)])); };
const resumo = (sc) => { const h = [ini, ini + 8 * 3600e3, fim - 3600e3]; return api.aplicarSorter({ dia: DIA, horas: h, prod: { manual: 5, rejManual: 2, horas: Object.fromEntries(h.map((x, i) => [x, { manual: i ? 0 : 5, rejManual: i ? 2 * (i === 1) : 0 }])) } }, sc); };

test('planilha do sorter: conta o que saiu, separa o rejeito e manda cada peça para o dia operacional dela', async () => {
  const d = await ler([['2026-01-09 21:59:59', '2026-01-09 22:00:40'], ['2026-01-09 22:00:00', '2026-01-09 22:00:30'], ['2026-01-09 22:00:00', '2026-01-09 22:00:31', '996:No sortPlan'], ['2026-01-10 06:10:00', '2026-01-10 06:11:00', 'Chute block'], ['2026-01-10 06:10:01', null], ['2026-01-10 21:30:00', '2026-01-10 21:31:00'], ['2026-01-10 22:00:00', '2026-01-10 22:01:00']]);
  assert.deepEqual([...d.keys()], ['2026-01-09', DIA, '2026-01-11']);
  const r = resumo(d.get(DIA)), p = r.prod; assert.equal(p.sorterTotal, 4); assert.equal(p.rejSorter, 2); assert.equal(p.bloqueio, 1); assert.equal(p.sorterNormal, 2); assert.equal(p.total, 11); assert.deepEqual({ ...p.turnos }, { T1: 3, T2: 1, T3: 7 }); assert.equal(r.sorterOk, true);
});

test('planilha do sorter: arquivos repetidos ou sobrepostos não contam em dobro, e o dia só fecha quando está coberto', async () => {
  const noite = [['2026-01-09 22:00:05', '2026-01-09 22:01:00'], ['2026-01-10 06:00:00', '2026-01-10 06:01:00'], ['2026-01-10 06:00:00', null]], resto = [['2026-01-10 06:00:00', '2026-01-10 06:01:00'], ['2026-01-10 06:00:00', '2026-01-10 06:01:09'], ['2026-01-10 21:50:00', '2026-01-10 21:51:00']];
  const a = (await ler(noite, ini + 9 * 3600e3)).get(DIA), b = (await ler(resto)).get(DIA);
  for (const l of [[a, b], [b, a], [a, a, b, b], [b, a, b]]) { const r = resumo(l.reduce((x, y) => api.juntarSorter(x, y), undefined)); assert.equal(r.prod.sorterTotal, 4); assert.equal(r.sorterOk, true); }
  assert.equal(resumo(a).sorterOk, false, 'exportada antes de o dia acabar'); assert.equal(resumo(b).sorterOk, false, 'não tem o começo do dia');
  const sem = resumo(undefined); assert.equal(sem.prod.total, 7); assert.equal(sem.sorterOk, false);
});

test('planilha do sorter: data do Excel serve; arquivo errado é explicado', async () => {
  const d = await ler([[new Date(Date.UTC(2026, 0, 10, 6, 0, 1)), new Date(Date.UTC(2026, 0, 10, 6, 1, 0))]]); assert.equal(resumo(d.get(DIA)).prod.sorterTotal, 1); assert.equal(new Date(d.get(DIA).de).getHours(), 6);
  await assert.rejects(async () => api.lerTrace(new Blob(['texto qualquer']), () => {}), /não é uma planilha/);
  await assert.rejects(async () => api.lerTrace(await planilha([['a', 'b', 'c']], ['x', 'y', 'z']), () => {}), /não achei as colunas/);
});
