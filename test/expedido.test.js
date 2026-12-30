'use strict';
/* Página Expedido e Não Chegou: consultas de carga e descarga pelo servidor, regra de cada viagem e endereço fora das outras páginas. */
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { criarServidor } = require('../servidor/app.js'), { subir, expedicao, TOKEN } = require('./falso.js');
const PUB = path.join(__dirname, '..', 'public'), PASTA = fs.readdirSync(PUB).find((n) => n.startsWith('expedido-')), E = require(path.join(PUB, PASTA, 'core.js'));

let falso, srv, base;
before(async () => { falso = await subir(0, 5, true); srv = criarServidor({ jms: falso.url }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); base = 'http://127.0.0.1:' + srv.address().port; });
after(() => { falso.fechar(); srv.closeAllConnections(); srv.close(); });
const pede = async (caminho, { q, corpo } = {}, token = TOKEN) => (await fetch(base + '/api/jms/' + caminho + (q ? '?' + new URLSearchParams(q) : ''), { method: corpo ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token && { authToken: token }) }, body: corpo && JSON.stringify(corpo) })).json();
const api = async (caminho, rota, op) => { const j = await pede(caminho, op); assert.equal(j.code, 1, caminho + ': ' + (j.erro || j.msg)); assert.equal(falso.pedidos.at(-1).cab.routename, rota, 'a rota que a extensão mandava'); return j.data; };

test('desconsiderados: a viagem some, e a remessa ou a saca da lista sai da falta e do planejado', () => {
  const t = { id: 'V1', pernas: [{ dir: 'chega', carregado: 10, grupos: [{ destino: 'MG CGE', deslacre: '2026-12-23 08:00:00', fim: '', itens: [['a', ''], ['b', 'BR1'], ['c', 'BR1'], ['d', 'BR2']] }] }] }, sem = (...l) => E.semExpurgo(t, (x) => l.includes(x));
  assert.equal(sem('V1'), null); assert.equal(sem('z'), t); const r = sem('a', 'BR1').pernas[0]; assert.deepEqual([r.carregado, r.expurgadas, r.grupos[0].itens], [7, 3, [['d', 'BR2']]]); assert.equal(t.pernas[0].grupos[0].itens.length, 4, 'o que foi lido não muda');
});

