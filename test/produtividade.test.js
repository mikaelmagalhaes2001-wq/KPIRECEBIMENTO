'use strict';
process.env.TZ = 'America/Sao_Paulo';   // a página roda em computador com a hora de Brasília, como a do JMS
/* Página Produtividade: consulta de bipes pelo servidor, regras do dia e endereço fora da página principal. */
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ExcelJS = require('../public/lib/exceljs.min.js');
const { criarServidor } = require('../servidor/app.js'), { subir, TOKEN } = require('./falso.js');
const PUB = path.join(__dirname, '..', 'public'), PASTA = fs.readdirSync(PUB).find((n) => n.startsWith('produtividade-'));

let falso, srv, base;
before(async () => { falso = await subir(5); srv = criarServidor({ jms: falso.url }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port; });
after(() => { falso.fechar(); srv.closeAllConnections(); srv.close(); });
const BIPES = '/api/jms/scanRecordQuery/listPage';
const posta = async (corpo, token, url = BIPES) => { const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { authToken: token }) }, body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo) }); return { status: r.status, j: await r.json() }; };
const consulta = { current: 1, size: 100, startDates: '2026-01-10 10:00:00', endDates: '2026-01-10 10:09:59', scanSite: '53102', scanType: '卸车扫描', bilNos: [] };

test('bipes: repassa por POST com a tela e a origem do JMS, e devolve só os campos usados', async () => {
  const r = await posta(consulta, TOKEN); assert.equal(r.j.code, 1); assert.equal(r.j.data.records.length, 100); assert.ok(r.j.data.total > 100); assert.equal(r.j.data.pages, 2);
  assert.ok(r.j.data.records[0].billNo && r.j.data.records[0].scanDate); assert.doesNotMatch(JSON.stringify(r.j), /receiverPhone/);
  const p = falso.pedidos.at(-1); assert.equal(p.cab.routename, 'scanQueryConstantlyNew'); assert.equal(p.cab.origin, 'https://jmsbr.jtjms-br.com'); assert.deepEqual(p.corpo, consulta);
  const n = await posta(consulta, 'outro'); assert.match(n.j.msg || n.j.erro, /token/, 'a recusa do JMS chega à tela');
});

test('token também pode vir como Authorization: Bearer, para conferir os números por fora da página', async () => {
  const pede = async (h) => (await fetch(base + BIPES, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(consulta) })).json();
  assert.equal((await pede({ Authorization: 'Bearer ' + TOKEN })).code, 1); assert.equal(falso.pedidos.at(-1).cab.authorization, undefined, 'ao JMS vai só o authToken'); assert.notEqual((await pede({ Authorization: 'Basic ' + TOKEN })).code, 1);
});

test('bipes: sem token, por GET, com corpo inválido ou grande demais não chega ao JMS', async () => {
  const antes = falso.pedidos.length;
  assert.equal((await posta(consulta)).status, 401); assert.equal((await fetch(base + BIPES, { headers: { authToken: TOKEN } })).status, 405);
  assert.equal((await posta('não é json', TOKEN)).status, 400); assert.equal((await posta('[1]', TOKEN)).status, 400); assert.equal((await posta({ x: 'a'.repeat(70000) }, TOKEN)).status, 413);
  assert.equal((await posta(consulta, TOKEN, '/api/jms/scanRecordQuery/delete')).status, 405);
  assert.equal(falso.pedidos.length, antes);
});

