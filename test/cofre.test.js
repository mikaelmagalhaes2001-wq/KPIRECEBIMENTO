'use strict';
const { test, after } = require('node:test'), assert = require('node:assert/strict'), { criarServidor } = require('../servidor/app.js'), { criarCofre } = require('../servidor/cofre.js'), { subirTv, TOKEN } = require('./falsotv.js');
const CHAVE = 'chave-de-teste-da-tv-1234', abertos = []; after(() => abertos.forEach((f) => f()));
class Falha extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const PAGE = '/api/jms/tmsShipment/page?' + new URLSearchParams({ current: 1, size: 1, searchType: 'manage', pointNetworkCode: '53102', startDateTime: '2026-01-01 00:00:00', endDateTime: '2026-01-01 23:59:59' });
async function abrir(mais) {
  const falso = await subirTv(), s = criarServidor(Object.assign({ chaveTv: CHAVE }, falso.op, mais)); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); abertos.push(() => { falso.fechar(); s.closeAllConnections(); s.close(); });
  const base = 'http://127.0.0.1:' + s.address().port, pede = async (r, o = {}) => { const x = await fetch(base + r, o), t = await x.text(); return { status: x.status, t, j: JSON.parse(t), ck: x.headers.get('set-cookie') }; }; return { falso, pede, colar: (token, h) => pede('/api/token', { method: 'POST', headers: h, body: JSON.stringify({ token }) }), estado: (cookie) => pede('/api/token', cookie ? { headers: { cookie } } : {}) };
}
const SIS = { headers: { authToken: 'sistema' } };

test('uma pessoa cola e todos usam: o JMS recebe o token verdadeiro e a página nunca o vê', async () => {
  const s = await abrir(); assert.deepEqual((await s.estado()).j, { estado: 'falta' }); const sem = await s.pede(PAGE, SIS); assert.equal(sem.status, 401); assert.match(sem.j.erro, /sem token/);
  assert.equal((await s.colar('')).status, 400); assert.equal((await s.colar('sistema')).status, 400); assert.equal((await s.colar('inventado')).status, 401); assert.equal((await s.estado()).j.estado, 'vencido');
  const c = await s.colar(` "${TOKEN}" `, { 'x-forwarded-proto': 'https' }); assert.equal(c.status, 200); assert.equal(c.j.estado, 'ok'); assert.match(c.ck, /^cofre=[\w-]+; Path=\/api; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure$/); assert.ok(!(c.ck + c.t).includes(TOKEN) && !Buffer.from(c.ck.slice(6).split(';')[0], 'base64url').toString('latin1').includes(TOKEN), 'o cookie vai cifrado');
  const r = await s.pede(PAGE, SIS); assert.equal(r.j.code, 1); assert.equal(s.falso.pedidos.filter((p) => /tmsShipment\/page/.test(p.caminho || p)).length > 0, true); assert.ok(!r.t.includes(TOKEN)); assert.equal((await s.pede('/api/planilha', SIS)).status, 200); assert.equal((await s.pede('/api/planilha')).status, 401, 'quem não é a página não passa sem querer');
});

test('servidor que reiniciou recebe o token de volta do primeiro aparelho, e ele volta a valer para todos', async () => {
  const s = await abrir(), ck = (await s.colar(TOKEN)).ck.split(';')[0], novo = await abrir(); assert.equal((await novo.estado()).j.estado, 'falta'); const r = await novo.estado(ck); assert.equal(r.j.estado, 'ok'); assert.ok(r.ck, 'leva a cópia deste servidor'); assert.equal((await novo.estado()).j.estado, 'ok', 'agora vale para quem não tem nada'); assert.equal((await novo.estado(r.ck.split(';')[0])).ck, null, 'já está em dia: não repete o cookie');
  const outraChave = await abrir({ chaveTv: 'outra-chave-de-teste-1234' }); assert.equal((await outraChave.estado(ck)).j.estado, 'falta', 'só este servidor abre o cookie'); const torto = ck.slice(0, -4) + 'AAAA'; assert.equal((await (await abrir()).estado(torto)).j.estado, 'falta');
});