test('lê principais e secundárias e fecha a conta de cada veículo: planejado = recebido + em descarga + não chegou', async () => {
  const hoje = E.agoraBR().slice(0, 10), l = await E.listar(api, E.somaDia(hoje, -3), hoje), casos = expedicao(); assert.deepEqual(l.map((v) => v.id).sort(), casos.map((c) => c.id).sort());
  const t = {}; for (const v of l) t[v.id] = await E.ler(api, v);
  const conta = (id) => { const p = t[id].pernas; return p.map((x) => { const c = E.conta(t[id], x); assert.equal(c.carregado, c.recebido + c.aberto + c.falta); return [x.dir, c.carregado, c.aberto, c.falta, E.linhas([{ ...t[id], pernas: [x] }])[0].sit.chave]; }); };
  assert.deepEqual(conta('DKGXTESTE1'), [['chega', 300, 40, 0, 'prazo']]); assert.deepEqual(conta('DKGXTESTE2'), [['chega', 200, 25, 0, 'alerta']]); assert.deepEqual(conta('DKGXTESTE3'), [['chega', 500, 0, 80, 'vencido']]); assert.deepEqual(conta('SRTRTESTE4'), [['chega', 150, 0, 0, 'ok']]);
  assert.deepEqual(conta('DKGXTESTE5'), [['chega', 0, 0, 0, 'transito']], 'sem deslacre fica fora da conta'); assert.deepEqual(conta('SRTRTESTE6'), [['sai', 250, 30, 0, 'prazo']]); assert.deepEqual(conta('SRTRTESTE7'), [['sai', 120, 0, 0, 'ok']]);
  assert.deepEqual(conta('DKGXTESTE9'), [['chega', 90, 30, 0, 'prazo']], 'na que passa pelo CGE, só conta o que tem o CGE como próxima parada');
  assert.deepEqual(conta('DKGXTESTE10'), [['chega', 220, 0, 12, 'concluido']], 'descarga concluída no JMS: o que falta já não chegou');
  assert.deepEqual(conta('SRTRTESTE11'), [['chega', 160, 9, 0, 'prazo']], 'secundária não traz o término no JMS'); t.SRTRTESTE11.fimPlan = casos.find((c) => c.id === 'SRTRTESTE11').fimPlanilha; assert.deepEqual(conta('SRTRTESTE11'), [['chega', 160, 0, 9, 'concluido']], 'com o término da planilha, fecha');
  assert.ok(Object.values(t).every((x) => x.completa));
  // deslacre só na planilha: fora da conta sem ela; com ela, entra e fecha com o término da planilha
  assert.deepEqual(conta('DKGXTESTE16'), [['chega', 0, 0, 0, 'transito']]); const so = casos.find((c) => c.id === 'DKGXTESTE16'); t.DKGXTESTE16 = E.comPlanilha({ ...t.DKGXTESTE16, deslPlan: so.deslPlanilha, fimPlan: so.fimPlanilha }); assert.deepEqual(conta('DKGXTESTE16'), [['chega', 130, 0, 10, 'concluido']]);
  assert.deepEqual(conta('DKGXTESTE12'), [['chega', 260, 0, 15, 'concluido']], 'concluída continua concluída depois das 5 h'); assert.deepEqual(conta('DKGXTESTE13'), [['chega', 100, 0, 20, 'concluido']], 'término antes do deslacre registrado: já terminou');
  assert.deepEqual(conta('DKGXTESTE14'), [['sai', 140, 0, 11, 'concluido']], 'saída principal: término na parada do destino'); assert.deepEqual(conta('SRTRTESTE15'), [['sai', 170, 0, 14, 'vencido']], 'saída secundária: 5 h do deslacre no destino');
  // o término é procurado até aparecer, mesmo depois das 5 h; achado, é conferido por um dia, porque a operação finaliza de novo quando finalizou cedo; depois disso, não
  const paradas = async (id, antiga) => { const n = falso.pedidos.length, x = await E.ler(api, l.find((v) => v.id === id), antiga); return [falso.pedidos.slice(n).filter((p) => p.caminho.endsWith('/traceDetail')).length, x.pernas[0].grupos[0].fim]; };
  assert.deepEqual(await paradas('DKGXTESTE3', t.DKGXTESTE3), [1, '']); const [n, fim] = await paradas('DKGXTESTE12', t.DKGXTESTE12); assert.equal(n, 1); assert.ok(fim);
  const velha = structuredClone(t.DKGXTESTE12); velha.pernas[0].grupos[0].fim = E.somaDia(hoje, -2) + ' 10:00:00'; assert.deepEqual(await paradas('DKGXTESTE12', velha), [0, E.somaDia(hoje, -2) + ' 10:00:00']);
});