test('a página está no menu e na página principal, usa o visual e o token do sistema e continua fora dos buscadores', async () => {
  const r = await fetch(base + '/' + PASTA), t = await r.text(); assert.equal(r.url, base + '/' + PASTA + '/'); assert.match(t, /Produtividade · CGE/); assert.match(r.headers.get('x-robots-tag'), /noindex/);
  for (const f of ['menu.js', 'index.html']) assert.ok(fs.readFileSync(path.join(PUB, f), 'utf8').includes('/' + PASTA + '/'), f);
  assert.match(fs.readFileSync(path.join(PUB, 'inicio.js'), 'utf8'), /Prontos\.pegar\('prod', 4,/, 'o quadro do Início vem pronto do servidor, também no celular');
  for (const f of ['/menu.css', '/tokenjms.js', '/icones.js', '/menu.js']) assert.ok(t.includes(`"${f}?v=`), f); assert.doesNotMatch(t, /type="password"|exceljs/i, 'o token é colado na janela do menu, a mesma de todas as páginas');
  const ids = new Set([...t.matchAll(/ id="([^"]+)"/g)].map((x) => x[1])), tela = fs.readFileSync(path.join(PUB, PASTA, 'tela.js'), 'utf8'); for (const x of tela.matchAll(/ id="([\w]+)"/g)) ids.add(x[1]);
  for (const x of tela.matchAll(/\$\('(\w+)'\)/g)) assert.ok(ids.has(x[1]) || /^t[123]$/.test(x[1]), 'a tela procura #' + x[1]);
  const Icone = {}; vm.runInNewContext(fs.readFileSync(path.join(PUB, 'icones.js'), 'utf8'), Object.assign(Icone, { window: Icone, document: { addEventListener() {}, querySelectorAll: () => [] } })); for (const x of (t + tela).matchAll(/data-ico="(\w+)"|\bic\('(\w+)'\)/g)) assert.ok(Icone.Icone.nomes.includes(x[1] || x[2]), 'ícone ' + (x[1] || x[2]));
});

/** planilha do sorter inventada: linhas = [entrada, saída, exceção] */
async function planilha(linhas, cab = ['No.', 'Waybill No.', 'feeding time', 'discharge time', 'Exception message']) {
  const w = new ExcelJS.Workbook(), a = w.addWorksheet('Sheet1'); a.addRow(cab); linhas.forEach(([e, d, x], i) => a.addRow([String(i + 1), '888' + i, e, d, x]));
  return new Blob([await w.xlsx.writeBuffer()]);
}
const c = vm.createContext({ Blob, DecompressionStream, TextDecoderStream, TextDecoder }); vm.runInContext(['calculo.js', 'planilha.js'].map((n) => fs.readFileSync(path.join(PUB, PASTA, n), 'utf8')).join('\n') + ';globalThis.api = { lerTrace, somadorTrace, juntarSorter, aplicarSorter, sorterDoJms, janelaDia, turno };', c);
const { api } = c, DIA = '2026-01-10', [ini, fim] = api.janelaDia(DIA);
const ler = async (linhas, em = fim) => { const s = api.somadorTrace(); await api.lerTrace(await planilha(linhas), s.peca); return new Map([...s.fim(em)].map(([k, v]) => [k, api.juntarSorter(undefined, v)])); };
const resumo = (sc) => { const h = [ini, ini + 8 * 3600e3, fim - 3600e3]; return api.aplicarSorter({ dia: DIA, horas: h, prod: { manual: 5, rejManual: 2, horas: Object.fromEntries(h.map((x, i) => [x, { manual: i ? 0 : 5, rejManual: i ? 2 * (i === 1) : 0 }])) } }, sc); };

test('planilha do sorter: conta o que saiu, separa o rejeito e manda cada peça para o dia operacional dela', async () => {
  const d = await ler([['2026-01-09 21:59:59', '2026-01-09 22:00:40'], ['2026-01-09 22:00:00', '2026-01-09 22:00:30'], ['2026-01-09 22:00:00', '2026-01-09 22:00:31', '996:No sortPlan'], ['2026-01-10 06:10:00', '2026-01-10 06:11:00', 'Chute block'], ['2026-01-10 06:10:01', null], ['2026-01-10 21:30:00', '2026-01-10 21:31:00'], ['2026-01-10 22:00:00', '2026-01-10 22:01:00']]);
  assert.deepEqual([...d.keys()], ['2026-01-09', DIA, '2026-01-11']);
  const r = resumo(d.get(DIA)), p = r.prod; assert.equal(p.sorterTotal, 4); assert.equal(p.rejSorter, 2); assert.equal(p.bloqueio, 1); assert.equal(p.sorterNormal, 2); assert.equal(p.total, 11); assert.deepEqual({ ...p.turnos }, { T1: 3, T2: 1, T3: 7 }); assert.equal(r.sorterOk, true);
});

test('planilha do sorter: arquivos repetidos ou sobrepostos não contam em dobro, e o dia só fecha quando está coberto', async () => {
  const noite = [['2026-01-09 22:00:05', '2026-01-09 22:01:00'], ['2026-01-10 06:00:00', '2026-01-10 06:01:00'], ['2026-01-10 06:00:00', null]], resto = [['2026-01-10 06:00:00', '2026-01-10 06:01:00'], ['2026-01-10 06:00:00', '2026-01-10 06:01:09'], ['2026-01-10 21:50:00', '2026-01-10 21:51:00']];
  const a = (await ler(noite, ini + 9 * 3600e3)).get(DIA), b = (await ler(resto)).get(DIA);
  for (const l of [[a, b], [b, a], [a, a, b, b], [b, a, b]]) { const r = resumo(l.reduce((x, y) => api.juntarSorter(x, y), undefined)); assert.equal(r.prod.sorterTotal, 4); assert.equal(r.sorterOk, true); }
  assert.equal(resumo(a).sorterOk, false, 'exportada antes de o dia acabar'); assert.equal(resumo(b).sorterOk, false, 'não tem o começo do dia');
  const sem = resumo(undefined); assert.equal(sem.prod.total, 7); assert.equal(sem.sorterOk, false);
});

test('sorter pelo JMS: o oficial manda hora a hora; o que ele ainda não fechou vem da planilha ou dos bipes ao vivo, marcado', async () => {
  const r = await fetch(base + '/api/sorter?dias=2026-01-09,2026-01-10', { headers: { authToken: TOKEN } }), j = await r.json(); assert.equal(r.status, 200); assert.deepEqual(j.dias['2026-01-10'].h['14'], { tot: 1140, abn: 14, blk: 7 }); assert.equal(j.dias['2026-01-10'].h['03'], undefined); assert.equal(j.dias['2026-01-10'].fechado, true);
  const n = falso.pedidos.length; await fetch(base + '/api/sorter?dias=2026-01-09', { headers: { authToken: TOKEN } }); assert.equal(falso.pedidos.length, n, 'dia fechado não é perguntado de novo');
  for (const q of ['', '2030-01-01', "2026-01-09'", '2026-01-07,2026-01-08,2026-01-09,2026-01-10']) assert.equal((await fetch(base + '/api/sorter?dias=' + q, { headers: { authToken: TOKEN } })).status, 400, q); assert.equal((await fetch(base + '/api/sorter?dias=2026-01-09')).status, 401);
  assert.ok(falso.pedidos.filter((p) => /bigdataReport/.test(p.caminho || p.url || '')).every((p) => !/pageExcel/.test(p.caminho || p.url || '')));
  const sj = api.sorterDoJms(DIA, j.dias), H = 3600e3, horas = Array.from({ length: 24 }, (_, i) => ini + i * H), dia = (vivo, sc, of) => api.aplicarSorter({ dia: DIA, horas, prod: { manual: 0, rejManual: 0, vivo, horas: Object.fromEntries(horas.map((h) => [h, { manual: 0, rejManual: 0 }])) } }, sc, of).prod;
  assert.equal(Object.keys(sj.h).length, 23, 'das 22h da véspera às 21h, menos a hora parada'); assert.equal(sj.h[ini].tot, 1220); const p = dia({}, undefined, sj), soma = [22, 23, ...Array.from({ length: 22 }, (_, h) => h)].filter((h) => h !== 3);
  assert.equal(p.sorterTotal, soma.reduce((n, h) => n + 1000 + 10 * h, 0)); assert.equal(p.rejSorter, soma.reduce((n, h) => n + h, 0)); assert.equal(p.bloqueio, soma.reduce((n, h) => n + (h >> 1), 0)); assert.equal(p.sorterOk, true); assert.deepEqual({ ...p.sorterFontes }, { jms: 23, planilha: 0, agora: 0, vivo: 0 });
  // dia correndo: nada oficial ainda; depois, uma hora pela metade no JMS não vale
  const v = dia({ [ini]: 500, [ini + H]: 80 }, undefined, { ...sj, fechado: false, h: { [ini]: { tot: 495, abn: 5, blk: 1 }, [ini + H]: { tot: 30, abn: 0, blk: 0 } } }); assert.deepEqual([v.sorterTotal, v.rejSorter, v.sorterOk, v.horas[ini].f, v.horas[ini + H].f, v.vivoDe, v.vivoAte], [575, 5, false, 'jms', 'vivo', ini + H, ini + 2 * H]);
  const x = dia({ [ini]: 500 }, { em: ini + H, de: ini, ate: ini + H, h: { [ini]: { tot: 498, abn: 9, blk: 2 } } }, undefined); assert.deepEqual([x.sorterTotal, x.rejSorter, x.horas[ini].f], [498, 9, 'planilha']);
});

test('rejeito do sorter ao vivo: na hora que o oficial ainda não tem, vem do resultado de cada pacote, uma vez por passada', async () => {
  const { agoraBR } = require('../public/analiserecebcore.js'), hoje = agoraBR().slice(0, 10), antes = agoraBR(Date.now() - 3600e3); if (antes.slice(0, 10) !== hoje) return;   // na primeira hora do dia não há hora inteira para conferir
  let v; for (let i = 0; i < 80; i++) { v = (await (await fetch(base + '/api/sorter?dias=' + hoje, { headers: { authToken: TOKEN } })).json()).dias[hoje].vivo; if (!v.falta && v.h[antes.slice(11, 13)]) break; await new Promise((ok) => setTimeout(ok, 100)); }
  const h = antes.slice(11, 13), de = Date.parse(`${hoje}T${h}:00:00Z`) / 1000; let tot = 0, abn = 0, blk = 0; for (let i = Math.ceil(de / 5); i * 5 < de + 3600; i++) if (i % 10 < 8 && i % 40 !== 7) { tot++; if (i % 10 === 0) abn++; if (i % 50 === 0) blk++; }   // a mesma conta, por fora
  assert.deepEqual(v.h[h], { tot, abn, blk }); const l = falso.pedidos.filter((p) => /small_upper_detail/.test(p.caminho)); assert.ok(l.length > 5 && l.every((p) => p.cab.routename === 'SortingResultsInfo'));
  const H = 3600e3, horas = Array.from({ length: 24 }, (_, i) => ini + i * H), sj = api.sorterDoJms(DIA, { a: { dia: '2026-01-09', em: ini + H, fechado: false, h: {}, vivo: { falta: 0, h: { 22: { tot: 90, abn: 9, blk: 2 } } } }, b: { dia: DIA, em: ini + H, fechado: false, h: {} } });
  const p = api.aplicarSorter({ dia: DIA, horas, prod: { manual: 0, rejManual: 0, vivo: { [ini]: 100, [ini + H]: 50 }, horas: Object.fromEntries(horas.map((x) => [x, { manual: 0, rejManual: 0 }])) } }, undefined, sj).prod;
  assert.deepEqual([p.sorterTotal, p.rejSorter, p.bloqueio, p.horas[ini].f, p.horas[ini + H].f, p.sorterOk], [150, 9, 2, 'agora', 'vivo', false]);
});

test('turnos: a mesma hora cai no mesmo turno na TV, no Expedido, na Curva e na Produtividade (T3 22:00 às 05:59, T1 06:00 às 12:59, T2 13:00 às 21:59), e o dia vira às 22:00 em todas', () => {
  const R = require('../public/tv-q7m4xk/regras.js'), E = require('../public/expedido-n5qnad/core.js'), C = require('../public/curva-chegada/regras.js'), D = '2026-01-10';
  for (let h = 0; h < 24; h++) for (const m of ['00:00', '59:59']) {
    const s = `${D} ${String(h).padStart(2, '0')}:${m}`, t = h >= 6 && h < 13 ? 'T1' : h >= 13 && h < 22 ? 'T2' : 'T3'; assert.deepEqual([R.turno(s), E.turno(s), C.TURNOS[C.turno(s)], api.turno(new Date(s.replace(' ', 'T')).getTime())], [t, t, t, t], s);
    const dia = R.diaOp(s); assert.deepEqual([E.diaOp(s), C.dia(s), require('../public/analiserecebcore.js').diaOp(s), require('../servidor/mod/comum.js').diaOp(s), dia], Array(5).fill(h >= 22 ? '2026-01-11' : D), s); for (const k of ['T1', 'T2', 'T3']) { const j = R.janela(dia, k); assert.equal(s >= j.ini && s < j.fim, k === t, `${s} na janela do ${k}`); }
  }
  assert.deepEqual(E.TURNOS, [['T3', '22:00 às 05:59'], ['T1', '06:00 às 12:59'], ['T2', '13:00 às 21:59']], 'sempre nesta ordem'); assert.deepEqual([C.TURNOS, require('../servidor/mod/comum.js').TS], [['T3', 'T1', 'T2'], ['T3', 'T1', 'T2']]);
  const X = require('../public/dia.js'); assert.equal(X.frase('2026-01-10'), 'das 22:00 de 09/01 às 21:59 de 10/01'); assert.deepEqual([X.HORAS.length, ...X.HORAS.slice(0, 4), X.HORAS[23], X.diaOp(''), X.turno('')], [24, 22, 23, 0, 1, 21, '', '']); assert.equal(X.diaOp('2026-12-31 22:00:00'), '2027-01-01', 'vira o ano junto');
});

test('planilha do sorter: data do Excel serve; arquivo errado é explicado', async () => {
  const d = await ler([[new Date(Date.UTC(2026, 0, 10, 6, 0, 1)), new Date(Date.UTC(2026, 0, 10, 6, 1, 0))]]); assert.equal(resumo(d.get(DIA)).prod.sorterTotal, 1); assert.equal(new Date(d.get(DIA).de).getHours(), 6);
  await assert.rejects(async () => api.lerTrace(new Blob(['texto qualquer']), () => {}), /não é uma planilha/);
  await assert.rejects(async () => api.lerTrace(await planilha([['a', 'b', 'c']], ['x', 'y', 'z']), () => {}), /não achei as colunas/);
});

test('auditoria: bipes embaralhados, contados de novo por fora, dão os mesmos números por dia, turno e hora', () => {
  let s = 7; const ale = (n) => (s = (s * 48271) % 2147483647) % n; // sempre os mesmos bipes
  const x = vm.createContext({}); vm.runInContext(fs.readFileSync(path.join(PUB, PASTA, 'calculo.js'), 'utf8') + ';globalThis.api = { resumir, aplicarSorter, faltaPorHora, cache };', x);
  const H = 3600e3, B = 600e3, contas = ['DESCARGA 01', 'JOAO', 'EQUIPAMENTOCGE', 'BALANÇA CGE 03', 'BALANCA CGE 08', 'BALANÇA CGE 23', 'BALANÇA CGE 40', 'LAIANE'], bipes = [];
  for (let i = 0; i < 6000; i++) {
    const tipo = 'dce'[ale(3)], b = (ale(12) ? '888' : 'BR') + ale(6000), ms = ini - H + ale(26 * 3600) * 1000; // 1 h a mais de cada lado: tem de ficar de fora
    bipes.push([tipo, b, ms, contas[ale(contas.length)], 'BR' + ale(6000), 'BASE ' + ale(6), ale(3) ? 'V' + ale(20) : '', 'SP']);
  }
  for (let t = ini - H; t < fim + H; t += B) for (const ty of 'dce') x.api.cache.set(ty + ':' + t, { exato: true, r: bipes.filter((p) => p[0] === ty && p[2] >= t && p[2] < t + B).map((p) => p.slice(1)) });
  const horas = Array.from({ length: 24 }, (_, i) => ini + i * H), r = x.api.resumir(ini, fim, horas, null, ''); r.dia = DIA; x.api.aplicarSorter(r, undefined);
  // a conta por fora: menor horário de cada remessa em cada grupo
  const dentro = bipes.filter((p) => p[2] >= ini && p[2] < fim), prim = (f) => { const m = {}; for (const p of dentro) if (f(p)) m[p[1]] = Math.min(m[p[1]] ?? Infinity, p[2]); return m; };
  const saca = (b) => b.startsWith('BR'), bal = (p) => /BALAN|LAIANE/.test(p[3]), tur = (ms) => { const h = new Date(ms).getHours(); return h >= 6 && h < 13 ? 'T1' : h >= 13 && h < 22 ? 'T2' : 'T3'; };
  const ult = (f) => { const m = {}; for (const p of dentro) if (f(p)) m[p[1]] = Math.max(m[p[1]] ?? 0, p[2]); return m; };
  const rec = prim((p) => p[0] === 'd'), car = prim((p) => p[0] === 'c'), ens = prim((p) => p[0] === 'e' && !saca(p[1]));
  const dws = prim((p) => p[0] === 'd' && / 0[1-8]$/.test(p[3]) && bal(p) && !saca(p[1])), rej = prim((p) => p[0] === 'd' && /( 23$|LAIANE)/.test(p[3])), sor = prim((p) => p[0] === 'd' && /EQUIPAMENTO/.test(p[3]) && !saca(p[1]));
  const proc = { ...sor, ...rej, ...dws, ...ens }, ehProc = (p) => (p[0] === 'e' && !saca(p[1])) || (p[0] === 'd' && ((/EQUIPAMENTO/.test(p[3]) && !saca(p[1])) || (/ 0[1-8]$/.test(p[3]) && bal(p) && !saca(p[1])) || /( 23$|LAIANE)/.test(p[3]))), saiu = ult((p) => p[0] === 'c'), feito = ult(ehProc);
  const naSaca = {}; for (const p of dentro.filter((p) => p[0] === 'e' && !saca(p[1])).sort((a, b) => a[2] - b[2])) naSaca[p[1]] = p[4];
  const piso = Object.fromEntries(Object.entries(proc).filter(([b]) => !(saiu[b] >= feito[b] || saiu[naSaca[b]] >= feito[b]))); // parado = sem carregamento, dela nem da saca em que está, depois de processado
  const confere = (nome, bloco, m, sacas) => {
    const v = Object.entries(m), por = (f) => v.reduce((o, [, ms]) => { const k = f(ms); o[k] = (o[k] || 0) + 1; return o; }, { T1: 0, T2: 0, T3: 0 });
    assert.equal(bloco.total, v.length, nome); assert.equal(bloco.sacas, sacas ?? v.filter(([b]) => saca(b)).length, nome + ': sacas'); assert.equal(bloco.remessas, v.filter(([b]) => !saca(b)).length); assert.deepEqual({ ...bloco.turnos }, por(tur), nome + ': turnos');
    for (const h of horas) assert.equal(bloco.horas[h].n, v.filter(([, ms]) => ms >= h && ms < h + H).length, nome + ': hora');
  };
  confere('recebido', r.rec, rec); confere('carregado', r.car, car); // no piso, sacas = quantas sacas diferentes têm pacote parado
  confere('piso', r.piso, piso, new Set(Object.keys(piso).map((b) => naSaca[b]).filter(Boolean)).size); confere('manual', r.manualDet.dws, dws); confere('rejeito manual', r.manualDet.rej, rej);
  assert.ok(r.rec.total > 300 && r.piso.total > 300); const vivo = dentro.filter((p) => p[0] === 'd' && /EQUIPAMENTO/.test(p[3])).length; assert.ok(vivo > 100); assert.equal(r.prod.sorterTotal, vivo, 'sem o oficial, o sorter é contado pelos bipes ao vivo'); assert.equal(r.prod.total, Object.keys(dws).length + Object.keys(rej).length + vivo); assert.equal(r.piso.processados, Object.keys(proc).length);
  for (const b of [r.rec, r.car]) assert.equal(b.viagens.reduce((n, v) => n + v[1] + v[2], 0), b.total, 'a soma dos veículos dá o total');
  const soma = (o) => o.T1 + o.T2 + o.T3, cf = r.rec.conf; assert.equal(soma(cf.bipes), dentro.filter((p) => p[0] === 'd').length); assert.ok(soma(cf.sorter) > 0);
  for (const t of ['T1', 'T2', 'T3']) assert.equal(cf.sorter[t] + cf.coletor[t] + cf.bal[t], r.rec.turnos[t], 'sorter + coletor + balança = recebido');
  // o que já tinha chegado ontem sai do recebido e aparece à parte; o resto do dia não muda
  const antes = new Set(Object.keys(rec).filter((_, i) => i % 5 === 0)), r2 = x.api.resumir(ini, fim, horas, null, '', antes); confere('recebido sem os de ontem', r2.rec, Object.fromEntries(Object.entries(rec).filter(([b]) => !antes.has(b))));
  assert.equal(soma(r2.rec.conf.repetidas), antes.size); assert.equal(r2.piso.total, r.piso.total); assert.equal(r2.car.total, r.car.total); assert.equal(r2.veio.length, Object.keys(rec).length); assert.equal(r.rec.semAnterior, true); assert.equal(r2.rec.semAnterior, false);
  for (const t of ['T1', 'T2', 'T3']) assert.equal(Object.values(r.piso.tipoT[t]).reduce((a, b) => a + b), r.piso.turnos[t]);
  assert.deepEqual({ ...x.api.faltaPorHora(horas, fim) }, {}); x.api.cache.delete('d:' + ini); x.api.cache.delete('c:' + ini); assert.deepEqual({ ...x.api.faltaPorHora(horas, fim) }, { [ini]: 2 });
});

test('recebido: remessa bipada no T3 sem veículo e de novo no T1 com veículo conta no T3, e o veículo aparece', () => {
  const x = vm.createContext({}); vm.runInContext(fs.readFileSync(path.join(PUB, PASTA, 'calculo.js'), 'utf8') + ';globalThis.api = { resumir, cache, caminhoes };', x);
  assert.equal(x.api.caminhoes([['A', 40, 10], ['B', 49, 0], ['', 900, 0], ['C', 0, 70]]).map((v) => v[0]).join(), 'A,C', 'bipe solto de viagem antiga não é caminhão'); assert.equal(x.api.caminhoes().length, 0);
  const noite = ini + 3600e3, manha = ini + 9 * 3600e3, bipe = (ms, v) => ['888', ms, 'JOAO', '', 'BASE', v, 'SP'];
  x.api.cache.set('d:' + noite, { exato: true, r: [bipe(noite, '')] }); x.api.cache.set('d:' + manha, { exato: true, r: [bipe(manha, 'V1')] });
  const r = x.api.resumir(ini, fim, Array.from({ length: 24 }, (_, i) => ini + i * 3600e3), null, ''); assert.deepEqual({ ...r.rec.turnos }, { T1: 0, T2: 0, T3: 1 }); assert.equal(r.rec.viagens.length, 1); assert.equal(r.rec.viagens[0][0], 'V1'); assert.equal(r.rec.viagens[0][3], manha);
});

/** o motor.js de verdade, com o banco do navegador na memória e o JMS de mentira */
function motor(passo, url) {
  const banco = new Map(), m = vm.createContext({ Date, importScripts() {}, console, URL, URLSearchParams, AbortSignal, BroadcastChannel: class {}, setTimeout: (f, t) => setTimeout(f, Math.min(t, 5)), setInterval() {}, postMessage() {}, self: {}, navigator: { locks: { request: async (n, o, f) => f({}) } }, fetch: (c, o) => fetch(url + c, { method: o.method, headers: o.headers, body: o.body }),
    Guarda: { ler: async (k) => structuredClone(banco.get(k)), chaves: async (p) => [...banco.keys()].filter((k) => k.startsWith(p)), varios: async (p) => [...banco].filter(([k]) => k.startsWith(p)).map((x) => x[1]), gravar: async (o) => { for (const k in o) banco.set(k, structuredClone(o[k])); }, apagar: async (l) => l.forEach((k) => banco.delete(k)), avisar() {}, ouvir() {} } });
  vm.runInContext(['jms.js', 'calculo.js', 'planilha.js', 'motor.js'].map((n) => fs.readFileSync(path.join(PUB, PASTA, n), 'utf8')).join('\n') + `;token = '${TOKEN}'; globalThis.api = { lerBloco, rodada, escolhido, pedidos, diaAtualOp, somaDia, janelaDia, turno, cache, fonte: (f) => { Jms.blocos = async (t, l) => { const o = []; for (const x of l) o.push(Jms.abrir(await f(x[0], x[2]), x[1])); return o; }; Jms.bloco = async (t, tipo, ini, de) => Jms.abrir(await f(tipo, de), ini); }, olha: (f, g, l) => { Jms.backlog = async () => ({ b: l || [] }); Jms.remessas = async (t, ids) => { if (f) f(ids); return g ? g(ids) : {}; }; } };`, m);
  return { api: m.api, banco };
}
/** anda o relógio de todo o teste (motor, servidor e JMS de mentira) */
const comRelogio = async (ms, f) => { const Certo = globalThis.Date; if (ms) globalThis.Date = class extends Certo { constructor(...a) { if (a.length) super(...a); else super(Certo.now() + ms); } static now() { return Certo.now() + ms; } }; try { await f(); } finally { globalThis.Date = Certo; } };
const comServidor = async (passo, f) => { const j = await subir(1, passo), s = criarServidor({ jms: j.url }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); try { j.srv = 'http://127.0.0.1:' + s.address().port; await f(motor(passo, j.srv), j); } finally { j.fechar(); s.closeAllConnections(); s.close(); } };

test('leitura: o JMS embaralha as páginas, e mesmo assim nenhum bipe se perde nem se repete; quem abre depois recebe da memória do servidor', async () => {
  await comServidor(1, async ({ api }, j) => {
    const a = new Date('2026-01-10T10:00:00').getTime(), r = await api.lerBloco('d', a); assert.equal(r.erro, undefined); assert.equal(r.exato, true); assert.ok(r.total > 600); assert.equal(r.r.length, r.total);
    const de = Date.parse('2026-01-10T10:00:00Z') / 1000, desc = r.r.filter((x) => /^(EQUIPAMENTOCGE|DESCARGA)/.test(x[2])); assert.equal(desc.length, 600); assert.equal(new Set(desc.map((x) => x[0])).size, 600);
    for (let i = 0; i < 600; i++) assert.ok(desc.some((x) => Number(x[0].replace(/^(BR|888)/, '')) === de + i)); assert.ok(r.r.every((x) => x[1] >= a && x[1] < a + 600e3));
    const n = j.pedidos.length, outra = await api.lerBloco('d', a), igual = await api.lerBloco('d', a, r.total); assert.deepEqual(JSON.stringify(outra), JSON.stringify(r)); assert.equal(igual.igual, true); assert.equal(j.pedidos.length, n, 'bloco fechado não volta ao JMS');
    const pede = async (q, token = TOKEN) => (await fetch(j.srv + '/api/bipes?' + q, { headers: { authToken: token } })).status; for (const q of ['tipo=x&de=2026-01-10 10:00:00', 'tipo=d&de=2026-01-10 10:05:00', 'tipo=d&de=2090-01-10 10:00:00', "tipo=d&de=2026-01-10'", 'tipo=d&de=2026-01-10 10:00:00&total=-3']) assert.equal(await pede(q), 400, q); assert.equal(await pede('tipo=d&de=2026-01-10 10:00:00', ''), 401);
  });
});

test('bipes ao vivo: só o que chegou é lido de novo, a soma confere, linha repetida do JMS não vira falha e bipe atrasado entra', async () => {
  const { criarBipes } = require('../servidor/bipes.js'); let agora = Date.parse('2026-01-10T10:06:00Z'), faixas = 0, quebra = false; const linhas = [], pedidos = [];
  const texto = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' '), poe = (b, s, extra) => linhas.push({ billNo: b, scanDate: texto(Date.parse('2026-01-10T10:00:00Z') + s * 1000), scanEmp: ' joao ', belongNo: '', dispatchNetworkName: 'bhm-mg', transferCode: 'V1', upOrNextStation: 'SP', ...extra });
  const api = async (c, d) => { pedidos.push(d); if (quebra) throw Object.assign(new Error('fora'), { status: 502 }); if (d.size > 1) faixas++; const l = linhas.filter((x) => x.scanDate >= d.startDates && x.scanDate <= d.endDates && x.scanDate <= texto(agora)); return { total: l.length, records: l.slice((d.current - 1) * d.size, d.current * d.size) }; };
  const B = criarBipes(() => texto(agora), () => agora, 1), ler = async (sabe) => { const g = await B.ler(api, 'd', '2026-01-10 10:00:00', sabe); return g.igual ? g : { ...JSON.parse(require('node:zlib').gunzipSync(g.gz)) }; };
  for (let i = 0; i < 1500; i++) poe('A' + i, (i * 7) % 600); for (let i = 0; i < 130; i++) poe('S' + i, 60); poe('S5', 60); poe('S9', 60);   // uma saca inteira no mesmo segundo, com duas linhas repetidas
  const esperado = () => new Set(linhas.filter((x) => x.scanDate <= texto(agora)).map((x) => x.billNo)).size;
  const a = await ler(); assert.equal(a.exato, true, 'as repetidas não contam como falta'); assert.equal(new Set(a.b).size, esperado()); assert.equal(a.b.length, esperado()); assert.equal(a.total, a.b.length + 2); assert.equal(a.t[a.e[0]], 'JOAO'); assert.equal(a.t[a.d[0]], 'BHM-MG'); const cheia = faixas;
  agora += 5e3; let n = pedidos.length; await ler(); assert.equal(pedidos.length, n, 'dois aparelhos no mesmo instante: uma leitura só');
  agora += 5e3; const b = await ler(a.total); assert.equal(b.igual || b.b.length === esperado(), true); agora += 40e3; faixas = 0; const c = await ler(); assert.equal(c.b.length, esperado()); assert.equal(c.exato, true); assert.ok(faixas < cheia, `releu ${faixas} de ${cheia}`);
  agora += 60e3; poe('TARDE', 5); const d = await ler(); assert.ok(d.b.includes('TARDE'), 'bipe de coletor sem rede, de minutos antes'); assert.equal(d.b.length, esperado());
  agora = Date.parse('2026-01-10T11:26:00Z'); const e = await ler(); assert.equal(e.b.length, esperado()); agora += 9e3; n = pedidos.length; const g = await ler(e.total); assert.equal(g.igual, true); assert.equal(pedidos.length, n, 'fechado: não pergunta mais');
  quebra = true; n = pedidos.length; await assert.rejects(() => B.ler(api, 'c', '2026-01-10 10:00:00'), /fora/); assert.equal(pedidos.length, n + 3, 'tenta três vezes');
});

test('bipes: quando a soma muda, só o trecho que mudou é relido, e o bloco fica igual ao de uma leitura do zero', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), abre = (g) => JSON.parse(require('node:zlib').gunzipSync(g.gz)), linha = (j) => j.b.map((b, i) => [b, j.s[i], j.t[j.c[i]]].join(' ')).sort(), INI = Date.parse('2026-01-10T10:00:00Z'), texto = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' '); let agora = INI, acaso = 7, n = 0, cheias = 0;
  const sorte = () => (acaso = (acaso * 48271) % 2147483647) / 2147483647, linhas = [], poe = (seg, atraso, saca = '') => linhas.push({ em: INI + (seg + atraso) * 1000, billNo: 'A' + linhas.length, scanDate: texto(INI + seg * 1000), scanEmp: 'x', belongNo: saca, transferCode: 'V1' });
  for (let s = 0; s < 600; s++) for (let k = 0; k < 6; k++) poe(s, sorte() < 0.98 ? sorte() * 25 : 60 + sorte() * 50); for (let i = 0; i < 140; i++) poe(200, 3, 'BR1'); for (const s of [40, 200, 410]) linhas.push({ ...linhas.find((x) => x.scanDate === texto(INI + s * 1000)) });   // um segundo cheio, e linhas repetidas pelo JMS
  const api = async (c, d) => { n++; if (d.size > 1) cheias++; const l = linhas.filter((x) => x.em <= agora && x.scanDate >= d.startDates && x.scanDate <= d.endDates); return { total: l.length, records: l.slice((d.current - 1) * d.size, d.current * d.size) }; };
  const novo = () => criarBipes(() => texto(agora), () => agora, 1), ler = (B) => B.ler(api, 'd', '2026-01-10 10:00:00'), B = novo(), confere = async (q) => { n = cheias = 0; const a = abre(await ler(B)), usou = [n, cheias]; n = 0; const z = abre(await ler(novo())); assert.deepEqual(linha(a), linha(z), q); assert.equal(a.total, z.total, q); assert.equal(a.exato, true); return [...usou, n]; };
  agora = INI + 300e3; await confere('primeira'); for (const s of [346, 392, 438, 485, 598, 644, 690]) { agora = INI + s * 1000; const [x, , tudo] = await confere('aos ' + s + ' s'); if (s < 480) assert.ok(x < tudo / 2, `aos ${s} s: ${x} pedidos, do zero ${tudo}`); }
  agora = INI + 900e3; await confere('acabou'); poe(77, 1200); poe(455, 1200); agora = INI + 1300e3; const [x, y, tudo] = await confere('dois bipes de coletor sem rede, num bloco já fechado'); assert.ok(x <= 40 && y <= 10 && tudo > 50, `${x} pedidos, ${y} páginas; do zero ${tudo}`);
  const C = novo(); for (const p of B.sair()) C.entrar(JSON.parse(JSON.stringify(p, (k, v) => (v && v.type === 'Buffer' ? { b64: Buffer.from(v.data).toString('base64') } : v)), (k, v) => (v && v.b64 ? Buffer.from(v.b64, 'base64') : v)));   // o servidor novo recebe o bloco comprimido e também só remenda
  poe(300, 1600); agora = INI + 1700e3; n = cheias = 0; const c = abre(await ler(C)); assert.deepEqual(linha(c), linha(abre(await ler(novo())))); assert.ok(cheias > 0);
});

