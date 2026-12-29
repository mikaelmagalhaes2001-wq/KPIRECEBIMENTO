'use strict';
/* O servidor lê sozinho (servidor/vigia.js) e entrega pronto (servidor/prontos.js). node test/vigia.test.js — tudo com dados inventados */
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), A = require('../public/analiserecebcore.js'), E = require('../public/expedido-n5qnad/core.js');
const { criarVigia } = require('../servidor/vigia.js'), { criarBau } = require('../servidor/prontos.js'), { criarServidor } = require('../servidor/app.js'), { subir, TOKEN } = require('./falso.js');
const respira = () => new Promise((ok) => setImmediate(ok));

test('vigia: no ritmo de cada módulo, sem volta em cima de volta, e só com token', async () => {
  let t = 1e6, tem = false, soltar = []; const andou = { leve: 0, a: 0, b: 0 };
  const lenta = (n) => () => { andou[n]++; return new Promise((ok) => soltar.push(ok)); }, v = criarVigia([{ nome: 'leve', cada: 5e3, volta: async () => { andou.leve++; return andou.leve > 1; } }, { nome: 'a', cada: 30e3, pesada: true, depoisDe: 'leve', volta: lenta('a') }, { nome: 'b', cada: 30e3, pesada: true, volta: lenta('b') }], { pode: () => tem, relogio: () => t });
  const passa = async (ms) => { t += ms; v.olhar(); await respira(); };
  await passa(0); assert.deepEqual(andou, { leve: 0, a: 0, b: 0 }, 'sem token do JMS nada é lido');
  tem = true; await passa(1e3); assert.deepEqual(andou, { leve: 1, a: 0, b: 1 }, 'a espera a primeira volta inteira da leve'); await passa(3e3); assert.equal(andou.leve, 2, 'volta que ainda não terminou de ler é tentada de novo logo');
  await passa(1e3); assert.equal(andou.a, 0, 'uma pesada de cada vez'); t += 60e3; soltar.pop()(true); await respira(); assert.equal(v.ver().b.durou, 64e3); await passa(0); assert.equal(andou.a, 1); assert.equal(andou.b, 1, 'quem demorou descansa antes de voltar, em vez de acumular');
  soltar.pop()(true); await respira(); await passa(4e3); assert.equal(andou.b, 2); soltar.pop()(true); await respira(); v.recomecar(); await passa(0); assert.equal(andou.a, 2, 'token novo: tudo de novo já');
});

test('vigia: quem depende de duas espera a primeira volta das duas', async () => {
  let t = 1e6, n = 0, pronta = false; const v = criarVigia([{ nome: 'a', cada: 5e3, volta: async () => true }, { nome: 'b', cada: 5e3, volta: async () => pronta }, { nome: 'c', cada: 5e3, depoisDe: ['a', 'b'], volta: async () => { n++; } }], { pode: () => true, relogio: () => t }), passa = async () => { t += 6e3; v.olhar(); await respira(); };
  await passa(); await passa(); assert.equal(n, 0, 'b ainda está lendo'); pronta = true; await passa(); await passa(); assert.equal(n, 1);
});

test('erro que ninguém tratou: o processo não cai, e só o lugar no código aparece', () => {
  const { proteger, escapados } = require('../servidor/escapou.js'), P = new (require('node:events'))(), log = console.log, dito = []; proteger(P); assert.deepEqual(escapados(), {}); console.log = (x) => dito.push(x);
  try { P.emit('unhandledRejection', Object.assign(new Error('pacote 888000000001'), { stack: 'Error: pacote 888000000001\n    at x (/srv/servidor/curva.js:80:7)' })); P.emit('uncaughtException', null); } finally { console.log = log; }
  assert.deepEqual(escapados(), { escapados: { n: 2, onde: 'sem lugar' } }); assert.deepEqual(dito, ['Erro não tratado em servidor/curva.js:80', 'Erro não tratado em sem lugar']);
});

test('vigia: falha não para o resto e fica anotada', async () => {
  let t = 1e6, n = 0; const v = criarVigia([{ nome: 'x', cada: 5e3, volta: async () => { n++; throw new Error('JMS fora do ar'); } }], { pode: () => true, relogio: () => t }); v.olhar(); await respira(); assert.equal(v.ver().x.falhas, 1); assert.match(v.ver().x.erro, /fora do ar/);
  t += 10e3; v.olhar(); await respira(); assert.equal(n, 1); t += 6e3; v.olhar(); await respira(); assert.equal(n, 2, 'tenta de novo depois de 15 s');
});

