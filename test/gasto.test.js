'use strict';
/* A trava da hospedagem (servidor/gasto.js): 5 GB por mês de tudo o que sai */
const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), { criarGasto, medir, TETO } = require('../servidor/gasto.js'), { pedir } = require('../servidor/pedir.js');
const MB = 1e6, DIA = 864e5, em = (s) => Date.parse(s + 'Z');
function mundo(inicio, mais = {}) { let t = em(inicio); const g = criarGasto({ relogio: () => t, rede: () => null, segredo: 's', ...mais }); return { g, anda: (ms) => { t += ms; }, hora: () => t, vai: (s) => { t = em(s); } }; }

test('o mês inteiro, com gente demais ou de menos: o ritmo se ajusta sozinho e o total nunca chega aos 5 GB', () => {
  for (const [porDia, fixo] of [[100, 0], [330, 0], [1500, 0], [5000, 0], [330, 60]]) {   // MB por dia no ritmo normal; fixo = o que não diminui com a calma
    const m = mundo('2027-01-01T00:00:00'); m.g.receber(['2027-01', 0, m.hora(), 'outro']); let normal = 0; const passo = 10 * 60e3;
    for (let t = 0; t < 31 * DIA; t += passo) { const c = m.g.calma(); m.g.conta('jms', ((porDia / c + fixo) * MB * passo) / DIA); if (c === 1) normal++; m.anda(passo); if (t + passo < 31 * DIA) assert.ok(m.g.usado() < 4920 * MB, `${porDia} MB por dia: ${m.g.usado() / MB}`); }
    if (porDia === 100) assert.equal(normal, 31 * 144, 'dentro da linha, sempre no ritmo normal'); assert.equal(m.g.usado(), 0, 'virou o mês: a conta recomeça'); assert.equal(m.g.calma(), 1);
  }
});
test('passou da linha do mês: lê mais devagar aos poucos; perto do fim do limite, quase para', () => {
  const m = mundo('2027-02-15T00:00:00'); m.g.receber(['2027-02', TETO / 2, m.hora(), 'outro']); m.g.conta('jms', 100 * MB); assert.equal(m.g.calma(), 1); m.g.conta('jms', 60 * MB); assert.ok(Math.abs(m.g.calma() - 2) < 0.01); m.g.conta('jms', 120 * MB); assert.ok(Math.abs(m.g.calma() - 8) < 0.01); m.g.conta('jms', 1000 * MB); assert.equal(m.g.calma(), 64);
});
test('a conta passa de um servidor para o outro e volta no cookie do aparelho; sem notícia, supõe o ritmo do teto', () => {
  const a = mundo('2027-03-10T00:00:00'); a.g.receber(['2027-03', 500 * MB, a.hora(), 'x']); a.g.conta('jms', 50 * MB); const b = mundo('2027-03-10T00:00:00'), linha = (TETO * 9) / 31; assert.ok(Math.abs(b.g.usado() - linha) < MB, 'ninguém contou: a linha do mês'); b.g.receber(a.g.copia()); assert.equal(Math.round(b.g.usado() / MB), 550); b.g.conta('techis', 5 * MB); assert.equal(Math.round(b.g.usado() / MB), 555);
  b.g.receber(['2027-03', 900 * MB, b.hora() - DIA, 'velho']); assert.equal(Math.round(b.g.usado() / MB), 555, 'notícia mais velha não vale'); b.g.receber(b.g.copia()); assert.equal(Math.round(b.g.usado() / MB), 555, 'nem a dele mesmo'); b.g.receber(['2027-02', 4000 * MB, b.hora(), 'y']); assert.equal(Math.round(b.g.usado() / MB), 555, 'nem a de outro mês');
  const ck = a.g.levar({ headers: {} }); assert.match(ck, /^gasto=2027-03\.550000000\.\d+\.[0-9a-f]{12}\.[0-9a-f]{24}; Path=\/api; HttpOnly; SameSite=Strict/); const req = { headers: { cookie: 'x=1; ' + ck.split(';')[0] } }; assert.equal(a.g.levar(req), '', 'uma vez por hora'); a.anda(61 * 60e3); assert.match(a.g.levar(req), /^gasto=/);
  const c = mundo('2027-03-11T00:00:00'); c.g.abrir({ headers: { cookie: ck.split(';')[0].replace('550000000', '000000001') } }); assert.equal(c.g.ver().sabe, false, 'conta mexida não entra'); c.g.abrir(req); assert.equal(c.g.ver().sabe, true); assert.ok(Math.abs(c.g.usado() / MB - 550 - TETO / MB / 31) < 1, 'do dia que ninguém contou, o ritmo do teto');
});
test('a placa de rede só informa: o trânsito interno da hospedagem não freia a leitura', () => {
  let rede = 1e9; const m = mundo('2027-03-10T00:00:00', { rede: () => rede }); m.g.receber(['2027-03', 0, m.hora(), 'x']); m.g.conta('jms', 100 * MB); rede += 300 * MB; m.anda(6e3); assert.equal(Math.round(m.g.usado() / MB), 100); assert.equal(m.g.ver().rede, 300);
});
test('em dezembro de 2026 a conta começou com o aviso de 5 GB já dado: até a virada, lê com calma; fora da hospedagem não há limite', () => {
  const m = mundo('2026-12-30T15:00:00'); assert.ok(Math.abs(m.g.calma() - 3) < 0.01); m.vai('2027-01-01T00:00:01'); assert.equal(m.g.calma(), 1); const l = mundo('2026-12-30T15:00:00', { ligada: false }); assert.equal(l.g.calma(), 1); assert.equal(l.g.levar({ headers: {} }), '');
});
test('conta o que sai de verdade: pedidos, fetch e respostas às páginas', async (T) => {
  const g = criarGasto({ rede: () => null, margem: 1 }), alvo = http.createServer((q, r) => { q.resume(); q.on('end', () => r.end('y'.repeat(5000))); }), srv = medir(g, http.createServer((q, r) => r.end('z'.repeat(300e3)))); for (const s of [alvo, srv]) await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); const por = () => g.ver().por, U = (s) => `http://127.0.0.1:${s.address().port}/`; T.after(() => { for (const s of [alvo, srv]) { s.closeAllConnections(); s.close(); } });
  for (let i = 0; i < 40; i++) await pedir(U(alvo), { method: 'POST', body: 'a'.repeat(10e3) }); const x = por().outros; assert.ok(x > 0.42 && x < 0.55, 'pedidos: ' + x); await (await fetch(U(srv))).text(); await new Promise((ok) => setTimeout(ok, 30)); const y = por(); assert.ok(y.paginas >= 0.3 && y.paginas < 0.34, 'página: ' + y.paginas);
  for (let i = 0; i < 40; i++) await (await fetch(U(alvo), { method: 'POST', body: 'a'.repeat(10e3) })).text(); const z = por().outros - x; assert.ok(z > 0.42 && z < 0.6, 'fetch: ' + z);
  // de quem é cada pedido, mesmo com vários ao mesmo tempo na mesma conexão
  const vai = (nome, n) => g.dentro(nome, async () => { for (let i = 0; i < n; i++) await pedir(U(alvo), { method: 'POST', body: 'a'.repeat(10e3) }); }); await Promise.all([vai('tv', 20), vai('curva', 60), vai('tv', 20)]); const m = g.ver().modulos; assert.ok(Math.abs(m.curva / m.tv - 1.5) < 0.05, JSON.stringify(m)); assert.ok(m.paginas > 0.4);
});
test('até ser comparada com a cobrança do Render, a conta daqui entra com 35% a mais', () => {
  const m = mundo('2027-01-02T00:00:00'); m.g.receber(['2027-01', 0, m.hora(), 'x']); m.g.pagina('telas', 100 * MB); m.g.pedido('gw.jtjms-br.com', 100 * MB, 0, false, 'tv'); const v = m.g.ver(); assert.ok(v.usado > 270 && v.usado < 290, String(v.usado)); assert.equal(v.modulos.tv, v.por.jms); assert.equal(v.margem, 1.35);
});