test('bipes: o pacote que o JMS registrou sem destino é relido uma vez depois que o bloco acaba, mesmo com a soma igual', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), abre = (g) => JSON.parse(require('node:zlib').gunzipSync(g.gz)); let agora = Date.parse('2026-01-10T10:12:00Z'), n = 0, chegou = false; const texto = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' '), H = (s) => texto(Date.parse('2026-01-10T10:00:00Z') + s * 1000);
  const linhas = Array.from({ length: 900 }, (_, i) => ({ billNo: '888000' + (100000 + i), scanDate: H(i % 600), dispatchNetworkName: 'BHM-MG' })); linhas.push({ billNo: 'BR1', scanDate: H(33) }, { ...linhas[50] }); const vagas = [linhas[7], linhas[655], linhas[50]];
  const api = async (_, d) => { n++; const l = linhas.filter((x) => x.scanDate >= d.startDates && x.scanDate <= d.endDates).map((x) => (!chegou && vagas.includes(x) ? { ...x, dispatchNetworkName: '' } : x)); return { total: l.length, records: l.slice((d.current - 1) * d.size, d.current * d.size) }; };
  const B = criarBipes(() => texto(agora), () => agora, 1), ler = () => B.ler(api, 'e', '2026-01-10 10:00:00'), sem = (g) => { const j = abre(g); return j.b.filter((b, i) => !j.t[j.d[i]]).sort(); };
  assert.equal(sem(await ler()).length, 4); chegou = true; agora += 6.5 * 60e3; n = 0; await ler(); assert.equal(n, 1, 'ainda cedo: só a soma'); agora += 6.5 * 60e3; n = 0; const g = await ler(); assert.deepEqual(sem(g), ['BR1'], 'a saca não tem destino mesmo'); assert.ok(n <= 4, n + ' pedidos'); assert.equal(g.total, 902); assert.equal(g.exato, true); assert.equal(new Set(abre(g).b).size, 901);
  agora += 6.5 * 60e3; n = 0; await ler(); assert.equal(n, 1, 'uma vez só');
});

