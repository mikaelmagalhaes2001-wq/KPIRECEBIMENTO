'use strict';
const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const { criarServidor } = require('../servidor/app.js'), { limpaValor } = require('../servidor/feishu.js'), { subir, chave, TOKEN, SEGREDO } = require('./falso.js'), fs = require('node:fs'), path = require('node:path');

let falso, base; const abertos = [];
async function abrir(op) { const s = criarServidor(op); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); abertos.push(s); return 'http://127.0.0.1:' + s.address().port; }
const cfg = (x) => Object.assign({ jms: falso.url, feishu: falso.url, notas: falso.url, appId: 'app', secret: SEGREDO, planilha: 'https://x/sheets/abc?sheet=1' }, x);
const pega = async (url, token) => { const r = await fetch(url, { headers: token ? { authToken: token } : {} }); return { status: r.status, h: r.headers, j: await r.json() }; };
const PAGE = '/api/jms/tmsShipment/page?current=1&size=1000&startDateTime=2000-01-01 00:00:00&endDateTime=2100-01-01 00:00:00';

before(async () => { falso = await subir(60); base = await abrir(cfg()); });
after(() => { falso.fechar(); abertos.forEach((s) => { s.closeAllConnections(); s.close(); }); });

test('entrega a página, com proteção de conteúdo e sem reenviar o que não mudou', async () => {
  const r = await fetch(base + '/'), t = await r.text();
  assert.equal(r.status, 200); assert.match(t, /KPI Recebimento/); assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(base + '/', { headers: { 'if-none-match': r.headers.get('etag') } })).status, 304);
});

test('não entrega nada fora de public/', async () => {
  for (const c of ['/server.js', '/servidor/app.js', '/.env', '/..%2fserver.js', '/%2e%2e/server.js', '/lib/../../package.json']) assert.equal((await fetch(base + c)).status, 404, c);
});

test('repassa ao JMS só as duas consultas da tela, com o token de quem pediu e a origem do JMS', async () => {
  const r = await pega(base + PAGE, TOKEN); assert.equal(r.j.code, 1); assert.equal(r.j.data.records.length, 60);
  const p = falso.pedidos.at(-1); assert.equal(p.cab.authtoken, TOKEN); assert.equal(p.cab.origin, 'https://jmsbr.jtjms-br.com'); assert.equal(p.cab.routename, 'monitoringSearch');
  const antes = falso.pedidos.length;
  assert.equal((await pega(base + '/api/jms/tmsShipment/delete?id=1', TOKEN)).status, 404);
  assert.equal((await fetch(base + PAGE, { method: 'POST', headers: { authToken: TOKEN } })).status, 405);
  assert.equal((await pega(base + PAGE)).status, 401);
  assert.equal(falso.pedidos.length, antes, 'nada disso pode chegar ao JMS');
});

test('planilha: só com token que o JMS aceita, e só com as quatro colunas usadas', async () => {
  assert.equal((await pega(base + '/api/planilha')).status, 401);
  const ruim = await pega(base + '/api/planilha', 'outro'); assert.equal(ruim.status, 401); assert.equal(ruim.j.linhas, undefined);
  const r = await pega(base + '/api/planilha', TOKEN); assert.equal(r.status, 200); assert.equal(r.j.linhas.length, 60);
  assert.deepEqual(Object.keys(r.j.linhas[0]).sort(), ['C', 'N', 'O', 'T']); assert.equal(r.j.linhas[0].C, 'TESTE00001');
  assert.doesNotMatch(JSON.stringify(r.j), /comentário interno|segredo/);
});

test('planilha: uma leitura do Feishu serve a vários pedidos seguidos', async () => {
  const b = await abrir(cfg()), leituras = () => falso.pedidos.filter((p) => p.caminho.includes('/values/')).length, antes = leituras();
  await Promise.all([1, 2, 3].map(() => pega(b + '/api/planilha', TOKEN))); await pega(b + '/api/planilha', TOKEN);
  assert.equal(leituras(), antes + 1);
});

test('planilha: segredo errado vira aviso; sem configuração a página segue só com o JMS', async () => {
  const e = await pega(await abrir(cfg({ secret: 'errado' })) + '/api/planilha', TOKEN); assert.equal(e.status, 502); assert.match(e.j.erro, /Secret errado.*tem 6 caracteres, o certo são 32/); assert.doesNotMatch(e.j.erro, /errado-|segredo-de-teste/);
  const s = await pega(await abrir(cfg({ secret: '' })) + '/api/planilha', TOKEN); assert.deepEqual(s.j, { configurada: false, linhas: [] });
});