test('presença: sem ninguém com página aberta tudo é lido três vezes mais devagar; quem chega acorda a leitura; só com a TV aberta, o que ela não mostra espera', () => {
  const { criarPresenca } = require('../servidor/presenca.js'), { criarVigia } = require('../servidor/vigia.js'); let t = 1e9, c = 1, acordou = 0; const P = criarPresenca({ relogio: () => t, calma: () => c, acordar: () => { acordou++; } });
  assert.deepEqual([P.fator(), P.fator(true)], [1, 1], 'ao ligar, ritmo normal'); t += 5 * 60e3; assert.deepEqual([P.fator(), P.fator(true)], [3, 3]); P.veio('/api/tv/estado'); assert.deepEqual([P.fator(), P.fator(true), acordou], [1, 3, 1]);
  P.veio('/api/pronto/kpi'); P.veio('/api/pronto/kpi'); assert.deepEqual([P.fator(true), acordou], [1, 2], 'acorda uma vez só'); t += 5 * 60e3; c = 16; assert.equal(P.fator(), 1, 'com o mês apertado as páginas perguntam menos: espera mais por elas'); c = 1; assert.equal(P.fator(), 3);
  assert.equal(criarPresenca({ ligada: false, relogio: () => (t += 1e9) }).fator(true), 1, 'fora da hospedagem não há limite');
});
test('vigia: quem chega depois de um tempo sem ninguém não espera o ritmo lento terminar', async () => {
  const { criarVigia } = require('../servidor/vigia.js'); let t = 1e9, k = 3, n = 0; const V = criarVigia([{ nome: 'a', cada: 30e3, volta: async () => { n++; } }], { pode: () => true, relogio: () => t, calma: (x) => (assert.equal(x.nome, 'a'), k), descanso: 1 }), passa = () => new Promise((ok) => setImmediate(ok));
  V.olhar(); await passa(); await passa(); t += 40e3; V.olhar(); await passa(); assert.equal(n, 1, 'sozinho: 90 s'); k = 1; V.acordar(); await passa(); await passa(); assert.equal(n, 2); t += 29e3; V.acordar(); assert.equal(n, 2, 'dentro do ritmo normal não repete');
});