test('ficha da remessa: onde ela está, quando chegou, o último processamento e por onde saiu, tirados do histórico inteiro', () => {
  const { ficha } = require('../servidor/bipes.js'), b = (scanDate, scanType, inputDept, mais) => ({ scanDate, scanType, inputDept, scanEmp: 'joao', ...mais }), D = 'Digitalização de descarga', C = 'Digitalização de carregamento', P = 'bipe de pacote problemático', CGE = 'MG CGE';
  const vida = [b('2026-01-09 08:00:00', C, 'SP BRE'), b('2026-01-10 01:00:00', 'Chegadas ao centro', CGE), b('2026-01-10 01:00:00', D, CGE, { transferCode: 'V1', upOrNextStation: 'SP BRE' }), b('2026-01-10 02:00:00', D, CGE, { scanEmp: 'EQUIPAMENTO CGE' }), b('2026-01-10 03:00:00', 'Encomenda inserida em lote', CGE, { belongNo: 'BR1' })];
  const f = ficha(vida.slice().reverse()); assert.equal(f.s, undefined); assert.deepEqual(f.c, ['2026-01-10 01:00:00', 'V1', 'SP BRE']); assert.deepEqual(f.r, ['2026-01-10 03:00:00', 'saca', 'BR1', 'JOAO']); assert.deepEqual(f.f, ['2026-01-10 03:00:00', 'Encomenda inserida em lote', CGE]);
  assert.deepEqual(ficha([...vida, b('2026-01-10 05:00:00', C, CGE)]).s, ['2026-01-10 05:00:00', C, CGE]); assert.deepEqual(ficha([...vida, b('2026-01-13 05:00:00', 'Coleta de chegadas', 'PA CGE-MG')]).s, ['2026-01-13 05:00:00', 'Coleta de chegadas', 'PA CGE-MG'], 'base vizinha, com CGE no nome, é outra base');
  const p = ficha([...vida, b('2026-01-12 05:00:00', P, 'BHM-MG', { difficultType: 'Encomenda.expedida.mas.não.chegou' })]); assert.equal(p.s, undefined, 'problema registrado em outra base não prova que ela saiu'); assert.deepEqual(p.p, ['Encomenda.expedida.mas.não.chegou', '2026-01-12 05:00:00', 'BHM-MG']);
  const volta = ficha([...vida, b('2026-01-10 05:00:00', C, CGE), b('2026-01-11 05:00:00', D, 'BHM-MG'), b('2026-01-12 05:00:00', D, CGE, { scanEmp: 'BALANÇA CGE 23', transferCode: 'V9' })]); assert.equal(volta.s, undefined, 'saiu e voltou'); assert.deepEqual([volta.c[1], volta.r[1]], ['V9', 'rej']);
  for (const [conta, tipo] of [['BALANÇA CGE 03', 'dws'], ['LAIANE', 'rej'], ['BALANCA CGE 40', undefined], ['MARIA 03', undefined]]) assert.equal((ficha([b('2026-01-10 01:00:00', D, CGE, { scanEmp: conta })]).r || [])[1], tipo, conta); assert.deepEqual(ficha([]), {});
});

test('leitura de um segundo com mais de 100 bipes: página de outro tamanho muda a ordem; o que o JMS esconder de vez vem da lista do veículo', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), zlib = require('node:zlib'), quando = '2026-01-10 10:01:00', linhas = Array.from({ length: 158 }, (_, i) => ({ billNo: 'S' + i, scanDate: quando, scanEmp: 'x', transferCode: i % 2 ? 'SETR1' : 'DKGX1', upOrNextStation: 'BHM', belongNo: 'BR1', dispatchNetworkName: 'A' })), pedidos = [];
  let fora = false, esconde = false; const lista = (c, d) => { pedidos.push([c, d.shipmentNo]); if (fora) throw Object.assign(new Error('fora'), { status: 502 }); return linhas.filter((x) => x.transferCode === d.shipmentNo).map((x) => ({ billCode: x.billNo, scanTime: x.scanDate, packageCode: 'BR1', destsite: 'a', nextStation: 'BHM', scanUser: 'quem' + x.billNo })).concat({ billCode: 'OUTRA', scanTime: '2026-01-10 10:02:00' }); };
  const api = async (c, d) => {
    if (/loading/.test(c)) { const l = lista(c, d); return { total: l.length, records: l }; } if (!(d.startDates <= quando && quando <= d.endDates)) return { total: 0, records: [] };
    const l = esconde ? linhas.map((_, i) => linhas[i % 105]) : linhas.map((x, i) => [(i * 7919 + d.current * 31 * d.size) % 163, x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);   // cada página vem de uma ordem, sempre a mesma para a mesma pergunta
    return { total: l.length, records: l.slice((d.current - 1) * d.size, d.current * d.size) };
  };
  const ler = async () => JSON.parse(zlib.gunzipSync((await criarBipes(() => '2026-01-10 12:00:00', Date.now, 1).ler(api, 'c', '2026-01-10 10:00:00')).gz)); const a = await ler(); assert.equal(new Set(a.b).size, 158); assert.equal(a.exato, true); assert.equal(pedidos.length, 0, 'a lista do veículo só é pedida quando as páginas não bastam');
  esconde = true; const b = await ler(); assert.equal(new Set(b.b).size, 158); assert.equal(b.exato, true); assert.ok(!b.b.includes('OUTRA')); assert.deepEqual(pedidos.map((x) => x.join(' ')).sort(), ['tmsBranchTrackingDetail/loading/scan/page SETR1', 'trackingDeatil/loading/scan/page DKGX1']); const k = b.b.indexOf('S157'); assert.deepEqual([b.t[b.e[k]], b.t[b.c[k]], b.t[b.v[k]], b.t[b.p[k]]], ['QUEMS157', 'BR1', 'SETR1', 'BHM'], 'quem bipou vem da lista do veículo, não da linha vizinha');
  fora = true; assert.equal((await ler()).exato, false, 'sem a lista, o bloco fica marcado para ser lido de novo');
});

