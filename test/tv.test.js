'use strict';
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { criarServidor } = require('../servidor/app.js'), { contar, criarDescargas } = require('../servidor/descargas.js'), { telefone } = require('../servidor/viagens.js'), { veiculo } = require('../servidor/techis.js');
const { subirTv, TOKEN, SEGREDO, MAPA } = require('./falsotv.js'), R = require('../public/tv-q7m4xk/regras.js');
const CHAVE = 'chave-de-teste-da-tv-1234', RAIZ = path.join(__dirname, '..');

const abertos = [];
async function abrir(mais, semToken) {
  const falso = await subirTv(), s = criarServidor(Object.assign({ chaveTv: CHAVE }, falso.op, mais)); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); abertos.push(() => { falso.fechar(); s.closeAllConnections(); s.close(); });
  const base = 'http://127.0.0.1:' + s.address().port, eu = {}, tv = async (rota, corpo, cab = eu) => { const r = await fetch(base + '/api/tv/' + rota, corpo ? { method: 'POST', headers: cab, body: JSON.stringify(corpo) } : { headers: cab }), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_) { /* imagem */ } return { status: r.status, h: r.headers, t, j }; };
  /** pergunta até a condição valer; cada leitura do servidor roda por trás do pedido */
  const ate = async (f) => { for (let i = 0; i < 100; i++) { const r = await tv('estado'); if (f(r.j)) return r.j; await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('a leitura não chegou a tempo'); };
  if (semToken) return { falso, base, tv, ate, eu };
  const l = await fetch(base + '/api/tv/token', { method: 'POST', body: JSON.stringify({ token: TOKEN }) }); eu.cookie = (l.headers.get('set-cookie') || '').split(';')[0];   // como quem cola o token na entrada
  return { falso, base, tv, ate, eu };
}
let a, cheio;
before(async () => { a = await abrir(); assert.equal((await a.tv('token', { token: TOKEN })).status, 200); cheio = await a.ate((e) => e.fontes.jms.em && e.fontes.bipes.em && e.fontes.techis.em && Object.keys(e.dados.techis).length > 8); });
after(() => abertos.forEach((f) => f()));
const v = (d, n) => R.juntar(d, R.agoraBR()).find((x) => x.id.endsWith(String(n).padStart(3, '0')));

test('TV: sem um token do JMS que valha não sai nada, nem com a chave do servidor; com um, abre para qualquer aparelho', async () => {
  const s = await abrir(null, true); for (const cab of [{}, { 'x-tv-chave': CHAVE }, { cookie: 'tv=' + CHAVE }, { cookie: 'cofre=' + 'a'.repeat(80) }]) for (const r of ['estado', 'caminho?id=TSTX26000000009', 'rastros', 'mapa/ruas/5/11/17']) assert.equal((await s.tv(r, null, cab)).status, 401, r);
  assert.equal((await s.tv('entrar', { chave: CHAVE }, {})).status, 405, 'a chave não abre'); const ruim = await s.tv('token', { token: 'inventado' }, {}); assert.equal(ruim.status, 401); assert.equal(ruim.h.get('set-cookie'), null); assert.equal((await s.tv('estado', null, {})).status, 401);
  assert.equal((await s.tv('token', { token: TOKEN }, {})).status, 200); assert.equal((await s.tv('estado', null, {})).status, 200, 'outro aparelho, sem cookie nem token'); assert.equal((await s.tv('estado', { x: 1 })).status, 405); assert.equal((await (await abrir({ chaveTv: '' })).tv('estado')).status, 503);
});

test('TV: nenhum segredo nem documento de motorista chega à tela, e a chave não está em arquivo nenhum', async () => {
  const t = JSON.stringify(cheio) + JSON.stringify(cheio.fontes); for (const x of [SEGREDO, MAPA, TOKEN, CHAVE, '000.111.222-33', 'renavam', 'documento', 'driverIdCard', 'OUTRO CAMINHÃO', 'ERR0E00', 'comentário interno', '1130000000']) assert.ok(!t.includes(x), x);
  for (const p of ['public', 'servidor', 'test']) for (const n of fs.readdirSync(path.join(RAIZ, p), { recursive: true }).filter((n) => /\.(html|js|css)$/.test(n) && !n.startsWith('lib'))) assert.doesNotMatch(fs.readFileSync(path.join(RAIZ, p, n), 'utf8'), /pk\.eyJ|cli_[a-z0-9]{12,}/, n);
});

test('TV: um caminhão novo ainda sem contagem não fecha a tela de quem chega: vale a última leitura inteira, e ele entra quando for contado', async () => {
  let passou = 0; const s = await abrir({ relogio: () => Date.now() + passou }), antes = await s.ate((e) => e.leitura.completa), v = s.falso.viagens[8], naTela = (e) => e.dados.bipes[v.id]; assert.equal(naTela(antes), undefined, 'a caminho');
  s.falso.estado.semBipes = true; const ha = (m) => R.soma(R.agoraBR(), -m); Object.assign(v, { st: 'RECEBENDO', checkinH: ha(30), deslH: ha(20), iniH: ha(15), bip: 300 }); passou += 32e3;
  const aberta = async () => (await s.tv('estado?v=' + antes.versao)).j; let e = null; for (let i = 0; i < 80 && !(e && !e.leitura.completa); i++) { e = await aberta(); await new Promise((ok) => setTimeout(ok, 50)); } assert.equal(e.leitura.completa, false, 'o caminhão novo ainda não foi contado'); assert.ok(e.versao !== antes.versao);
  const chega = (await s.tv('estado')).j; assert.equal(chega.leitura.completa, true, 'quem chega não espera por ele'); assert.match(chega.leitura.lidoEm, /^\d{4}-/); assert.ok(chega.leitura.passos.every((p) => p.feito >= p.de)); assert.notEqual(chega.versao, e.versao); assert.equal(naTela(chega), undefined); assert.ok(chega.dados.planilha.find((x) => x.id === v.id).status !== 'RECEBENDO', 'nada pela metade: ele aparece como estava na última leitura inteira');
  s.falso.estado.semBipes = false; passou += 35e3; const depois = await s.ate((x) => x.leitura.completa && naTela(x)); assert.ok(naTela(depois).q >= 300);
});

test('TV: depois de um tempo sem ninguém na página, quem abre espera a renovação em vez de ver o número antigo', async () => {
  let passou = 0; const s = await abrir({ relogio: () => Date.now() + passou }); assert.ok((await s.ate((e) => e.leitura.completa)).leitura.completa);
  passou += 2 * 60e3; assert.equal((await s.tv('estado')).j.leitura.completa, true, 'dois minutos: ainda vale');
  passou += 20 * 60e3; const v = (await s.tv('estado')).j.leitura; assert.equal(v.completa, false, 'vinte minutos: não vale mais'); assert.ok(v.passos.some((p) => p.feito < p.de), 'falta reler');   // a leitura que já estava a caminho quando o relógio pulou chega nova, e vale
  const e = await s.ate((x) => x.leitura.completa); assert.ok(e.agora - e.fontes.jms.em < 60e3); assert.ok(e.agora - e.fontes.bipes.em < 60e3);
});

test('TV: no caminhão aberto, o que entrou antes do dia fica explicado e a conta fecha', () => {
  const v = (q, t) => ({ id: 'A', prev: 1000, sit: 'patio', naFila: true, partiu: true, plan: '2026-12-24 20:00:00', chegou: '2026-12-24 20:00:00', eta: {}, receb: { q, f: 'JMS', t } }), c = R.cartoes([v(11, { '2026-12-24 T2': 11 }), v(300, { '2026-12-24 T2': 100, '2026-12-25 T3': 200 })], '2026-12-25', 'DIA', '2026-12-25');
  assert.deepEqual([c.previsto, c.recebido, c.antes, c.pendente], [2000, 200, 111, 1689]); assert.equal(c.previsto, c.recebido + c.antes + c.pendente);
});

test('TV: previsto = antes + hoje + outro bipe + pendente + expedido e não chegou + conferindo, em qualquer dia e turno; o que veio de fora do previsto fica à parte', () => {
  const D = '2026-12-25', v = (id, prev, sit, q, t, mais) => Object.assign({ id, prev, prevF: 'JMS', sit, naFila: sit === 'patio', partiu: true, plan: D + ' 08:00:00', chegou: D + ' 07:00:00', fim: sit === 'feito' ? D + ' 09:00:00' : '', eta: {}, receb: { q, f: q ? 'JMS' : '', t } }, mais);
  const l = [v('A', 1000, 'descg', 700, { [D + ' T3']: 100, [D + ' T1']: 500, '2026-12-24 T2': 100 }), v('B', 500, 'feito', 520, { [D + ' T1']: 520 }), v('C', 300, 'feito', 250, { [D + ' T1']: 250 }), v('E', 80, 'feito', 0, {}), v('F', 900, 'patio', 0, {}),
    v('VELHA', 50, 'feito', 40, { [D + ' T1']: 5, '2026-12-23 T1': 35 }, { fim: '2026-12-23 09:00:00', plan: '2026-12-23 08:00:00' }), v('G', 0, 'descg', 7, { [D + ' T1']: 7 }, { prevF: '' })];
  const c = R.cartoes(l, D, 'DIA', D); assert.deepEqual([c.previsto, c.antes, c.noPrevisto, c.pendente, c.naoChegou, c.conferindo], [2780, 100, 1350, 1200, 0, 130], 'sem a resposta do Expedido, o que falta nos descarregados não vira "não chegou"'); assert.deepEqual([c.recebido, c.fora, c.unico], [1382, 32, false]); assert.equal(Math.floor(c.pct), Math.floor(100 * 1450 / 2780));
  const g = { [D]: { total: 1600, turnos: { T1: 1500, T2: 0, T3: 100 }, v: { A: [500, 0, 100, 0, 0, 0], B: [500, 0, 0, 20, 0, 0], C: [240, 0, 0, 10, 0, 0], VELHA: [5, 0, 0, 0, 0, 0], G: [0, 0, 0, 7, 0, 0], OUTRA: [40, 0, 0, 3, 0, 0] }, b: { 'SP GRU': [170, 0, 0] }, n: [5, 0, 0], nomes: { OUTRA: ['SRR-CGE-0500-1', 'ES SRR', '2026-12-22'] } } }, u = R.cartoes(l, D, 'DIA', D, g); assert.deepEqual([u.recebido, u.fora, u.unico, u.pendente], [1600, 250, true, 1200]);
  assert.deepEqual(u.deFora.map((x) => [x.tipo, x.id || x.base || '', x.nome || '', x.dia || '', x.q]), [['base', 'SP GRU', '', '', 170], ['outro', 'OUTRA', 'SRR-CGE-0500-1', '2026-12-22', 43], ['mais', 'B', '', D, 20], ['semq', 'G', '', D, 7], ['outro', 'VELHA', '', '2026-12-23', 5], ['nada', '', '', '', 5]], 'cada pacote de fora tem dono'); assert.equal(u.deFora.reduce((n, x) => n + x.q, 0), u.fora); assert.equal(R.cartoes(l, D, 'T1', D, g).recebido, 1500);
  for (const esc of ['DIA', 'T1', 'T2', 'T3']) for (const dia of [D, '2026-12-24', '2026-12-23']) { const x = R.cartoes(l, dia, esc, D); assert.equal(x.previsto, x.antes + x.noPrevisto + x.outroBipe + x.pendente + x.naoChegou + x.conferindo, dia + ' ' + esc); }
  // com a conferência do Expedido: [não chegou, chegou por outro bipe, sem resposta]
  const com = l.map((x) => Object.assign({}, x, { exp: { B: [30, 10, 0], C: [12, 38, 0], E: [70, 4, 6] }[x.id] || null })), e = R.cartoes(com, D, 'DIA', D, g);
  assert.deepEqual([e.previsto, e.antes, e.noPrevisto, e.outroBipe, e.pendente, e.naoChegou, e.conferindo], [2780, 100, 1310, 52, 1200, 112, 6]); assert.equal(e.entrou, 1462); assert.deepEqual(R.partesDe(com[1]), { veio: 460, outroBipe: 10, pendente: 0, emDescarga: 0, naoChegou: 30, conferindo: 0 }, 'trouxe 520 de 500, e mesmo assim 30 da carga não chegaram'); assert.equal(e.recebido, 1600); assert.equal(e.deFora.reduce((n, x) => n + x.q, 0), e.fora);
  for (const esc of ['DIA', 'T1', 'T2', 'T3']) { const x = R.cartoes(com, D, esc, D, g); assert.equal(x.previsto, x.antes + x.noPrevisto + x.outroBipe + x.pendente + x.naoChegou + x.conferindo, esc); }
});

