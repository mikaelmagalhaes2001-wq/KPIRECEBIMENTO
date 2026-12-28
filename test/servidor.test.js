'use strict';
const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const { criarServidor } = require('../servidor/app.js'), { limpaValor } = require('../servidor/feishu.js'), { subir, TOKEN, SEGREDO } = require('./falso.js');

let falso, base; const abertos = [];
async function abrir(op) { const s = criarServidor(op); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); abertos.push(s); return 'http://127.0.0.1:' + s.address().port; }
const cfg = (x) => Object.assign({ jms: falso.url, feishu: falso.url, appId: 'app', secret: SEGREDO, planilha: 'https://x/sheets/abc?sheet=1' }, x);
const pega = async (url, token) => { const r = await fetch(url, { headers: token ? { authToken: token } : {} }); return { status: r.status, h: r.headers, j: await r.json() }; };
const PAGE = '/api/jms/tmsShipment/page?current=1&size=1000&startDateTime=2000-01-01 00:00:00&endDateTime=2100-01-01 00:00:00';

before(async () => { falso = await subir(60); base = await abrir(cfg()); });
after(() => { falso.fechar(); abertos.forEach((s) => { s.closeAllConnections(); s.close(); }); });

test('entrega a página, com proteção de conteúdo e sem reenviar o que não mudou', async () => {
  const r = await fetch(base + '/'), t = await r.text();
  assert.equal(r.status, 200); assert.match(t, /KPI Recebimento/); assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(base + '/', { headers: { 'if-none-match': r.headers.get('etag') } })).status, 304);
});

test('celular: toda página se ajusta à tela e não baixa a biblioteca do Excel ao abrir', async () => {
  const fs = require('node:fs'), path = require('node:path'), pasta = path.join(__dirname, '..', 'public');
  const paginas = fs.readdirSync(pasta, { recursive: true }).filter((n) => path.basename(n) === 'index.html'); assert.ok(paginas.length >= 3);
  for (const n of paginas) {
    const t = await (await fetch(base + '/' + n.split(path.sep).join('/'))).text();
    assert.match(t, /name="viewport" content="width=device-width,initial-scale=1"/); assert.doesNotMatch(t, /exceljs/, 'a biblioteca de quase 1 MB só entra pelo excel.js, no clique');
  }
  assert.match(await (await fetch(base + '/excel.js')).text(), /\/lib\/exceljs\.min\.js/);
  assert.match((await fetch(base + '/lib/exceljs.min.js')).headers.get('cache-control'), /max-age=\d{5,}/); assert.equal((await fetch(base + '/excel.js')).headers.get('cache-control'), 'no-cache');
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

test('planilha: aba EXPURGO sai com item, motivo e quem decidiu; sem a aba vem null', async () => {
  assert.equal((await pega(base + '/api/planilha', TOKEN)).j.expurgo, null);
  const f = await subir(3, 5, false, [['Lista de expurgo'], ['Quem decidiu', 'ID ou pacote', 'Motivo'], ['Ana', [{ text: 'TESTE00001' }], 'quebrou'], ['', '', ''], [null, 88812345678901, null]]);
  try { assert.deepEqual((await pega(await abrir(cfg({ jms: f.url, feishu: f.url })) + '/api/planilha', TOKEN)).j.expurgo, [{ item: 'TESTE00001', motivo: 'quebrou', quem: 'Ana' }, { item: '88812345678901', motivo: '', quem: '' }]); } finally { f.fechar(); }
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
  const saude = async (x) => { const b = await abrir(cfg(x)); let j; for (let i = 0; i < 40; i++) { j = (await pega(b + '/saude')).j; if (j.planilha !== 'ainda não lida') break; await new Promise((ok) => setTimeout(ok, 25)); } const { token, ligado, memoria, heap, cpu, tarefas, modulos, ...resto } = j; assert.deepEqual(Object.values(modulos).map((x) => typeof x), ['number', 'number', 'number'], 'só quantidades'); assert.equal(token, 'falta'); for (const x of [ligado, memoria, heap, cpu]) assert.equal(typeof x, 'number'); for (const t of Object.values(tarefas)) assert.deepEqual(Object.keys(t).sort(), ['durou', 'falhas', 'ha', 'lendo', 'ritmo', 'voltas'], 'só tempos'); return resto; };
  assert.deepEqual(await saude({ aquecer: true }), { ok: true, planilha: 'lida', techis: 'desligado' });
  assert.deepEqual(await saude({ aquecer: true, secret: 'errado' }), { ok: true, planilha: 'erro', codigo: 10014, techis: 'desligado' });
  assert.deepEqual(await saude({ aquecer: true, secret: '' }), { ok: true, planilha: 'desligada', techis: 'desligado' });
});

test('JMS fora do ar vira mensagem clara', async () => {
  const r = await pega(await abrir(cfg({ jms: 'http://127.0.0.1:1' })) + PAGE, TOKEN); assert.equal(r.status, 502); assert.match(r.j.erro, /não alcançou o JMS/);
});

test('Techis: só com token do JMS, só horários, e pede o acesso uma vez', async () => {
  const b = await abrir(cfg({ techis: falso.url, usuarioTechis: 'techis', senhaTechis: SEGREDO })), rota = '/api/techis?ids=TESTE00001,TESTE00002,TESTE00006,TESTE00007';
  assert.equal((await pega(b + rota)).status, 401); assert.equal((await pega(b + rota, 'errado')).status, 401);
  const { status, j } = await pega(b + rota, TOKEN), t = JSON.stringify(j); assert.equal(status, 200); assert.equal(j.configurada, true);
  assert.deepEqual(Object.keys(j.viagens).sort(), ['TESTE00001', 'TESTE00002', 'TESTE00006', 'TESTE00007']); assert.match(j.viagens.TESTE00001.chegadas[0], /^\d{4}-\d\d-\d\d \d\d:\d\d:00$/);
  assert.deepEqual([j.viagens.TESTE00006.chegadas, j.viagens.TESTE00007], [[], { chegadas: [], fim: false, achou: false }]); assert.doesNotMatch(t, /cpf|motorista|JO[ÃA]O|MARIA|00000000000|acesso/i);
  const n = () => falso.pedidos.filter((p) => p.caminho.includes('/rest/')).length, antes = n(); await pega(b + rota, TOKEN); assert.ok(n() - antes <= 1, 'terminada fica guardada'); assert.equal(falso.pedidos.filter((p) => p.caminho.endsWith('/autenticacao/login')).length, 1);
  for (const ids of ['', 'x', '../../login', Array.from({ length: 41 }, (_, i) => 'TESTE' + (10000 + i)).join()]) assert.equal((await pega(b + '/api/techis?ids=' + encodeURIComponent(ids), TOKEN)).status, 400);
});
test('Techis: desligada avisa, senha errada não é repetida', async () => {
  assert.deepEqual((await pega(base + '/api/techis?ids=TESTE00001', TOKEN)).j, { configurada: false, viagens: {} });
  const b = await abrir(cfg({ techis: falso.url, usuarioTechis: 'techis', senhaTechis: 'errada' })), n = () => falso.pedidos.filter((p) => p.caminho.endsWith('/autenticacao/login')).length, antes = n();
  for (let i = 0; i < 3; i++) { const r = await pega(b + '/api/techis?ids=TESTE00001', TOKEN); assert.equal(r.status, 502); assert.match(r.j.erro, /recusou o usuário ou a senha/); } assert.equal(n() - antes, 1);
  assert.equal((await (await fetch(b + '/saude')).json()).techis, 'ligado');
});