test('segundo cheio de vários veículos: cada um é pedido pelo ID e nenhum pacote fica escondido', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), zlib = require('node:zlib'), quando = '2026-01-10 10:01:00', linhas = Array.from({ length: 150 }, (_, i) => ({ billNo: 'P' + i, scanDate: quando, scanEmp: 'x', transferCode: i % 5 < 2 ? 'V1' : i % 5 < 4 ? 'V2' : 'V3', belongNo: 'BR' + (i % 5) })), pedidos = []; let ignora = false;
  const api = async (c, q) => { pedidos.push([c, q.transferCode || '', q.current, q.size]); if (c !== 'scanRecordQuery/listPage') return { records: linhas.map((x) => ({ billCode: x.billNo, scanTime: quando, packageCode: x.belongNo, destsite: 'BHM' })).filter((x, i) => linhas[i].transferCode === q.shipmentNo) }; if (!(q.startDates <= quando && quando <= q.endDates)) return { total: 0, records: [] }; const l = q.transferCode && !ignora ? linhas.filter((x) => x.transferCode === q.transferCode) : linhas; return { total: l.length, records: (l.length > q.size ? linhas : l).slice(0, q.size) }; };   // sem o filtro, toda página esconde os mesmos 50
  const ler = async () => JSON.parse(zlib.gunzipSync((await criarBipes(() => '2026-01-10 12:00:00', Date.now, 1).ler(api, 'c', '2026-01-10 10:00:00')).gz)), a = await ler(); assert.equal(a.exato, true); assert.equal(a.total, 150); assert.equal(a.b.length, 150); assert.equal(new Set(a.b).size, 150);
  assert.deepEqual(pedidos.filter((x) => x[1]).map((x) => x[1]).sort(), ['V1', 'V2', 'V3']); assert.ok(pedidos.every((x) => x[0] === 'scanRecordQuery/listPage'), 'nem precisou da lista do veículo'); assert.ok(pedidos.length < 30, pedidos.length + ' consultas');
  ignora = true; const b = await ler(); assert.equal(new Set(b.b).size, 150, 'se o JMS deixar de aceitar o filtro, vale o caminho de antes'); assert.equal(b.exato, true);
});

test('segundo cheio de um veículo só: a linha que nem a lista dele traz aparece variando o tamanho da página', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), zlib = require('node:zlib'), quando = '2026-01-10 10:01:00', linhas = [...Array.from({ length: 129 }, (_, i) => ({ billNo: 'P' + i, scanDate: quando, scanEmp: 'x', transferCode: 'V1', belongNo: 'BR1' })), { billNo: 'BR1', scanDate: quando, scanEmp: 'x', transferCode: 'V1' }]; let mostraEm = 61, n = 0;
  const api = async (c, q) => { n++; if (c !== 'scanRecordQuery/listPage') return { records: linhas.slice(0, 129).map((x) => ({ billCode: x.billNo, scanTime: quando, packageCode: 'BR1', destsite: 'BHM' })) }; if (!(q.startDates <= quando && quando <= q.endDates)) return { total: 0, records: [] }; return { total: 130, records: q.size === mostraEm ? linhas.slice(-q.size) : linhas.slice(0, Math.min(q.size, 100)) }; };   // o código da saca só aparece num tamanho de página
  const ler = async () => JSON.parse(zlib.gunzipSync((await criarBipes(() => '2026-01-10 12:00:00', Date.now, 1).ler(api, 'c', '2026-01-10 10:00:00')).gz)), a = await ler(); assert.equal(a.exato, true); assert.equal(a.b.length, 130); assert.equal(new Set(a.b).size, 130, 'sem repetir nenhuma'); assert.ok(a.b.includes('BR1'));
  mostraEm = 0; n = 0; const b = await ler(); assert.equal(b.b.length, 129, 'a que o JMS nunca entrega não trava a leitura'); assert.ok(n < 260, n + ' consultas');
});

test('segundo cheio pelo servidor inteiro: a lista do veículo é pedida com os parâmetros certos e completa o bloco', async () => {
  const http = require('node:http'), quando = '2026-01-10 10:01:00', ids = Array.from({ length: 140 }, (_, i) => '777' + String(i).padStart(11, '0')), listas = [];
  const jms = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), json = (l, total) => res.end(JSON.stringify({ code: 1, data: { total, records: l } })); let c = ''; for await (const p of req) c += p; const q = c ? JSON.parse(c) : {};
    if (u.pathname.endsWith('/unloading/scan/page')) { listas.push(Object.fromEntries(u.searchParams)); const l = u.searchParams.get('shipmentNo') === 'DKGX1' ? ids.map((b) => ({ billCode: b, scanTime: quando, destsite: 'BHM-MG' })) : []; return json(l, l.length); }
    if (!u.pathname.endsWith('/listPage')) return json([], 0); if (!(q.startDates <= quando && quando <= q.endDates)) return json([], 0);
    const l = ids.map((_, i) => ids[i % 105]).map((b) => ({ billNo: b, scanDate: quando, scanEmp: 'x', transferCode: 'DKGX1', dispatchNetworkName: 'BHM-MG' })); json(l.slice((q.current - 1) * q.size, q.current * q.size), l.length);
  }); await new Promise((ok) => jms.listen(0, '127.0.0.1', ok));
  const s = criarServidor({ jms: 'http://127.0.0.1:' + jms.address().port }); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  try {
    const j = await (await fetch('http://127.0.0.1:' + s.address().port + '/api/bipes?tipo=d&de=2026-01-10 10:00:00', { headers: { authToken: TOKEN } })).json(); assert.equal(j.exato, true); assert.equal(new Set(j.b).size, 140);
    assert.deepEqual(listas, [{ current: '1', size: '60000', shipmentNo: 'DKGX1', scanNetworkCode: '53102' }]);
  } finally { for (const x of [jms, s]) { x.closeAllConnections(); x.close(); } }
});

test('piso agora: cada remessa parada é conferida no histórico; sai a que reapareceu em outra base, entram as antigas do backlog oficial, e nada muda numa segunda leitura', async () => {
  // o dia só fecha 1h04 depois das 22h (bipe atrasado do coletor): rodando nessa janela, o relógio do teste anda 90 min, porque aqui se cobra o dia fechado
  const passo = 120, hora = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format()), anda = hora === 22 || hora === 23 ? 90 * 60e3 : 0;
  await comRelogio(anda, () => comServidor(passo, async ({ api, banco }, j) => {
    const hoje = api.diaAtualOp(), ontem = api.somaDia(hoje, -1); banco.set('cfgJanela', { dia: ontem, sel: 'dia' });
    for (let i = 0; i < 60 && (await api.rodada()); i++);
    // por fora: as remessas inventadas têm horário conhecido (número x passo). Processada até 1 h depois da descarga, carregada 3 h depois, menos 1 em cada 10; 1 em cada 50 sai sem bipe 6 h depois
    const fuso = new Date().getTimezoneOffset() * 60e3, H = 3600e3, agora = Date.now(), ini3 = api.janelaDia(api.somaDia(hoje, -2))[0], piso = new Set(), foram = new Set(), semProc = new Set(), [a, b] = api.janelaDia(ontem); let rec = 0; const tur = { T1: 0, T2: 0, T3: 0 };
    for (let i = Math.floor((a - 864e5 * 4) / 1000 / passo); ; i++) {
      const t = i * passo * 1000 + fuso; if (t > agora) break; // T sem fuso, como no JMS
      if (t >= a && t < b) { rec++; tur[api.turno(t)]++; }
      const saca = i % 40 === 7, feita = [!saca && i % 10 < 8 && t, !saca && i % 3 !== 2 && t + H, i % 3 !== 1 && i % 30 === 2 && t + H].filter((p) => p && p <= agora), p = Math.max(0, ...feita), nome = '888' + String(i).padStart(11, '0'), carregou = i % 10 && t + 3 * H <= agora, saiu = i % 50 === 0 && t + 6 * H <= agora && agora - p > 12 * H;
      if (p >= ini3 && !carregou) (saiu ? foram : piso).add(nome); if (!p && t >= ini3 && !saca && !carregou) semProc.add(nome);
    }
    const { paradas } = require('./falso.js'), velhas = paradas(passo).filter((x) => Number(x.slice(3)) % 50), d = banco.get('dia:' + ontem), pa = banco.get('pisoAgora'); assert.equal(d.jms.erro, ''); assert.equal(d.jms.inexatos, 0); assert.equal(d.rec.semAnterior, false); assert.deepEqual([...pa.faltamDias], []); assert.equal(pa.conferidas, pa.total);
    assert.equal(d.rec.total, rec); assert.deepEqual({ ...d.rec.turnos }, tur); assert.ok(d.rec.conf.repetidas.T3 > 0, 'balança 1 h depois da descarga, já no outro dia');
    const linhas = [...banco].filter(([k]) => k.startsWith('pend:')).flatMap(([, l]) => l.b), fora = [...banco].filter(([k]) => k.startsWith('pend:')).flatMap(([, l]) => l.fora), tem = (s, l) => [...s].filter((x) => !l.has(x)), daqui = new Set(linhas.filter((x) => x[2] !== 'des').map((x) => x[0]));
    assert.equal(pa.antigas, velhas.length); assert.equal(velhas.length, 5); assert.ok(Math.abs(pa.total - pa.antigas - piso.size) <= 1, `piso agora ${pa.total}, por fora ${piso.size}`); assert.ok(piso.size > 50); assert.ok(tem(piso, daqui).length <= 1); assert.equal(tem(velhas, daqui).length, 0);
    assert.ok(foram.size > 5); assert.deepEqual(tem(foram, new Set(fora.map((x) => x[0]))), []); assert.equal(pa.semBipe, fora.length); assert.ok(fora.every((x) => x[2] === 'Coleta de chegadas' && x[1] > x[4])); assert.ok(Math.abs(pa.semProc - semProc.size) <= 1);
    const v = linhas.find((x) => x[0] === velhas[0]); assert.ok(v[6] && v[7].c[0] && v[7].f[0], 'a antiga traz chegada, processamento e último bipe do histórico'); assert.ok(linhas.some((x) => x[7].p && /expedida/.test(x[7].p[0])), 'o problema registrado aparece'); assert.ok(linhas.filter((x) => x[2] === 'saca').every((x) => /^BR9/.test(x[3]) && x[7].q));
    const n = j.pedidos.length; await api.rodada(); assert.equal(banco.get('dia:' + ontem).rec.total, d.rec.total); assert.ok(Math.abs(banco.get('pisoAgora').total - pa.total) <= 2); assert.ok(j.pedidos.slice(n).every((x) => !(x.corpo && x.corpo.bilNos && x.corpo.bilNos.length)), 'conferida há pouco não é perguntada de novo');
    { // dia fechado com bloco que veio incompleto: é lido de novo sozinho depois de meia hora
      const tot = d.rec.total, volta = (min) => { const x = banco.get('dia:' + ontem); x.jms.inexatos = 1; x.rec.total = tot - 2; x.at = Date.now() - min * 60e3; }, le = async () => { for (let v = 0; v < 5 && (await api.rodada()); v++); const x = banco.get('dia:' + ontem); return [x.completo, x.jms.inexatos, x.rec.total]; };
      volta(5); assert.deepEqual(await le(), [true, 1, tot - 2], 'antes de meia hora não insiste'); volta(31); assert.deepEqual(await le(), [true, 0, tot]);
    }
    const pede = async (ids, token = TOKEN) => (await fetch(j.srv + '/api/remessas', { method: 'POST', headers: { authToken: token, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })).status; assert.equal(await pede([velhas[0]]), 200); for (const x of [[], ["1' or 1=1"], Array(101).fill(velhas[0]), 'x']) assert.equal(await pede(x), 400); assert.equal(await pede([velhas[0]], ''), 401);
  }));
});