test('TV: finalizado é o fim da operação no JMS ou, sem ele, o término da planilha; bipe solto não reabre e bipe parado não encerra', () => {
  const { contar } = require('../servidor/descargas.js'), bipes = (n, h, k = 0) => Array.from({ length: n }, (_, i) => ({ billCode: String(888000000000000 + k + i), scanTime: `${h}:${String(i % 60).padStart(2, '0')}` })), j = { deslacre: '2026-12-24 03:44:00' }, b = contar(bipes(900, '2026-12-24 05:10').concat(bipes(5, '2026-12-26 08:00', 5000)));
  assert.deepEqual([b.q, b.ult.slice(0, 13)], [905, '2026-12-26 08']); assert.deepEqual(R.situar(null, j, b), { sit: 'descg', fSit: 'JMS', fim: '' }, 'sem término em lugar nenhum: fica em Recebendo');
  assert.deepEqual(R.situar({ sit: 'feito', fim: '2026-12-24 05:12:00' }, j, b), { sit: 'feito', fSit: 'planilha', fim: '2026-12-24 05:12:00' }); assert.equal(R.situar({ sit: 'descg', fim: '2026-12-23 23:00:00' }, j, b).sit, 'descg', 'término antes do deslacre é erro de digitação');
  const fin = R.daPlanilha([{ A: '3 FINALIZADO', C: 'AAAA00000001', O: '2026-12-23 23:20:00' }]).get('AAAA00000001'), ag = '2026-12-24 06:00:00'; assert.deepEqual(R.situar(fin, j, b, ag), { sit: 'feito', fSit: 'planilha', fim: '' }, 'FINALIZADO na planilha sem a hora do término, e o JMS sem o fim: concluído'); assert.deepEqual(R.situar(fin, Object.assign({ fim: '2026-12-24 05:30:00' }, j), b, ag), { sit: 'feito', fSit: 'JMS', fim: '2026-12-24 05:30:00' }, 'o JMS registrou depois: passa a valer o dele');
  const ab = (o) => R.situar(R.daPlanilha([Object.assign({ A: '1 AGUARDANDO', C: 'AAAA00000001' }, o)]).get('AAAA00000001'), { partiu: true }, null, ag); assert.deepEqual([ab({}), ab({ O: '2026-12-24 05:40:00' }), ab({ S: '2026-12-24 05:50:00' }), ab({ O: '2026-12-24 07:00:00' })].map((y) => y.sit + ' ' + y.fSit), ['patio planilha', 'descg planilha', 'descg planilha', 'patio planilha'], 'deslacre só na planilha já é Recebendo; no futuro é erro de digitação');
  assert.deepEqual(R.situar({ sit: 'feito', fim: '2026-12-24 05:12:00' }, Object.assign({ fim: '2026-12-24 05:30:00' }, j), b), { sit: 'feito', fSit: 'JMS', fim: '2026-12-24 05:30:00' }, 'com os dois, vale o JMS');
});

test('TV: caminhão a caminho mostra a carga; se nada é para o CGE, diz para onde ela vai', async () => {
  const { cargaPorBase } = require('../servidor/cargas.js'), l = (n, nextStation) => Array.from({ length: n }, (_, i) => ({ billCode: String(888000000000000 + i) + nextStation.length, destsite: 'F X', nextStation })), api = (r) => async () => ({ total: r.length, records: r }), a = { id: 'AAAA00000001', rota: ['62101', '532001'], direto: false };
  assert.deepEqual(await cargaPorBase(api(l(7, 'DC JDF-MG')), a, [['1', '62101', 7]]), { q: 0, d: {}, o: ['DC JDF-MG', 7] }); assert.deepEqual(await cargaPorBase(api(l(7, 'DC JDF-MG').concat(l(3, 'MG CGE'))), a, [['1', '62101', 10]]), { q: 3, d: { 'F X': 3 }, o: ['DC JDF-MG', 7] });
  const car = l(7, 'DC JDF-MG').concat(l(3, 'MG CGE')), duas = async (c) => { const r = /unloading/.test(c) ? car.slice(0, 5).map((x) => ({ billCode: x.billCode })) : car; return { total: r.length, records: r }; }; assert.deepEqual(await cargaPorBase(duas, { ...a, aqui: 5 }, [['1', '62101', 10]]), { q: 8, d: { 'F X': 8 }, o: ['DC JDF-MG', 7] }, 'era da outra parada, mas desceu aqui: conta');
  const nas2 = async (c, q) => { const r = !/unloading/.test(c) ? (q.scanNetworkCode === '62101' ? l(4, 'MG CGE') : []) : q.scanNetworkCode === '53102' ? l(4, 'MG CGE').slice(0, 1) : l(4, 'MG CGE').slice(0, 3); return { total: r.length, records: r.map((x) => ({ ...x })) }; }; assert.equal((await cargaPorBase(nas2, { ...a, aqui: 1 }, [['1', '62101', 4], ['2', '532001', 3]])).q, 2, 'três desceram antes, mas um deles foi bipado também aqui');
  assert.deepEqual([R.carga({ prev: 1234 }), R.carga({ prev: 0, outra: ['DC JDF-MG', 3797] }), R.carga({ prev: 0, outra: null })], ['1.234 pacotes', '0 para o CGE, 3.797 para DC JDF-MG', 'sem quantidade']);
});

test('TV: quem está na doca, no pátio e a caminho sai de uma conta só, e bate com a Composição do recebimento', () => {
  const agora = R.agoraBR(), hoje = R.diaOp(agora), l = R.juntar(cheio.dados, agora), x = R.agoraNoCge(l, hoje, []), O = require('../public/ordem-descarga/regras.js'), o = O.calcular(R.juntar(cheio.dados, agora, null, true), {}, agora, {}, []), ids = (y) => y.map((z) => (z.v || z).id).sort();
  assert.deepEqual(ids(x.patio), ids(o.patio)); assert.deepEqual(ids(x.vem), ids(o.caminho)); assert.ok(x.vem.length && x.patio.length && x.doca.length); assert.equal(x.vem.length + x.depois.length, R.aCaminho(l, hoje, 'DIA', hoje).length);
});

test('recebidos do dia: cada pacote uma vez, sem o que já estava no CGE (dia anterior, lista do caminhão, histórico), e bipe atrasado entra depois', async () => {
  const { criarRecebidos } = require('../servidor/recebidos.js'), zlib = require('node:zlib'); let br = '2026-12-26 08:05:00'; const perguntas = [], pedidos = [], blocos = {};
  const bipar = (h, b, v = '') => { const k = h.slice(0, 15) + '0:00'; (blocos[k] = blocos[k] || []).push([b, h, v]); };
  const N = (n) => '8880000000' + String(n).padStart(4, '0'), bipes = {
    ler: async (api, tipo, de, sabe) => { pedidos.push(de); assert.equal(tipo, 'd'); const l = blocos[de] || []; if (sabe === l.length) return { igual: true, total: l.length }; const t = [...new Set(l.map((x) => x[2]))]; return { total: l.length, gz: zlib.gzipSync(JSON.stringify({ total: l.length, b: l.map((x) => x[0]), s: l.map((x) => R.entre(de, x[1]) * 60), v: l.map((x) => t.indexOf(x[2])), t })) }; },
    deOnde: async (api, ids, desde) => { assert.equal(desde, '2026-12-25 22:00:00'); perguntas.push(...ids); return new Map(ids.map((b) => [b, b === N(6) ? 'aqui' : b === N(5) ? { v: 'A', de: 'SP GRU', cge: true } : b === N(7) ? { de: 'ES SRR' } : { de: '' }])); } };
  bipar('2026-12-26 07:00:00', N(1), 'A'); bipar('2026-12-26 07:20:00', N(1), 'A'); bipar('2026-12-26 07:01:00', 'BR00000000001', 'A'); bipar('2026-12-25 23:00:00', N(2), 'A');   // 1 conta uma vez; etiqueta de saca não conta; 2 é do T3
  bipar('2026-12-25 10:00:00', N(3), 'A'); bipar('2026-12-26 07:02:00', N(3), 'A');   // já tinha descarga ontem
  bipar('2026-12-26 07:03:00', N(4), 'A');                                             // a lista do caminhão mostra a descarga dias antes
  bipar('2026-12-26 07:04:00', N(5)); bipar('2026-12-26 07:05:00', N(6)); bipar('2026-12-26 07:06:00', N(7), 'DESCONHECIDO');   // sem caminhão: quem responde é o histórico
  const viu = (v, n) => (v !== 'A' ? null : n === Number(N(4)) ? R.ms('2026-12-23 09:00:00') / 1000 : n === Number(N(5)) ? 0 : R.ms('2026-12-26 07:00:00') / 1000), rec = criarRecebidos(bipes, () => R.ms(br) + 3 * 3600e3);
  assert.deepEqual(rec.ver().dias, {}, 'nada antes de ler'); assert.ok(rec.ver().lidos[0] < rec.ver().lidos[1]); await rec.ler(null, viu);
  assert.deepEqual(rec.ver().dias['2026-12-26'], { total: 4, turnos: { T1: 3, T2: 0, T3: 1 }, v: { A: [1, 0, 1, 1, 0, 0], DESCONHECIDO: [1, 0, 0, 0, 0, 0] }, b: {}, n: [0, 0, 0] }, 'o 5, sem ID no bipe, é do caminhão em que foi carregado'); assert.equal(rec.ver().lidos[0], rec.ver().lidos[1]); assert.deepEqual(perguntas.sort(), [N(5), N(6), N(7)]); assert.deepEqual(rec.jaEstavam('2026-12-26').sort(), [N(3), N(4), N(6)], 'o que a Produtividade também tira'); assert.ok(['A', 'DESCONHECIDO'].every((id) => rec.veiculos('2026-12-26').includes(id)) && !rec.veiculos('2026-12-26').includes('')); assert.deepEqual(rec.veiculos('2026-12-20'), []); assert.deepEqual([rec.bipou(N(5), '2026-12-25 04:00:00'), rec.bipou(N(3), '2026-12-25 04:00:00'), rec.bipou(N(3), '2026-12-25 12:00:00'), rec.bipou(N(5), '2026-12-26 07:30:00'), rec.bipou(N(99), '')], ['2026-12-26 07:04:00', '2026-12-25 10:00:00', '2026-12-26 07:02:00', '', ''], 'a hora do bipe daqui, depois do carregamento'); assert.equal(rec.ver().dias['2026-12-25'], undefined, 'ontem só com a conta feita');
  const antes = pedidos.length; bipar('2026-12-26 08:01:00', N(8), 'A'); bipar('2026-12-26 08:02:00', N(5), 'A'); br = '2026-12-26 08:06:00'; await rec.ler(null, viu); assert.equal(rec.ver().dias['2026-12-26'].total, 5); assert.deepEqual(rec.ver().dias['2026-12-26'].v.A, [3, 0, 1, 0, 0, 0], 'o 5 foi bipado de novo, agora com o ID: deixa de contar como sem ID'); assert.ok(pedidos.length - antes < 8, 'só relê os blocos que ainda mudam');
  br = '2026-12-26 22:10:00'; bipar('2026-12-26 21:55:00', N(9)); await rec.ler(null, viu); assert.equal(rec.ver().dias['2026-12-26'].total, 6, 'bipe que chegou atrasado ao JMS entra no dia dele'); assert.equal(rec.ver().dias['2026-12-27'].total, 0, 'às 22h começa outro dia');
});

