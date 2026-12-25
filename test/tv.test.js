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

test('TV: o token do JMS é a senha: sem um que valha não sai nada, nem com a chave do servidor', async () => {
  for (const cab of [{}, { 'x-tv-chave': CHAVE }, { cookie: 'tv=' + CHAVE }, { cookie: 'tv=' + 'a'.repeat(64) }, { cookie: `tv=9999999999.${'a'.repeat(64)}` }]) for (const r of ['estado', 'jms', 'caminho?id=TSTX26000000009', 'rastros', 'mapa/ruas/5/11/17']) assert.equal((await a.tv(r, null, cab)).status, 401, r);
  assert.equal((await a.tv('entrar', { chave: CHAVE }, {})).status, 405, 'a chave não abre mais'); const ruim = await a.tv('token', { token: 'inventado' }, {}); assert.equal(ruim.status, 401); assert.equal(ruim.h.get('set-cookie'), null, 'token recusado não libera');
  const l = await a.tv('token', { token: TOKEN }, { 'x-forwarded-proto': 'https' }), ck = l.h.get('set-cookie'); assert.equal(l.status, 200); assert.match(ck, /HttpOnly; SameSite=Strict; Max-Age=2592000; Secure/); assert.ok(!ck.includes(TOKEN) && !ck.includes(CHAVE)); assert.equal((await a.tv('estado', null, { cookie: ck.split(';')[0] })).status, 200);
  const [ate, sinal] = ck.split(';')[0].slice(3).split('.'); assert.equal((await a.tv('jms', null, { cookie: `tv=${Number(ate) + 1}.${sinal}` })).status, 401, 'não dá para esticar o prazo');
  const sai = await a.tv('sair', {}, {}); assert.match(sai.h.get('set-cookie'), /^tv=; .*Max-Age=0/); assert.equal((await a.tv('estado', { x: 1 })).status, 405); const s = await abrir({ chaveTv: '' }); assert.equal((await s.tv('estado')).status, 503);
});

test('TV: a liberação do aparelho vale 30 dias, e só com o servidor tendo um token bom', async () => {
  let adianta = 0; const s = await abrir({ relogio: () => Date.now() + adianta }); assert.equal((await s.tv('jms')).status, 200); adianta = 31 * 864e5; assert.equal((await s.tv('jms')).status, 401); adianta = 0; assert.equal((await s.tv('jms')).status, 200);
  const outro = await abrir(null, true); assert.equal((await outro.tv('jms', null, s.eu)).status, 401, 'servidor que reiniciou não tem token: nem aparelho liberado entra'); await outro.tv('token', { token: TOKEN }, {}); assert.equal((await outro.tv('jms', null, s.eu)).status, 200, 'alguém colou: o aparelho liberado volta sozinho');
});

test('TV: nenhum segredo nem documento de motorista chega à tela, e a chave não está em arquivo nenhum', async () => {
  const t = JSON.stringify(cheio) + JSON.stringify(cheio.fontes); for (const x of [SEGREDO, MAPA, TOKEN, CHAVE, '000.111.222-33', 'renavam', 'documento', 'driverIdCard', 'OUTRO CAMINHÃO', 'ERR0E00', 'comentário interno', '1130000000']) assert.ok(!t.includes(x), x);
  for (const p of ['public', 'servidor', 'test']) for (const n of fs.readdirSync(path.join(RAIZ, p), { recursive: true }).filter((n) => /\.(html|js|css)$/.test(n) && !n.startsWith('lib'))) assert.doesNotMatch(fs.readFileSync(path.join(RAIZ, p, n), 'utf8'), /pk\.eyJ|cli_[a-z0-9]{12,}/, n);
});

test('TV: recebido sai dos bipes do JMS: cada pacote uma vez, sem etiqueta de saca, sem balança', async () => {
  const d = cheio.dados, b = (n) => d.bipes['TSTX26000000' + String(n).padStart(3, '0')];
  assert.equal(b(1).q, 12380); assert.equal(b(1).fechado, true); assert.equal(b(3).q, 3210); assert.equal(Object.values(b(1).t).reduce((x, y) => x + y, 0), 12380, 'dias e turnos somam o total');
  assert.deepEqual([v(d, 1).receb.q, v(d, 1).receb.f], [12380, 'JMS']); assert.deepEqual([v(d, 2).receb.q, v(d, 2).rec], [8050, 8300]); assert.equal(v(d, 20).receb.q, 0);
  const l = R.juntar(d, R.agoraBR()), hoje = R.diaOp(R.agoraBR()), al = R.alertas(l, hoje, hoje, R.agoraBR()).map((x) => x.ic + x.id.slice(-3)); if (R.diaOp(v(d, 2).fim) === hoje) assert.ok(al.includes('⚖002'), 'JMS e planilha não batem'); if (R.diaOp(v(d, 20).fim) === hoje) assert.ok(al.includes('✎020'), 'finalizada sem quantidade');
  for (const dia of [hoje, R.somaDia(hoje, -1)]) { const [T, ...t] = ['DIA', 'T1', 'T2', 'T3'].map((k) => R.cartoes(l, dia, k, hoje).recebido); assert.equal(t.reduce((x, y) => x + y, 0), T, 'os turnos somam o dia'); }
  assert.ok(!Object.keys(d.bipes).some((id) => id.endsWith('009')), 'quem está na estrada não é consultado');
  assert.equal((await fetch(a.base + '/api/jms/trackingDeatil/unloading/scan/page?shipmentNo=X', { headers: { authToken: TOKEN } })).status, 404, 'a consulta é só do servidor');
});