test('logo depois das 22h: o dia novo já desconta o que chegou na véspera, mesmo com ela ainda recebendo bipes atrasados', async () => {
  const hora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format().split(':').map(Number), anda = ((22 * 60 + 40 - hora[0] * 60 - hora[1] + 1440) % 1440) * 60e3;
  await comRelogio(anda, () => comServidor(20, async ({ api, banco }) => {
    const hoje = api.diaAtualOp(), ontem = api.somaDia(hoje, -1); banco.set('cfgJanela', { dia: hoje, sel: 'dia' }); assert.ok(Date.now() - api.janelaDia(hoje)[0] < 3600e3, 'o dia acabou de virar');
    let d, v; for (let i = 0; i < 40; i++) { await api.rodada(); d = banco.get('dia:' + hoje); v = banco.get('veio:' + ontem); if (d && !d.jms.faltam && !d.rec.semAnterior) break; }
    assert.equal(d.rec.semAnterior, false); assert.equal(v.completo, false, 'a véspera ainda não fechou'); assert.equal(v.lido, true);
    const eram = new Set(v.b.map((x) => x[0])), rep = Object.values(d.rec.conf.repetidas).reduce((a, b) => a + b, 0); assert.ok(eram.size > 1000); assert.ok(rep > 0, 'há remessa bipada de novo depois das 22h'); assert.ok(d.rec.total > 0);
    for (let i = 0; i < 40 && (await api.rodada()); i++); const p = banco.get('pisoAgora'); assert.deepEqual([...p.faltamDias], [], 'o resto da véspera é lido depois'); assert.equal(banco.get('dia:' + hoje).rec.semAnterior, false);
  }));
});

test('no Início o dia escolhido outra vez na Produtividade não passa na frente de hoje', async () => {
  await comServidor(120, async ({ api, banco }) => {
    const hoje = api.diaAtualOp(), velho = api.somaDia(hoje, -5); banco.set('cfgJanela', { dia: velho, sel: 't2' }); assert.deepEqual({ ...(await api.escolhido()) }, { dia: velho, turno: 'T2' }, 'na Produtividade vale a escolha');
    await api.pedidos.token({ valor: TOKEN, hoje: true }); assert.deepEqual({ ...(await api.escolhido()) }, { dia: hoje, turno: '' }); for (let i = 0; i < 60 && (await api.rodada()); i++);
    assert.equal(banco.has('dia:' + velho), false, 'o dia velho não é lido'); const d = banco.get('dia:' + hoje); assert.equal(d.jms.faltam, 0); assert.equal(d.rec.semAnterior, false); assert.deepEqual([...banco.get('pisoAgora').faltamDias], []); assert.deepEqual(banco.get('cfgJanela'), { dia: velho, sel: 't2' }, 'a escolha continua guardada');
    await api.pedidos.token({ valor: TOKEN }); assert.equal((await api.escolhido()).dia, velho);
  });
});

test('piso: ensacado é o que está num lote BR, o resto é solto, e as duas partes somam o piso', () => {
  const x = vm.createContext({}); vm.runInContext(fs.readFileSync(path.join(PUB, PASTA, 'calculo.js'), 'utf8') + ';globalThis.api = { somarPiso, somaDia };', x); const { somarPiso } = x.api, t = Date.now(), n = (b, tipo, saca, dest) => [b, t, tipo, saca, t, dest, t, {}], dia = new Date(t - 108e5).toISOString().slice(0, 10);
  const r = JSON.parse(JSON.stringify(somarPiso({ [dia]: { b: [n('1', 'saca', 'BR00000000001', 'A'), n('2', 'saca', 'BR00000000001', 'B'), n('3', 'saca', 'BR00000000002', 'A'), n('4', 'dws', '', 'A'), n('5', 'rej', '', 'C'), n('6', 'sor', '', 'B'), n('7', 'des', '', 'A')], fora: [] } }, [dia], dia, [])));
  assert.deepEqual([r.total, r.porTipo.saca, r.sacas, r.porBaseE, r.porBase], [6, 3, 2, { A: 2, B: 1 }, { A: 3, B: 2, C: 1 }]); assert.deepEqual(r.lotes, [['A', 'B'], ['A']], 'saca com duas bases aparece nas duas, mas é uma só no total'); assert.equal(r.porTipo.dws + r.porTipo.rej + r.porTipo.sor, r.total - r.porTipo.saca);
});

test('bipes: o servidor deixa lido o dia operacional inteiro, em pedaços, e depois só pergunta o que ainda pode mudar', async () => {
  const { criarBipes } = require('../servidor/bipes.js'); let agora = Date.parse('2026-01-10T01:30:00Z'), n = 0; const texto = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' '), dias = new Set();
  const B = criarBipes(() => texto(agora), () => agora, 1), api = async (_, c) => { n++; dias.add(c.startDates.slice(0, 13)); return { total: 0, records: [] }; };
  assert.equal(await B.manter(api), false, '21 blocos de 3 tipos não cabem numa volta'); assert.equal(await B.manter(api), false); assert.equal(await B.manter(api), true); assert.equal(n, 63); assert.deepEqual([...dias].sort(), ['2026-01-09 22', '2026-01-09 23', '2026-01-10 00', '2026-01-10 01']);
  n = 0; assert.equal(await B.manter(api), true); assert.equal(n, 0, 'acabou de ler'); agora += 30e3; await B.manter(api); assert.equal(n, 3, 'só o bloco que começou, de cada tipo: os outros são conferidos pela soma, em agora()');
  agora = Date.parse('2026-01-10T22:00:00Z'); dias.clear(); await B.manter(api); assert.equal(dias.size, 0, 'o dia novo começa às 22h');
});

test('bipes: o dia ao vivo passa na frente dos dias anteriores e dos históricos na fila do JMS', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), agora = Date.parse('2026-01-10T01:05:00Z'), texto = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' '), B = criarBipes(() => texto(agora), () => agora, 1), ordem = [], fatias = [], presos = [], respira = () => new Promise((ok) => setImmediate(ok));
  const api = (_, c) => { fatias.push(c.startDates); ordem.push(c.bilNos.length ? 'histórico' : c.startDates < '2026-01-09 22' ? 'antigo' : 'vivo'); return new Promise((ok) => presos.push(() => ok({ total: 0, records: [] }))); };
  const hist = B.fichas(api, async () => Array.from({ length: 240 }, (_, i) => [String(888000000000 + i), ''])); await respira(); assert.equal(ordem.length, 12, 'os lugares cheios, 36 esperando'); const velhos = B.anteriores(api), viva = B.ler(api, 'd', '2026-01-10 01:00:00'); await respira(); assert.equal(ordem.length, 12);
  presos.shift()(); await respira(); assert.equal(ordem[12], 'vivo', 'o último a pedir é o primeiro a entrar'); while (presos.length) { presos.shift()(); await respira(); } await Promise.all([hist, velhos, viva]); assert.deepEqual(['histórico', 'antigo', 'vivo'].map((x) => ordem.filter((y) => y === x).length), [48, 24, 1]);
  ordem.length = fatias.length = 0; const procura = B.chegou(api, 'MG CGE', Array.from({ length: 720 }, (_, i) => [String(888000000000 + i), '2026-01-09 10:00:00']), true); await respira(); const cheia = ordem.length; assert.ok(cheia >= 3 && cheia < 30, 'a procura não ocupa tudo'); const outra = B.ler(api, 'c', '2026-01-10 01:00:00'); await respira();
  presos.shift()(); await respira(); assert.equal(ordem[cheia], 'vivo', 'o bloco de agora não espera a procura do servidor acabar'); for (let i = 0; i < 400 && presos.length; i++) { while (presos.length) presos.shift()(); await respira(); } await Promise.all([procura, outra]);
  const C = criarBipes(() => texto(agora), () => agora, 1); ordem.length = fatias.length = 0; const h = C.fichas(api, async () => Array.from({ length: 60 }, (_, i) => [String(888000000000 + i), ''])); await respira(); const relidas = ['23:00', '23:10'].map((x) => C.ler(api, 'd', '2026-01-09 ' + x + ':00')), ja = C.ler(api, 'c', '2026-01-10 01:00:00'); await respira(); assert.equal(ordem.length, 12); while (presos.length) { presos.shift()(); await respira(); } await Promise.all([h, ...relidas, ja]);
  assert.deepEqual(fatias.slice(12).map((x) => x.slice(11, 16)), ['01:00', '23:00', '23:10'], 'o que enche agora passa na frente das releituras pedidas antes');
});

test('bipes: quando alguém abre uma página, a leitura de trás para por 10 s, a do dia ao vivo segue, e ela nunca fica mais de metade do tempo parada', async () => {
  const { criarBipes } = require('../servidor/bipes.js'); let agora = Date.parse('2026-01-10T01:05:00Z'); const texto = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' '), B = criarBipes(() => texto(agora), () => agora, 1), ordem = [], espera = (ms) => new Promise((ok) => setTimeout(ok, ms)), api = async (_, c) => { ordem.push(c.bilNos.length ? 'histórico' : 'vivo'); return { total: 0, records: [] }; }, quem = (n) => async () => Array.from({ length: 5 }, (_, i) => [String(888000000000 + n * 10 + i), '']);
  B.darPassagem(); let acabou = false; const h = B.fichas(api, quem(0)).then(() => { acabou = true; }); await B.ler(api, 'd', '2026-01-10 01:00:00'); await espera(600); assert.deepEqual([ordem, acabou], [['vivo'], false]);
  agora += 9e3; B.darPassagem(); await espera(550); assert.equal(acabou, false); agora += 1e3; await h; assert.deepEqual(ordem, ['vivo', 'histórico'], 'volta sozinha');
  agora += 21 * 60e3; const n = ordem.length; B.darPassagem(); agora += 10e3; B.darPassagem(); await B.fichas(api, quem(1)); assert.equal(ordem.length, n + 1, 'gente abrindo sem parar: metade do tempo é da leitura'); assert.deepEqual(B.ritmo().slice(2, 4), [0, 0]);
});

test('bipes em lote: o bloco que acabou há mais de 3 min sai da memória, o que ainda enche é perguntado', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), abre = require('node:zlib').gunzipSync; let agora = Date.parse('2026-01-10T10:14:00Z'); const texto = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' '), B = criarBipes(() => texto(agora), () => agora, 1), api = async () => ({ total: 0, records: [] });
  const a = '2026-01-10 10:00:00', b = '2026-01-10 10:10:00', lote = () => JSON.parse(abre(B.lote([['d', a, -1], ['d', b, -1]])).toString()).map((x) => !!x);
  await B.ler(api, 'd', a); await B.ler(api, 'd', b); assert.deepEqual(lote(), [true, true]); agora += 60e3; assert.deepEqual(lote(), [true, false], 'o de agora pode ter mudado'); agora += 700e3; assert.deepEqual(lote(), [false, false], 'há mais de 10 min sem conferir: não serve');
  agora = Date.parse('2026-01-10T10:21:00Z'); const C = criarBipes(() => texto(agora), () => agora, 1); await C.ler(api, 'd', b); agora += 60e3; assert.equal(JSON.parse(abre(C.lote([['d', b, -1]])).toString())[0], null, 'lido 1 min depois de acabar: ainda podia chegar bipe');
});

