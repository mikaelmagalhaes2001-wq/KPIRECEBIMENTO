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

test('planilha: só com token que o JMS aceita, e só com as cinco colunas usadas', async () => {
  assert.equal((await pega(base + '/api/planilha')).status, 401);
  const ruim = await pega(base + '/api/planilha', 'outro'); assert.equal(ruim.status, 401); assert.equal(ruim.j.linhas, undefined);
  const r = await pega(base + '/api/planilha', TOKEN); assert.equal(r.status, 200); assert.equal(r.j.linhas.length, 60);
  assert.deepEqual(Object.keys(r.j.linhas[0]).sort(), ['A', 'C', 'N', 'O', 'T']); assert.equal(r.j.linhas[0].C, 'TESTE00001');
  assert.doesNotMatch(JSON.stringify(r.j), /comentário interno|segredo/);
});

test('planilha: a leitura acompanha a mudança. Coluna nova, removida, movida ou renomeada, cabeçalho em outra linha e aba com outro nome', () => {
  const { achar, lembrar, abasDe, norm, ID } = require('../servidor/colunas.js'), { REC, COLUNAS_TV } = require('../servidor/feishu.js'), U = Object.values(COLUNAS_TV), h = 46380;
  const cab = ['STATUS', 'OFENSOR', 'ID VIAGEM', 'VEICULOS', 'ORIGEM', 'TIPO', 'QTD PREVISTA', 'SACAS', 'CHEGADA PLANEJADA', 'CHECKIN', ' DESLACRE', 'INICIO DESCARGA', 'TERMINO DESCARGA', 'QTD RECEBIDA', 'EXP.N.CHEG', 'COMENTÁRIO'];
  const linha = (i) => ['3 FINALIZADO', '', 'TESTE' + String(10000 + i), 'AAA-CGE-' + i, 'SP ' + (i % 7), 'CARRETA', 1000 + i, 10 + i, h + i / 10, h + i / 10 + 0.01, h + i / 10 + 0.02, h + i / 10 + 0.03, h + i / 10 + 0.2, 900 + i, i, 'nota'], base = () => [cab.slice(), ...Array.from({ length: 60 }, (_, i) => linha(i))];
  const le = (g, mem) => { const r = achar(g, REC, U, mem), l = g.slice(r.cab + 1); return { r, ver: U.map((n) => (r.pos[n] < 0 ? '-' : l.map((x) => x[r.pos[n]]).join())) }; }, certo = le(base()).ver, mem = new Map(); { const g = base(); lembrar(mem, g.slice(1), achar(g, REC, U), U); }
  const muda = (f) => { const g = base(); return f(g) || g; }, titulo = (g, o) => { g[0] = g[0].map((t) => o[norm(t)] ?? t); }; assert.equal(le(base()).r.faltam.length, 0);
  for (const [t, f] of Object.entries({
    'duas colunas novas no meio': (g) => g.map((l, i) => [...l.slice(0, 5), i ? 'ABC1D23' : 'PLACA DO VEICULO', i ? h + 1 : 'HORA PORTARIA', ...l.slice(5)]), 'coluna sem uso removida': (g) => g.map((l) => l.filter((_, c) => c !== 1)), 'ordem trocada': (g) => g.map((l) => l.slice().reverse()), 'cabeçalho três linhas abaixo': (g) => [['CONTROLE'], [], [''], ...g],
    'outro jeito de escrever': (g) => titulo(g, { STATUS: 'Situação', IDVIAGEM: 'ID da Viagem', DESLACRE: 'Hora do Deslacre', TERMINODESCARGA: 'Fim da descarga', INICIODESCARGA: 'Início da Descarga', CHECKIN: 'Data/Hora Check-in', QTDPREVISTA: 'Quantidade prevista', QTDRECEBIDA: 'Pacotes recebidos' }), 'erro de digitação': (g) => titulo(g, { DESLACRE: 'DESLACE', TERMINODESCARGA: 'TERMNO DESCARGA', CHECKIN: 'CHEKIN' }), 'título vazio': (g) => titulo(g, { DESLACRE: '' })
  })) { assert.deepEqual(le(muda(f)).ver, certo, t); assert.deepEqual(le(muda(f), mem).ver, certo, t + ', com a leitura anterior'); }
  assert.deepEqual(le(muda((g) => titulo(g, { DESLACRE: 'ABERTURA', TERMINODESCARGA: 'COLUNA X', IDVIAGEM: 'TRANSPORTE Nº', QTDPREVISTA: 'BBB' })), mem).ver, certo, 'nome qualquer: reconhece pelos valores das mesmas viagens'); const igualMenos = (v, n) => certo.map((x, i) => (U[i] === n ? '-' : x)).join('|') === v.join('|');
  assert.ok(igualMenos(le(base().slice(1), mem).ver, 'TIPO'), 'cabeçalho apagado: só a coluna de um valor só fica sem prova'); const dupla = muda((g) => g.map((l, i) => [i ? h + 2 : 'DESLACRE', ...l])); assert.deepEqual(le(dupla, mem).ver, certo, 'título repetido: vale a coluna que tem os valores de antes');
  const sem = le(muda((g) => g.map((l) => l.filter((_, c) => c !== 12))), mem); assert.deepEqual(sem.r.faltam, ['TERMINODESCARGA']); assert.ok(igualMenos(sem.ver, 'TERMINODESCARGA'), 'a que saiu não é trocada por outra e as demais continuam');
  const nomes = (l, c) => abasDe(l.map(([sheet_id, title, hidden]) => ({ sheet_id, title, hidden })), c), t = nomes([['a', 'KPI'], ['b', 'REC（Copiar4）'], ['c', 'REC']]); assert.equal(t.l[0].sheet_id, 'c'); assert.ok(!t.l.some((x) => x.sheet_id === 'b'), 'cópia nunca'); assert.equal(nomes([['a', 'KPI'], ['c', 'Pátio 2027']], 'c').l[0].sheet_id, 'c', 'mudou o nome, é a mesma aba');
  const v = nomes([['n', 'REC'], ['c', 'REC DEZ'], ['s', 'RECSANEAR']], 'c'); assert.deepEqual([v.l[0].sheet_id, v.meses.map((x) => x.sheet_id)], ['n', ['c']], 'virou o mês: a nova manda e a antiga entra junto'); assert.ok(ID.test('DKGX88800000001'));
});