test('baú: só o que mudou depois da última vez, e o que saiu', () => {
  const b = criarBau(() => 1000), tudo = b.desde(0); assert.equal(tudo.m, '[]'); assert.equal(b.por('v:1', { q: 1 }), true); assert.equal(b.por('v:2', { q: 2 }), true); const um = b.desde(0); assert.deepEqual(JSON.parse(um.m), [['v:1', { q: 1 }], ['v:2', { q: 2 }]]);
  assert.equal(b.por('v:1', { q: 1 }), false, 'igual não conta como mudança'); assert.equal(b.desde(um.agora).m, '[]'); b.por('v:2', { q: 3 }); b.tirar('v:1'); const d = b.desde(um.agora); assert.deepEqual([JSON.parse(d.m), d.fora], [[['v:2', { q: 3 }]], ['v:1']]);
});

test('pedaços: juntar partes já comprimidas dá o mesmo gzip do texto inteiro, com a soma de verificação certa', () => {
  const { parte, juntar, somar, crcSemZlib } = require('../servidor/pedacos.js'), zlib = require('node:zlib'), textos = ['{"a":[', '', ',', 'ação “é”', 'x'.repeat(70000), JSON.stringify(Array.from({ length: 9000 }, (_, i) => ['88800' + i, i % 7])), ']}'], tudo = textos.join('');
  const g = juntar(textos.map(parte)); assert.equal(zlib.gunzipSync(g).toString(), tudo); assert.ok(g.length < tudo.length / 4); assert.equal(juntar([]).length > 0 && zlib.gunzipSync(juntar([])).toString(), '');
  const a = Buffer.from('um texto'), b = Buffer.from('e outro, mais comprido, com ç'); assert.equal(somar(crcSemZlib(a), crcSemZlib(b), b.length), crcSemZlib(Buffer.concat([a, b]))); assert.equal(crcSemZlib(Buffer.from('123456789')), 0xcbf43926);
  const x = Buffer.from(g); x[x.length - 6] ^= 1; assert.throws(() => zlib.gunzipSync(x), 'soma errada é recusada: se a conta falhasse, o teste veria');
});

