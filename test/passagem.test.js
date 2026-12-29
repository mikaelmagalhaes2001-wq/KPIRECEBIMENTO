'use strict';
/* O servidor novo recebe do que está no ar o que ele já leu (servidor/passagem.js). node test/passagem.test.js — tudo com dados inventados */
const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), zlib = require('node:zlib');
const { criarPassagem, selo, emPedacos, ROTA } = require('../servidor/passagem.js'), { criarServidor } = require('../servidor/app.js'), { subir, TOKEN } = require('./falso.js');
const noAr = async (srv) => { await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); return 'http://127.0.0.1:' + srv.address().port; }, SEGREDO = 'segredo-inventado-para-teste', CHAVE = 'chave-inventada-da-tv-0001';

test('passagem: só para quem tem o mesmo segredo, na hora, e pedaço mexido é recusado', async () => {
  const peças = () => ({ a: { selo: '1', sair: () => [{ m: new Map([['x', new Set([1, 2])]]), b: Buffer.from('oi') }, 'dois'], entrar: (x) => veio.push(x), fim: () => veio.push('fim') }, b: { selo: 'antigo', sair: () => [1], entrar: () => assert.fail('a regra mudou: esta parte é lida de novo') }, c: { selo: '1', sair: () => [1, 2], entrar: () => { throw new Error('estragada'); } }, d: { selo: '1', sair: () => [3], entrar: () => {} } }); const veio = []; let hora = 1e12, estraga = false;
  const A = criarPassagem({ segredo: SEGREDO, partes: peças(), relogio: () => 1e12 }), srv = http.createServer(async (q, r) => { if (q.url === '/saude') return r.end('{}'); if (estraga) { const w = r.write.bind(r); r.write = (b) => { b[b.length - 1] ^= 1; return w(b); }; } if (!(await A.entregar(q, r))) { r.writeHead(404); r.end('{}'); } }), url = await noAr(srv);
  try {
    const novo = (s, p) => criarPassagem({ segredo: s, partes: Object.assign(peças(), p), relogio: () => hora, pausa: 1 }), nova = { b: { ...peças().b, selo: 'novo' } };
    assert.equal((await fetch(url + ROTA)).status, 404); const nada = async (n, u = url) => { const r = await n.receber(u); assert.deepEqual([r.partes, r.bytes], [[], 0]); return r.tentou; }; assert.deepEqual(await nada(novo('outro segredo', nova)), Array(3).fill('dados: HTTP 404'), 'tenta três vezes e guarda o motivo'); hora += 3 * 60e3; assert.equal((await nada(novo(SEGREDO, nova))).length, 3, 'pedido velho não vale'); hora = 1e12; assert.equal(veio.length, 0);
    const r = await novo(SEGREDO, nova).receber(url); assert.deepEqual(r.partes, ['a', 'd'], 'uma parte com defeito não impede as outras'); assert.deepEqual([[...veio[0].m.get('x')], veio[0].b.toString(), veio[1], veio[2]], [[1, 2], 'oi', 'dois', 'fim']);
    veio.length = 0; estraga = true; assert.deepEqual((await novo(SEGREDO, nova).receber(url)).partes, []); assert.equal(veio.length, 0, 'mexido no caminho: nada entra'); assert.equal(await criarPassagem({ segredo: '', partes: {} }).receber(url), null); assert.match((await nada(novo(SEGREDO), 'http://127.0.0.1:9')).join(), /^saude: /, 'ninguém no ar: começa do zero');
  } finally { srv.close(); srv.closeAllConnections(); }
  assert.deepEqual([...emPedacos([1, 2, 3, 4, 5], 2)], [[1, 2], [3, 4], [5]]); assert.notEqual(selo('servidor/tv.js'), selo('servidor/curva.js')); assert.equal(selo('servidor/bipes.js', { so: true }), selo('servidor/bipes.js', { so: true })); assert.notEqual(selo('servidor/bipes.js', { so: true }), selo('servidor/bipes.js', { so: true, prova: 'outra regra' }));
});