test('plano de docas: título escrito de outro jeito ou com erro, em qualquer linha, continua achado', () => {
  const { tabela, montar } = require('../servidor/docas.js'), pede = ['GRUPODEEMBARQUE', 'BASEDESTINO'], certo = { bases: { 'BASE X': { g: 'GRUPO 1' } }, grupos: { 'GRUPO 1': { doca: '12' } } };
  for (const cab of [['DOCA', 'GRUPO DE EMBARQUE', 'BASE DESTINO'], ['Doca nº', 'Grupo embarque', 'Bases de destino'], ['Nº da doca', 'GRUPO DE EMBARQE', 'BASE DESTNO']]) assert.deepEqual(montar(tabela([['PLANO'], [], ...Array.from({ length: 15 }, () => ['']), cab, ['12', 'GRUPO 1', 'BASE X']], pede)), certo, cab.join());
  assert.equal(tabela([['A', 'B'], ['1', '2']], pede), null);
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

test('pedido direto: abre o que vier comprimido, respeita o prazo, não segue redirecionamento e refaz se a conexão guardada já tinha caído', async () => {
  const { pedir } = require('../servidor/pedir.js'), zlib = require('node:zlib'), T = JSON.stringify({ a: 'ação “é”', l: Array.from({ length: 5000 }, (_, i) => i) }), G = JSON.stringify(Array.from({ length: 90000 }, () => Math.random())); let n = 0, corta = false; const vistos = [];
  const s = require('node:http').createServer(async (q, r) => { const c = []; for await (const x of q) c.push(x); n++; vistos.push([q.method, Buffer.concat(c).toString(), q.headers['x-a']]); if (corta) { corta = false; return q.socket.destroy(); } const tipo = q.url.slice(1);
    if (tipo === 'demora') return; if (tipo === 'vai') return r.writeHead(302, { Location: '/gzip' }).end('foi'); if (tipo === 'meio') { r.writeHead(200, { 'Content-Length': 100 }); r.write('abc'); return setTimeout(() => q.socket.destroy(), 20); } if (tipo === 'ruim') return r.writeHead(200, { 'Content-Encoding': 'gzip' }).end('não é gzip');
    const f = { gzip: zlib.gzipSync, br: zlib.brotliCompressSync, deflate: zlib.deflateSync, grande: zlib.gzipSync }[tipo], t = tipo === 'grande' ? G : T; r.writeHead(tipo === 'erro' ? 500 : 200, f ? { 'Content-Encoding': tipo === 'grande' ? 'gzip' : tipo } : {}); r.end(f ? f(t) : t); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); abertos.push(s); const b = 'http://127.0.0.1:' + s.address().port + '/';
  for (const x of ['gzip', 'br', 'deflate', 'puro']) assert.deepEqual([(await pedir(b + x)).status, (await pedir(b + x)).texto === T], [200, true], x); assert.equal((await pedir(b + 'grande')).texto, G, 'resposta grande'); assert.equal((await pedir(b + 'erro')).status, 500);
  await pedir(b + 'gzip', { method: 'POST', body: 'é', headers: { 'X-A': '1' } }); assert.deepEqual(vistos.at(-1), ['POST', 'é', '1']); assert.deepEqual([(await pedir(b + 'vai')).status, (await pedir(b + 'vai')).texto], [302, 'foi']);
  await assert.rejects(pedir(b + 'demora', { prazo: 60 }), { name: 'TimeoutError' }); await assert.rejects(pedir(b + 'ruim')); await assert.rejects(pedir(b + 'meio')); await assert.rejects(pedir('http://127.0.0.1:1/'), { code: 'ECONNREFUSED' });
  await pedir(b + 'gzip'); const antes = n; corta = true; assert.equal((await pedir(b + 'gzip')).texto, T); assert.equal(n, antes + 2, 'refeito uma vez');
});

test('arquivos de tela: o endereço leva a versão, e só a versão certa pode ser guardada de vez', async () => {
  const fs = require('node:fs'), path = require('node:path'), PUB = path.join(__dirname, '..', 'public'), pags = fs.readdirSync(PUB, { recursive: true }).filter((x) => x.endsWith('.html')).map((x) => '/' + x.split(path.sep).join('/')); let n = 0;
  for (const p of pags) { const url = base + p.replace(/index\.html$/, ''), t = await (await fetch(url)).text(); assert.equal(t.replace(/\?v=[0-9a-f]{20}"/g, '"').replace(/<meta name="versao" content="[0-9a-f]{12}">/, ''), fs.readFileSync(path.join(PUB, p), 'utf8'), p + ': só muda o endereço');
    for (const [, ref] of t.matchAll(/(?:src|href)="([^"]+\.(?:js|css)[^"]*)"/g)) { assert.match(ref, /\?v=[0-9a-f]{20}$/, p + ' ' + ref); if (p === '/index.html' || p.startsWith('/tv-')) { const r = await fetch(new URL(ref, url)); n++; assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable', ref); await r.arrayBuffer(); } } }
  assert.ok(n > 20); for (const v of ['0'.repeat(20), '', 'x']) { const r = await fetch(base + '/menu.js?v=' + v); assert.deepEqual([r.status, r.headers.get('cache-control')], [200, 'no-cache'], 'versão de outro servidor não fica guardada'); await r.arrayBuffer(); } assert.equal((await fetch(base + '/')).headers.get('cache-control'), 'no-cache', 'a página é sempre conferida');
});

test('planilha: quem abre recebe a última leitura na hora e a nova vem por trás; velha demais, espera', async (t) => {
  let segura = false, adianta = 0; const presos = [], relogio = Date.now, respira = (ms) => new Promise((ok) => setTimeout(ok, ms)); t.mock.method(Date, 'now', () => relogio() + adianta);
  const meio = require('node:http').createServer(async (q, r) => { const c = []; for await (const x of q) c.push(x); if (segura) await new Promise((ok) => presos.push(ok)); const v = await fetch(falso.url + q.url, { method: q.method, headers: { 'Content-Type': 'application/json', ...(q.headers.authorization && { authorization: q.headers.authorization }) }, ...(c.length && { body: Buffer.concat(c) }) }); r.writeHead(v.status, { 'Content-Type': 'application/json' }); r.end(await v.text()); });
  await new Promise((ok) => meio.listen(0, '127.0.0.1', ok)); abertos.push(meio);
  const b = await abrir(cfg({ feishu: 'http://127.0.0.1:' + meio.address().port })), le = () => pega(b + '/api/planilha', TOKEN); assert.equal((await le()).j.linhas.length, 60);
  segura = true; adianta = 30e3; assert.equal((await le()).j.linhas.length, 60, 'o Feishu nem respondeu ainda'); await respira(50); assert.equal(presos.length, 1, 'mas a leitura nova já foi pedida');
  adianta = 95e3; let veio = false; const espera = le().then((r) => { veio = true; return r; }); await respira(80); assert.equal(veio, false, 'passou de 90 s: não mostra como se fosse de agora'); segura = false; for (const f of presos) f(); assert.equal((await espera).j.linhas.length, 60);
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
  const saude = async (x) => { const b = await abrir(cfg(x)); let j; for (let i = 0; i < 40; i++) { j = (await pega(b + '/saude')).j; if (j.planilha !== 'ainda não lida') break; await new Promise((ok) => setTimeout(ok, 25)); } const { token, ligado, memoria, heap, viva, aperto, cpu, tarefas, modulos, piso, bipes, passagem, gasto, fonte, difs, ...resto } = j; assert.ok([...Object.values(fonte), ...Object.values(difs), gasto.usado, gasto.teto, gasto.calma, ...Object.values(gasto.por)].every((x) => typeof x === 'number'), 'da hospedagem, só a conta'); assert.equal(passagem, null, 'não veio nada de outro servidor'); assert.ok([...Object.values(modulos), ...Object.values(piso), ...bipes].every((x) => typeof x === 'number'), 'só quantidades'); assert.equal(token, 'falta'); for (const x of [ligado, memoria, heap, viva, cpu]) assert.equal(typeof x, 'number'); assert.equal(aperto, false, 'fora da hospedagem não há limite'); for (const t of Object.values(tarefas)) assert.deepEqual(Object.keys(t).sort(), ['durou', 'falhas', 'ha', 'lendo', 'ritmo', 'voltas'], 'só tempos'); return resto; };
  assert.deepEqual(await saude({ aquecer: true }), { ok: true, planilha: 'lida', techis: 'desligado' });
  assert.deepEqual(await saude({ aquecer: true, secret: 'errado' }), { ok: true, planilha: 'erro', codigo: 10014, techis: 'desligado' });
  assert.deepEqual(await saude({ aquecer: true, secret: '' }), { ok: true, planilha: 'desligada', techis: 'desligado' });
  { const b = await abrir(cfg({})), r = await fetch(b + '/saude', { headers: { 'User-Agent': 'Render/1.0' } }); assert.equal(r.status, 200); assert.equal(await r.text(), '{"ok":true}', 'a hospedagem pergunta a cada 5 s: só se está vivo'); }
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

test('cadastro de segmentos: só consulta, com token, e sem o nome de quem criou ou alterou', async () => {
  const pede = (c, token, metodo = 'POST') => fetch(base + '/api/jms/' + c, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token && { authToken: token }) }, body: metodo === 'POST' ? JSON.stringify({ current: 1, size: 1, networkCode: '777' }) : undefined });
  for (const c of ['firstCode/page', 'secondCode/page']) { const r = await pede(c, TOKEN), t = await r.text(); assert.equal(r.status, 200); assert.doesNotMatch(t, /NOME TESTE|ByName/); assert.equal((await pede(c)).status, 401); assert.equal((await pede(c, TOKEN, 'GET')).status, 405); }
  assert.equal(JSON.parse(await (await pede('secondCode/page', TOKEN)).text()).data.records[0].code, 'A100-00'); assert.ok([404, 405].includes((await pede('secondCode/add', TOKEN)).status)); assert.ok([404, 405].includes((await pede('firstCode/update', TOKEN)).status));
});