test('TV: contagem dos bipes por dia e turno da operação (o dia começa às 22h)', () => {
  const x = (billCode, scanTime, scanUser) => ({ billCode, scanTime, scanUser });
  assert.deepEqual(contar([x('1', '2026-12-24 21:59:59'), x('2', '2026-12-24 22:00:00'), x('2', '2026-12-25 07:00:00'), x('3', '2026-12-25 06:00:00'), x('4', '2026-12-25 05:00:00', 'BALANCA CGE 01'), x('5', '2026-12-25 05:10:00', 'BALANÇA CGE 01'), x('5', '2026-12-25 15:00:00', 'COLETOR'), x('BR00000000001', '2026-12-25 05:00:00'), x('', '2026-12-25 05:00:00'), x('9', '')]),
    { q: 4, t: { '2026-12-24 T2': 1, '2026-12-25 T3': 1, '2026-12-25 T1': 1, '2026-12-25 T2': 1 }, ini: '2026-12-24 21:59:59', ult: '2026-12-25 15:00:00' });
});

test('TV: a lista de bipes só é relida quando o total muda, e a secundária junta os dois endereços', async () => {
  let t = 1e12, total = 3; const feitos = [], bipes = (n, p) => Array.from({ length: n }, (_, i) => ({ billCode: p + i, scanTime: '2026-12-25 10:00:0' + i })), D = criarDescargas(() => t);
  const api = async (c, d) => { feitos.push([c.startsWith('tmsBranch') ? 'sec' : 'pri', d.size]); const l = c.startsWith('tmsBranch') ? bipes(2, 's') : bipes(total, 'p'); return { records: l.slice(0, d.size), total: l.length }; };
  await D.ler(api, [{ id: 'ABCD1', sit: 'descg', fim: '' }], '2026-12-25 10:01:00'); assert.equal(D.todas().ABCD1.q, 3); assert.equal(feitos.length, 2);
  t += 60e3; await D.ler(api, [{ id: 'ABCD1', sit: 'descg', fim: '' }], '2026-12-25 10:02:00'); assert.equal(feitos.length, 3, 'total igual: só a consulta leve');
  total = 5; t += 60e3; await D.ler(api, [{ id: 'ABCD1', sit: 'descg', fim: '' }], '2026-12-25 10:03:00'); assert.equal(D.todas().ABCD1.q, 5);
  await D.ler(api, [{ id: 'SRTR1', sit: 'descg', fim: '' }], '2026-12-25 10:04:00'); assert.equal(D.todas().SRTR1.q, 7); assert.equal(D.todas().ABCD1, undefined, 'quem saiu da lista é esquecido');
  await D.ler(async () => ({ records: [], total: 9 }), [{ id: 'SRTR1', sit: 'descg', fim: '' }], '2026-12-25 10:05:00').catch(() => {}); assert.equal(D.todas().SRTR1.q, 7, 'resposta pela metade não troca o número'); assert.equal(D.todas().SRTR1.velho, true);
  const um = [{ id: 'FIM1', sit: 'feito', fim: '2026-12-25 05:00:00' }]; await D.ler(api, um, '2026-12-25 10:06:00'); const n = feitos.length; t += 864e5; await D.ler(api, um, '2026-12-25 10:07:00'); assert.equal(feitos.length, n, 'terminada há mais de 3 h e já conferida: não pergunta mais');
});