test('o que a viagem mostra sem descarga é procurado no histórico: quem tem outro bipe no destino chegou; quem não tem, não chegou, e a tela diz onde apareceu', async () => {
  const { criarChegou } = require('../servidor/chegou.js'), DE = '2026-12-23 04:00:00', C = '装车扫描', D = '卸车扫描', P = 'bipe de pacote problemático', b = (n) => 'P' + String(n).padStart(6, '0'), linhas = [], pedidos = []; let agora = Date.parse('2026-12-23T18:00:00Z');
  const poe = (n, d, tipo, base, m = null) => linhas.push({ billNo: b(n), scanDate: '2026-12-23 ' + d, tipo, scanType: tipo === C ? 'Digitalização de carregamento' : tipo === D ? 'Digitalização de descarga' : tipo, inputDept: base, difficultType: m });
  for (let n = 0; n < 300; n++) { poe(n, '04:00:00', C, 'SP BRE'); if (n < 100) poe(n, '12:00:00', C, 'MG CGE'); else if (n < 200) poe(n, '09:30:00', D, 'mg  cge'); }
  poe(200, '10:00:00', 'Encomenda inserida em lote', 'MG CGE'); poe(201, '11:00:00', 'Encomenda inserida em lote', 'MG CHV'); poe(202, '11:30:00', P, 'MG CGE', 'Encomenda.expedida.mas.não.chegou.有发未到件'); poe(203, '02:00:00', D, 'MG CGE'); poe(204, '11:30:00', P, 'MG CGE', 'Erro.de.triagem.错分');
  const pedir = async (tipo, l, p, size = 100) => { pedidos.push([tipo, l.length, size]); assert.ok(l.length <= (size === 1 ? 64 : 24)); const r = linhas.filter((x) => l.includes(x.billNo) && (!tipo || x.tipo === tipo)); return { total: r.length, records: r.slice((p - 1) * size, p * size) }; };
  const chegou = criarChegou(() => agora), lista = Array.from({ length: 300 }, (_, n) => [b(n), DE]), [r] = await Promise.all([chegou(pedir, 'MG CGE', lista), chegou(pedir, 'MG CGE', lista)]);
  assert.deepEqual([r[b(0)], r[b(150)], r[b(200)]], [['c', '2026-12-23 12:00:00'], ['c', '2026-12-23 09:30:00'], ['c', '2026-12-23 10:00:00']]); assert.deepEqual(r[b(201)], ['o', '2026-12-23 11:00:00', 'MG CHV', '']); assert.deepEqual(r[b(202)], ['', '', '', '2026-12-23 11:30:00']);
  assert.deepEqual([r[b(203)], r[b(204)], r[b(299)]], [['', '', '', ''], ['', '', '', ''], ['', '', '', '']], 'bipe de antes do carregamento e registro de problema não provam a chegada'); assert.equal(pedidos.length, 13 + 9 + 15, 'dois aparelhos juntos: uma busca só, e o histórico inteiro só de quem não apareceu');
  let n = pedidos.length; await chegou(pedir, 'MG CGE', lista); assert.equal(pedidos.length, n); agora += 61 * 60e3; await chegou(pedir, 'MG CGE', lista); assert.deepEqual(pedidos.slice(n).map((x) => x[1] + '/' + x[2]), ['64/1', '35/1'], 'ninguém andou: a soma de bipes de cada grupo responde pelos 99 que faltavam'); n = pedidos.length; agora += 61 * 60e3; poe(299, '15:20:00', D, 'MG CGE'); assert.equal((await chegou(pedir, 'MG CGE', lista))[b(299)][0], 'c', 'quem não chegou é procurado de novo'); assert.ok(pedidos.slice(n).filter((x) => x[2] > 1).reduce((t, x) => t + x[1], 0) <= 16, 'só o grupo de quem mudou é lido');
  // a tela: mesma viagem, antes e depois da conferência
  const t = { id: 'V1', pernas: [{ dir: 'chega', origem: 'SP BRE', carregado: 1000, grupos: [{ destino: 'MG CGE', deslacre: '2026-12-23 08:00:00', fim: '2026-12-23 12:00:00', itens: lista.map(([x, d]) => [x, '', d, 'MG CGE', 'X']) }] }] }, sabe = new Map(), H = '2026-12-23 15:30:00';
  const antes = E.conta(t, t.pernas[0], H); assert.deepEqual([antes.recebido, antes.falta, antes.achadas, antes.semVer], [700, 300, 0, 300]); const lotes = []; let falta = null;
  assert.equal(await E.conferir({ viagens: [t], sabe, vale: () => true, gravar: async () => {}, avancou: (x) => { falta = x; }, pedir: async (base, l) => { lotes.push([base, l.length]); return chegou(pedir, base, l); } }), 0); assert.deepEqual(lotes, [['MG CGE', 240], ['MG CGE', 60]]); assert.equal(falta, 0);
  const u = E.comConferencia(t, sabe.get('V1')), c = E.conta(u, u.pernas[0], H); assert.deepEqual([c.carregado, c.recebido, c.falta, c.achadas, c.outra, c.registro, c.semVer], [1000, 902, 98, 202, 1, 1, 0]); assert.equal(t.pernas[0].grupos[0].itens.length, 300, 'o que foi lido não muda');
  assert.deepEqual(E.paraConferir(t, sabe.get('V1'), Date.now()).length, 0, 'recém-conferida'); assert.equal(E.paraConferir(t, sabe.get('V1'), Date.now() + 7 * 3600e3)[0].l.length, 98); const emDescarga = { ...t, pernas: [{ ...t.pernas[0], grupos: [{ ...t.pernas[0].grupos[0], fim: '', deslacre: E.agoraBR(Date.now() - 3600e3) }] }] }; assert.deepEqual(E.paraConferir(emDescarga, null, Date.now()), [], 'veículo ainda descarregando não é conferido');
});