test('vigia: o ritmo melhorou sozinho (virou o mês), e a próxima volta não espera a hora marcada no ritmo lento', async () => {
  const { criarVigia } = require('../servidor/vigia.js'); let t = 1e9, k = 60, n = 0; const V = criarVigia([{ nome: 'a', cada: 30e3, volta: async () => { n++; } }], { pode: () => true, relogio: () => t, calma: () => k, descanso: 1 }), passa = () => new Promise((ok) => setImmediate(ok));
  V.olhar(); await passa(); await passa(); t += 300e3; V.olhar(); await passa(); assert.equal(n, 1, 'no ritmo lento, só em 30 min'); k = 1; V.olhar(); await passa(); await passa(); assert.equal(n, 2); t += 20e3; V.olhar(); assert.equal(n, 2, 'dentro do ritmo de agora não repete');
});
test('memória apertada: as pesadas andam uma de cada vez, a mais atrasada primeiro, e a TV não espera', async () => {
  const { criarVigia } = require('../servidor/vigia.js'), { criarAperto } = require('../servidor/aperto.js'); let t = 1e9, aperto = true; const andou = [], soltar = {}, tarefa = (nome, mais) => ({ nome, cada: 10e3, volta: () => { andou.push(nome); return new Promise((ok) => { soltar[nome] = ok; }); }, ...mais }), passa = async () => { for (let i = 0; i < 4; i++) await new Promise((ok) => setImmediate(ok)); };
  const V = criarVigia([tarefa('tv', { daTv: true }), tarefa('a'), tarefa('b'), tarefa('c')], { pode: () => true, relogio: () => t, apertado: () => aperto, descanso: 1 });
  V.olhar(); await passa(); assert.deepEqual(andou, ['tv', 'a']); V.olhar(); await passa(); assert.deepEqual(andou, ['tv', 'a'], 'uma só além da TV'); t += 60e3; soltar.a(); await passa(); t += 60e3; V.olhar(); await passa(); assert.deepEqual(andou, ['tv', 'a', 'b'], 'a que já andou volta para o fim da fila');
  aperto = false; V.olhar(); await passa(); assert.deepEqual(andou.slice(3).sort(), ['a', 'c'], 'sem aperto, todas juntas');
  let m = { heapUsed: 150 * 1048576, rss: 300 * 1048576 }, h = 0; const A = criarAperto({ relogio: () => (h += 5e3), memoria: () => m }); A.limpou(); assert.equal(A.apertado(), false); m = { heapUsed: 260 * 1048576, rss: 400 * 1048576 }; assert.equal(A.apertado(), false, 'entre as limpezas o número inclui o que já não serve'); A.limpou(); assert.equal(A.apertado(), true); assert.equal(A.viva(), 260);
  m = { heapUsed: 100 * 1048576, rss: 440 * 1048576 }; A.limpou(); assert.equal(A.apertado(), true, 'o total também conta'); m.rss = 300 * 1048576; assert.equal(A.apertado(), false);
  assert.equal(criarAperto({ ligada: false, memoria: () => ({ heapUsed: 9e9, rss: 9e9 }) }).apertado(), false, 'fora da hospedagem não há limite');
});