test('finalizado cedo com a lista parada: os bipes dos blocos do dia dizem que a descarga continua', async () => {   // 31/12/2026: 18 mil pacotes que ainda entravam apareceram como "não chegou"
  const { criarRecebidos } = require('../servidor/recebidos.js'), zlib = require('node:zlib'), hoje = '2026-12-26'; let br = hoje + ' 07:42:00';
  const bipes = { ler: async (api, tipo, de) => { const m = Number(de.slice(14, 16)), n = de.startsWith(hoje + ' 07:') && m >= 10 && m <= 30 ? 5 : 0; return { total: n, gz: zlib.gzipSync(JSON.stringify({ b: Array.from({ length: n }, (_, i) => String(888000000000 + m * 10 + i)), s: Array.from({ length: n }, (_, i) => i * 60), v: Array(n).fill(0), t: ['A'] })) }; }, deOnde: async () => new Map() };
  const rec = criarRecebidos(bipes, () => R.ms(br) + 3 * 3600e3); await rec.ler(null, () => 0);
  assert.deepEqual(rec.depois(new Map([['A', hoje + ' 07:15:00']]), br).get('A'), [10, 5, hoje + ' 07:34:00'], 'depois do fim, 10; nos 15 min antes da leitura, 5');
  assert.deepEqual(rec.depois(new Map([['A', '']]), br).get('A'), [0, 0, hoje + ' 07:34:00'], 'aberto: só a hora do último'); assert.equal(rec.depois(new Map([['B', hoje + ' 07:15:00']]), br).size, 0);
  br = hoje + ' 07:55:00'; assert.equal(rec.depois(new Map([['A', hoje + ' 07:15:00']]), br).get('A')[1], 5, 'sem leitura nova, vale até a hora da última'); await rec.ler(null, () => 0); br = hoje + ' 08:20:00'; await rec.ler(null, () => 0); assert.equal(rec.depois(new Map([['A', hoje + ' 07:15:00']]), br).get('A')[1], 0, 'lido de novo e sem bipe: a descarga parou');
});

test('recebidos do dia: pacote bipado em dois caminhões é do primeiro, mesmo que o bloco de depois chegue antes do JMS', async () => {
  const { criarRecebidos } = require('../servidor/recebidos.js'), zlib = require('node:zlib'), hoje = '2026-12-26', seg = (h) => R.ms(h) / 1000, bl = { [hoje + ' 07:00:00']: ['A', 60], [hoje + ' 07:20:00']: ['B', 5] };
  const bipes = { ler: async (api, tipo, de) => { const l = bl[de]; if (l) await new Promise((ok) => setTimeout(ok, l[1])); return { total: l ? 1 : 0, gz: zlib.gzipSync(JSON.stringify({ b: l ? ['888000000001'] : [], s: l ? [30] : [], v: l ? [0] : [], t: l ? [l[0]] : [] })) }; }, deOnde: async () => new Map() };
  const rec = criarRecebidos(bipes, () => R.ms(hoje + ' 07:40:00') + 3 * 3600e3); await rec.ler(null, () => seg(hoje + ' 07:00:30')); assert.deepEqual(rec.ver().dias[hoje].v, { A: [1, 0, 0, 0, 0, 0] });
});

test('recebidos por veículo: o total é a lista do JMS mais os bipados sem o ID, pacote a pacote', async () => {
  const { criarRecebidos, casar } = require('../servidor/recebidos.js'), zlib = require('node:zlib'), hoje = '2026-12-26', seg = (h) => R.ms(h) / 1000, N = (n) => 888000000000 + n, h = (m) => `${hoje} 07:0${m}:00`;
  // 1 com ID; 2 bipado sem ID e, depois, com ID; 3 sem ID (carregado em A); 4 com ID, mas já tinha entrado na véspera
  const l = [[1, h(1), 'A'], [2, h(2), ''], [3, h(3), ''], [4, h(4), 'A']], bl = { [hoje + ' 07:00:00']: l, '2026-12-25 10:00:00': [[4, '2026-12-25 10:01:00', 'A']] }, lista = new Map([[N(1), seg(h(1))], [N(2), seg(h(8))], [N(4), seg(h(4))]]);
  const bipes = { ler: async (api, tipo, de) => { const x = bl[de] || [], t = ['', 'A']; return { total: x.length, gz: zlib.gzipSync(JSON.stringify({ b: x.map((y) => String(N(y[0]))), s: x.map((y) => seg(y[1]) - seg(de)), v: x.map((y) => t.indexOf(y[2])), t })) }; }, deOnde: async (api, ids) => new Map(ids.map((b) => [b, { v: 'A', de: 'SP GRU', cge: true }])) };
  const rec = criarRecebidos(bipes, () => R.ms(hoje + ' 07:30:00') + 3 * 3600e3); await rec.ler(null, (v, n) => (v === 'A' ? lista.get(n) || 0 : null)); const dia = rec.ver().dias; assert.deepEqual(dia[hoje].v, { A: [2, 0, 0, 1, 0, 0] });
  const c = casar({ A: { q: 3, t: { [hoje + ' T1']: 3 } } }, { [hoje]: dia[hoje] }).A; assert.deepEqual([c.q, c.semId, c.rep], [4, 1, { [hoje + ' T1']: 1 }], '3 da lista + 1 sem ID; o que já tinha entrado aparece como repetido');
});

test('recebidos por veículo: bipado hoje num caminhão e dias antes em outro, quem decide é o histórico, e ninguém conta duas vezes', async () => {
  const { criarRecebidos, casar } = require('../servidor/recebidos.js'), { criarDobros } = require('../servidor/descargas.js'), zlib = require('node:zlib'), hoje = '2026-12-26', N = (n) => '88800000000' + n, h = (m) => `${hoje} 07:0${m}:00`, D = criarDobros();
  D.por('Z', new Map([[N(1), '2026-12-23 09:00:00'], [N(2), '2026-12-23 09:00:10']])); D.por('A', new Map([[N(1), h(1)], [N(2), h(2)], [N(3), h(3)]]));   // 1 nunca saiu daqui (bipe em um, físico em outro); 2 foi a outra base e voltou no A
  const x = [1, 2, 3], bipes = { ler: async (api, tipo, de) => { const tem = de === hoje + ' 07:00:00'; return { total: tem ? 3 : 0, gz: zlib.gzipSync(JSON.stringify({ b: tem ? x.map(N) : [], s: tem ? x.map((m) => m * 60) : [], v: tem ? [0, 0, 0] : [], t: ['A'] })) }; }, deOnde: async (api, ids) => { assert.deepEqual(ids, [N(1), N(2)]); return new Map([[N(1), 'aqui'], [N(2), { de: 'MG CHV' }]]); } };
  const rec = criarRecebidos(bipes, () => R.ms(hoje + ' 07:30:00') + 3 * 3600e3, new Map(), D.primeira); await rec.ler(null, D.quando); const dia = rec.ver().dias; assert.deepEqual([dia[hoje].total, dia[hoje].v], [2, { A: [2, 0, 0, 0, 0, 0] }]);
  const rep = D.repetidos().A; assert.deepEqual(rep, { [hoje + ' T1']: 2 }); const c = casar({ A: { q: 3, t: { [hoje + ' T1']: 3 }, rep } }, { [hoje]: dia[hoje] }).A; assert.deepEqual([c.q, c.rep], [3, { [hoje + ' T1']: 1 }]);
});