test('bipes: os dois dias anteriores ficam prontos para o piso, e o que fechou não é perguntado de novo', async () => {
  const { criarBipes } = require('../servidor/bipes.js'); let agora = Date.parse('2026-01-10T12:00:00Z'), n = 0; const texto = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' '), dias = new Set();
  const B = criarBipes(() => texto(agora), () => agora, 1), api = async (_, c) => { n++; dias.add(c.startDates); return { total: 0, records: [] }; };
  let voltas = 1; while (!(await B.anteriores(api))) voltas++; assert.equal(n, 864 + 6, '2 dias, 144 blocos, 3 tipos, e a soma de cada dia'); assert.equal(voltas, 36, 'aos poucos, para as TVs passarem no meio');
  const l = [...dias].sort(); assert.deepEqual([l[0], l[l.length - 1]], ['2026-01-07 22:00:00', '2026-01-09 21:50:00'], 'o dia de agora é do manter');
  n = 0; agora += 3600e3; assert.equal(await B.anteriores(api), true); assert.equal(n, 6, 'os 864 blocos conferidos em 6 perguntas'); assert.equal(await B.anteriores(api), true); assert.equal(n, 6, 'acabou de conferir'); await B.ler(api, 'd', '2026-01-08 10:00:00'); assert.equal(n, 6, 'quem abre recebe da memória');
  agora = Date.parse('2026-01-10T22:20:00Z'); dias.clear(); while (!(await B.anteriores(api))); assert.deepEqual([...dias].filter((x) => x < '2026-01-09 22'), ['2026-01-08 22:00:00'], 'virou o dia: do anterior, só a soma'); assert.equal(dias.size, 145);
  n = 0; agora += 601e3; while (!(await B.anteriores(api))); assert.equal(n, 3, 'de 10 em 10 minutos, a soma de ontem'); agora += 1201e3; while (!(await B.anteriores(api))); assert.equal(n, 9, 'de meia em meia hora, também a de anteontem');
});

test('bipes: a remessa sem descarga na viagem é procurada primeiro nos bipes que o servidor já leu; só a que não está neles vai ao JMS', async () => {
  const { criarBipes } = require('../servidor/bipes.js'), { criarChegou } = require('../servidor/chegou.js'), texto = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' '); let agora = Date.parse('2026-01-10T12:00:00Z'), desmente = false; const rem = (i) => '88800000' + (1000 + i), pedidos = [];
  const tudo = Array.from({ length: 40 }, (_, i) => ({ billNo: rem(i), scanDate: '2026-01-10 09:05:0' + (i % 10), scanType: 'Digitalização de carregamento', inputDept: 'MG CGE', tipo: '装车扫描' })), fora = [{ billNo: rem(90), scanDate: '2026-01-10 10:00:00', scanType: 'Digitalização de descarga', inputDept: 'SP X', tipo: '卸车扫描' }];
  const api = async (_, d) => { if (d.bilNos.length) { pedidos.push([d.scanType, d.bilNos.length]); const l = [...(desmente ? [] : tudo), ...fora].filter((x) => d.bilNos.includes(x.billNo) && (!d.scanType || d.scanType === x.tipo)); return { total: l.length, records: d.size === 1 ? l.slice(0, 1) : l }; } const l = tudo.filter((x) => x.tipo === d.scanType && x.scanDate >= d.startDates && x.scanDate <= d.endDates); return { total: l.length, records: l }; };
  const B = criarBipes(() => texto(agora), () => agora, 1), lista = [...Array.from({ length: 40 }, (_, i) => [rem(i), '2026-01-09 20:00:00']), [rem(90), '2026-01-09 20:00:00'], [rem(91), '2026-01-09 20:00:00'], [rem(3) + '1', '2026-01-09 20:00:00']];
  const sem = await B.chegou(api, 'MG CGE', lista.slice(0, 40)); assert.ok(pedidos.length > 0, 'sem os blocos na memória, pergunta tudo'); assert.equal(Object.values(sem).filter((x) => x[0] === 'c').length, 40);
  while (!(await B.manter(api))); while (!(await B.anteriores(api))); pedidos.length = 0; const C = criarBipes(() => texto(agora), () => agora, 1); C.entrar(JSON.parse(JSON.stringify([...B.sair()].reduce((o, x) => ({ blocos: [...o.blocos, ...(x.blocos || [])] }), { blocos: [] })), (k, v) => (v && v.type === 'Buffer' ? Buffer.from(v.data) : v)));
  const r = await C.chegou(api, 'MG CGE', lista); assert.deepEqual(pedidos, [['', 3]], 'só as três que não estão nos bipes daqui, no histórico inteiro'); assert.deepEqual(r[rem(12)], ['c', '2026-01-10 09:05:02']); assert.deepEqual([r[rem(90)][0], r[rem(90)][2], r[rem(91)][0]], ['o', 'SP X', '']);
  pedidos.length = 0; await C.chegou(api, 'MG CGE', [[rem(5), '2026-01-09 20:00:00'], [rem(92), '2026-01-09 20:00:00'], [rem(93), '2026-01-09 20:00:00']], false, true); assert.deepEqual(pedidos.map((x) => x[0]), ['装车扫描', '卸车扫描', ''], 'veículo de outro dia: as perguntas baratas vêm antes do histórico inteiro');
  pedidos.length = 0; const longe = await C.chegou(api, 'SP Y', lista.slice(0, 30)); assert.ok(pedidos.some((x) => x[0]), 'na descida em outra base, os bipes daqui não respondem'); assert.equal(longe[rem(1)][0], 'o');
  agora += 3600e3; pedidos.length = 0; await C.chegou(api, 'MG CGE', [[rem(95), '2026-01-09 20:00:00']]); assert.ok(pedidos.length > 1, 'falta bloco: volta a perguntar tudo'); assert.equal(typeof criarChegou, 'function');
});

test('bipes: o dia todo conferido por uma soma só: parado, uma pergunta por tipo; entrando bipe, lê o que é novo, e fica igual a uma leitura do zero', { timeout: 60e3 }, async () => {
  const { criarBipes, TIPOS } = require('../servidor/bipes.js'), texto = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' '), INI = Date.parse('2026-01-09T22:00:00Z'), abre = (g) => JSON.parse(require('node:zlib').gunzipSync(g.gz)); let agora = INI, acaso = 11, n = 0; const sorte = () => (acaso = (acaso * 48271) % 2147483647) / 2147483647;
  const linhas = [], poe = (tipo, s, atraso) => linhas.push({ tipo: TIPOS[tipo], em: INI + (s + atraso) * 1000, billNo: '888000' + (100000 + linhas.length), scanDate: texto(INI + s * 1000), dispatchNetworkName: sorte() < 0.002 ? '' : 'BHM-MG', transferCode: 'V' + (linhas.length % 3), scanEmp: 'x', difficultType: 'x' });
  for (let s = 0; s < 3 * 3600; s++) for (const [tipo, q] of [['d', s > 3600 && s < 7200 ? 2 : 0.05], ['c', s > 5400 ? 1.5 : 0], ['e', 0.2], ['p', 0.02]]) for (let k = sorte() < q % 1 ? Math.ceil(q) : Math.floor(q); k > 0; k--) poe(tipo, s, sorte() < 0.985 ? sorte() * 30 : 60 + sorte() * 90); for (let i = 0; i < 9; i++) poe('d', 300 + i, 6000);   // um coletor sem rede, 1h35 depois
  const api = async (_, d) => { n++; const l = linhas.filter((x) => x.tipo === d.scanType && x.em <= agora && x.scanDate >= d.startDates && x.scanDate <= d.endDates && x.scanDate <= texto(agora)); return { total: l.length, records: l.slice((d.current - 1) * d.size, d.current * d.size) }; };
  const novo = () => criarBipes(() => texto(agora), () => agora, 1), B = novo(), ler = async (b, tipo, t) => abre(await b.ler(api, tipo, texto(t))), chaves = (j) => j.b.map((b, i) => b + ' ' + j.s[i]).sort(), voltas = []; let folgado = 0;
  for (let s = 30; s < 3 * 3600; s += 30) {
    agora = INI + s * 1000; n = 0; await B.agora(api); voltas.push(n); while (!(await B.manter(api))); if (s === 3000) folgado = n;
    if (s % 1800 === 0 || s === 6420) { for (const tipo of 'dcep') for (let t = INI; t < agora; t += 600e3) { const g = B.guardado(tipo, texto(t)); if (!g) { assert.equal(tipo, 'p'); continue; } const faltam = linhas.filter((x) => x.tipo === TIPOS[tipo] && x.scanDate >= texto(t) && x.scanDate < texto(t + 600e3) && x.em <= agora).length - g.total; assert.ok(faltam >= 0 && faltam <= 4, `${tipo} ${texto(t)} aos ${s} s: faltam ${faltam}`); } }
  }
  agora += 5 * 60e3; const fim = agora; await B.agora(api); agora += 30e3; await B.agora(api); const Z = novo(); for (const tipo of 'dce') for (let t = INI; t < fim; t += 600e3) { const a = abre(B.guardado(tipo, texto(t))), z = await ler(Z, tipo, t); assert.deepEqual(chaves(a), chaves(z), tipo + ' ' + texto(t)); assert.equal(a.total, z.total); assert.equal(a.exato, true); }
  const media = voltas.reduce((a, b) => a + b, 0) / voltas.length; if (process.env.VER) console.log('media', media, Math.max(...voltas)); assert.ok(media < 16, 'pedidos por volta de 30 s: ' + media.toFixed(1)); agora += 30e3; n = 0; await B.agora(api); assert.equal(n, 4, 'parado: uma soma por tipo'); await ler(B, 'd', INI + 3600e3); assert.equal(n, 4, 'quem abre recebe da memória'); assert.ok(folgado >= 0);
});