test('cofre: guarda o de cada pessoa, passa para o seguinte quando um vence e só então pede outro', async () => {
  let bons = new Set(['a', 'b', 'c', 'd']), t = 0, trocas = 0, fora = false; const conferir = async (v) => { if (fora) throw new Falha(502, 'fora do ar'); if (!bons.has(v)) throw new Falha(401, 'recusado'); }, c = criarCofre({ segredo: 's', relogio: () => ++t, conferir, aoTrocar: () => trocas++ }, Falha);
  for (const v of ['a', 'b', 'c', 'd']) await c.guardar(v); assert.equal(c.atual(), 'd'); assert.equal(trocas, 4); assert.equal(await c.recusado('d'), false, 'o JMS ainda aceita: era só aquela consulta'); await assert.rejects(c.usar(async () => { throw new Falha(401, 'x'); }), (e) => e.status === 502); assert.equal(c.atual(), 'd');
  bons.delete('d'); const usados = []; assert.equal(await c.usar(async (v) => { usados.push(v); if (!bons.has(v)) throw new Falha(401, 'x'); return 'ok ' + v; }), 'ok c'); assert.deepEqual(usados, ['d', 'c'], 'a mesma consulta segue com o seguinte');
  fora = true; assert.equal(await c.recusado('c'), false, 'JMS fora do ar não descarta o token'); fora = false; bons = new Set(); await assert.rejects(c.usar(async () => { throw new Falha(401, 'x'); }), (e) => e.status === 401 && /venceu/.test(e.message)); assert.equal(c.estado().estado, 'vencido'); assert.equal(c.atual(), '');
  bons = new Set(Array.from({ length: 25 }, (_, i) => 'p' + i)); for (const v of bons) await c.guardar(v); assert.deepEqual([c.atual(), c.estado().n], ['p24', 20], 'guarda até 20');
});

test('cada pessoa tem o seu token: colar um não tira o outro, e o que uma não pode ver é consultado com o de outra', async () => {
  let bons = new Set(['ana', 'bia', 'caio']), t = 1e6, conferidas = 0; const conferir = async (v) => { conferidas++; if (!bons.has(v)) throw new Falha(401, 'recusado'); }, c = criarCofre({ segredo: 's', relogio: () => t, conferir }, Falha), usados = [], tela = (quem) => async (v) => { usados.push(v); if (!quem.includes(v)) throw new Falha(401, 'sem acesso'); return v; };
  for (const v of ['ana', 'bia', 'caio']) { t += 1000; await c.guardar(v); } assert.deepEqual(c.estado(), { estado: 'ok', em: t, n: 3 });
  assert.equal(await c.usar(tela(['ana']), undefined, 'linhas'), 'ana'); assert.deepEqual(usados.splice(0), ['caio', 'bia', 'ana']); assert.equal(c.estado().n, 3, 'falta de acesso não derruba ninguém'); assert.equal(await c.usar(tela(['ana']), undefined, 'linhas'), 'ana'); assert.deepEqual(usados.splice(0), ['ana'], 'já sabe quem pode');
  assert.equal(await c.usar(tela(['caio']), undefined, 'viagens'), 'caio', 'nas outras telas segue o mais novo'); usados.length = 0; await assert.rejects(c.usar(tela([]), undefined, 'nada'), (e) => e.status === 502 && /nenhum dos tokens/.test(e.message)); assert.deepEqual(usados.splice(0), ['caio', 'bia', 'ana']); await assert.rejects(c.usar(tela([]), undefined, 'nada'), (e) => e.status === 502); assert.equal(usados.length, 1, 'não insiste com todos a cada consulta');
  bons.delete('bia'); t += 16 * 60e3; conferidas = 0; await c.abrir({ headers: {} }); await new Promise((ok) => setTimeout(ok, 5)); assert.equal(conferidas, 2, 'confere só os de reserva'); assert.equal(c.estado().n, 2, 'a reserva que venceu sai da conta'); assert.equal(c.atual(), 'caio');
});

test('cofre: cookie com token mais novo entra na frente; mais velho fica de reserva; vencido não volta', async () => {
  const bons = new Set(['velho', 'meio', 'novo']); let t = 0; const conferir = async (v) => { if (!bons.has(v)) throw new Falha(401, 'recusado'); }, novo = () => criarCofre({ segredo: 's', relogio: () => (t += 60e3), conferir }, Falha), bisc = (c) => { let k = ''; c.levar({ headers: {} }, { setHeader: (_, v) => { k = v.split(';')[0]; } }); return { headers: { cookie: 'outro=1; ' + k } }; };
  const a = novo(), b = novo(), d = novo(), s = novo(); await a.guardar('velho'); await b.guardar('meio'); await d.guardar('novo'); await s.abrir(bisc(b)); assert.equal(s.atual(), 'meio'); await s.abrir(bisc(a)); assert.equal(s.atual(), 'meio'); await s.abrir(bisc(d)); await new Promise((ok) => setTimeout(ok, 5)); assert.equal(s.atual(), 'novo');
  bons.delete('novo'); bons.delete('meio'); assert.equal(await s.recusado('novo'), true); assert.equal(await s.recusado('meio'), true); assert.equal(s.atual(), 'velho'); await s.abrir(bisc(d)); await new Promise((ok) => setTimeout(ok, 5)); assert.equal(s.atual(), 'velho');
});