test('recebidos do dia: o que a lista do caminhão já traz e os blocos ainda não conta como recebido agora, nunca como "já tinha entrado antes"', async () => {
  const { criarRecebidos, casar } = require('../servidor/recebidos.js'), zlib = require('node:zlib'), hoje = '2026-12-26', bl = {}, seg = (h) => R.ms(h) / 1000, N = (n) => 888000000000 + n, lista = (l) => ({ c: l.map((x) => N(x[0])), s: l.map((x) => seg(x[1])) }), listas = new Map();
  const bipes = { ler: async (api, tipo, de) => { const l = bl[de] || []; return { total: l.length, gz: zlib.gzipSync(JSON.stringify({ b: l.map((x) => String(N(x[0]))), s: l.map((x) => seg(x[1]) - seg(de)), v: l.map(() => 0), t: ['A'] })) }; }, deOnde: async () => new Map() };
  bl[hoje + ' 07:00:00'] = [[1, hoje + ' 07:01:00']]; bl['2026-12-25 10:00:00'] = [[2, '2026-12-25 10:01:00']]; listas.set('A', lista([[1, hoje + ' 07:01:00']]));
  const viu = (v, n) => { const g = listas.get(v), i = g ? g.c.indexOf(n) : -1; return g ? (i < 0 ? 0 : g.s[i]) : null; }, rec = criarRecebidos(bipes, () => R.ms(hoje + ' 07:30:00') + 3 * 3600e3, listas); await rec.ler(null, viu); assert.equal(rec.ver().dias[hoje].total, 1);
  listas.set('A', lista([[1, hoje + ' 07:01:00'], [2, hoje + ' 07:29:00'], [3, hoje + ' 07:29:10'], [4, hoje + ' 07:29:20'], [5, '2026-12-25 21:00:00']])); listas.set('B', lista([[4, hoje + ' 07:29:30']]));   // 2 já estava aqui ontem; 4 aparece nos dois: vale o primeiro bipe; 5 é da véspera
  const dia = rec.ver().dias; assert.deepEqual([dia[hoje].total, dia[hoje].v], [3, { A: [3, 0, 0, 0, 0, 0] }]); assert.deepEqual(rec.ver().dias, dia, 'olhar de novo não muda a conta');
  const c = casar({ A: { q: 5, t: { [hoje + ' T1']: 4, '2026-12-25 T2': 1 } } }, dia).A; assert.deepEqual([c.t[hoje + ' T1'], c.rep], [4, { [hoje + ' T1']: 1 }], 'só o que já estava no CGE fica como repetido');
  bl[hoje + ' 07:20:00'] = [[3, hoje + ' 07:29:10'], [4, hoje + ' 07:29:20'], [2, hoje + ' 07:29:00']]; await rec.ler(null, viu); assert.deepEqual([rec.ver().dias[hoje].total, rec.ver().dias[hoje].v.A], [3, [3, 0, 0, 0, 0, 0]], 'o bloco chegou: ninguém conta duas vezes');
});

test('TV: recebido sai dos bipes do JMS: cada pacote uma vez, sem etiqueta de saca, com a balança', async () => {
  const d = cheio.dados, b = (n) => d.bipes['TSTX26000000' + String(n).padStart(3, '0')];
  assert.equal(b(1).q, 12420); assert.equal(b(1).fechado, true); assert.equal(b(3).q, 3250); assert.equal(Object.values(b(1).t).reduce((x, y) => x + y, 0), 12420, 'dias e turnos somam o total');
  assert.deepEqual([v(d, 1).receb.q, v(d, 1).receb.f], [12420, 'JMS']); assert.deepEqual([v(d, 2).receb.q, v(d, 2).rec], [8090, 8300]); assert.equal(v(d, 20).receb.q, 0);
  const l = R.juntar(d, R.agoraBR()), hoje = R.diaOp(R.agoraBR()), al = R.alertas(l, hoje, hoje, R.agoraBR()).map((x) => x.ic + x.id.slice(-3)); if (R.diaOp(v(d, 2).fim) === hoje) assert.ok(al.includes('⚖002'), 'JMS e planilha não batem'); if (R.diaOp(v(d, 20).fim) === hoje) assert.ok(al.includes('✎020'), 'finalizada sem quantidade');
  for (const dia of [hoje, R.somaDia(hoje, -1)]) { const [T, ...t] = ['DIA', 'T1', 'T2', 'T3'].map((k) => R.cartoes(l, dia, k, hoje).recebido); assert.equal(t.reduce((x, y) => x + y, 0), T, 'os turnos somam o dia'); }
  assert.ok(!Object.keys(d.bipes).some((id) => id.endsWith('009')), 'quem está na estrada não é consultado');
  assert.equal((await fetch(a.base + '/api/jms/trackingDeatil/unloading/scan/page?shipmentNo=X', { headers: { authToken: TOKEN } })).status, 404, 'a consulta é só do servidor');
});

test('TV: contagem dos bipes por dia e turno da operação (o dia começa às 22h)', () => {
  const x = (billCode, scanTime, scanUser) => ({ billCode, scanTime, scanUser });
  assert.deepEqual(contar([x('1', '2026-12-24 21:59:59'), x('2', '2026-12-24 22:00:00'), x('2', '2026-12-25 07:00:00'), x('3', '2026-12-25 06:00:00'), x('4', '2026-12-25 05:00:00', 'BALANCA CGE 01'), x('5', '2026-12-25 05:10:00', 'BALANÇA CGE 01'), x('5', '2026-12-25 15:00:00', 'COLETOR'), x('BR00000000001', '2026-12-25 05:00:00'), x('', '2026-12-25 05:00:00'), x('9', '')]),
    { q: 5, t: { '2026-12-24 T2': 1, '2026-12-25 T3': 3, '2026-12-25 T1': 1 }, ini: '2026-12-24 21:59:59', ult: '2026-12-25 06:00:00' });
});

test('TV: a lista de bipes só é relida quando o total muda, e a secundária junta os dois endereços', async () => {
  let t = 1e12, total = 3; const feitos = [], bipes = (n, p) => Array.from({ length: n }, (_, i) => ({ billCode: p + i, scanTime: '2026-12-25 10:00:0' + i })), D = criarDescargas(() => t);
  const api = async (c, d) => { feitos.push([c.startsWith('tmsBranch') ? 'sec' : 'pri', d.size]); const l = c.startsWith('tmsBranch') ? bipes(2, 's') : bipes(total, 'p'); return { records: l.slice(0, d.size), total: l.length }; };
  await D.ler(api, [{ id: 'ABCD1', sit: 'descg', fim: '' }], '2026-12-25 10:01:00'); assert.equal(D.todas().ABCD1.q, 3); assert.equal(feitos.length, 2);
  t += 60e3; await D.ler(api, [{ id: 'ABCD1', sit: 'descg', fim: '' }], '2026-12-25 10:02:00'); assert.equal(feitos.length, 3, 'total igual: só a consulta leve');
  total = 5; t += 60e3; await D.ler(api, [{ id: 'ABCD1', sit: 'descg', fim: '' }], '2026-12-25 10:03:00'); assert.equal(D.todas().ABCD1.q, 5);
  await D.ler(api, [{ id: 'SRTR1', sit: 'descg', fim: '' }], '2026-12-25 10:04:00'); assert.equal(D.todas().SRTR1.q, 7); assert.equal(D.todas().ABCD1, undefined, 'quem saiu da lista é esquecido');
  await D.ler(async () => ({ records: [], total: 9 }), [{ id: 'SRTR1', sit: 'descg', fim: '' }], '2026-12-25 10:05:00').catch(() => {}); assert.equal(D.todas().SRTR1.q, 7, 'resposta pela metade não troca o número'); assert.equal(D.todas().SRTR1.velho, true);
  const um = [{ id: 'FIM1', sit: 'feito', fim: '2026-12-25 05:00:00' }]; await D.ler(api, um, '2026-12-25 10:06:00'); const n = feitos.length; t += 6 * 60e3; await D.ler(api, um, '2026-12-25 10:12:00'); assert.equal(feitos.length, n, 'terminada há mais de 3 h: de 15 em 15 min, não de 5 em 5');
  total = 6; t += 9 * 60e3; await D.ler(api, um, '2026-12-25 10:21:00'); assert.equal(D.todas().FIM1.q, 6, 'bipe que chegou ao JMS mais de 3 h depois do fim também entra');
});

test('TV: pacote do caminhão bipado aqui antes de ele chegar não o põe em Recebendo; a bipagem de depois da chegada põe', async () => {
  const h = (s) => new Date(Date.parse('2026-12-24T00:00:00Z') + s * 1e3).toISOString().slice(0, 19).replace('T', ' '), dia = 86400, D = criarDescargas(() => 1e12), j = { partiu: true, saiu: h(2.8 * dia), chegou: h(4.9 * dia), deslacre: '' }, ag = h(5.2 * dia); let l = [];
  const api = async (_c, d) => ({ records: l.slice(0, d.size), total: l.length }), por = (n, ini, passo, p) => Array.from({ length: n }, (_, i) => ({ billCode: p + i, scanTime: h(ini + i * passo) })), ler = () => D.ler(api, [{ id: 'ABCD1', sit: 'descg', fim: '' }], ag);
  const ver = (jj, t = null) => { const b = Object.assign({}, D.todas().ABCD1, { doca: D.doca('ABCD1', R.bipeDesde(null, jj, t, ag), R.DOCA_BIPES) }), s = R.situar(null, jj, b, ag); return [s.sit, b.doca.q, b.doca.ini]; };
  l = por(110, 0.2 * dia, 60, 'v'); await ler(); assert.equal(R.situar(null, j, D.todas().ABCD1, ag).sit, 'descg', 'era assim'); assert.deepEqual(ver(j), ['viaj', 0, ''], 'vieram em outro veículo, dias antes');
  l = l.concat(por(60, 3 * dia, 1800, 'e')); await ler(); assert.deepEqual(ver(Object.assign({}, j, { chegou: '' })), ['viaj', 0, ''], 'um ou outro bipe com ele na estrada não é descarga');
  l = l.concat(por(80, 5 * dia, 20, 'd')); await ler(); assert.deepEqual(ver(j), ['descg', 80, h(5 * dia)], 'começou depois da chegada'); assert.equal(ver(Object.assign({}, j, { chegou: h(5 * dia + 7200) }))[0], 'descg', 'check-in feito com a descarga já andando'); assert.equal(ver(Object.assign({}, j, { chegou: '' }))[0], 'descg', 'sem check-in');
  assert.equal(ver(Object.assign({}, j, { chegou: '' }), { situacao: 'viagem', pos: { em: ag, lat: -23.4, lng: -46.4 }, km: 580, chegadas: [] })[0], 'viaj', 'o rastreador mostra que ele está em São Paulo');
  const v = R.juntar({ planilha: [], jms: { ABCD1: Object.assign({ fora: true, nome: 'A-CGE', origem: 'SP GRU' }, j) }, techis: {}, foraIds: ['ABCD1'], bipes: { ABCD1: Object.assign({}, D.todas().ABCD1, { doca: { q: 80, ini: h(5 * dia) } }) } }, ag)[0]; assert.deepEqual([v.sit, v.ini, v.receb.q], ['descg', h(5 * dia), 250], 'todos os bipados contam como recebidos');
});

