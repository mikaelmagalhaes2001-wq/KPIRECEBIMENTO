'use strict';
/* As telas recebem só o que mudou (public/rede.js e servidor/dif.js). node test/rede.test.js — tudo com dados inventados */
const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), zlib = require('node:zlib');
const R = require('../public/rede.js'), { criarDif } = require('../servidor/dif.js');
let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; }, linha = () => JSON.stringify({ id: 'TSTX' + rnd(1e6), q: rnd(9999), n: 'BASE ' + 'ABCDEFG'[rnd(7)] + 'é', h: '2026-01-0' + (1 + rnd(9)) + ' 10:' + rnd(60), l: [rnd(9), rnd(9), 0, 0, 0] });

test('a diferença, aplicada ao texto antigo, dá o novo, letra por letra', () => {
  for (let z = 0; z < 400; z++) {
    const l = Array.from({ length: 1 + rnd(80) }, linha), m = l.slice(), a = '[' + l.join() + ']'; for (let i = 0; i < rnd(6); i++) { const op = rnd(3); if (op === 0) m[rnd(m.length)] = linha(); else if (op === 1) m.splice(rnd(m.length), 1); else m.splice(rnd(m.length + 1), 0, linha()); } const b = '[' + m.join() + ']', d = R.dif(a, b);
    assert.equal(R.montar(a, d), b); if (l.length > 40) assert.ok(JSON.stringify(d).length < 0.6 * b.length, 'pouco mudou, pouco vai');
  }
  for (const [a, b] of [['', 'abc'], ['abc', ''], ['a'.repeat(72), 'a'.repeat(50)], ['é'.repeat(100) + ',', 'x,' + 'é'.repeat(100)], ['{"a":1}'.repeat(50), '{"a":1}'.repeat(60)]]) assert.equal(R.montar(a, R.dif(a, b)), b);
  assert.notEqual(R.resumo('abc'), R.resumo('abd')); assert.match(R.resumo('x'), /^[0-9a-z]{4,12}$/);
});

test('o servidor manda a diferença só a quem tem o texto anterior; aos outros, a resposta inteira', () => {
  const D = criarDif(), l = Array.from({ length: 200 }, linha), a = '[' + l.join() + ']', b = '[' + [linha(), ...l.slice(1)].join() + ']', abre = (x) => zlib.gunzipSync(x.gz).toString();
  const x = D.para({ texto: a }, null, '-'); assert.equal(x.dif, undefined); assert.equal(abre(x), a);
  const y = D.para({ texto: b }, null, R.resumo(a)); assert.equal(y.dif, R.resumo(b)); assert.equal(R.montar(a, JSON.parse(abre(y))), b); assert.ok(y.gz.length < x.gz.length / 5);
  const g = { gz: zlib.gzipSync(b) }, z = D.para(g, g.gz, R.resumo(b)); assert.equal(R.montar(b, JSON.parse(abre(z))), b); assert.ok(z.gz.length < 50, 'igual: quase nada vai');
  assert.equal(abre(D.para({ texto: b }, null, 'zzzzzzz')), b, 'texto que o servidor não conhece'); assert.equal(D.para({ texto: '[1]' }, null, '-'), null, 'pequena: vai como sempre foi'); assert.ok(D.medida().guarda > 0);
});

test('a página não percebe: fetch devolve a resposta inteira, aba escondida espera, e com calma as perguntas se espaçam', async () => {
  const D = criarDif(), l = Array.from({ length: 200 }, linha); let texto = '', calma = '', pediu = 0, estraga = false; const passou = [];
  const srv = http.createServer((q, r) => { pediu++; assert.equal(q.headers['x-rede'], '1', 'toda pergunta da página se identifica'); if (q.url.startsWith('/api/erro')) { r.writeHead(503); return r.end('{"erro":"x"}'); } const x = D.para({ texto }, null, q.headers['x-tenho'] || ''); passou.push(x.gz.length); if (estraga && x.dif) x.dif = 'aaaaaaa'; r.writeHead(200, { 'Content-Encoding': 'gzip', ...(x.dif && { 'x-dif': x.dif }), ...(calma && { 'x-calma': calma }) }); r.end(x.gz); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const url = 'http://127.0.0.1:' + srv.address().port, ouve = [], document = { hidden: false, addEventListener: (_, f) => ouve.push(f), removeEventListener: (_, f) => { const i = ouve.indexOf(f); if (i >= 0) ouve.splice(i, 1); } };
  const w = { document, location: { href: url + '/', origin: url, pathname: '/' }, fetch, Headers, Response }; R.ligar(w); const pega = async (op) => (await w.fetch(url + '/api/m/teste?aba=x&v=' + pediu, op)).json(), muda = () => { l[rnd(200)] = linha(); texto = '[' + l.join() + ']'; return JSON.parse(texto); }, real = Date.now; let salto = 0; Date.now = () => real() + salto;
  try {
    let v = muda(); assert.deepEqual(await pega(), v); for (let i = 0; i < 5; i++) { v = muda(); assert.deepEqual(await pega(), v); } assert.ok(passou.slice(1).every((n) => n < passou[0] / 5), 'da segunda em diante só a diferença: ' + passou);
    estraga = true; v = muda(); assert.deepEqual(await pega(), v, 'diferença que não fecha: pede inteira'); estraga = false; const r = await w.fetch(url + '/api/erro'); assert.equal(r.status, 503); assert.equal((await r.json()).erro, 'x');
    { v = muda(); const n = pediu, u = url + '/api/m/teste?aba=y', [x, y] = await Promise.all([w.fetch(u), w.fetch(u)].map(async (p) => (await p).json())); assert.equal(pediu, n + 1, 'a mesma pergunta ao mesmo tempo: uma só'); assert.deepEqual([x, y], [v, v]); }
    v = muda(); assert.deepEqual(await pega(), v); const inteiro = texto; texto = '[' + l.slice(0, 40).join() + ']'; assert.deepEqual(await pega(), JSON.parse(texto), 'a parte que não mudou não vem'); texto = inteiro; v = muda(); assert.deepEqual(await pega(), v); assert.ok(passou.at(-1) < passou[0] / 5, 'depois da curta, a inteira ainda vem como diferença: ' + passou.slice(-3));
    document.hidden = true; for (const f of [...ouve]) f(); await pega(); salto = 6 * 60e3; const n = pediu, indo = pega(); await new Promise((ok) => setTimeout(ok, 60)); assert.equal(pediu, n, 'escondida há mais de 5 minutos: não pergunta'); document.hidden = false; for (const f of [...ouve]) f(); await indo; assert.equal(pediu, n + 1, 'voltou: pergunta na hora');
    assert.equal(w.ritmoDaLeitura(), '30 s'); calma = '3'; await pega(); assert.equal(w.ritmoDaLeitura(), '2 min', 'a tela diz o ritmo de verdade'); const t = pega({ signal: AbortSignal.timeout(80) }), m = pediu; await assert.rejects(t, 'espera a vez, e desiste quando quem pediu desiste'); assert.equal(pediu, m); salto += 31e3; await pega(); assert.equal(pediu, m + 1);
  } finally { Date.now = real; srv.close(); srv.closeAllConnections(); }
});