test('aba aberta antes da atualização tem cota: passou dela, a resposta espera e manda recarregar; a página nova não tem', async () => {
  const { criarAntigas } = require('../servidor/antigas.js'); let t = Date.parse('2026-12-30T17:00:00Z'); const a = criarAntigas({ relogio: () => t, segura: 5 }), req = (url, mais = {}) => ({ url, headers: { 'x-forwarded-for': '10.0.0.1, 10.0.0.9', 'user-agent': 'X', ...mais } }), velha = req('/api/curva/cargas');
  assert.equal(await a.pode(velha), true); a.levou(velha, 4 * MB); assert.equal(await a.pode(velha), true); a.levou(velha, 3 * MB); assert.equal(await a.pode(velha), false); assert.equal(a.recusadas(), 1);
  assert.equal(await a.pode(req('/api/curva/cargas', { 'x-rede': '1' })), true, 'página nova'); assert.equal(await a.pode(req('/api/token')), true, 'o token sempre passa'); assert.equal(await a.pode(req('/curva-chegada/')), true, 'recarregar sempre dá'); assert.equal(await a.pode(req('/api/curva', { 'x-forwarded-for': '10.0.0.2' })), true, 'outro aparelho');
  const b = criarAntigas({ relogio: () => t, segura: 5 }), rede = { 'x-rede': '1' }, inteira = req('/api/pronto/exp?v=1&desde=0', rede); b.levou(inteira, 7 * MB); assert.equal(await b.pode(inteira), false, 'a lista inteira do Expedido tem cota em qualquer aba'); for (const x of ['leve=1&de=2026-12-24&ate=2026-12-30', 'so=TESTE1', 'acha=888000000001']) { const q = req('/api/pronto/exp?' + x, rede); b.levou(q, 50 * MB); assert.equal(await b.pode(q), true, x); }
  t += 2 * 3600e3; assert.equal(await a.pode(velha), true, 'a cota volta aos poucos'); const l = criarAntigas({ ligada: false }); l.levou(velha, 50 * MB); assert.equal(await l.pode(velha), true, 'fora da hospedagem não há limite');
});