test('TV: sem a contagem do JMS vale a QTD RECEBIDA; a QTD PREVISTA nunca vira recebido', () => {
  const f = (x, b) => R.recebidoDe(Object.assign({ sit: 'feito', fim: '2026-12-24 23:10:00', rec: 0, prev: 9000 }, x), b);
  assert.deepEqual(f({ rec: 8100 }).t, { '2026-12-25 T3': 8100 }); assert.equal(f({ rec: 8100 }).f, 'planilha'); assert.deepEqual([f({}).q, f({}).f], [0, '']);
  const z = { q: 0, t: {}, ini: '', ult: '', fechado: true }; assert.deepEqual([f({ rec: 1839, prevF: 'JMS' }, z).q, f({ rec: 1839, prevF: 'JMS' }, z).nada], [0, 1839], 'o JMS tem a carga e nenhum bipe depois do fim: não entrou'); assert.equal(f({ rec: 1839, prevF: 'planilha' }, z).q, 1839, 'sem carga no JMS a planilha vale'); assert.equal(f({ rec: 1839, prevF: 'JMS' }, { ...z, fechado: false }).q, 1839, 'ainda não conferido depois do fim');
  const b = { q: 5000, t: { '2026-12-25 T3': 5000 }, ini: '', ult: '' }; assert.equal(f({ rec: 8100 }, b).q, 5000, 'com bipe de descarga vale sempre a contagem do JMS'); assert.equal(f({ rec: 8100 }, Object.assign({ fechado: true }, b)).q, 5000); assert.equal(f({}, b).q, 5000);
  const l = R.juntar({ planilha: [Object.assign(R.daPlanilha([{ A: 'FINALIZADO', C: 'AAAA00000001', E: 'SP', G: 9000, J: '2026-12-24 22:30:00', T: '2026-12-24 23:10:00', Y: 8100 }]).get('AAAA00000001')), R.daPlanilha([{ A: 'FINALIZADO', C: 'AAAA00000002', E: 'SP', G: 4000, J: '2026-12-24 22:30:00', T: '2026-12-25 07:00:00', Y: '' }]).get('AAAA00000002')] }, '2026-12-25 10:00:00');
  const c = R.cartoes(l, '2026-12-25', 'DIA', '2026-12-25'); assert.deepEqual([c.previsto, c.recebido, c.conferindo, c.pendente, c.semRec.length, c.pelaPlanilha], [13000, 8100, 4900, 0, 1, 1]);
});

test('TV: contato do motorista pronto para o WhatsApp, só com número completo', () => {
  assert.equal(R.zap('(31) 98888-7777'), '5531988887777'); assert.equal(R.zap('031 98888-7777'), '5531988887777'); assert.equal(R.zap('5531988887777'), '5531988887777'); assert.equal(R.zap('3133334444'), '553133334444');
  for (const x of ['', '*', null, '98888-7777', '123', '99999999999999']) assert.equal(R.zap(x), '', String(x)); assert.equal(R.foneBonito('5531988887777'), '(31) 98888-7777');
  assert.equal(telefone({ carrierContact: '1133334444', driverContact: '31988887777' }), '31988887777'); assert.equal(telefone({ driverContact: '319****7777' }), '*'); assert.equal(telefone({ driverContact: null, driverName: 'X' }), ''); assert.equal(telefone({ drivers: [{ phone: '31977776666' }] }), '31977776666');
  assert.equal(R.zap(v(cheio.dados, 9).fone), '5531900000009'); assert.equal(v(cheio.dados, 12).fone, '*', 'com asteriscos a tela diz que o JMS esconde');
});

test('TV: Techis escolhe o registro que vem para o CGE; paradas e cidade vão para o mapa', () => {
  const t = cheio.dados.techis['TSTX26000000010']; assert.equal(t.situacao, 'viagem'); assert.ok(t.km > 100); assert.equal(t.pos.lugar, 'Oliveira, Minas Gerais'); assert.deepEqual(t.paradas.map((p) => [p.n, !!p.feita]), [['SP BRE', true], ['MG CGE', false]]);
  assert.deepEqual(veiculo([]), { achou: false, chegadas: [] }); assert.equal(veiculo([{ status: { descricao: 'Em Viagem' }, posicaoAtualVeiculo: { latitude: 0, longitude: 0, data: '25/12/2026 10:00' } }]).pos, null, 'posição zerada não é lugar');
});

test('TV: mapa e caminho pelo servidor, sem o token do Mapbox, só para caminhão que a TV acompanha', async () => {
  for (const e of ['ruas', 'transito', 'satelite', 'escuro']) { const r = await a.tv(`mapa/${e}/5/11/17`); assert.equal(r.status, 200, e); assert.equal(r.h.get('content-type'), 'image/png'); }
  const n = a.falso.pedidos.length; await a.tv('mapa/ruas/5/11/17'); assert.equal(a.falso.pedidos.length, n, 'o segundo pedido sai da memória');
  for (const r of ['mapa/outro/5/11/17', 'mapa/ruas/5/99/17', 'mapa/ruas/40/1/1', 'mapa/__proto__/5/11/17', 'mapa/ruas/../x', 'caminho?id=../x']) assert.ok([400, 404].includes((await a.tv(r)).status), r);
  const c = (await a.tv('caminho?id=TSTX26000000010')).j; assert.ok(c.resta.km > 100 && c.resta.linha && c.feito.km > 100); assert.equal(c.lugar, 'Cidade Inventada, Minas Gerais'); assert.equal(c.paradas.length, 1, 'o CGE não é parada do caminho'); assert.ok(!JSON.stringify(c).includes(MAPA));
  assert.equal((await a.tv('caminho?id=NAOEXISTE001')).status, 404); assert.ok((await a.tv('rastros')).j['TSTX26000000010'].length >= 1);
  const s = await abrir({ mapbox: '' }); assert.equal((await s.tv('mapa/ruas/5/11/17')).status, 404); assert.equal((await s.tv('estado')).j.mapa, false);
});

test('TV: token recusado não troca o bom; quando ele vence não sai mais nada até colarem outro', async () => {
  let adianta = 0; const s = await abrir({ relogio: () => Date.now() + adianta }); assert.equal((await s.tv('token', { token: '' })).status, 400); let e = await s.ate((x) => x.fontes.jms.em && x.fontes.bipes.em); assert.equal((await s.tv('token', { token: 'outro' })).status, 401); assert.equal((await s.tv('estado')).status, 200);
  const q = (d) => d.bipes['TSTX26000000003'].q, antes = q(e.dados); s.falso.estado.token = 'novo'; adianta = 2 * 60e3; let r; for (let i = 0; i < 100 && (r = await s.tv('estado')).status === 200; i++) await new Promise((ok) => setTimeout(ok, 50)); adianta = 0;
  assert.equal(r.status, 401); assert.match(r.t, /venceu/); assert.ok(!/planilha|TSTX/.test(r.t)); for (const x of ['jms', 'rastros', 'caminho?id=TSTX26000000010']) assert.equal((await s.tv(x)).status, 401, x);
  r = await s.tv('token', { token: TOKEN }); assert.equal(r.status, 401, 'o token vencido não volta'); assert.ok(!r.t.includes(TOKEN)); assert.equal((await s.tv('token', { token: 'novo' })).status, 200); assert.equal(q((await s.tv('estado')).j.dados), antes, 'a última contagem volta junto');
});

test('TV: fonte fora do ar aparece com o motivo e o resto continua', async () => {
  const s = await abrir(); s.falso.estado.semTechis = true; const e = await s.ate((x) => x.fontes.techis.erro); assert.match(e.fontes.techis.erro, /500/); assert.ok(e.fontes.planilha.em); assert.ok(e.dados.planilha.length > 10);
  const p = await abrir(); p.falso.estado.semPlanilha = true; const f = await p.ate((x) => x.fontes.planilha.erro); assert.equal(f.fontes.planilha.em, 0); assert.equal(f.dados.planilha.length, 0);
  const b = await abrir(); b.falso.estado.semBipes = true; await b.tv('token', { token: TOKEN }); const g = await b.ate((x) => x.fontes.bipes.erro && x.fontes.jms.em); assert.match(g.fontes.bipes.erro, /ocupado/); assert.deepEqual([v(g.dados, 1).receb.q, v(g.dados, 1).receb.f], [12380, 'planilha']);
});

test('TV: prioridade marcada vale em todas as telas; vence a mais nova', async () => {
  const t = Date.now(), ids = ['TSTX26000000006', 'TSTX26000000005']; assert.equal((await a.tv('prioridades', { l: ids, em: t })).status, 200); await a.tv('prioridades', { l: [], em: t - 5000 }); assert.deepEqual((await a.tv('estado')).j.prior.l, ids);
  for (const x of [{ l: ['<b>'], em: t }, { l: 'x', em: t }, { l: [], em: t + 1e9 }, { l: [], em: 'x' }]) assert.equal((await a.tv('prioridades', x)).status, 400);
  assert.deepEqual(R.fila(R.juntar(cheio.dados, R.agoraBR()), ids).slice(0, 3).map((x) => x.id.slice(-3)), ['007', '006', '005'], 'a da planilha primeiro, depois as marcadas na ordem');
});

test('TV: servidor recém-ligado: um pedido só já põe a planilha e a Techis para ler', async () => {
  const s = await abrir(), e = (await s.tv('estado')).j; assert.ok(e.fontes.planilha.em > 0); assert.ok(e.fontes.techis.em > 0 || e.fontes.techis.lendo, 'a Techis não espera o segundo pedido');
});

test('TV: o estado só repete os dados quando mudaram', async () => { const e = (await a.tv('estado')).j, r = (await a.tv('estado?v=' + e.versao)).j; assert.equal(r.versao, e.versao); assert.equal(r.dados, undefined); assert.ok(r.fontes.planilha.em); });

