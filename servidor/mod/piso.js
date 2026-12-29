'use strict';
/* PISO: o que foi processado no CGE e ainda não foi expedido, agora. A conta é a do servidor da Produtividade (producao.js), pacote a pacote, com os bipes do JMS: nenhum pedido a mais.
   Está no piso quem passou pelo sorter, por saca, pelos DWS 1 a 8 ou pelo rejeito manual e não tem carregamento depois, nem dele nem da saca. Parado há mais de 12 horas, é conferido no histórico do JMS em todas as bases.
   Grupo, doca e próxima saída são os da Composição do recebimento e do Plano de docas. A lista pacote a pacote vai à parte, comprimida (/api/pronto/piso). */
const { cruzar } = require('./docas.js'), { fmt, plural, razao } = require('./comum.js'), G = require('../../public/piso/grupos.js');
const FAIXA = ['Até 6 h', '6 a 12 h', '12 a 24 h', '1 a 2 dias', 'Mais de 2 dias'], TIPO = [['saca', 'Ensacado, em lote BR'], ['sor', 'Sorter, ainda sem saca'], ['dws', 'Manual (DWS 1 a 8)'], ['rej', 'Rejeito manual']], CONFERIDO = 0.95;
const some = (a, b) => a.map((x, i) => x + (b[i] || 0)), texto = (ms) => (ms ? new Date(ms - 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' ') : null);

/** p = o piso de producao.js; docaDe(base) -> [grupo, doca]. Devolve { bases, grupos }, cada um com { n, e: ensacado, s: solto, sacas, f: [faixas], prob, sem: chegou e não foi processado, velha: ms } */
function juntar(p, docaDe) {
  const novo = (x) => ({ n: 0, e: 0, s: 0, sacas: 0, f: [0, 0, 0, 0, 0], prob: 0, sem: 0, velha: 0, ...x }), bases = [], grupos = new Map(), grupo = (g, d) => grupos.get(g) || grupos.set(g, novo({ g, d, bases: [] })).get(g), lotes = {};
  for (const bs of p.lotes) for (const b of bs) lotes[b] = (lotes[b] || 0) + 1;
  for (const b of new Set([...Object.keys(p.porBase), ...Object.keys(p.semPor || {})])) {
    const [g, d] = docaDe(b), y = p.bases[b] || [0, 0, 0, 0, 0, 0, 0], n = p.porBase[b] || 0, e = p.porBaseE[b] || 0, x = novo({ b, g, d, n, e, s: n - e, sacas: lotes[b] || 0, f: y.slice(0, 5), prob: y[5], velha: y[6], sem: (p.semPor || {})[b] || 0 }), z = grupo(g, d); bases.push(x); z.bases.push(x);
    for (const k of ['n', 'e', 's', 'prob', 'sem']) z[k] += x[k]; z.f = some(z.f, x.f); if (x.velha && (!z.velha || x.velha < z.velha)) z.velha = x.velha;
  }
  for (const bs of p.lotes) for (const g of new Set(bs.map((b) => docaDe(b)[0]))) grupo(g).sacas++;   // saca com bases de dois grupos conta uma vez em cada um
  const ord = (a, b) => b.n - a.n || b.sem - a.sem; return { bases: bases.sort(ord), grupos: [...grupos.values()].sort(ord).map((x) => (x.bases.sort(ord), x)) };
}

function direto(ctx) {
  const x = ctx.piso(), o = ctx.tv.ordemDeAgora(), p = x.p, pronto = !!p && !p.faltamDias.length, conf = pronto && (!p.total || p.conferidas / p.total >= CONFERIDO);
  if (!conf || !o.completa) return { completa: false, passos: [{ n: 'Bipes dos três últimos dias', feito: pronto ? x.lidos[1] : Math.min(x.lidos[0], x.lidos[1] - 1), de: x.lidos[1], vai: !pronto }, { n: 'Parados conferidos no histórico do JMS', feito: pronto ? p.conferidas : 0, de: pronto ? Math.max(1, Math.ceil(p.total * CONFERIDO)) : 1, vai: pronto && !conf }, { n: 'Grupos de embarque e próximas saídas', feito: o.completa ? 1 : 0, de: 1, vai: !o.completa }] };
  return { completa: true, versao: p.at + '|' + o.versao, dados: { p, o: o.dados } };
}

let feito = { k: null, v: null };
/** a próxima saída de cada grupo, pela regra do Plano de docas */
function saidasDe(o, plano, agora) { const k = o; if (feito.k !== k || feito.agora !== agora.slice(0, 16)) feito = { k, agora: agora.slice(0, 16), v: new Map(cruzar(o, plano, agora).grupos.map((g) => [g.g, g.prox])) }; return feito.v; }

