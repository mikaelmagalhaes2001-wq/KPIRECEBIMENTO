'use strict';
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { simular, TOKEN } = require('./simulado.js'), PUB = path.join(__dirname, '..', 'public'), ler = (n) => fs.readFileSync(path.join(PUB, n), 'utf8');
let sim; before(async () => { sim = await simular({ viagens: 40 }); }); after(() => sim.fechar());
const links = () => [...ler('menu.js').matchAll(/^ {4}\[(TV(?: \+ '([^']*)')?|'([^']+)'), '([^']+)'/gm)].map((m) => [m[3] || '/tv-q7m4xk/' + (m[2] || ''), m[4]]);

test('toda página que usa as regras da viagem ou da TV carrega antes a regra da chegada, de que elas dependem', () => {
  const fs = require('node:fs'), path = require('node:path'), PUB = path.join(__dirname, '..', 'public'); let n = 0;
  for (const f of fs.readdirSync(PUB, { recursive: true }).filter((x) => x.endsWith('.html'))) { const l = [...fs.readFileSync(path.join(PUB, f), 'utf8').matchAll(/<script src="([^"]+)"/g)].map((m) => '/' + path.relative(PUB, path.resolve(PUB, path.dirname(f), m[1].startsWith('/') ? path.join(PUB, m[1]) : m[1])).split(path.sep).join('/')), usa = l.findIndex((x) => x === '/analiserecebcore.js' || x === '/tv-q7m4xk/regras.js'); if (usa < 0) continue; n++; const c = l.indexOf('/chegada.js'); assert.ok(c >= 0 && c < usa, f + ': falta /chegada.js antes de ' + l[usa]); }
  assert.ok(n >= 5);
});

test('menu: leva a todos os módulos, e todos existem', async () => {
  const l = links(); assert.deepEqual(l.map((x) => x[1]), ['Início', 'KPI Recebimento', 'Curva de chegada', 'TV de Recebimento', 'Gestão do Recebimento', 'Mapa de veículos', 'Fila do pátio', 'Composição do recebimento', 'Expedição ao vivo', 'Prazo SC-SC', 'Prazo SC-HUB', 'Saída de veículos', 'Plano de docas', 'Produtividade', 'Piso', 'Expedido e Não Chegou', 'Utilização de Sacas', 'Triagem errada', 'Extravios', 'Avarias', 'Sem movimento', 'Falta de bipe de recebimento', 'Falta de bipe na expedição', 'Indicadores Matriz', 'Consulta em massa']);
  for (const [h, n] of l) { const r = await fetch(sim.url + h); assert.equal(r.status, 200, n); const t = await r.text(); assert.match(t, /src="\/menu\.js\?v=/, n); assert.match(t, /href="\/menu\.css\?v=/, n); assert.match(t, /tokenjms\.js\?v=/, n); assert.match(t, /memoria\.js\?v=/, n); }
  const inicio = ler('index.html'); for (const [h] of l.slice(1)) assert.ok(inicio.includes(`href="${h}"`), 'quadro na principal: ' + h);
});

test('o dia da operação aparece no cabeçalho de todo módulo, com a mesma regra', () => {
  for (const f of fs.readdirSync(PUB, { recursive: true }).filter((x) => /(^|\/)(index|etiquetas)\.html$/.test(x))) { const t = ler(f), s = [...t.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]).filter((x) => x !== '/carga.js'); if (f === 'mapa.html') continue; assert.equal(s.indexOf('/dia.js') >= 0 && s.findIndex((x) => /regras|core|app\.js|tela\.js|modulo\.js/.test(x)) > s.indexOf('/dia.js'), true, f + ': dia.js antes das regras'); assert.ok(/<dia-op>/.test(t) || /id="diaJan"/.test(t) || /src="\/modulo\.js"/.test(t), f + ': sem o dia no cabeçalho'); }
  assert.match(ler('modulo.js'), /<dia-op>/); const D = require('../public/dia.js'); assert.equal(D.nome('2026-01-10', '2026-01-12') + ' ' + D.frase('2026-01-10', '2026-01-12'), '10/01 a 12/01 das 22:00 de 09/01 às 21:59 de 12/01');
});

test('todas as páginas do menu acham os próprios arquivos', async () => {
  for (const [h] of links()) { const u = sim.url + h, t = await (await fetch(u)).text(); for (const [, a] of t.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.equal((await fetch(new URL(a, u))).status, 200, h + ' -> ' + a); }
});

/** uma aba com o tokenjms.js de verdade; servidor = função que responde como /api/token. As abas dividem o mesmo localStorage */
function navegador(servidor) {
  const guarda = new Map(), abas = [], pedidos = [];
  const abrir = () => {
    const ouve = [], w = { addEventListener: (_, f) => ouve.push(f), document: { hidden: false, addEventListener() {} } }, eu = { ouve }; abas.push(eu); const avisa = (key) => abas.forEach((a) => a !== eu && a.ouve.forEach((f) => f({ key })));
    const localStorage = { getItem: (k) => (guarda.has(k) ? guarda.get(k) : null), setItem: (k, v) => { guarda.set(k, String(v)); avisa(k); }, removeItem: (k) => { if (guarda.delete(k)) avisa(k); } };
    const fetch = async (u, o) => { const valor = o.body && JSON.parse(o.body).token; pedidos.push([u, valor]); const r = servidor(valor); return { ok: r.status === 200, status: r.status, json: async () => r.j }; };
    vm.runInNewContext(ler('tokenjms.js'), { window: w, localStorage, fetch, AbortSignal, Date, JSON, String, Error, Object, setTimeout: () => 0, clearTimeout() {} }); return w.TokenJms;
  };
  return { abrir, guarda, pedidos };
}
test('token: um só para o sistema; a página sabe se existe, nunca o valor', async () => {
  let tem = null; const N = navegador((v) => { if (v) { if (v !== 'bom') return { status: 401, j: { erro: 'x' } }; tem = 7; } return { status: 200, j: tem ? { estado: 'ok', em: tem } : { estado: 'falta' } }; }), a = N.abrir(), b = N.abrir(); let trocasA = 0, trocasB = 0;
  assert.equal(a.estado(), 'lendo', 'antes de o servidor responder ninguém pede token'); a.aoMudar(() => trocasA++); b.aoMudar(() => trocasB++); await a.conferir(); await b.conferir(); assert.equal(a.estado(), 'falta'); assert.equal(trocasA, 0);
  await assert.rejects(a.guardar('ruim'), /recusou o token/); assert.equal(a.estado(), 'falta'); await a.guardar('bom'); assert.equal(a.estado(), 'ok'); assert.equal(b.estado(), 'ok', 'a outra aba fica sabendo'); assert.ok(trocasA >= 1 && trocasB >= 1, 'as duas leem de novo'); assert.equal(a.ler().valor, 'sistema'); assert.ok(![...N.guarda.values()].join().includes('bom'), 'o valor não fica no navegador');
  tem = null; a.recusado(); assert.equal(a.estado(), 'vencido'); assert.notEqual(b.estado(), 'ok', 'a outra aba também para'); await a.conferir(); assert.equal(a.estado(), 'falta'); tem = 9; const antes = trocasA; await a.conferir(); assert.equal(a.estado(), 'ok', 'outra pessoa colou: abre sozinho'); assert.ok(trocasA > antes); assert.equal(a.limpa(' "authtoken: abc" '), 'abc');
});

test('token: o que a página guardava antes é entregue ao servidor uma vez e sai do navegador', async () => {
  let tem = null; const N = navegador((v) => { if (v) tem = 5; return { status: 200, j: tem ? { estado: 'ok', em: tem } : { estado: 'falta' } }; }); N.guarda.set('kpi-recebimento.tokenJms', JSON.stringify({ valor: 'antigo', em: 1 })); const a = N.abrir(); await a.conferir();
  assert.ok(N.pedidos.some((p) => p[1] === 'antigo')); assert.equal(a.estado(), 'ok'); assert.ok(![...N.guarda.values()].join().includes('antigo'));
});

test('entrada: quem pede o token é só o menu, e só quando o sistema não tem nenhum', async () => {
  for (const n of ['kpi/index.html', 'analisereceb.js', 'expedido-n5qnad/index.html', 'expedido-n5qnad/app.js', 'tv-q7m4xk/index.html', 'tv-q7m4xk/app.js', 'tv-q7m4xk/etiquetas.html', 'ordem-descarga/index.html', 'ordem-descarga/app.js', 'inicio.js']) assert.doesNotMatch(ler(n), /YL_TOKEN|TokenJms\.guardar\(/, n + ': a janela de colar é uma só, a do menu');
  assert.match(ler('menu.js'), /\.entrada \.fecha\{display:none\}/, 'a entrada não tem saída sem o token'); assert.match(ler('menu.js'), /e === 'ok' \|\| e === 'lendo'\) return; entrando = true/); assert.equal((await fetch(sim.url + '/api/tv/estado')).status, 401); assert.deepEqual(await (await fetch(sim.url + '/api/token')).json(), { estado: 'falta' });
});

test('ninguém precisa digitar a chave da TV: nenhuma página pede', () => {
  for (const n of ['index.html', 'inicio.js', 'menu.js', 'tv-q7m4xk/index.html', 'tv-q7m4xk/app.js', 'tv-q7m4xk/etiquetas.html', 'tv-q7m4xk/etiquetas.js']) assert.doesNotMatch(ler(n), /chave da TV|fChave|entrarChave/i, n);
});

test('simulado: um cola o token e todos veem tudo, sem token nem cookie próprios', async () => {
  const pega = (r) => fetch(sim.url + r, { headers: { authToken: 'sistema' } }); assert.equal((await pega('/api/planilha')).status, 401); assert.equal((await pega('/api/tv/estado')).status, 401);
  assert.equal((await fetch(sim.url + '/api/token', { method: 'POST', body: JSON.stringify({ token: TOKEN }) })).status, 200); for (const r of ['/api/planilha', '/api/tv/estado', '/api/tv/ordem']) assert.equal((await pega(r)).status, 200, r);
});

test('aba do navegador: cada módulo com o desenho do menu e o nome no mesmo formato', () => {
  const I = require('../public/icones.js'), arq = { inicio: 'index.html', kpi: 'kpi/index.html', produtividade: 'produtividade-um0sw3/index.html', piso: 'piso/index.html', expedicao: 'expedicao/index.html', expedido: 'expedido-n5qnad/index.html', tv: 'tv-q7m4xk/index.html', fila: 'tv-q7m4xk/etiquetas.html', ordem: 'ordem-descarga/index.html', curva: 'curva-chegada/index.html', gestao: 'gestao-recebimento/index.html', extravios: 'extravios/index.html', avarias: 'avarias/index.html', semmov: 'sem-movimento/index.html', consulta: 'consulta-em-massa/index.html', docas: 'plano-de-docas/index.html', saidas: 'saida-de-veiculos/index.html', matriz: 'indicadores-matriz/index.html', triagem: 'triagem-errada/index.html', sacas: 'utilizacao-de-sacas/index.html', faltaexp: 'falta-de-bipe-expedicao/index.html', faltarec: 'falta-de-bipe-recebimento/index.html', schub: 'prazo-sc-hub/index.html', scsc: 'prazo-sc-sc/index.html' };
  for (const n of [...Object.keys(arq), 'mapa']) { assert.equal(ler('icons/aba-' + n + '.svg').trim(), I.aba(n), n); assert.ok(fs.existsSync(path.join(PUB, 'icons', 'aba-' + n + '.png'))); }
  for (const n in arq) { const h = ler(arq[n]); assert.deepEqual([...h.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]*)"/g)].map((m) => m[1]), [`/icons/aba-${n}.svg`, `/icons/aba-${n}.png`], n); assert.match(h, /<title>[^<·]+ · CGE<\/title>/, n); }
  const m = ler('menu.js'); for (const [, , d] of [...m.matchAll(/\['?[^\]]*?', '([^']+)', '([a-z]+)'\]/g)]) assert.ok(fs.existsSync(path.join(PUB, 'icons', 'aba-' + d + '.svg')), d);
});

test('ícones: um conjunto só, sem emoji nas páginas do menu, e cada sinal das regras tem desenho', () => {
  const I = require('../public/icones.js'), arqs = ['index.html', 'inicio.js', 'menu.js', 'gestao.js', 'analisereceb.js', 'kpi/index.html', 'expedido-n5qnad/index.html', 'expedido-n5qnad/app.js', 'tv-q7m4xk/index.html', 'tv-q7m4xk/mapa.js', 'tv-q7m4xk/etiquetas.html', 'tv-q7m4xk/etiquetas.js', 'ordem-descarga/index.html', 'ordem-descarga/app.js'];
  for (const n of arqs) { const h = ler(n).replace(/©/g, ''), semSinal = n === 'inicio.js' ? h.replace(/'[⏰📦]'/gu, '') : h; assert.doesNotMatch(semSinal, /\p{Extended_Pictographic}/u, n + ' com emoji'); for (const m of h.matchAll(/data-ico="([^"]*)"|\bIcone\('([^']*)'\)/g)) assert.ok(I.nomes.includes(m[1] || m[2]), n + ': ícone que não existe: ' + (m[1] || m[2])); }
  for (const m of ler('tv-q7m4xk/regras.js').matchAll(/por\(v, [^']*?'([^']+)', /g)) assert.ok(I.sinais.includes(m[1]), 'sinal sem desenho: ' + m[1]);
});

test('escala: a mesma em todas as páginas do menu, e a impressão no tamanho cheio', () => {
  const m = ler('menu.css'); assert.match(m, /--escala:\.85/); assert.match(m, /@media print\{:root\{[^}]*--escala:1\}/); for (const n of ['index.html', 'kpi/index.html', 'expedido-n5qnad/index.html', 'tv-q7m4xk/index.html', 'tv-q7m4xk/etiquetas.html']) assert.match(ler(n), /\/menu\.css[\s\S]*\/icones\.js[\s\S]*\/menu\.js/, n);
});