test('cruzamento: cada diferença entre planilha, JMS e Techis aparece com a que vale e o que fazer', () => {
  const ag = '2026-12-23 12:00:00', id = 'AAAA00000001', pl = (o) => R.daPlanilha([Object.assign({ A: 'AGUARDANDO DESCARGA', C: id, D: 'BRE-CGE', E: 'SP BRE', G: 1000, J: '2026-12-23 09:00:00' }, o)]).get(id), jm = (o) => Object.assign({ nome: 'BRE-CGE', origem: 'SP BRE', saiu: '2026-12-22 20:00:00', partiu: true, plan: '2026-12-23 09:00:00', chegou: '2026-12-23 09:00:00', prev: '', deslacre: '', fim: '', atraso: 0, placas: ['AAA1A11'] }, o), te = (o) => Object.assign({ situacao: 'fim', chegadas: ['2026-12-23 09:05'], placas: ['AAA-1A11'] }, o);
  const ver = (x, j, t, b, carga) => { const l = R.juntar({ planilha: x ? [x] : [], jms: j ? { [id]: j } : { OUTRA: jm() }, techis: t ? { [id]: t } : {}, bipes: b ? { [id]: b } : {}, cargas: carga == null ? {} : { [id]: carga }, foraIds: x ? [] : [id] }, ag); return R.cruzar(l.find((v) => v.id === id), ag); }, tipos = (...a) => ver(...a).map((x) => x.tipo);
  assert.deepEqual(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te(), null, 1000), [], 'tudo batendo não acusa nada'); for (const x of ver(pl({ N: '2026-12-23 07:00:00' }), jm({ chegou: '' }), te({ placas: ['ZZZ9Z99'] }), null, 700)) assert.ok(x.vs.length >= 2 && x.vale && x.causa && x.acao, x.tipo);
  const antes = ver(pl({ N: '2026-12-23 07:00:00' }), jm(), te())[0]; assert.equal(antes.tipo, 'Chegada diferente'); assert.match(antes.vale, /Techis 09:05/); const cedo = ver(pl({ N: '2026-12-23 07:00:00' }), jm({ chegou: '2026-12-23 07:00:00', checkin: '2026-12-23 07:00:00' }), te())[0]; assert.equal(cedo.tipo, 'Check-in antes de chegar'); assert.equal(cedo.sev, 1); assert.match(JSON.stringify(cedo), /07:00.*09:05/);
  assert.match(ver(pl({ N: '2026-12-23 10:00:00' }), jm({ chegou: '2026-12-23 10:00:00' }), te())[0].causa, /55 min depois/); assert.deepEqual(tipos(pl({}), jm(), te()), ['Falta o check-in na planilha']); assert.deepEqual(tipos(pl({ N: '2026-12-23 09:00:00' }), jm({ chegou: '' }), te()), ['Falta a chegada no JMS']);
  assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te({ placas: ['ZZZ9Z99'] })).includes('Placa diferente')); assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), null, te()).includes('Não está no JMS')); assert.deepEqual(tipos(pl({ N: '2026-12-23 09:00:00' }), jm({ deslacre: '2026-12-23 09:30:00' }), te()), ['Já está descarregando'], 'deslacrou no JMS e a planilha não mudou'); assert.deepEqual(tipos(pl({ A: 'RECEBENDO', N: '2026-12-23 09:00:00', O: '2026-12-23 09:30:00', S: '2026-12-23 09:30:00' }), jm({ deslacre: '2026-12-23 09:30:00' }), te()), []);
  assert.ok(tipos(pl({ N: '2026-12-23 09:00:00', O: '2026-12-23 10:30:00' }), jm({ deslacre: '2026-12-23 09:30:00' }), te()).includes('Deslacre diferente')); assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te(), { q: 400, t: {}, ini: '2026-12-23 10:00:00', ult: '2026-12-23 11:55:00' }).includes('Já está descarregando')); assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te(), null, 700).includes('Quantidade diferente'));
  const rec = pl({ A: 'RECEBENDO', N: '2026-12-23 09:00:00', S: '2026-12-23 10:00:00' }); assert.ok(tipos(rec, jm(), te(), { q: 0, t: {}, ini: '', ult: '' }).includes('Doca sem bipe')); assert.ok(tipos(rec, jm(), te(), { q: 995, t: {}, ini: '2026-12-23 10:00:00', ult: '2026-12-23 11:15:00' }).includes('Parece terminada')); assert.ok(!tipos(rec, jm(), te(), { q: 0, t: {}, velho: true }).includes('Doca sem bipe'), 'leitura velha não acusa'); assert.ok(tipos(rec, jm({ fim: '2026-12-23 11:30:00' }), te()).includes('Terminada no JMS'));
  const semJms = R.juntar({ planilha: [pl({})], jms: {}, techis: {}, bipes: {} }, ag)[0]; assert.ok(!R.cruzar(semJms, ag).some((x) => /JMS/.test(x.tipo)), 'JMS ainda não lido: não diz que a viagem não está nele');
  const al = (x, j, t) => R.alertas(R.juntar({ planilha: [x], jms: { [id]: j }, techis: { [id]: t }, bipes: {} }, ag), '2026-12-23', '2026-12-23', ag); assert.ok(al(pl({ N: '2026-12-23 11:30:00' }), jm({ chegou: '2026-12-23 11:30:00' }), te({ chegadas: ['2026-12-23 11:30'], placas: ['ZZZ9Z99'] })).some((a) => /placa diferente/.test(a.d)), 'vira aviso na TV');
});

test('JMS primeiro: plano, quantidade e chegada saem dele; a planilha só cobre o que ele não tem', () => {
  const ag = '2026-12-25 20:00:00', pl = (o) => [...R.daPlanilha([Object.assign({ A: 'VIAJANDO', C: 'AAAA00000001', E: 'RJ SJM', G: 8000, J: '2026-12-24 20:00:00' }, o)]).values()], jm = (o) => Object.assign({ nome: 'SJM-CGE', origem: 'RJ SJM', saiu: '', partiu: true, lacre: '2026-12-24 06:00:00', plan: '2026-12-25 20:00:00', chegou: '', prev: '', deslacre: '', fim: '', atraso: 0, qtd: 8115, direto: false, placas: [] }, o);
  const um = (x, j, t, mais) => R.juntar(Object.assign({ planilha: x || [], jms: j ? { AAAA00000001: j } : { OUTRA: jm() }, techis: t ? { AAAA00000001: t } : {}, bipes: {}, foraIds: x ? [] : ['AAAA00000001'] }, mais), ag)[0], pos = (kmNorte, em) => ({ lat: R.CGE.lat + kmNorte / 111.2, lng: R.CGE.lng, em: em || '2026-12-25 19:55:00' }), te = (o) => Object.assign({ situacao: 'viagem', cge: true, km: null, eta: '', chegadas: [], placas: [] }, o);
  // quantidade: a carga contada para o CGE vale mais que a QTD PREVISTA; rota com paradas ainda sem contagem não usa o total da viagem
  assert.deepEqual(['prev', 'prevF', 'prevP', 'plan', 'planP'].map((k) => um(pl(), jm(), null, { cargas: { AAAA00000001: 3345 } })[k]), [3345, 'JMS', 8000, '2026-12-25 20:00:00', '2026-12-24 20:00:00']);
  assert.deepEqual([um(pl(), jm()).prev, um(pl(), jm()).prevF], [8000, 'planilha']); assert.equal(um(pl(), jm({ direto: true })).prev, 8115); assert.deepEqual([um(null, jm()).prev, um(null, jm()).prevF], [0, '']); assert.deepEqual([um(pl(), jm(), null, { cargas: { AAAA00000001: 0 } }).prev, um(pl(), jm(), null, { cargas: { AAAA00000001: 0 } }).prevF], [0, 'JMS']);
  assert.deepEqual([um(pl({ A: 'PLANEJADO' }), jm({ partiu: false }), null, { cargas: { AAAA00000001: 200 } }).prev, um(pl(), null).prev], [8000, 8000], 'ainda carregando na origem, ou sem JMS: a da planilha');
  const c = R.cartoes([um(null, jm(), null, { cargas: { AAAA00000001: 3345 } })], '2026-12-25', 'DIA', '2026-12-25'); assert.equal(c.previsto, 3345, 'quem falta na planilha também entra no previsto');
  // previsão: plano do JMS; com posição recente e sem previsão, a distância; perto daqui e sem viagem iniciada, espera a hora do plano
  assert.deepEqual([um(pl(), jm()).eta.h, um(pl(), jm()).eta.f], ['2026-12-25 20:00:00', 'plano']); const longe = um(pl(), jm(), te({ pos: pos(400) })).eta; assert.equal(longe.f, 'distância'); assert.equal(longe.h.slice(0, 13), '2026-12-26 05'); assert.equal(um(pl(), jm({ plan: '2026-12-26 23:00:00' }), te({ situacao: 'espera', pos: pos(50) })).eta.f, 'plano');
  // chegada: lacrado na origem e já aqui, mesmo com a Techis 'aguardando início'; encerrada a menos de 1,5 km do CGE; check-in feito e caminhão longe
  assert.equal(R.naEstrada(jm(), te({ situacao: 'espera', pos: pos(1) })), true); assert.equal(R.naEstrada(jm({ lacre: '2026-12-25 19:58:00' }), te({ situacao: 'espera', pos: pos(1) })), false, 'posição de antes do lacre não prova nada'); assert.equal(R.naEstrada(jm({ partiu: false }), te({ situacao: 'espera', pos: pos(1) })), false);
  const fim = um(null, jm({ plan: '2026-12-26 12:00:00' }), te({ situacao: 'fim', km: 0.57, fimEm: '2026-12-24 15:31:00' })); assert.deepEqual([fim.chegou, fim.fonte, fim.ate, fim.naFila], ['2026-12-24 15:31:00', 'Techis', true, true]); assert.equal(um(pl(), jm(), te({ situacao: 'fim', km: 188, fimEm: '2026-12-24 15:31:00' })).chegou, '');
  const foi = um(pl({ N: '2026-12-25 10:00:00' }), jm({ chegou: '2026-12-25 10:00:00' }), te({ pos: pos(35) })); assert.equal(foi.saiuDaqui, 35); assert.ok(R.cruzar(foi, ag).some((x) => x.tipo === 'Fora do pátio agora'));
  const solto = um(null, jm({ plan: '2026-12-26 12:00:00' }), te({ situacao: 'fim', km: 0.57, fimEm: '2026-12-24 15:31:00', pos: { ...pos(500), em: '2026-12-25 12:20:00' } })), av = R.cruzar(solto, ag).find((x) => x.tipo === 'Rastreador longe depois da chegada'); assert.ok(solto.naFila && !solto.saiuDaqui); assert.match(av.vs[1][1], /^a \d{3} km em .*12:20$/); assert.equal(av.avisa, true); assert.equal(fim.visto, null);
});

