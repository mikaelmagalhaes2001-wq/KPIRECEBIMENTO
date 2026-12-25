'use strict';
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { simular, CHAVE, TOKEN } = require('./simulado.js'), PUB = path.join(__dirname, '..', 'public'), ler = (n) => fs.readFileSync(path.join(PUB, n), 'utf8');
let sim; before(async () => { sim = await simular({ viagens: 40 }); }); after(() => sim.fechar());
const links = () => [...ler('menu.js').matchAll(/^ {4}\[(TV(?: \+ '([^']*)')?|'([^']+)'), '([^']+)'/gm)].map((m) => [m[3] || '/tv-q7m4xk/' + (m[2] || ''), m[4]]);

test('menu: leva a todos os módulos, menos a Produtividade, e todos existem', async () => {
  const l = links(); assert.deepEqual(l.map((x) => x[1]), ['Início', 'KPI Recebimento', 'Expedido e Não Chegou', 'TV de Recebimento', 'Mapa de veículos', 'Fila do pátio']);
  for (const [h, n] of l) { const r = await fetch(sim.url + h); assert.equal(r.status, 200, n); const t = await r.text(); assert.match(t, /src="\/menu\.js"/, n); assert.match(t, /href="\/menu\.css"/, n); assert.match(t, /tokenjms\.js"/, n); assert.match(t, /memoria\.js"/, n); }
  const inicio = ler('index.html'); for (const [h] of l.slice(1)) assert.ok(inicio.includes(`href="${h}"`), 'quadro na principal: ' + h);
});

test('todas as páginas do menu acham os próprios arquivos', async () => {
  for (const [h] of links()) { const u = sim.url + h, t = await (await fetch(u)).text(); for (const [, a] of t.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.equal((await fetch(new URL(a, u))).status, 200, h + ' -> ' + a); }
});

test('token: estado, aviso entre abas e recusa valem só para o token guardado', () => {
  const guarda = new Map(), abas = [], abrir = () => {
    const ouve = [], w = { addEventListener: (_, f) => ouve.push(f) }, eu = { ouve }; abas.push(eu); const avisa = (key) => abas.forEach((a) => a !== eu && a.ouve.forEach((f) => f({ key })));
    const localStorage = { getItem: (k) => (guarda.has(k) ? guarda.get(k) : null), setItem: (k, v) => { guarda.set(k, String(v)); avisa(k); }, removeItem: (k) => { if (guarda.delete(k)) avisa(k); } };
    vm.runInNewContext(ler('tokenjms.js'), { window: w, localStorage, Date, JSON, String }); return w.TokenJms;
  };
  const a = abrir(), b = abrir(); let trocasA = 0, trocasB = 0, estadosB = 0; a.aoMudar(() => trocasA++); b.aoMudar(() => trocasB++); b.aoEstado(() => estadosB++);
  assert.equal(a.estado(), 'falta'); a.guardar('um'); assert.equal(b.estado(), 'ok'); assert.equal(trocasA, 0, 'quem salvou já sabe'); assert.equal(trocasB, 1); assert.equal(estadosB, 1);
  b.recusado('outro'); assert.equal(a.estado(), 'ok', 'recusa de token antigo não derruba o novo'); b.recusado('um'); assert.equal(a.estado(), 'vencido'); a.valeu('um'); assert.equal(b.estado(), 'ok');
  b.recusado('um'); a.guardar('dois'); assert.equal(b.estado(), 'ok', 'token novo limpa a recusa'); a.apagar(); assert.equal(b.estado(), 'falta'); assert.equal(a.limpa(' "authtoken: abc" '), 'abc');
});

test('entrada: quem pede o token é só o menu, e a TV pergunta antes se o servidor já tem', async () => {
  assert.match(ler('menu.js'), /situacao\(\); entrada\(\);/); for (const n of ['kpi/index.html', 'analisereceb.js', 'expedido-n5qnad/index.html', 'expedido-n5qnad/app.js', 'tv-q7m4xk/index.html', 'tv-q7m4xk/app.js', 'tv-q7m4xk/etiquetas.html', 'inicio.js']) assert.doesNotMatch(ler(n), /YL_TOKEN|TokenJms\.guardar\(/, n + ': a janela de colar é uma só, a do menu');
  assert.equal((await fetch(sim.url + '/api/tv/jms')).status, 401); const cab = { 'x-tv-chave': CHAVE }, q = async () => (await (await fetch(sim.url + '/api/tv/jms', { headers: cab })).json()).token;
  assert.equal(await q(), 'falta'); assert.equal((await fetch(sim.url + '/api/tv/token', { method: 'POST', headers: cab, body: JSON.stringify({ token: TOKEN }) })).status, 200); assert.equal(await q(), 'ok');
});

test('ninguém precisa digitar a chave da TV: nenhuma página pede', () => {
  for (const n of ['index.html', 'inicio.js', 'menu.js', 'tv-q7m4xk/index.html', 'tv-q7m4xk/app.js', 'tv-q7m4xk/etiquetas.html', 'tv-q7m4xk/etiquetas.js']) assert.doesNotMatch(ler(n), /chave da TV|fChave|entrarChave/i, n);
});

test('simulado: um endereço só para tudo, como no ar', async () => {
  const p = await fetch(sim.url + '/api/planilha', { headers: { authToken: TOKEN } }); assert.equal(p.status, 200); assert.equal((await fetch(sim.url + '/api/tv/estado')).status, 401);
  const e = await fetch(sim.url + '/api/tv/entrar', { method: 'POST', body: JSON.stringify({ chave: CHAVE }) }); assert.equal(e.status, 200); assert.equal((await fetch(sim.url + '/api/tv/estado', { headers: { cookie: e.headers.get('set-cookie').split(';')[0] } })).status, 200);
});