test('TV: sem a contagem do JMS vale a QTD RECEBIDA; a QTD PREVISTA nunca vira recebido', () => {
  const f = (x, b) => R.recebidoDe(Object.assign({ sit: 'feito', fim: '2026-12-24 23:10:00', rec: 0, prev: 9000 }, x), b);
  assert.deepEqual(f({ rec: 8100 }).t, { '2026-12-25 T3': 8100 }); assert.equal(f({ rec: 8100 }).f, 'planilha'); assert.deepEqual([f({}).q, f({}).f], [0, '']);
  const b = { q: 5000, t: { '2026-12-25 T3': 5000 }, ini: '', ult: '' }; assert.equal(f({ rec: 8100 }, b).q, 8100, 'contagem que parou antes do fim perde para a planilha'); assert.equal(f({ rec: 8100 }, Object.assign({ fechado: true }, b)).q, 5000); assert.equal(f({}, b).q, 5000);
  const l = R.juntar({ planilha: [Object.assign(R.daPlanilha([{ A: 'FINALIZADO', C: 'AAAA00000001', E: 'SP', G: 9000, J: '2026-12-24 22:30:00', T: '2026-12-24 23:10:00', Y: 8100 }]).get('AAAA00000001')), R.daPlanilha([{ A: 'FINALIZADO', C: 'AAAA00000002', E: 'SP', G: 4000, J: '2026-12-24 22:30:00', T: '2026-12-25 07:00:00', Y: '' }]).get('AAAA00000002')] }, '2026-12-25 10:00:00');
  const c = R.cartoes(l, '2026-12-25', 'DIA', '2026-12-25'); assert.deepEqual([c.previsto, c.recebido, c.faltou, c.pendente, c.semRec.length, c.pelaPlanilha], [13000, 8100, 900, 0, 1, 1]);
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
  const ver = (x, j, t, b, carga) => { const l = R.juntar({ planilha: x ? [x] : [], jms: j ? { [id]: j } : { OUTRA: jm() }, techis: t ? { [id]: t } : {}, bipes: b ? { [id]: b } : {}, foraIds: x ? [] : [id] }, ag); return R.cruzar(l.find((v) => v.id === id), ag, carga); }, tipos = (...a) => ver(...a).map((x) => x.tipo);
  assert.deepEqual(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te(), null, 1000), [], 'tudo batendo não acusa nada'); for (const x of ver(pl({ N: '2026-12-23 07:00:00' }), jm({ chegou: '' }), te({ placas: ['ZZZ9Z99'] }), null, 700)) assert.ok(x.vs.length >= 2 && x.vale && x.causa && x.acao, x.tipo);
  const antes = ver(pl({ N: '2026-12-23 07:00:00' }), jm(), te())[0]; assert.equal(antes.tipo, 'Chegada diferente'); assert.match(antes.causa, /2h05 antes de o rastreador/); assert.match(antes.vale, /Techis 09:05/); assert.deepEqual(antes.vs.map((y) => y[0]), ['Techis', 'planilha', 'JMS']);
  assert.match(ver(pl({ N: '2026-12-23 10:00:00' }), jm({ chegou: '2026-12-23 10:00:00' }), te())[0].causa, /55 min depois/); assert.deepEqual(tipos(pl({}), jm(), te()), ['Falta o check-in na planilha']); assert.deepEqual(tipos(pl({ N: '2026-12-23 09:00:00' }), jm({ chegou: '' }), te()), ['Falta a chegada no JMS']);
  assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te({ placas: ['ZZZ9Z99'] })).includes('Placa diferente')); assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), null, te()).includes('Não está no JMS')); assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), jm({ deslacre: '2026-12-23 09:30:00' }), te()).length === 0);
  assert.ok(tipos(pl({ N: '2026-12-23 09:00:00', O: '2026-12-23 10:30:00' }), jm({ deslacre: '2026-12-23 09:30:00' }), te()).includes('Deslacre diferente')); assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te(), { q: 400, t: {}, ini: '2026-12-23 10:00:00', ult: '2026-12-23 11:55:00' }).includes('Já está descarregando')); assert.ok(tipos(pl({ N: '2026-12-23 09:00:00' }), jm(), te(), null, 700).includes('Quantidade diferente'));
  const rec = pl({ A: 'RECEBENDO', N: '2026-12-23 09:00:00', S: '2026-12-23 10:00:00' }); assert.ok(tipos(rec, jm(), te(), { q: 0, t: {}, ini: '', ult: '' }).includes('Doca sem bipe')); assert.ok(tipos(rec, jm(), te(), { q: 995, t: {}, ini: '2026-12-23 10:00:00', ult: '2026-12-23 11:00:00' }).includes('Parece terminada')); assert.ok(!tipos(rec, jm(), te(), { q: 0, t: {}, velho: true }).includes('Doca sem bipe'), 'leitura velha não acusa'); assert.ok(tipos(rec, jm({ fim: '2026-12-23 11:30:00' }), te()).includes('Terminada no JMS'));
  const semJms = R.juntar({ planilha: [pl({})], jms: {}, techis: {}, bipes: {} }, ag)[0]; assert.ok(!R.cruzar(semJms, ag).some((x) => /JMS/.test(x.tipo)), 'JMS ainda não lido: não diz que a viagem não está nele');
  const al = (x, j, t) => R.alertas(R.juntar({ planilha: [x], jms: { [id]: j }, techis: { [id]: t }, bipes: {} }, ag), '2026-12-23', '2026-12-23', ag); assert.ok(al(pl({ N: '2026-12-23 11:30:00' }), jm({ chegou: '2026-12-23 11:30:00' }), te({ chegadas: ['2026-12-23 11:30'], placas: ['ZZZ9Z99'] })).some((a) => /placa diferente/.test(a.d)), 'vira aviso na TV');
});