test('publicação nova: abre com tudo o que a anterior já tinha lido, sem perguntar de novo ao JMS', { timeout: 110e3 }, async () => {
  const falso = await subir(60, 20, true), rapido = { passo: 20, descanso: 0 }, A = criarServidor({ jms: falso.url, vigiar: true, secret: SEGREDO, ritmoVigia: rapido }), a = await noAr(A), B = criarServidor({ jms: falso.url, vigiar: true, passar: true, secret: SEGREDO }), SIS = { headers: { authToken: 'sistema' } };
  const pega = async (u, o = SIS) => { const r = await fetch(u, o); return { status: r.status, j: await r.json() }; }, espera = async (f, n) => { for (let i = 0; i < 300; i++) { const x = await f(); if (x) return x; await new Promise((ok) => setTimeout(ok, 200)); } assert.fail('não terminou: ' + n); };
  try {
    assert.equal((await fetch(a + '/api/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) })).status, 200);
    const s = await espera(async () => { const x = (await pega(a + '/saude')).j; return ['tv', 'curva', 'kpi', 'expedido', 'produtividade', 'contas'].every((n) => x.tarefas[n].voltas) && x.piso.linhas > 0 && x; }, 'primeira leitura');
    assert.equal(s.passagem, null); const antes = {}; for (const m of ['kpi', 'exp', 'prod']) antes[m] = (await pega(a + '/api/pronto/' + m)).j;
    const n0 = falso.pedidos.length, r = await B.passar(a); assert.ok(r, 'recebeu'); for (const p of ['cofre', 'lancadas', 'bipes', 'kpi', 'exp', 'viagens', 'descargas', 'cargas', 'saidas', 'recebidos', 'tv', 'curva', 'modulos']) assert.ok(r.partes.includes(p), 'faltou ' + p); const b = await noAr(B);
    const x = (await pega(b + '/saude')).j; assert.equal(x.token, 'ok', 'ninguém precisa colar o token de novo'); assert.ok(x.piso.linhas >= s.piso.linhas, 'a Produtividade e o piso já contados antes de atender'); for (const n of ['curva', 'kpi', 'expedido', 'produtividade']) assert.ok(x.tarefas[n].voltas, n + ' não espera outra primeira volta');
    for (const m of ['kpi', 'exp', 'prod']) { const y = (await pega(b + '/api/pronto/' + m)).j; assert.equal(y.pronta, true, m); if (m !== 'prod') { assert.equal(y.serie, antes[m].serie, 'a página aberta segue recebendo só o que mudar'); assert.deepEqual(new Map(y.m), new Map(antes[m].m)); } else assert.ok(y.m.piso.total >= antes.prod.m.piso.total && y.m['dia:' + y.hoje].rec.remessas >= antes.prod.m['dia:' + y.hoje].rec.remessas); }
    const feitos = falso.pedidos.length - n0; assert.ok(feitos < 400, feitos + ' pedidos ao JMS dos dois servidores: nada foi lido do zero');
  } finally { for (const s of [A, B]) { s.close(); s.closeAllConnections(); } falso.fechar(); }
});

for (const [nome, rota, falsoDe] of [['a TV, com o recebido do dia', 'estado?r=1', async () => { const f = await subir(60, 5, true); return { fechar: f.fechar, op: { jms: f.url, secret: SEGREDO }, token: TOKEN }; }], ['a Composição', 'ordem', async () => { const { subirTv, TOKEN: T } = require('./falsotv.js'), f = await subirTv(); return { fechar: f.fechar, op: f.op, token: T }; }]]) test(`publicação nova: ${nome} abre na hora, com o mesmo que estava na tela`, { timeout: 60e3 }, async () => {
  const falso = await falsoDe(), op = Object.assign({ chaveTv: CHAVE }, falso.op), A = criarServidor(op), a = await noAr(A), B = criarServidor(op), pega = async (u) => (await fetch(u + '/api/tv/' + rota, { headers: { authToken: 'sistema' } })).json();
  try {
    assert.equal((await fetch(a + '/api/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: falso.token }) })).status, 200); let e; for (let i = 0; i < 300; i++) { e = await pega(a); if (e.leitura.completa && (rota === 'ordem' || e.fontes.recebidos.em)) break; await new Promise((ok) => setTimeout(ok, 100)); } assert.ok(e.leitura.completa, JSON.stringify(e.leitura));
    const r = await B.passar(a); for (const p of ['cofre', 'lancadas', 'viagens', 'descargas', 'cargas', 'saidas', 'recebidos', 'tv']) assert.ok(r.partes.includes(p), 'faltou ' + p); const b = await noAr(B), y = await pega(b); assert.equal(y.leitura.completa, true, JSON.stringify(y.leitura));
    const sem = (d) => JSON.parse(JSON.stringify(d, (k, v) => (['visto', 'em'].includes(k) ? undefined : v))); assert.deepEqual(sem(y.dados), sem(e.dados)); if (rota === 'ordem') assert.deepEqual(sem(y.ordem), sem(e.ordem)); else assert.ok(Object.values(y.dados.recebidos).some((d) => d.total > 100), 'o recebido do dia veio junto');
  } finally { for (const s of [A, B]) { s.close(); s.closeAllConnections(); } falso.fechar(); }
});