test('planilha: segredo colado com aspas, espaço ou a linha inteira do arquivo funciona', async () => {
  for (const secret of [` ${SEGREDO}\n`, `'${SEGREDO}'`, `"${SEGREDO}";`, `window.FEISHU_CHAVE = '${SEGREDO}';`]) assert.equal((await pega(await abrir(cfg({ secret })) + '/api/planilha', TOKEN)).j.linhas?.length, 60, secret);
  assert.equal(limpaValor(' https://x.feishu.cn/sheets/abc?sheet=620c91 '), 'https://x.feishu.cn/sheets/abc?sheet=620c91');
});

test('/saude diz se a planilha abriu, sem dados nem segredo', async () => {
  const saude = async (x) => { const b = await abrir(cfg(x)); let j; for (let i = 0; i < 40; i++) { j = (await pega(b + '/saude')).j; if (j.planilha !== 'ainda não lida') break; await new Promise((ok) => setTimeout(ok, 25)); } return j; };
  assert.deepEqual(await saude({ aquecer: true }), { ok: true, planilha: 'lida' });
  assert.deepEqual(await saude({ aquecer: true, secret: 'errado' }), { ok: true, planilha: 'erro', codigo: 10014 });
  assert.deepEqual(await saude({ aquecer: true, secret: '' }), { ok: true, planilha: 'desligada' });
});

const posta = async (url, corpo, token) => { const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { authToken: token }) }, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) }); return { status: r.status, h: r.headers, j: await r.json() }; };

test('relatórios por POST: só os dois liberados, com token, e com o corpo e a tela certos', async () => {
  const r = await posta(base + '/api/jms/consolidated_statements', { current: 1, size: 10, waybillNo: ['A', 'B'] }, TOKEN); assert.equal(r.j.data.records.length, 2);
  const p = falso.pedidos.at(-1); assert.equal(p.cab.routename, 'MergeBill'); assert.equal(p.cab.origin, 'https://jmsbr.jtjms-br.com'); assert.deepEqual(p.corpo.waybillNo, ['A', 'B']);
  assert.equal((await posta(base + '/api/jms/trajectory_monitor_detail', { current: 2, size: 1000 }, TOKEN)).j.data.records.length, 200);
  const antes = falso.pedidos.length;
  assert.equal((await posta(base + '/api/jms/trajectory_monitor_detail', {})).status, 401);
  assert.equal((await pega(base + '/api/jms/trajectory_monitor_detail', TOKEN)).status, 405);
  assert.equal((await posta(base + '/api/jms/outra_coisa', {}, TOKEN)).status, 405);
  assert.equal((await posta(base + '/api/jms/consolidated_statements', 'não é json', TOKEN)).status, 400);
  assert.equal((await posta(base + '/api/jms/consolidated_statements', { x: 'a'.repeat(1100000) }, TOKEN)).status, 413);
  assert.equal(falso.pedidos.length, antes, 'nada disso pode chegar ao JMS');
});

test('nota fiscal: só com token aceito e chave válida; devolve só o XML e respeita o limite do serviço', async () => {
  const notas = () => falso.pedidos.filter((p) => p.caminho === '/api/v1/consulta'), antes = notas().length, N = base + '/api/nota';
  assert.equal((await posta(N, { chave: chave(1) })).status, 401); assert.equal((await posta(N, { chave: chave(1) }, 'outro')).status, 401); assert.equal((await posta(N, { chave: '123' }, TOKEN)).status, 400);
  assert.equal(notas().length, antes);
  const r = await posta(N, { chave: chave(1) }, TOKEN); assert.deepEqual(Object.keys(r.j), ['xml_base64']); assert.match(Buffer.from(r.j.xml_base64, 'base64').toString(), /CAFETEIRA/);
  assert.equal(notas().at(-1).cab.authtoken, undefined, 'o token do JMS não pode ir para o serviço de notas');
  assert.deepEqual((await posta(N, { chave: chave(404) }, TOKEN)).j, { xml_base64: null });
  const l = await posta(N, { chave: chave(429) }, TOKEN); assert.equal(l.status, 429); assert.equal(l.h.get('retry-after'), '7'); assert.equal(l.h.get('x-error-code'), 'cota_dia');
});

test('página oculta: abre pelo endereço dela, fica fora dos buscadores e nada na página principal aponta para ela', async () => {
  const pub = path.join(__dirname, '..', 'public'), pasta = fs.readdirSync(pub).find((n) => n.startsWith('semmov-'));
  const r = await fetch(base + '/' + pasta); assert.equal(r.url, base + '/' + pasta + '/'); assert.match(await r.text(), /SemMov CGE/); assert.match(r.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await fetch(base + '/semmov')).status, 404);
  for (const n of fs.readdirSync(pub)) if (/\.(html|js|css)$/.test(n)) assert.doesNotMatch(fs.readFileSync(path.join(pub, n), 'utf8'), /semmov-/i, n);
});

test('JMS fora do ar vira mensagem clara', async () => {
  const r = await pega(await abrir(cfg({ jms: 'http://127.0.0.1:1' })) + PAGE, TOKEN); assert.equal(r.status, 502); assert.match(r.j.erro, /não alcançou o JMS/);
});