test('Gestão do Recebimento: os mesmos números da TV, e cada tabela soma o dia', async () => {
  const pede = async (q) => { for (let i = 0; i < 100; i++) { const j = await (await fetch(a.base + '/api/m/gestao?' + q, { headers: { ...a.eu, authToken: 'sistema' } })).json(); if (j.pronta) return j.tela; assert.ok(j.passos, JSON.stringify(j).slice(0, 200)); await new Promise((ok) => setTimeout(ok, 50)); } throw new Error('não ficou pronta'); };
  const tab = (t, i) => t.blocos.find((b) => b.k === 'tab' && b.t.startsWith(i)), g = await pede('aba=geral'), agora = R.agoraBR(), hoje = R.diaOp(agora), e = (await a.tv('estado?r=1')).j.dados, c = R.cartoes(R.juntar(e, agora), hoje, 'DIA', hoje, e.recebidos), v = (n) => g.cards.find((x) => x.t === n).v;
  const nm = await (await fetch(a.base + '/api/recebidos?dia=' + hoje, { headers: { ...a.eu, authToken: 'sistema' } })).json(); assert.deepEqual(Object.keys(nm).sort(), ['l', 'nomes', 'pronto'], 'a Produtividade recebe daqui o nome de cada viagem');
  assert.deepEqual([v('Previsto'), v('Recebido do previsto'), v('Falta entrar'), v('Total bipado no dia'), v('Veículos'), v('Expedido e não chegou')], [c.previsto, c.entrou, c.pendente, c.recebido, c.doDia.length, c.naoChegou]); assert.doesNotMatch(JSON.stringify(g), /não vieram/i); assert.ok(c.previsto > 0);
  const T = tab(g, 'Turno'); for (const i of [1, 2, 3, 5, 6, 7]) assert.equal(T.l.reduce((s, x) => s + x[i], 0), T.tot[i], 'turnos somam o dia: ' + T.cols[i][0]); assert.equal(T.tot[2], c.previsto); assert.equal(T.tot[3] + T.tot[5] + T.tot[6] + c.conferindo, T.tot[2]);
  // o Expedido e as faixas dos outros módulos: a mesma conta, feita no servidor
  const r = await fetch(a.base + '/api/pronto/exp?leve=1', { headers: { ...a.eu, authToken: 'sistema', 'x-rede': '1', 'x-conta': '-' } }), x = await r.json(), k = JSON.parse(r.headers.get('x-conta')); assert.deepEqual([k.p, k.v, k.e, k.x + k.f, k.n, k.c, k.r], [c.previsto, c.doDia.length, c.entrou, c.pendente, c.naoChegou, c.conferindo, c.recebido]); assert.equal(k.p, k.e + k.x + k.f + k.n + k.c); assert.equal('pats'.split('').reduce((s, y) => s + k.q[y][1], 0), k.p);
  if (x.dia) { assert.deepEqual(x.dia.vs.map((y) => y[0]).sort(), c.doDia.map((y) => y.id).sort()); assert.equal(x.dia.vs.reduce((s, y) => s + y[4], 0), c.previsto); assert.equal(x.dia.vs.reduce((s, y) => s + y[5], 0), k.f); assert.ok(x.dia.vs.every((y) => /^T[123]$/.test(y[8]))); }
  const de = await fetch(a.base + '/api/token', { headers: { ...a.eu, 'x-rede': '1', 'x-conta': k.k } }); assert.match(de.headers.get('x-versao'), /^[0-9a-f]{12}$/); assert.equal(de.headers.get('x-conta'), null, 'a página já tem esta'); assert.equal((await fetch(a.base + '/api/token', { headers: a.eu })).headers.get('x-versao'), null);
  const O = tab(await pede('aba=origens'), 'Desempenho'), V = tab(await pede('aba=veiculos'), 'Veículo'); assert.deepEqual([O.tot[1], O.tot[3], O.tot[4], O.tot[6], O.tot[7]], [c.doDia.length, c.previsto, T.tot[3], T.tot[5], T.tot[6]]); assert.deepEqual([V.l.length, V.tot[9], V.tot[10], V.tot[11], V.tot[12]], [c.doDia.length, c.previsto, T.tot[3], T.tot[5], T.tot[6]]);
  const P = await pede('aba=pendencias'), at = R.aCaminho(R.juntar(e, agora), hoje, 'DIA', hoje).filter((x) => x.atrasado); assert.deepEqual(tab(P, 'Atrasados').l.map((x) => x[0]).sort(), at.map((x) => x.id).sort()); assert.equal(P.cards.find((x) => x.t.startsWith('Atrasados')).v, at.length, 'uma conta só');
  for (const x of ['tempos', 'nada']) assert.ok((await pede('aba=' + x)).blocos.length); assert.doesNotMatch(JSON.stringify([g, O, V, P]), /motorista"|\b\d{11}\b/); const n = await pede('aba=geral&f.dia=ontem&f.turno=T1'); assert.match(n.frase, /turno T1/);
});

test('TV: finalizado só na planilha há 30 min gera o alerta de finalizar no PDA, e ele some quando o JMS registra o fim', () => {
  const D = '2026-12-28', id = 'DKGX88800000001', agora = D + ' 15:00:00', viagem = (m) => ({ nome: 'FEC-CGE-0235-1', origem: 'BA FEC', plan: D + ' 08:00:00', saiu: '2026-12-27 20:00:00', partiu: true, chegou: D + ' 08:00:00', deslacre: D + ' 09:00:00', fim: '', placas: [], ...m }), linha = (m) => ({ C: id, A: 'FINALIZADO', D: 'FEC-CGE', E: 'BA FEC', J: D + ' 08:00:00', T: D + ' 14:30:00', ...m });
  const aviso = (x, j, m, h = agora) => { const p = [...R.daPlanilha([linha(x)]).values()].map((y) => Object.assign(y, m && m.lanc ? { lanc: m.lanc } : {})), d = { planilha: p, jms: j ? { [id]: viagem(j) } : {}, techis: {}, foraIds: [], ...(m && m.d) }, a = R.alertas(R.juntar(d, h), R.diaOp(h), R.diaOp(h), h).filter((y) => y.ic === '📲'); assert.ok(a.length < 2); return a[0] ? [a[0].sev, a[0].d] : null; };
  assert.deepEqual(aviso({}, {}), [1, 'atenção, operação: o veículo "FEC-CGE-0235-1" não foi finalizado no PDA, favor verificar · finalizado na planilha há {30} e sem a finalização da operação no JMS']);
  assert.equal(aviso({ T: D + ' 14:31:00' }, {}), null, 'com 29 min ainda espera'); assert.equal(aviso({}, { fim: D + ' 14:50:00' }), null, 'o JMS registrou o fim'); assert.equal(aviso({}, null), null, 'o JMS não tem a viagem'); assert.equal(aviso({}, { cancelada: true }), null);
  assert.equal(aviso({}, {}, { lanc: D + ' 14:45:00' }), null, 'conta da hora em que foi lançado, não do término digitado'); assert.equal(aviso({ T: '' }, {}, { lanc: D + ' 14:20:00' })[0], 1, 'sem a hora do término vale a do lançamento');
  assert.equal(aviso({ T: '' }, {})[0], 3, 'sem hora nenhuma fica na lista, sem voz'); assert.equal(aviso({}, {}, { d: { jmsParado: true } }), null, 'JMS parado não prova que falta'); assert.equal(aviso({}, { semDetalhe: true }), null, 'sem o detalhe da viagem não se sabe');
  assert.equal(aviso({ A: 'RECEBENDO', T: '' }, {}), null); assert.equal(aviso({}, {}, null, '2026-12-29 02:30:00')[0], 1, 'até 12 h'); assert.equal(aviso({}, {}, null, '2026-12-29 02:31:00')[0], 3, 'depois disso fica na lista como acompanhar');
});
test('TV: caminhão do CHV que chega passa na frente da fila e gera alerta de prioridade', () => {
  const v = (id, m) => ({ id, prio: false, naFila: true, origem: 'SP GRU', rota: 'GRU-CGE', chegou: '2026-12-23 08:00:00', plan: '2026-12-23 08:00:00', saiuDaqui: 0, ...m }), chv = (id, m) => v(id, { origem: 'MG CHV', rota: 'CHV-CGE-1400-1', ...m }), ids = (l, p) => R.fila(l, p).map((x) => x.id);
  assert.deepEqual(ids([v('A'), chv('B', { chegou: '2026-12-23 10:00:00' }), chv('C', { chegou: '2026-12-23 09:00:00' })]), ['C', 'B', 'A'], 'entre dois do CHV, quem chegou antes');
  assert.deepEqual(ids([v('A'), chv('B'), v('P', { prio: true }), v('M')], ['M']), ['P', 'M', 'B', 'A'], 'o que uma pessoa marcou continua antes');
  assert.deepEqual(ids([v('A'), chv('B', { chegou: '2026-12-23 07:00:00', saiuDaqui: 12 })]), ['A', 'B'], 'marcou a chegada e está longe daqui: espera voltar'); assert.deepEqual(ids([v('A'), chv('B', { naFila: false })]), ['A'], 'a caminho não entra');
  assert.equal(R.daCHV(v('X', { origem: 'SP RBP', rota: 'RBP-CGE-CHV-0400-1' })), false, 'vai para o CHV, não veio de lá'); assert.equal(R.daCHV(v('X', { origem: '', rota: 'CHV-CGE1400(1)' })), true); assert.equal(R.daCHV(v('X', { origem: 'chv' })), true);
  const l = R.juntar(cheio.dados, R.agoraBR()), hoje = R.diaOp(R.agoraBR()), alvo = R.fila(l, []).pop(), avisos = () => R.alertas(l, hoje, hoje, R.agoraBR()).filter((x) => x.ic === '⭐'); assert.equal(avisos().length, 0);
  Object.assign(alvo, { origem: 'MG CHV', saiuDaqui: 0 }); const a1 = avisos(); assert.deepEqual([a1.length, a1[0].id, a1[0].sev], [1, alvo.id, 1]); assert.match(a1[0].d, /prioridade: origem CHV/); assert.equal(R.alertas(l, hoje, hoje, R.agoraBR())[0].ic, '⭐', 'é o primeiro da lista');
});
test('TV: finalizado no PDA com a descarga em curso avisa, e o que falta não vira "não chegou" até os bipes pararem', () => {
  const D = '2026-12-28', id = 'DKGX88800000001', outro = 'DKGX88800000002', agora = D + ' 15:05:00', dia = R.diaOp(agora), j = (m) => ({ nome: 'S10-CGE-0600-1', origem: 'PA SHEIN-GRU-SP', plan: D + ' 17:00:00', saiu: D + ' 04:20:00', partiu: true, chegou: D + ' 13:21:00', deslacre: D + ' 14:09:00', fim: D + ' 14:53:00', placas: [], direto: true, qtd: 32000, ...m });
  const v = (b, m = {}, p = {}, d = {}) => { const l = R.juntar({ planilha: [...R.daPlanilha([{ C: id, A: 'RECEBENDO', D: 'S10-CGE', E: 'PA SHEIN', J: D + ' 17:00:00', ...p }]).values()], jms: { [id]: j(m), [outro]: j({ origem: 'SP GRU' }) }, techis: {}, foraIds: [outro], bipes: { [id]: { q: 18000, t: { [dia + ' T2']: 18000 }, ult: agora, ...b } }, ...d }, agora); return { v: l.find((x) => x.id === id), a: R.alertas(l, dia, dia, agora).filter((x) => x.id === id) }; };
  const x = v({ dep: [3800, 3400] }); assert.deepEqual(x.v.cedo, { falta: 14000, dep: 3800, segue: true }); assert.equal(x.v.sit, 'feito', 'o fim do JMS continua valendo'); const a = x.a.find((y) => y.ic === '🔁'); assert.equal(a.sev, 1); assert.match(a.d, /finalizado no PDA às 14:53 com a descarga em curso: 3\.800 pacotes já entraram depois do fim e 14\.000 estão sem bipe/); assert.ok(!x.a.some((y) => /TÉRMINO DESCARGA 14:53/.test(y.d)), 'não manda lançar um término que não vale');
  const p = v({}); assert.equal(p.v.cedo.segue, false); assert.match(p.a.find((y) => y.ic === '🔁').d, /com 14\.000 dos 32\.000 pacotes sem bipe/); assert.ok(p.a.some((y) => /TÉRMINO DESCARGA 14:53/.test(y.d)));
  assert.equal(v({ q: 30500, dep: [4000, 0] }).v.cedo, null, 'os bipes pararam e quase tudo entrou'); assert.equal(v({ q: 31500, dep: [4000, 900] }).v.cedo, null, 'falta pouco: não é aviso'); assert.equal(v({ dep: [3800, 3400] }, { fim: '' }).v.cedo, null);
  const r = v({ q: 4756, repDe: [outro, 4660] }, { qtd: 0 }).a.find((y) => /outro caminhão/.test(y.d)); assert.match(r.d, /4\.660 dos 4\.756 bipes .*SP GRU · DKGX88800000002, e não contam de novo/); assert.ok(!v({ q: 18000, repDe: [outro, 400] }).a.some((y) => /outro caminhão/.test(y.d)), 'poucos repetidos são rotina');
  const t = v({ q: 3300, fechado: true }, { direto: false, qtd: 5242 }, { A: 'FINALIZADO', T: D + ' 14:50:00', Y: 5244 }, { cargas: { [id]: 3334 } }); if (t.v.rec) assert.match(t.a.find((y) => /não bate/.test(y.d)).d, /lançou a carga inteira da viagem\. Para o CGE eram 3\.334/); else assert.fail('coluna da QTD RECEBIDA');
  const s = v({ q: 0, t: {}, ult: '' }, { fim: '', deslacre: '', direto: false, qtd: 3244 }, { A: 'FINALIZADO' }, { cargas: { [id]: 0 }, outras: { [id]: ['DC JDF-MG', 3244] } }); assert.match(s.a.find((y) => y.ic === '✎').d, /veio sem pacote para o CGE: a carga era de DC JDF-MG, 3\.244 pacotes/); assert.ok(!s.a.some((y) => y.ic === '📲'), 'nada a finalizar no PDA');
});

test('veículo do dia: a mesma lista na TV, na Gestão, na Composição e na Curva, com quem chega adiantado, atrasado e o que não conta dito à parte', () => {
  const D = '2026-12-25', O = require('../public/ordem-descarga/regras.js'), CV = require('../public/curva-chegada/regras.js'), G = require('../servidor/mod/gestao.js'), ag = D + ' 18:00:00', AN = '2026-12-24';
  const j = (id, plan, m) => [id, Object.assign({ nome: 'AAA-CGE', origem: 'AA SC', estado: 3, cancelada: false, plan, prev: '', saiu: AN + ' 01:00:00', lacre: '', partiu: true, chegou: '', checkin: '', saiuCge: '', deslacre: '', fim: '', seguiu: false, atraso: 0, qtd: 100, rota: ['1'], direto: true, placas: [], fora: true }, m)];
  const feito = (c, f) => ({ chegou: c, checkin: c, deslacre: c, fim: f }), jms = Object.fromEntries([
    j('AAAA00000001', D + ' 09:00:00', feito(D + ' 08:00:00', D + ' 10:00:00')), j('AAAA00000002', '2026-12-26 09:00:00', feito(D + ' 15:00:00', D + ' 16:00:00')), j('AAAA00000003', AN + ' 09:00:00', feito(AN + ' 21:00:00', D + ' 01:00:00')),
    j('AAAA00000004', AN + ' 22:30:00', feito(AN + ' 19:00:00', AN + ' 21:40:00')), j('AAAA00000005', D + ' 20:00:00'), j('AAAA00000006', D + ' 21:00:00', { partiu: false, saiu: '', estado: 1, planejada: true, qtd: 40 }), j('AAAA00000007', D + ' 21:30:00', { partiu: false, saiu: '', estado: 0, planejada: true, qtd: 0 }),
    j('AAAA00000008', '2026-12-26 12:00:00', { prev: '2026-12-26 12:00:00' }), j('AAAA00000009', D + ' 11:00:00', { ...feito(D + ' 11:30:00', D + ' 13:00:00'), qtd: 0 })]);
  const dados = { planilha: [], jms, techis: {}, foraIds: Object.keys(jms), cargas: { AAAA00000006: 40, AAAA00000007: 0, AAAA00000009: 0 }, bipes: { AAAA00000009: { q: 30, t: { [D + ' T1']: 30 }, semId: 4, ini: D + ' 11:40:00', ult: D + ' 12:00:00', fechado: true } } }, l = R.juntar(dados, ag, null, true);
  const c = R.cartoes(l, D, 'DIA', D), n = (x) => x.map((v) => Number((v.id || v.v.id).slice(-1))).sort().join(''), o = O.calcular(l, {}, ag, {}, []), g = G.montar({ dados, aba: 'veiculos', f: {}, agora: ag });
  assert.deepEqual([n(c.doDia), n(o.todos), g.blocos[0].l.map((x) => Number(x[0].slice(-1))).sort().join('')], ['123569', '123569', '123569'], 'chegou sem carga no JMS (9) e ainda na origem com carga (6) contam; o que terminou antes das 22h (4), o que é de amanhã (8) e o programado vazio (7) não');
  assert.deepEqual([c.tipos, o.conta, n(c.antesDoDia), n(o.antes), n(o.vazias), n(o.outros), n(c.origem), n(c.vindo), n(c.semCarga)], [{ plano: 4, adiantado: 1, atrasado: 1, aqui: 0 }, { plano: 4, adiantado: 1, atrasado: 1, aqui: 0, depois: 0 }, '4', '4', '7', '8', '6', '5', '9']);
  assert.deepEqual([c.previsto, o.todos.reduce((s, t) => s + O.pacotes(t), 0), g.cards[0].v, g.cards[0].s], [440, 440, 440, '6 veículos: 4 do plano do dia, 1 adiantado, 1 de dia anterior']); assert.equal(['T1', 'T2', 'T3'].reduce((s, t) => s + R.cartoes(l, D, t, D).doDia.length, 0), 6, 'os turnos somam os veículos do dia');
  const nove = g.blocos[0].l.find((x) => x[0] === 'AAAA00000009'); assert.deepEqual(nove.slice(-2), [26, 4], 'com o ID da viagem, como está no JMS, e sem o ID');
  const cv = Object.entries(jms).map(([id, x]) => CV.ver({ id, st: x.estado, o: x.origem, t: 'D', plan: x.plan, cheg: x.chegou, desl: x.deslacre, fim: x.fim, sai: '', car: id in dados.cargas ? dados.cargas[id] : x.qtd, fora: 0, dc: 0, b1: '' }, ag)).concat(CV.ver({ id: 'SRTR00000001', st: 1, o: 'PA', t: 'S', plan: D + ' 21:59:00', cheg: '', desl: '', fim: '', sai: '', car: 2, fora: 0, dc: 1, b1: D + ' 13:00:00' }, ag));
  const vale = cv.filter((x) => !CV.foraDaConta(x)), d = CV.doDia(vale, D, D, ag), ids = (k) => n(d[k].viagens); assert.deepEqual([ids('planejadas'), ids('chegaramAntes'), ids('chegou'), ids('adiantadas'), ids('estava'), ids('ficou')], ['14569', '4', '129', '2', '3', ''], 'planejadas = as do plano da TV mais a que terminou antes das 22h');
  assert.match(CV.deFora(cv, D, D), /^1 viagem programada que não saiu da origem e não tem nenhum pacote \(AAAA00000007\); 1 linha secundária que o JMS não registra como saída nem como chegada, só com 1 pacote bipado \(SRTR00000001\)$/);
});

test('TV e Curva contam os mesmos veículos com a mesma carga: cancelada no pátio, ponto do próprio CGE e carga vinda da TV', async () => {
  const CV = require('../public/curva-chegada/regras.js'), { criarViagens } = require('../servidor/viagens.js'), D = '2026-12-31', ag = D + ' 12:51:00', v = (x) => ({ id: 'A1', sit: 'viaj', prev: 100, origem: 'SP GRU', partiu: true, ...x });
  assert.deepEqual([v(), v({ partiu: false }), v({ partiu: false, prev: 0 }), v({ sit: 'cancel' }), v({ partiu: false, sit: 'problema' }), v({ sit: 'problema' }), v({ id: 'SRTR00000001', origem: 'PA CGE-MG', partiu: false }), v({ id: 'SRTR00000001', origem: 'PA CGE-MG' }), v({ id: 'SRTR00000001', origem: 'DC XYZ', partiu: false })].map(R.motivo), ['', '', 'vazia', 'cancel', 'problema', '', 'interna', '', '']);
  const c = (x) => CV.ver({ id: 'A1', st: 1, t: 'D', o: 'SP GRU', plan: D + ' 17:30:00', cheg: '', desl: '', fim: '', sai: '', dc: 0, b1: '', car: 5140, fora: 0, cg: ['', ''], ...x }, ag), veredito = (x) => [c(x).q, CV.foraDaConta(c(x))]; assert.deepEqual([veredito({}), veredito({ tm: 'cancel' }), veredito({ tm: '', tq: 6000 }), veredito({ tm: 'interna', tq: 16 }), veredito({ car: 0 }), veredito({ car: 0, tm: '', tq: 300 })], [[5140, ''], [5140, 'cancel'], [6000, ''], [16, 'soBipe'], [0, 'vazia'], [300, '']]);
  const semC = c({ st: 4, car: 0, dc: 70, tm: '', tq: 0, desl: D + ' 08:00:00', cg: [D + ' 07:00:00', 'JMS'] }); assert.deepEqual([semC.q, semC.semC], [70, true], 'sem carregamento bipado na origem vale o descarregado, e a tela diz'); assert.match(CV.deFora([c({ tm: 'cancel' })], D, D), /^1 viagem cancelada no controle de pátio que o JMS ainda mostra como planejada, 5\.140 pacotes \(A1\)$/);
  // cancelada na planilha: só some enquanto o JMS não diz que ela saiu
  const linha = (id, x) => ({ shipmentNo: id, shipmentState: 1, startCode: '1', startName: 'SP GRU', endCode: '53102', endName: 'MG CGE', plannedDepartureTime: D + ' 06:00:00', plannedArrivalTime: D + ' 17:30:00', scanMainWaybillNum: 50, ...x }), api = async (q) => (q === 'tmsShipment/page' ? { records: [linha('PARADA'), linha('SAIU', { shipmentState: 3, actualDepartureTime: D + ' 06:10:00' })], total: 2 } : q === 'tmsBranchTrackingDetail/page' ? { records: [], total: 0 } : { shipmentDetail: { tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '1', networkName: 'SP GRU' }, { sortNum: 2, networkCode: '53102', networkName: 'MG CGE', plannedArrivalTime: D + ' 17:30:00' }] } });
  const r = await criarViagens(() => Date.parse('2026-12-31T12:51:00-03:00')).ler(api, ag, new Set(), new Set(), new Set(), new Set(['PARADA', 'SAIU'])); assert.deepEqual([...r.viagens.keys()], ['SAIU']); assert.equal(r.viagens.get('SAIU').fora, true);
});