function montar({ dados, aba, agora, ctx }) {
  aba = ['geral', 'bases', 'lista'].includes(aba) ? aba : 'geral'; const { p, o } = dados, regra = o.docas || { bases: {}, grupos: {} }, m = G.mapa(Object.fromEntries(Object.entries(regra.bases).map(([b, x]) => [b, [x.g, (regra.grupos[x.g] || {}).doca || 'A DEFINIR']]))), { bases, grupos } = juntar(p, (b) => G.de(m, b)), prox = saidasDe(o, ctx.plano, agora), seg = G.mapa((ctx.plano || {}).seg);
  const e = p.porTipo.saca, s = p.total - e, mais24 = p.faixas[3] + p.faixas[4], pc = (n) => (p.total ? n / p.total : null), falta = p.total - p.conferidas, velha = grupos.map((g) => g.velha).filter(Boolean).sort((a, b) => a - b)[0], nome = (b) => b || 'não informada', tomF = (n, i) => (n && i > 2 ? 'mau' : ''), Fs = (f) => [f[0] + f[1], [f[2], f[2] ? 'at' : ''], [f[3] + f[4], tomF(f[3] + f[4], 4)]];
  const cards = [{ t: 'No piso agora', v: p.total, s: 'processados e ainda não expedidos' }, { t: 'Ensacado', v: e, s: plural(p.sacas, 'saca BR', 'sacas BR'), tom: 'az' }, { t: 'Solto', v: s, s: 'fora de qualquer saca' }, { t: 'Parado há mais de 24 h', v: mais24, s: p.faixas[4] ? `${fmt(p.faixas[4])} há mais de 2 dias` : 'nenhum há mais de 2 dias', tom: mais24 ? 'mau' : '' },
    { t: 'Com problema registrado', v: p.problema, s: 'bipe de pacote problemático no JMS', tom: p.problema ? 'at' : '' }, { t: 'Chegou e não foi processado', v: p.semProc, s: 'à parte: não entra no piso' }, { t: 'Saiu sem bipe de carregamento', v: p.semBipe, s: 'já não está no piso' }];
  const maior = grupos.find((g) => g.n), blocos = [];
  if (aba === 'geral') {
    const N = ['Hoje', 'Ontem', 'Anteontem'], dias = [...p.porDia.map((d) => [N[d.idade] || d.dia, d.dia, d.n]), ...(p.antigas ? [['Antes disso', '', p.antigas]] : [])];
    blocos.push({ k: 'dupla', l: [
      { k: 'graf', t: 'Há quanto tempo está parado', s: 'desde o último processamento aqui', tipo: 'colunas', empilha: true, u: 'n', x: FAIXA, series: [{ n: 'Ensacado', c: 'c0', v: p.faixasE }, { n: 'Solto', c: 'c1', v: p.faixas.map((n, i) => n - p.faixasE[i]) }] },
      { k: 'barras', t: 'Onde está o volume', s: 'maiores grupos de embarque', u: 'n', l: grupos.filter((g) => g.n).slice(0, 8).map((g) => [g.d === '—' ? g.g : `${g.g} · doca ${G.doca(g.d)}`, g.n]) }] });
    blocos.push({ k: 'tab', t: 'Por grupo de embarque', s: 'toque na linha para ver as bases', lim: 60, cols: [['Grupo de embarque', 't'], ['Doca', 't'], ['Próxima saída', 'dh', { dica: 'A próxima viagem do grupo no JMS, a mesma do Plano de docas' }], ['No piso', 'n', { barra: true }], ['Ensacado', 'n'], ['Solto', 'n'], ['Sacas', 'n', { dica: 'Saca com pacotes de dois grupos aparece nos dois; no Total ela conta uma vez' }], ['Até 12 h', 'n'], ['12 a 24 h', 'n'], ['Mais de 24 h', 'n'], ['Com problema', 'n'], ['Não processado', 'n', { dica: 'Chegou e ainda não passou por sorter, saca, DWS ou rejeito. Não entra no piso' }], ['Parado desde', 'dh', { dica: 'O pacote parado há mais tempo' }]],
      det: ['Base', 'No piso', 'Ensacado', 'Solto', 'Mais de 24 h', 'Parado desde'], l: grupos.map((g) => { const j = prox.get(g.g); return [g.g, G.doca(g.d), j ? [j.t, j.st === 'atrasada' ? 'mau' : ''] : null, g.n, g.e, g.s, g.sacas, ...Fs(g.f), g.prob, g.sem, texto(g.velha), g.bases.map((b) => [nome(b.b), fmt(b.n), fmt(b.e), fmt(b.s), fmt(b.f[3] + b.f[4]), b.velha ? br(texto(b.velha)) : ''])]; }),
      tot: ['Total', '', null, p.total, e, s, p.sacas, ...Fs(p.faixas), p.problema, p.semProc, texto(velha)] });
    blocos.push({ k: 'dupla', l: [
      { k: 'tab', t: 'De quando é', s: 'dia da operação em que foi processado', cols: [['Processado', 't'], ['Dia', 'da'], ['Pacotes', 'n', { barra: true }], ['%', 'p']], l: dias.map((d) => [...d, pc(d[2])]), tot: ['Total', null, p.total, p.total ? 1 : null] },
      { k: 'tab', t: 'De onde vem', s: 'por onde o pacote passou', cols: [['Processamento', 't'], ['Pacotes', 'n', { barra: true }], ['%', 'p']], l: TIPO.map(([k, n]) => [n, p.porTipo[k] || 0, pc(p.porTipo[k] || 0)]), tot: ['Total', p.total, p.total ? 1 : null] },
      { k: 'tab', t: 'Por turno', s: 'em que foi processado', cols: [['Turno', 't'], ['Pacotes', 'n', { barra: true }], ['%', 'p']], l: ['T3', 'T1', 'T2'].map((t) => [t, p.porTurno[t], pc(p.porTurno[t])]), tot: ['Total', p.total, p.total ? 1 : null] }] });
  }
  if (aba === 'bases') blocos.push({ k: 'tab', t: 'Base a base', busca: 'base, segmento, grupo ou doca', cols: [['Base de destino', 't'], ['Segmento', 't'], ['Grupo de embarque', 't'], ['Doca', 't'], ['No piso', 'n', { barra: true }], ['Ensacado', 'n'], ['Solto', 'n'], ['Sacas', 'n', { dica: 'Saca com pacotes de várias bases aparece em cada uma; no Total ela conta uma vez' }], ['Até 12 h', 'n'], ['12 a 24 h', 'n'], ['Mais de 24 h', 'n'], ['Com problema', 'n'], ['Não processado', 'n'], ['Parado desde', 'dh']],
    l: bases.map((b) => [nome(b.b), seg.get(G.chave(b.b)) || '', b.g, G.doca(b.d), b.n, b.e, b.s, b.sacas, ...Fs(b.f), b.prob, b.sem, texto(b.velha)]), tot: ['Total', '', '', '', p.total, e, s, p.sacas, ...Fs(p.faixas), p.problema, p.semProc, texto(velha)] });
  return { aba, abas: [['geral', 'Visão geral'], ['bases', 'Base a base'], ['lista', 'Pacote a pacote']], frase: p.total ? `${plural(p.total, 'pacote processado', 'pacotes processados')} e ainda no piso: ${fmt(e)} em ${plural(p.sacas, 'saca', 'sacas')} e ${fmt(s)} soltos.${maior ? ` O maior volume é ${maior.g}, com ${fmt(maior.n)}.` : ''}` : 'Nada parado no piso agora.', cards, blocos,
    fontes: [[falta ? `${(100 * razao(p.conferidas, p.total)).toFixed(1).replace('.', ',')}% conferidos no JMS` : 'Tudo conferido no JMS', falta ? 'ler' : '']],
    notas: ['**No piso:** passou pelo sorter, por uma saca, pelos DWS 1 a 8 ou pelo rejeito manual e não tem carregamento depois, nem do pacote nem da saca em que está. Cada pacote conta uma vez.', '**Ensacado** é o que está num lote BR; **solto**, o que não está em nenhum. Os dois somam o piso.', '**Parado desde:** o último processamento aqui, não a chegada. Pacote parado há mais de 12 horas é procurado no histórico completo do JMS, em todas as bases, e de novo a cada hora: se já apareceu em outra base, sai do piso.', '**Chegou e não foi processado** teve descarga aqui e ainda não passou por nenhum processamento. **Saiu sem bipe de carregamento** apareceu em outra base sem ter sido carregado aqui. Os dois ficam fora da conta do piso e têm lista própria em Pacote a pacote.', '**Grupo de embarque e doca:** os mesmos da Composição do recebimento. **Próxima saída:** a viagem seguinte do grupo no JMS, a mesma do Plano de docas; em vermelho, passou da hora e ainda não saiu.', '**Saca** com pacotes de dois grupos conta uma vez em cada grupo, por isso a coluna de sacas pode somar mais que o total.'] };
}
const br = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : '');
module.exports = { nome: 'piso', periodo: { vivo: true }, direto, juntar, montar };