test('quem não tinha chegado e acabou de ser bipado na descarga do CGE vira chegado na hora, sem nova procura no JMS', () => {
  const D = '2026-12-23 ', i = (n) => ['P' + n, '', D + '04:00:00', 'MG CGE', 'X'], t = { id: 'V1', pernas: [{ dir: 'chega', grupos: [{ destino: 'MG CGE', itens: [i(1), i(2), i(3)] }] }, { dir: 'sai', grupos: [{ destino: 'MG CHV', itens: [i(2)] }] }] }, falta = () => ['', '', '', ''];
  const c = { b: { MGCGE: { P1: ['c', D + '09:00:00'], P2: falta() }, MGCHV: { P2: falta() } }, em: {}, n: 1 }, pedidos = [], bipou = (b, desde) => { pedidos.push([b, desde]); return D + '15:20:00'; };
  assert.equal(E.apareceu(t, c, bipou), 1); assert.deepEqual(pedidos, [['P2', D + '04:00:00']], 'só quem já foi procurado e não chegou, e só no que vem para cá'); assert.deepEqual([c.b.MGCGE.P2, c.b.MGCHV.P2, c.n], [['c', D + '15:20:00'], falta(), 2]);
  assert.equal(E.apareceu(t, c, bipou), 0); assert.equal(c.n, 2, 'nada mudou: a tela não refaz a conta'); c.b.MGCGE.P2 = falta(); assert.equal(E.apareceu(t, c, () => ''), 0);
});

test('a consulta de chegada passa pelo servidor só com token e com pedido bem formado', async () => {
  const pede = async (corpo, token = TOKEN) => { const r = await fetch(base + '/api/chegou', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { authToken: token }) }, body: JSON.stringify(corpo) }); return [r.status, await r.json()]; }, i = Math.floor((Date.now() - 8 * 3600e3) / 5e3), id = '888' + String(i % 40 === 7 ? i - 1 : i).padStart(11, '0'), um = [[id, '2026-01-01 04:00:00']];
  const [s, { r }] = await pede({ base: 'MG CGE', l: um }); assert.equal(s, 200); assert.equal(r[id][0], 'c'); const corpo = falso.pedidos.at(-1).corpo; assert.deepEqual([corpo.billType, corpo.bilNos], [1, [id]]); assert.equal((await pede({ base: 'XX NADA', l: um }))[1].r[id][0], 'o', 'para outro destino, o mesmo pacote só apareceu em outra base');
  assert.equal((await pede({ base: 'MG CGE', l: um }, ''))[0], 401); for (const c of [{ l: um }, { base: '<x>', l: um }, { base: 'MG CGE', l: [] }, { base: 'MG CGE', l: [['x', 'y']] }, { base: 'MG CGE', l: Array(241).fill(um[0]) }]) assert.equal((await pede(c))[0], 400, JSON.stringify(c).slice(0, 60));
});