test('blocos em lote: o segundo aparelho recebe do servidor, em poucos pedidos, exatamente o que leria um a um', { timeout: 60e3 }, async () => {
  const hora = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }).format()), anda = hora === 22 || hora === 23 ? 90 * 60e3 : 0;   // o dia de ontem só fecha 1h04 depois das 22h: rodando nessa janela, o relógio anda
  await comRelogio(anda, () => comServidor(60, async ({ api, banco }, j) => {
    const hoje = api.diaAtualOp(), ontem = api.somaDia(hoje, -1), ini = api.janelaDia(ontem)[0], txt = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 19).replace('T', ' ');
    const lote = async (l, token = TOKEN) => { const r = await fetch(j.srv + '/api/bipes-lote', { method: 'POST', headers: { authToken: token, 'Content-Type': 'application/json' }, body: JSON.stringify({ l }) }); return { status: r.status, j: await r.json() }; };
    const a = ['d', txt(ini + 3600e3), -1], b = ['c', txt(ini + 7200e3), -1]; assert.deepEqual((await lote([a, b])).j, [null, null], 'o que o servidor não tem fica para ser pedido sozinho'); const n = j.pedidos.length; await lote([a, b]); assert.equal(j.pedidos.length, n, 'o lote nunca pergunta ao JMS');
    const um = async ([tipo, de]) => (await fetch(j.srv + '/api/bipes?' + new URLSearchParams({ tipo, de }), { headers: { authToken: TOKEN } })).json(), ua = await um(a), ub = await um(b); assert.ok(ua.total > 0); assert.deepEqual((await lote([a, ['e', b[1], -1], b])).j, [ua, null, ub]);
    assert.deepEqual((await lote([[a[0], a[1], ua.total], b])).j, [{ igual: true, total: ua.total }, ub]); assert.equal((await lote([a], '')).status, 401);
    for (const l of [[], [['x', a[1], -1]], [['d', '2026-01-10 10:05:00', -1]], [['d', '2090-01-10 10:00:00', -1]], [['d', a[1], -2]], [['d', a[1]]], Array(121).fill(a), 'd']) assert.equal((await lote(l)).status, 400, JSON.stringify(l).slice(0, 60));
    // dois aparelhos: o primeiro lê tudo do JMS; o segundo, do servidor
    for (let i = 0; i < 60 && (await api.rodada()); i++); const outro = motor(60, j.srv), antes = j.pedidos.length; let um1 = 0, juntos = 0, total = 0; const certo = globalThis.fetch;
    globalThis.fetch = (u, o) => { if (String(u).startsWith(j.srv)) { if (/bipes-lote/.test(u)) { juntos++; total += JSON.parse(o.body).l.length; } else if (/api\/bipes\?/.test(u)) um1++; } return certo(u, o); };
    try { for (let i = 0; i < 60 && (await outro.api.rodada()); i++); } finally { globalThis.fetch = certo; }
    const sem = (d) => { const { at, falta, ...x } = structuredClone(d); return JSON.stringify(x); }; assert.equal(sem(outro.banco.get('dia:' + ontem)), sem(banco.get('dia:' + ontem)), 'o dia fechado sai igual nos dois'); assert.equal(outro.banco.get('pisoAgora').total, banco.get('pisoAgora').total);
    assert.ok(total > 300, total + ' blocos'); assert.ok(juntos >= 3 && juntos < 30, juntos + ' lotes'); assert.ok(um1 < total / 4, um1 + ' pedidos sozinhos para ' + total + ' blocos');
    // dia fechado lido antes da regra 2 (faltavam as linhas escondidas): é lido de novo sozinho, uma vez, e fica igual
    const certo2 = sem(banco.get('dia:' + ontem)), x = banco.get('dia:' + ontem); assert.equal(x.completo, true); assert.equal(x.jms.regra, 2); delete x.jms.regra; x.car.total -= 2; for (let i = 0; i < 20 && (await api.rodada()); i++); assert.equal(sem(banco.get('dia:' + ontem)), certo2); const quando = banco.get('dia:' + ontem).at; for (let i = 0; i < 5; i++) await api.rodada(); assert.equal(banco.get('dia:' + ontem).at, quando, 'e só uma vez');
  }));
});

test('Produtividade e piso prontos no servidor: a mesma conta do aparelho, número por número, e a página recebe só o resultado', { timeout: 60e3 }, async () => {
  const { criarBipes } = require('../servidor/bipes.js'), { criarProducao } = require('../servidor/producao.js'), { agoraBR } = require('../public/analiserecebcore.js'), { paradas } = require('./falso.js'), j = await subir(1, 60, true), relogio = Date.now;
  try {
    const perguntadas = new Set(), api = async (c, corpo) => { for (const b of corpo.bilNos || []) perguntadas.add(b); const r = await fetch(j.url + '/operatingplatform/' + c, { method: 'POST', headers: { authToken: TOKEN, origin: 'https://jmsbr.jtjms-br.com', routeName: 'scanQueryConstantlyNew', lang: 'PT', 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }); return (await r.json()).data; };
    const b = criarBipes(() => agoraBR(relogio()), relogio, 1), ate = async (f) => { for (let i = 0; i < 400; i++) if (await f()) return; assert.fail('não terminou'); }, velhas = paradas(60).map((x) => [x, 5]), P = criarProducao({ pode: () => true, bipes: b, recebidos: () => null, nomes: (d) => ({ X: [d] }), sorter: async () => ({}), relogio });
    const ver = (o) => JSON.parse(P.ver(o)); assert.equal(ver().pronta, false); await ate(() => b.manter(api)); assert.deepEqual(b.andamento()[0], b.andamento()[1]); await P.volta(); let v = ver(); assert.equal(v.pronta, true, 'hoje abre sem esperar os dias anteriores'); assert.equal(v.m.piso.faltamDias.length, 2);
    await ate(() => b.anteriores(api)); await P.volta(); assert.equal(perguntadas.size, 0); v = ver(); assert.deepEqual(v.m.piso.faltamDias, []); assert.ok(v.m.piso.conferidas < v.m.piso.total, 'as paradas há mais de 12 h ainda não foram conferidas');
    const l = await P.paraConferir(async () => velhas); assert.ok(l.length > 20, l.length + ' paradas'); assert.equal(new Set(l.map((x) => x[0])).size, l.length); assert.ok(velhas.every(([x]) => l.some((y) => y[0] === x)), 'as do backlog oficial entram');
    await ate(() => b.fichas(api, () => P.paraConferir(async () => velhas))); for (const [x] of l) assert.ok(perguntadas.has(x)); perguntadas.clear(); await ate(() => b.fichas(api, async () => [])); await b.remessas(api, l.slice(0, 100).map((x) => x[0])); assert.equal(perguntadas.size, 0, 'já estavam prontas'); await P.volta(); v = ver();
    // o aparelho fazendo a conta sozinho, com os mesmos bipes e os mesmos históricos
    const { api: m, banco } = motor(60, 'http://127.0.0.1:1'); m.fonte(async (tipo, de) => { const g = await b.ler(api, tipo, de); return JSON.parse(require('node:zlib').gunzipSync(g.gz).toString()); }); m.olha(null, (ids) => b.remessas(api, ids), velhas);
    for (let i = 0; i < 60 && (await m.rodada()); i++); const pa = banco.get('pisoAgora'), pv = v.m.piso, igual = (x, y, n) => assert.deepEqual(JSON.parse(JSON.stringify(x)), JSON.parse(JSON.stringify(y)), n); assert.ok(pa.total > 50); assert.ok(pa.antigas > 0); assert.ok(pa.semBipe > 0);
    for (const k of ['total', 'conferidas', 'porTipo', 'porTurno', 'porDia', 'antigas', 'porBase', 'porBaseE', 'sacas', 'faltamDias', 'semProc', 'problema']) igual(pv[k], pa[k], 'piso: ' + k); const saiu = new Set([...banco].filter(([k]) => k.startsWith('pend:')).flatMap(([, x]) => x.fora).map((x) => x[0])); assert.ok(saiu.size > 20); assert.equal(pv.semBipe, saiu.size, 'cada pacote uma vez: o aparelho contava duas vezes o que estava na lista de dois dias'); assert.equal(pv.lotes.length, pa.sacas); assert.equal(Object.values(pv.bases).reduce((n, x) => n + x[0] + x[1] + x[2] + x[3] + x[4], 0), pa.total); assert.equal(pv.faixas.reduce((x, y) => x + y, 0), pa.total); assert.equal(pv.faixasE.reduce((x, y) => x + y, 0), pa.porTipo.saca); assert.equal(P.expedicao(), null, 'sem as regras de saída não há conta de prazo');
    const hoje = m.diaAtualOp(), ord = (o) => JSON.parse(JSON.stringify(o, (k, x) => (k === 'contas' || k === 'viagens' ? x.slice().sort() : k === 'contasT' ? Object.fromEntries(Object.entries(x).map(([t, y]) => [t, y.slice().sort()])) : x))); for (const d of [hoje, m.somaDia(hoje, -1)]) for (const k of ['rec', 'car', 'piso', 'prod', 'manualDet', 'horas']) { const x = ord(v.m['dia:' + d][k]), y = ord(banco.get('dia:' + d)[k]); if (k === 'prod') for (const o of [x, y]) delete o.sorterFontes; igual(x, y, d + ' ' + k); }
    // só o que mudou desde a última vez; outra série = tudo de novo
    const s2 = ver({ ate: v.ate, serie: v.serie }); assert.deepEqual(Object.keys(s2.m), []); assert.equal(s2.cheio, false); assert.equal(ver({ ate: v.ate, serie: 'outra' }).cheio, true); assert.ok(P.ver().length < 200e3);
    // o piso remessa por remessa é o mesmo do aparelho
    const gz = await P.lista(), o = JSON.parse(require('node:zlib').gunzipSync(gz).toString()), nomes = o.b.b.filter((_, i) => o.t[o.b.k[i]] !== 'des').sort(), dele = new Set([...banco].filter(([k]) => k.startsWith('pend:')).flatMap(([, x]) => x.b).filter((x) => x[2] !== 'des' && x[6]).map((x) => x[0])); assert.equal(nomes.length, pa.total); assert.deepEqual(nomes.filter((x) => !dele.has(x)), []); assert.deepEqual(o.fora.b.slice().sort(), [...saiu].sort()); assert.equal(await P.lista(), gz, 'uma montagem serve a todos');
    assert.ok(o.b.i.some((x) => x === 3), 'as antigas vêm marcadas'); const c = o.b.c.findIndex((x) => x > 0); assert.ok(o.b.fm[c] > 0 && o.b.cm[c] > 0, 'conferida traz o último bipe e a chegada');
  } finally { j.fechar(); }
});

test('veículos recebidos: o nome da viagem vai para a tela e para o Excel, sem mudar as somas', async () => {
  const x = vm.createContext({ ExcelJS }); vm.runInContext(fs.readFileSync(path.join(PUB, PASTA, 'excel-dia.js'), 'utf8'), x); const z = { rem: 0, n: 0 }, h = ini, d = { horas: [h], rec: { horas: { [h]: z }, contas: [], viagens: [['V1', 60, 2, h, h, ''], ['V2', 40, 0, h, h, 'SP GRU'], ['', 5, 0, h, h, '']] }, car: { horas: { [h]: z }, contas: [], viagens: [['V3', 10, 1, h, h, 'MG CHV']] }, piso: { horas: { [h]: z }, porBase: {} }, manualDet: { dws: { contas: [] }, rej: { contas: [] } }, prod: { horas: { [h]: { sorter: 0, rejSorter: 0, blk: 0, manual: 0, rejManual: 0, total: 0 } } } };
  const wb = x.ExcelDia({ d, piso: null, nomes: { V1: ['GRU-CGE', 'SP GRU', 'MG CGE'] }, nome: 'teste', grupo: () => ['', '', ''], hora: () => '', turnoDe: () => 'T1', faixa: () => '' }), rec = wb.getWorksheet('Veículos recebidos'), car = wb.getWorksheet('Veículos carregados'), l = (w, n) => w.getRow(n).values.slice(1, 6);
  assert.deepEqual(l(rec, 2), ['ID do veículo', 'Viagem', 'Parada anterior', 'Remessas', 'Sacas']); assert.deepEqual(l(rec, 3), ['V1', 'GRU-CGE', 'SP GRU', 60, 2]); assert.deepEqual([rec.getCell('A4').value, rec.getCell('B4').value, rec.getCell('C4').value], ['V2', null, 'SP GRU']); assert.equal(rec.getCell('D6').value.result, 105);
  assert.deepEqual(l(car, 2).slice(0, 3), ['ID do veículo', 'Próxima parada', 'Remessas']); assert.deepEqual(l(car, 3).slice(0, 3), ['V3', 'MG CHV', 10]);
});