let falso, srv, base; const pega = async (r, o) => { const x = await fetch(base + r, o); return { status: x.status, j: await x.json() }; }, COM = { headers: { authToken: TOKEN } };
before(async () => { falso = await subir(60, 5, true); srv = criarServidor({ jms: falso.url, vigiar: true }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port; });
after(() => { falso.fechar(); srv.closeAllConnections(); srv.close(); });

test('pronto: sem token ninguém vê; com token, o servidor lê sozinho e entrega o que as páginas leriam', { timeout: 60e3 }, async () => {
  assert.equal((await pega('/api/pronto/kpi')).status, 401); assert.equal(falso.pedidos.length, 0, 'sem ninguém ter colado o token, o servidor não lê'); assert.equal((await pega('/api/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) })).status, 200); assert.equal((await pega('/api/pronto/kpi?desde=-1', COM)).status, 400); let k; for (let i = 0; i < 250; i++) { k = await pega('/api/pronto/kpi', COM); if (k.j.pronta) break; assert.equal(k.j.m.length, 0, 'antes da primeira leitura inteira não vai número'); await new Promise((ok) => setTimeout(ok, 200)); }
  const { j } = k; assert.equal(j.pronta, true); assert.equal(j.versao, A.VERSAO); assert.equal(j.cheio, true); const v = j.m.filter(([c]) => c.startsWith('v:')); assert.ok(v.length > 0);
  const l = (await pega('/api/pronto/kpi?leve=1', COM)).j, dia = A.diaOp(A.agoraBR()), tudo = new Map(j.m), serve = (m) => [...m].filter(([c, x]) => c[0] === 'v' && x && (A.valer(x, null, m.get('t:' + x.id)).dia === dia || !A.completa(x))).map(([c]) => c).sort(); assert.equal(l.pronta, true); assert.equal(l.versao, A.VERSAO); assert.deepEqual(serve(new Map(l.leve)), serve(tudo), 'o Início vê as mesmas viagens da página do KPI'); for (const [c, x] of l.leve) assert.deepEqual(Object.assign({}, x, { em: 0 }), Object.assign({}, tudo.get(c), { em: 0 }), c); assert.equal((await pega('/api/pronto/kpi?leve=1')).status, 401);
  const h = A.agoraBR().slice(0, 10), api = async (c, q) => (await pega('/api/jms/' + c + '?' + new URLSearchParams(q), COM)).j.data || {}, lista = await A.listar(api, h, h); assert.deepEqual(v.map(([c]) => c.slice(2)).sort(), lista.map((r) => r.shipmentNo).sort());
  const r = lista[0], meu = await A.ler(api, r), dele = v.find(([c]) => c === 'v:' + r.shipmentNo)[1]; if (dele) delete dele.em; if (meu) delete meu.em; assert.deepEqual(dele, JSON.parse(JSON.stringify(meu)), 'a mesma leitura que a página faria');
  const de = await pega(`/api/pronto/kpi?desde=${j.ate}&serie=${j.serie}`, COM); assert.equal(de.j.cheio, false); assert.ok(de.j.m.length <= j.m.length); const outra = await pega(`/api/pronto/kpi?desde=${j.ate}&serie=antiga`, COM); assert.equal(outra.j.cheio, true, 'servidor reiniciado: vai tudo de novo');
});

test('pronto: Expedido com as mesmas remessas que a página leria', { timeout: 60e3 }, async () => {
  let k; for (let i = 0; i < 250; i++) { k = await pega('/api/pronto/exp', COM); if (k.j.pronta) break; await new Promise((ok) => setTimeout(ok, 200)); } const { j } = k; assert.equal(j.pronta, true); assert.equal(j.versao, E.VERSAO); assert.ok(j.ids.length > 0);
  const v = j.m.filter(([c]) => c.startsWith('v:')); assert.ok(v.length > 0); for (const [c, t] of v) assert.equal(c, 'v:' + t.id);
  const l = await pega('/api/pronto/exp?leve=1', COM); assert.equal(l.j.pronta, true); assert.equal(l.j.leve.length, v.length); const n = (t) => t.pernas.flatMap((p) => p.grupos.map((g) => (Array.isArray(g.itens) ? g.itens.length : g.itens + g.achou))); assert.deepEqual(l.j.leve.map((t) => [t.id, n(t)]).sort(), v.map(([, t]) => [t.id, n(t)]).sort()); assert.equal((await pega('/api/pronto/exp?leve=1')).status, 401);
  const r = await pega('/api/resumos?de=docas,saidas,naoexiste', COM); assert.deepEqual(Object.keys(r.j), ['docas', 'saidas', 'naoexiste']); assert.equal(typeof r.j.docas.pronta, 'boolean'); assert.match(r.j.naoexiste.erro, /não encontrado/); assert.equal((await pega('/api/resumos?de=docas')).status, 401);
});

test('planilha que não abre desde a partida não para o sistema: em 2 minutos segue só com o JMS', { timeout: 60e3 }, async (t) => {
  let adianta = 0; const relogio = Date.now, espera = (ms) => new Promise((ok) => setTimeout(ok, ms)); t.mock.method(Date, 'now', () => relogio() + adianta); const outro = await subir(12, 2, true), s = criarServidor({ jms: outro.url, feishu: outro.url, appId: 'app', secret: 'errado', planilha: 'https://x/sheets/abc?sheet=1', chaveTv: 'chave-inventada-para-o-teste', vigiar: true }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  try {
    const b = 'http://127.0.0.1:' + s.address().port, fontes = async () => (await (await fetch(b + '/api/tv/estado?r=1', COM)).json()).fontes; await fetch(b + '/api/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
    let f; for (let i = 0; i < 100; i++) { f = await fontes(); if (f.planilha.erro) break; await espera(50); } assert.match(f.planilha.erro, /Secret errado/); await espera(300); assert.equal((await fontes()).jms.em, 0, 'na partida a planilha tem 2 minutos para abrir');
    adianta = 125e3; for (let i = 0; i < 200; i++) { f = await fontes(); if (f.jms.em) break; await espera(50); } assert.ok(f.jms.em > 0, 'o JMS é lido'); assert.equal(f.jms.erro, ''); assert.match(f.planilha.erro, /Secret errado/, 'e a tela continua sabendo que a planilha não abriu');
    const c = await fetch(b + '/api/curva', { method: 'POST', headers: { ...COM.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ de: A.agoraBR().slice(0, 10), ate: A.agoraBR().slice(0, 10) }) }); assert.equal(c.status, 200, 'a Curva também não depende dela');
  } finally { s.closeAllConnections(); s.close(); outro.fechar(); }
});