test('o que falta só vira "expedido e não chegou" com a descarga concluída, 5 h do deslacre ou ENC lançado', () => {
  const D = '2026-12-23 10:00:00', ve = (hora, { fim = '', plan = '', deslPlan = '', enc = 0, dir = 'chega' } = {}) => {
    const t = { id: 'X', enc, fimPlan: plan, deslPlan, pernas: [{ dir, origem: 'SP BRE', carregado: 100, grupos: [{ destino: 'MG CGE', deslacre: D, fim, itens: Array.from({ length: 7 }, (_, i) => ['r' + i]) }] }] };
    const agora = '2026-12-23 ' + hora + ':00', s = E.somar([t], dir, agora), x = E.linhas([t], agora)[0]; assert.equal(s.carregado, s.recebido + s.aberto + s.falta); assert.equal(s.prazo + s.alerta + s.concluido + s.vencido + s.enc, 7); assert.equal(s.completos + s.emDescarga + s.comFalta, 1);
    return [s.aberto, s.falta, x.sit.chave, x.sit.fase];
  };
  assert.deepEqual(ve('12:00'), [7, 0, 'prazo', 'prazo']); assert.deepEqual(ve('14:30'), [7, 0, 'alerta', 'alerta']); assert.deepEqual(ve('14:59'), [7, 0, 'alerta', 'alerta']); assert.deepEqual(ve('15:00'), [0, 7, 'vencido', 'vencido']);
  assert.deepEqual(ve('12:00', { fim: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'prazo']); assert.deepEqual(ve('14:40', { fim: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'alerta'], 'concluído com falta segue com o cronômetro e o alerta até lançar o ENC');
  assert.deepEqual(ve('17:00', { fim: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'vencido'], 'passar das 5 h não desfaz a conclusão'); assert.deepEqual(ve('17:00', { plan: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'vencido']);
  assert.deepEqual(ve('12:00', { plan: '2026-12-23 11:40:00' }), [0, 7, 'concluido', 'prazo']); assert.deepEqual(ve('12:00', { enc: 1 }), [0, 7, 'enc', undefined]);
  assert.deepEqual(ve('12:00', { fim: '2026-12-23 09:00:00' }), [0, 7, 'concluido', 'prazo'], 'o término do JMS vale mesmo com o deslacre registrado depois'); assert.deepEqual(ve('12:00', { plan: '2026-12-23 09:00:00' }), [7, 0, 'prazo', 'prazo'], 'na planilha, término antes do deslacre é erro de digitação'); assert.deepEqual(ve('12:00', { plan: '2026-12-23 13:00:00' }), [7, 0, 'prazo', 'prazo'], 'término no futuro também');
  assert.deepEqual(ve('12:00', { plan: '2026-12-23 09:20:00', deslPlan: '2026-12-23 08:10:00' }), [0, 7, 'concluido', 'prazo'], 'deslacre do JMS atrasado: vale o término que combina com o deslacre da própria planilha'); assert.deepEqual(ve('12:00', { plan: '2026-12-23 07:00:00', deslPlan: '2026-12-23 08:10:00' }), [7, 0, 'prazo', 'prazo'], 'término antes dos dois deslacres é erro');
  const sai = (hora, op) => ve(hora, { dir: 'sai', ...op }); assert.deepEqual(sai('10:30'), [7, 0, 'prazo', undefined]); assert.deepEqual(sai('14:40'), [7, 0, 'prazo', undefined], 'na expedição não há pré-alerta'); assert.deepEqual(sai('15:00'), [0, 7, 'vencido', undefined]);
  assert.deepEqual(sai('11:00', { fim: '2026-12-23 10:50:00' }), [0, 7, 'concluido', undefined]); assert.deepEqual(sai('11:00', { plan: '2026-12-23 10:50:00', enc: 1 }), [7, 0, 'prazo', undefined], 'planilha e ENC são do recebimento');
});

test('o deslacre da planilha só vale no que chega, sem deslacre no JMS e com horário possível', () => {
  const agora = '2026-12-23 12:00:00', ve = (deslPlan, { desl = '', dir = 'chega', fimPlan = '' } = {}) => {
    const t = { id: 'X', saida: '2026-12-23 04:00:00', deslPlan, fimPlan, pernas: [{ dir, origem: 'SP BRE', carregado: 100, grupos: [{ destino: 'MG CGE', deslacre: desl, fim: '', itens: [['r1'], ['r2']] }] }] }, x = E.comPlanilha(t, agora), c = E.conta(x, x.pernas[0], agora);
    assert.equal(t.pernas[0].grupos[0].deslacre, desl, 'a viagem lida do JMS não muda'); return [c.deslacre, c.deslPlanilha, c.aberto, c.falta];
  };
  assert.deepEqual(ve('2026-12-23 09:48:00'), ['2026-12-23 09:48:00', true, 2, 0]); assert.deepEqual(ve('2026-12-23 09:48:00', { fimPlan: '2026-12-23 11:42:00' }), ['2026-12-23 09:48:00', true, 0, 2]); assert.deepEqual(ve('2026-12-23 06:30:00'), ['2026-12-23 06:30:00', true, 0, 2], '5 h do deslacre da planilha também fecham');
  assert.deepEqual(ve('2026-12-23 09:48:00', { desl: '2026-12-23 10:00:00' }), ['2026-12-23 10:00:00', false, 2, 0], 'o do JMS manda');
  for (const [d, op] of [['', {}], ['2026-12-23 13:00:00', {}], ['2026-12-23 03:00:00', {}], ['2026-12-23 09:48:00', { dir: 'sai' }]]) assert.deepEqual(ve(d, op), ['', false, 0, 0]);
  const v = (deslPlan) => ({ deslPlan, r: { startCode: '1', endCode: E.BASE } }), p = (d) => E.prioridade(v(d), '2026-12-23', '2026-12-23', '2026-12-23'); assert.deepEqual([p('2026-12-23 09:48:00'), p('2026-12-20 09:48:00'), p('')], [0, 3, 3]);
});

test('viagem que a operação não encerrou no JMS: a finalização da planilha encerra, com ou sem hora e com ou sem deslacre', () => {
  const A = require('../public/analiserecebcore.js'), D = '2026-12-23 ', agora = D + '18:00:00', serie = (h) => (Date.parse(h.replace(' ', 'T') + 'Z') / 864e5) + 25569, ID = 'DKGXTESTE77';
  const ve = (linha, { desl = '', fim = '', dir = 'chega', chegada = '', passagem = false } = {}) => {
    const x = A.horarios([Object.assign({ C: ID }, linha)]).get(ID), t = { id: ID, saida: D + '04:00:00', chegada, previsto: '', passagem, pernas: [{ dir, origem: 'SP BRE', carregado: 100, grupos: [{ destino: 'MG CGE', deslacre: desl, fim, itens: [['r1'], ['r2']] }] }] };
    const y = E.comPlanilha(E.daPlanilha(t, x), agora), c = E.conta(y, y.pernas[0], agora), s = E.situacao(y, y.pernas[0], y.pernas[0].grupos[0], agora); return [s.chave, c.falta, c.aberto, s.fim || '', c.semDesl];
  }, F = '3 FINALIZADO', h = (x) => serie(D + x);
  assert.deepEqual(ve({ A: F, O: h('14:00:00'), T: h('17:00:00') }, { desl: D + '14:05:00' }), ['concluido', 2, 0, D + '17:00:00', false]);
  assert.deepEqual(ve({ A: F, O: h('14:00:00') }, { desl: D + '14:05:00' }), ['concluido', 2, 0, '', false], 'FINALIZADO sem a hora do término'); assert.deepEqual(ve({ A: '2 RECEBENDO', O: h('14:00:00') }, { desl: D + '14:05:00' }), ['prazo', 0, 2, '', false], 'ainda recebendo: nada muda');
  assert.deepEqual(ve({ A: F, T: h('13:00:00') }, { desl: D + '14:05:00' }), ['concluido', 2, 0, '', false], 'hora que não combina não aparece, mas a viagem está encerrada');
  assert.deepEqual(ve({ A: F, T: h('17:00:00') }), ['concluido', 2, 0, D + '17:00:00', true], 'sem deslacre em lugar nenhum'); assert.deepEqual(ve({ A: F }, { chegada: D + '12:00:00' }), ['concluido', 2, 0, '', true]);
  assert.deepEqual(ve({ A: F, T: h('17:00:00') }, { desl: D + '14:05:00', fim: D + '17:40:00' }), ['concluido', 2, 0, D + '17:40:00', false], 'o JMS encerrou: vale o dele'); assert.deepEqual(ve({ A: F, T: h('17:00:00') }, { dir: 'sai' }), ['transito', 0, 0, '', false], 'a planilha é do recebimento');
  assert.deepEqual(ve({ A: F }, { chegada: D + '12:00:00', passagem: true })[0], 'transito', 'de passagem, a chegada do JMS é a da outra base');
  const m = A.horarios([{ C: ID, A: F }, { C: ID, O: h('14:00:00') }]).get(ID); assert.deepEqual(m, { chegada: '', deslacre: D + '14:00:00', fim: '', feito: true }); assert.equal(E.deslDaPlanilha(m), D + '14:00:00'); assert.equal(E.deslDaPlanilha(undefined), '');
});

test('o servidor só deixa passar os campos usados, exige token e recusa o que não é consulta', async () => {
  const lista = await pede('tmsBranchTrackingDetail/page', { corpo: { current: 1, size: 1000, startDepartureTime: '2020-01-01 00:00:00', endDepartureTime: '2099-01-01 00:00:00' } }); assert.equal(lista.data.records.length, 5); assert.doesNotMatch(JSON.stringify(lista), /não usa/);
  const itens = await pede('trackingDeatil/loading/scan/page', { q: { shipmentNo: 'DKGXTESTE1', scanNetworkCode: '1', size: 60000, current: 1, from: 1 } }); assert.equal(itens.data.records.length, 40); assert.equal(itens.data.total, 40); assert.doesNotMatch(JSON.stringify(itens), /não usa/);
  const n = falso.pedidos.length; assert.match((await pede('trackingDeatil/loading/scan/list', { q: { shipmentNo: 'x' } }, '')).erro, /falta o token/); assert.match((await pede('tmsBranchTrackingDetail/page', { q: {} })).erro, /só consulta/); assert.match((await pede('trackingDeatil/loading/scan/save', { q: {} })).erro, /não permitida/); assert.equal(falso.pedidos.length, n);
});

test('a página abre pelo endereço dela e tudo o que ela carrega existe', async () => {
  const r = await fetch(base + '/' + PASTA); assert.equal(r.url, base + '/' + PASTA + '/'); assert.match(r.headers.get('x-robots-tag'), /noindex/); const html = await r.text(); assert.match(html, /Expedido e Não Chegou · CGE/);
  for (const [, a] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.equal((await fetch(new URL(a, r.url))).status, 200, a);
});

test('lançado no JMS: cada "expedida mas não chegou" do CGE vai para o veículo em que o pacote estava carregado naquela hora', async () => {
  const zlib = require('node:zlib'), { criarLancados } = require('../servidor/lancados.js'), D = '2026-12-30 '; let agora = Date.parse('2026-12-30T09:05:00Z'), pedidos = 0; const br = () => new Date(agora).toISOString().slice(0, 19).replace('T', ' '), N = 'Encomenda.expedida.mas.não.chegou.有发未到件';
  const L = [['A1', D + '04:10:05'], ['A2', D + '04:10:06'], ['A3', D + '04:11:00'], ['A4', D + '04:12:00'], ['A5', D + '01:00:00'], ['A6', D + '04:13:00'], ['A7', D + '04:14:00', 'Erro.de.triagem.错分'], ['A1', D + '05:00:00']];
  const bipes = {
    async ler(api, tipo, de, sabe) { assert.equal(tipo, 'p'); pedidos++; const a = Date.parse(de.replace(' ', 'T') + 'Z'), l = L.filter((x) => { const t = Date.parse(x[1].replace(' ', 'T') + 'Z'); return t >= a && t < a + 6e5; }); if (l.length === sabe) return { igual: true, total: sabe }; return { total: l.length, gz: zlib.gzipSync(JSON.stringify({ b: l.map((x) => x[0]), s: l.map((x) => (Date.parse(x[1].replace(' ', 'T') + 'Z') - a) / 1000), t: [N, 'Erro.de.triagem.错分'], p: l.map((x) => (x[2] ? 1 : 0)) })) }; },
    async carregamentos(api, ids) { assert.equal(api.fundo, true, 'sem passar na frente do dia ao vivo'); assert.deepEqual(ids.slice().sort(), ['A5', 'A6']); return new Map([['A5', [{ d: '2026-12-29 20:00:00', b: 'SP BRE', v: 'V9' }]], ['A6', [{ d: '2026-12-29 08:00:00', b: 'SP RBP', v: 'V1' }, { d: D + '04:20:00', b: 'MG CGE', v: 'S1' }]]]); }
  };
  const l = criarLancados(bipes, br, () => agora); assert.deepEqual(l.andamento().slice(1), ['', -1, '']); while (!(await l.ler(async () => {}))); assert.equal(l.andamento()[2], 0); assert.equal(l.desde(), '2026-12-23 22:00:00', 'os seis dias antes do de hoje, que a página alcança');
  assert.equal(l.total(), 6); assert.equal(l.tem('A7'), false, 'outro motivo de pacote problemático não é lançamento'); let n = pedidos; assert.equal(await l.ler(async () => {}), true); assert.ok(pedidos - n <= 3, 'só os blocos que ainda enchem são perguntados de novo');
  // A1 e A2 no V1; A2 também no V2, carregado depois; A3 chegou no V1 e falta no V2; A4 só chegou no V1; A5 lançado antes do carregamento no V1; A6 em lista nenhuma
  const c = new Map([['A1', [['V1', '2026-12-29 08:00:00', true]]], ['A2', [['V1', '2026-12-29 08:00:00', true], ['V2', '2026-12-29 12:00:00', true]]], ['A3', [['V1', '2026-12-29 08:00:00', false], ['V2', '2026-12-29 12:00:00', true]]], ['A4', [['V1', '2026-12-29 08:00:00', false]]], ['A5', [['V1', D + '02:00:00', true]]]]), ids = new Set(['V1', 'V2']);
  let d = l.donos(c, () => [], ids); assert.deepEqual(d.get('V1'), { A1: D + '04:10:05', A2: D + '04:10:06', A4: D + '04:12:00' }, 'vale o 1º lançamento; o que chegou neste e falta no outro é do outro'); assert.deepEqual(d.get('V2'), { A2: D + '04:10:06', A3: D + '04:11:00' });
  assert.equal(l.orfas(), 2); assert.equal(l.andamento()[3], D + '04:13:00'); assert.equal(await l.procurar(async () => {}), 2); d = l.donos(c, () => [], ids); assert.equal(l.orfas(), 0); assert.equal(d.get('V1').A6, D + '04:13:00', 'descarregado na viagem: o histórico diz de qual era'); assert.ok(!d.has('V9'), 'viagem que a página não mostra');
  assert.deepEqual(l.donos(new Map(), (b, h) => (b === 'A1' && h === D + '04:10:05' ? ['V1'] : []), ids).get('V1').A1, D + '04:10:05', 'saiu da lista porque foi descarregado: continua do mesmo veículo'); L.push(['A8', D + '09:06:00']); agora += 2 * 6e4; await l.ler(async () => {}); assert.equal(l.tem('A8'), true, 'o que acabou de ser lançado entra na volta seguinte'); L.pop(); await l.ler(async () => {}); assert.equal(l.tem('A8'), false, 'apagado no JMS, sai daqui');
  // muitas respostas guardadas: saem só as de lançamentos que já saíram do período, e nenhuma das que valem é procurada de novo
  l.entrar(Array.from({ length: 60001 }, (_, n) => ['Z' + n + '|x', ''])); L.push(['A9', D + '09:06:30']); agora += 2 * 6e4; await l.ler(async () => {}); l.donos(c, () => [], ids); assert.equal(l.orfas(), 1); bipes.carregamentos = async (api, x) => { assert.deepEqual(x, ['A9']); return new Map(); };
  assert.equal(await l.procurar(async () => {}), 1); l.donos(c, () => [], ids); assert.equal(l.orfas(), 0); assert.deepEqual([...l.sair()].flat().map(([k]) => k.split('|')[0]).sort(), ['A5', 'A6', 'A9']);
});

test('do que não chegou, quanto já foi lançado e quanto falta; a lançada que chegou é contada à parte', () => {
  const H = '2026-12-30 09:00:00', D = '2026-12-30 ', i = (b) => [b, '', '2026-12-29 08:00:00', 'MG CGE', 'X'], g = { destino: 'MG CGE', deslacre: D + '01:00:00', fim: D + '03:00:00', itens: ['B1', 'B2', 'B3', 'B4', 'B5'].map(i) }, t = { id: 'V1', pernas: [{ dir: 'chega', origem: 'SP RBP', carregado: 100, grupos: [g] }] };
  const c = { b: { MGCGE: { B1: ['', '', '', ''], B2: ['', '', '', D + '04:00:00'], B3: ['o', D + '05:00:00', 'MG CHV', ''], B4: ['c', D + '02:00:00'], B5: ['c', D + '02:10:00'] } }, em: {}, n: 1, l: { B1: D + '04:10:00', B4: D + '04:20:00', Z9: D + '03:50:00' } };
  const u = E.comConferencia(t, c), k = E.conta(u, u.pernas[0], H); assert.deepEqual([k.falta, k.registro, k.lancar, k.foraLancar, k.chegouLanc, k.achadas, k.prim, k.ult], [3, 2, 1, 1, 2, 2, D + '03:50:00', D + '04:20:00']); assert.equal(k.falta, k.registro + k.lancar);
  assert.deepEqual(E.lancadasFora(u.pernas[0].grupos[0]), [['Z9', D + '03:50:00']]); assert.equal(E.lancadaEm(u.pernas[0].grupos[0], 'B2'), D + '04:00:00', 'o que só o histórico mostra também vale');
  const lv = E.daLeve(JSON.parse(JSON.stringify(E.leve(t, c)))), m = E.conta(lv, lv.pernas[0], H); assert.deepEqual([m.falta, m.registro, m.lancar, m.chegouLanc, m.ult], [3, 2, 1, 2, D + '04:20:00'], 'a primeira tela, só com os totais, diz o mesmo'); assert.ok(!JSON.stringify(E.leve(t, c)).includes('Z9'));
  const s = E.somar([u], 'chega', H); assert.deepEqual([s.registro, s.lancar, s.chegouLanc, s.porLancar, s.comChegouLanc, s.ult], [2, 1, 2, 1, 1, D + '04:20:00']); const x = E.semExpurgo(u, (b) => b === 'B1'), y = E.conta(x, x.pernas[0], H); assert.deepEqual([y.falta, y.registro, y.chegouLanc], [2, 1, 2], 'desconsiderada sai também do lançado');
  const aberta = E.comConferencia({ ...t, pernas: [{ ...t.pernas[0], grupos: [{ ...g, fim: '', deslacre: D + '08:00:00' }] }] }, { b: {}, em: {}, n: 1, l: { B1: D + '08:30:00' } }), z = E.conta(aberta, aberta.pernas[0], H); assert.deepEqual([z.falta, z.registro, z.lancar, z.lancAberto, z.aberto], [0, 0, 0, 1, 5], 'veículo ainda em descarga: a lançada aparece à parte');
});
