'use strict';
/* PISO, remessa por remessa: o que foi processado e não foi expedido, o que saiu sem bipe de carregamento e o que chegou e ainda não foi processado.
   As listas são as que o motor.js guardou (pend:<dia>); aqui só se filtra, ordena, desenha e leva para o Excel. Linhas: ver somarPiso, em calculo.js. */
globalThis.PisoLista = (() => {
const H = 3600e3, fmt = (n) => Math.round(n || 0).toLocaleString('pt-BR'), p2 = (n) => String(n).padStart(2, '0'), POR_PAGINA = 100;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dh = (ms) => { if (!ms) return '—'; const d = new Date(ms); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; }, serial = (ms) => (ms ? (ms - new Date(ms).getTimezoneOffset() * 6e4) / 864e5 + 25569 : null);
const TIPO = { saca: 'Ensacada', sor: 'Sorter, sem saca', dws: 'Manual (DWS)', rej: 'Rejeito manual', des: 'Sem processamento' }, QUANDO = ['hoje', 'ontem', 'anteontem'];
const BIPE = { 'Digitalização de descarga': 'Descarga', 'Encomenda inserida em lote': 'Ensacada', 'bipe de pacote problemático': 'Pacote problemático', 'Chegadas ao centro': 'Chegada ao centro', 'Digitalização de carregamento': 'Carregamento', 'bipe de expedição': 'Expedição',
  'Coleta de chegadas': 'Chegada na base', 'bipe de recebimento': 'Recebimento na base', 'assinatura de encomenda': 'Entregue (assinatura)', 'bipe de saída para entrega': 'Saída para entrega', 'Entrada no galpão de pacote não expedido': 'Entrada no galpão', 'Remover guia do pacote': 'Tirada da saca' };
const bipe = (t) => BIPE[t] || t || '', motivo = (t) => String(t || '').replace(/[\u3400-\u9fff\uff00-\uffef]+/g, ' ').replace(/\.+/g, ' ').replace(/[,\s]+/g, ' ').trim();
const parada = (ms, agora) => { const h = Math.max(0, Math.floor((agora - ms) / H)); return h < 48 ? h + ' h' : Math.floor(h / 24) + ' dias'; };
let el, op, dados = null, visao = 'piso', busca = '', tipo = '', lote = '', quando = '', grupo = '', sit = '', ordem = null, desce = false, pag = 0, lendo = false, denovo = false, em = 0;

/** listas guardadas -> linhas prontas, cada uma com o texto em que a busca procura */
async function carregar() {
  if (lendo) { denovo = true; return; } lendo = true;
  try {
    // o servidor já traz a lista pronta e conferida; só o aparelho com horário de turno próprio usa a que ele mesmo montou
    let pronta = op.prontas ? await op.prontas() : null; if (pronta === undefined) { if (dados) return; if (!op.Guarda) { setTimeout(carregar, 5000); return; } pronta = null; }
    const listas = {}; if (!pronta) for (const k of await op.Guarda.chaves('pend:')) { const l = await op.Guarda.ler(k); if (l && l.v === PEND) listas[k.slice(5)] = l; }
    const agora = pronta ? pronta.em : Date.now(), piso = [], des = [], fora = [], bases = new Map(), de = (b) => { let x = bases.get(b); if (!x) { const [g, d] = op.docaDe(b); bases.set(b, (x = { base: b || 'não informado', grupo: g, doca: op.nomeDoca(d), seg: op.segDe(b) })); } return x; };
    for (const { idade, l } of pronta ? pronta.piso : linhasPiso(listas, op.hoje(), agora)) for (const [b, ms, t, saca, conf, dest, ult, o = {}] of l) {
      const c = o.c || [], f = o.f || [], p = o.p || [], x = { b, ms, tipo: t, saca, conf, ult, idade, conta: o.q || '', cheg: c[0] || 0, veic: c[1] || '', de: c[2] || '', fim: f[0] || ult, bipe: f[1] ? bipe(f[1]) : t === 'saca' ? 'Ensacada' : 'Descarga', prob: motivo(p[0]), pem: p[1] || 0, ...de(dest) };
      (t === 'des' ? des : piso).push(x);
    }
    for (const [i, x] of pronta ? pronta.fora : Object.keys(listas).flatMap((d) => listas[d].fora.filter(semCarga).map((y) => [idadeDe(d, op.hoje()), y]))) fora.push({ b: x[0], fim: x[1], bipe: bipe(x[2]), onde: x[3], ms: x[4], ult: x[4], tipo: x[5], saca: x[6], conta: x[8] || '', idade: i, ...de(x[7]) });
    const m = new Map(); for (const x of piso) { if (x.tipo !== 'saca') continue; const s = m.get(x.saca); if (!s) m.set(x.saca, { ...x, b: x.saca, n: 1, ini: x.ms, fim: x.ms, bases: new Set([x.base]) }); else { s.n++; s.bases.add(x.base); if (x.ms < s.ini) s.ini = x.ms; if (x.ms > s.fim) s.fim = x.ms; if (x.ult > s.ult) s.ult = x.ult; } }
    const sacas = [...m.values()].map((s) => (s.bases.size > 1 ? { ...s, base: `${s.base} e mais ${s.bases.size - 1}` } : s)); dados = { piso, sacas, des, fora }; em = Date.now();
  } finally { lendo = false; if (denovo) { denovo = false; setTimeout(carregar, 5000); } }
  pintar();
}

// ---------- colunas ----------
const COL = {
  b: ['Remessa', (x) => x.b, 20], tipo: ['Como foi processada', (x) => TIPO[x.tipo], 20], saca: ['Lote (saca)', (x) => x.saca, 20], emb: ['Ensacada ou solta', (x) => (x.tipo === 'saca' ? 'Ensacada' : 'Solta'), 12], br: ['Lote (saca)', (x) => x.b, 20], n: ['Remessas no piso', (x) => x.n, 12, 'n'], ini: ['1ª ensacada em', (x) => x.ini, 14, 'h'], fimS: ['Última ensacada em', (x) => x.fim, 14, 'h'], ms: ['Processada em', (x) => x.ms, 14, 'h'], cheg: ['Chegou em', (x) => x.cheg, 14, 'h'], parada: ['Parada há', (x) => x.ult, 10, 'p'], conta: ['Conta', (x) => x.conta, 26],
  veic: ['Veículo', (x) => x.veic, 18], de: ['Parada anterior', (x) => x.de, 18], base: ['Base de destino', (x) => x.base, 18], grupo: ['Grupo de embarque', (x) => x.grupo, 20], doca: ['Doca', (x) => x.doca, 8], seg: ['Segmento', (x) => x.seg, 12],
  fim: ['Último bipe em', (x) => x.fim, 14, 'h'], bipe: ['Último bipe', (x) => x.bipe, 20], prob: ['Problema registrado', (x) => x.prob, 34], conf: ['Conferida no JMS', (x) => x.conf, 16, 'c'], saiu: ['Saiu: 1º bipe fora em', (x) => x.fim, 16, 'h'], qual: ['Bipe que mostrou', (x) => x.bipe, 22], onde: ['Onde', (x) => x.onde, 20]
};
const VISAO = {
  piso: { nome: 'No piso', cols: ['b', 'emb', 'saca', 'tipo', 'ms', 'parada', 'base', 'grupo', 'doca', 'conta', 'cheg', 'veic', 'de', 'bipe', 'fim', 'prob', 'conf'], ordem: 'parada', nota: 'Processada aqui e sem nenhum bipe de saída depois. As processadas há mais de 12 horas são conferidas uma a uma no histórico completo do JMS, em todas as bases, e de novo a cada hora; as mais novas valem pelos bipes do CGE, lidos ao vivo.' },
  sacas: { nome: 'Sacas no piso', cols: ['br', 'n', 'base', 'grupo', 'doca', 'ini', 'fimS', 'parada'], ordem: 'parada', nota: 'Cada lote BR com pelo menos uma remessa ainda no piso. O número é o de remessas dele que estão no piso; a saca sai daqui quando é carregada.' },
  fora: { nome: 'Saiu sem bipe de carregamento', cols: ['b', 'tipo', 'ms', 'base', 'grupo', 'doca', 'saca', 'conta', 'saiu', 'qual', 'onde'], ordem: 'saiu', nota: 'Processada aqui, sem bipe de carregamento no CGE, mas com bipe posterior de expedição ou em outra base: já não está no piso.' },
  des: { nome: 'Chegou e não foi processada', cols: ['b', 'cheg', 'parada', 'base', 'grupo', 'doca', 'conta', 'veic', 'de', 'bipe', 'fim', 'prob', 'conf'], ordem: 'parada', nota: 'Teve descarga aqui e ainda não passou por sorter, saca, DWS ou rejeito, nem foi carregada. Não entra na conta do piso.' }
};
function filtradas() {
  const q = busca.trim().toUpperCase().split(/[\s,;]+/).filter(Boolean), alvo = (x) => [x.b, x.saca, x.veic, x.base, x.de, x.conta, x.onde].join(' ').toUpperCase();
  const l = dados[visao].filter((x) => (visao === 'sacas' || !tipo || x.tipo === tipo) && (visao !== 'piso' || !lote || (x.tipo === 'saca') === (lote === 'saca')) && (!quando || (quando === '3' ? x.idade > 2 : String(x.idade) === quando)) && (!grupo || x.grupo === grupo) && (!sit || (sit === 'prob' ? x.prob : sit === 'conf' ? x.conf : !x.conf)) && (!q.length || (q.length > 1 && q.every((t) => /^[A-Z]{0,3}\d{8,}$/.test(t)) ? q.includes(x.b) || q.includes(x.saca) : (() => { const a = alvo(x); return q.every((t) => a.includes(t)); })())));
  const k = ordem || VISAO[visao].ordem, f = COL[k][1], s = desce ? -1 : 1; return l.sort((a, b) => { const x = f(a), y = f(b); return x < y ? -s : x > y ? s : 0; });
}
const mostra = (k, x, agora) => { const [, f, , t] = COL[k], v = f(x); return t === 'h' ? dh(v) : t === 'p' ? parada(v, agora) : t === 'c' ? (v ? `<span class="tag ok">${dh(v)}</span>` : '<span class="tag">pelo bipe</span>') : t === 'n' ? fmt(v) : k === 'emb' ? `<span class="tag ${x.tipo === 'saca' ? 'emb' : 'sol'}">${v}</span>` : k === 'tipo' ? `<span class="tag t-${x.tipo}">${TIPO[x.tipo]}</span>` : k === 'prob' ? (v ? `<span class="tag s1" title="${esc(v)}, ${dh(x.pem)}">${esc(v)}</span>` : '—') : k === 'grupo' ? `${esc(v)}` : esc(v || '—'); };

// ---------- desenho ----------
const opcoes = (l, v) => l.map(([k, n]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(n)}</option>`).join('');
function esqueleto() {
  el = document.createElement('section'); el.className = 'card s12 lp';
  el.innerHTML = `<h2>Remessa por remessa <small class="t"></small><span class="fim2"><button type="button" class="bt" data-x="xls">${window.Icone('planilha')}Baixar lista completa</button></span></h2>
<div class="turnos vis" role="group" aria-label="Lista"></div>
<div class="campos"><label class="lg">Procurar<input type="search" data-f="busca" placeholder="remessa, saca, veículo, base ou conta" autocomplete="off"></label><label>Ensacada ou solta<select data-f="lote"></select></label><label>Como foi processada<select data-f="tipo"></select></label><label>Processada<select data-f="quando"></select></label><label>Grupo de embarque<select data-f="grupo"></select></label><label>Situação<select data-f="sit"></select></label></div>
<div class="q alta"><table><thead><tr></tr></thead><tbody></tbody></table></div><div class="pe"><span class="t2" role="status"></span><span class="pg"><button type="button" class="bt" data-x="ant">Anteriores</button><button type="button" class="bt" data-x="prox">Próximas</button></span></div><p class="nota"></p>`;
  let t = 0; el.addEventListener('input', (e) => { const f = e.target.dataset.f; if (!f) return; const v = e.target.value; if (f === 'busca') busca = v; else if (f === 'tipo') tipo = v; else if (f === 'lote') lote = v; else if (f === 'quando') quando = v; else if (f === 'grupo') grupo = v; else sit = v; pag = 0; clearTimeout(t); t = setTimeout(pintar, f === 'busca' ? 200 : 0); });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const v = b.dataset.v, k = b.dataset.k, x = b.dataset.x; if (v) { visao = v; ordem = null; desce = false; pag = 0; if (v === 'des') tipo = ''; } else if (k) { desce = (ordem || VISAO[visao].ordem) === k ? !desce : false; ordem = k; pag = 0; } else if (x === 'ant') pag--; else if (x === 'prox') pag++; else if (x === 'xls') return void excel(b);
    pintar(); if (x) el.querySelector('.q').scrollTop = 0;
  });
}
const troca = (e, h) => { if (e.__h !== h) { e.innerHTML = h; e.__h = h; } };
function pintar() {
  if (!el) return; const q = (s) => el.querySelector(s); troca(q('.vis'), Object.entries(VISAO).map(([k, v]) => `<button type="button" data-v="${k}" aria-pressed="${k === visao}">${v.nome}${dados ? ` <small>${fmt(dados[k].length)}</small>` : ''}</button>`).join(''));
  if (!dados) { q('.t2').textContent = 'Lendo as listas…'; return; } const V = VISAO[visao], l = filtradas(), n = Math.max(1, Math.ceil(l.length / POR_PAGINA)); pag = Math.min(Math.max(0, pag), n - 1); const agora = Date.now(), k0 = ordem || V.ordem;
  const gs = [...new Set(dados[visao].map((x) => x.grupo))].sort((a, b) => a.localeCompare(b, 'pt-BR')); if (grupo && !gs.includes(grupo)) gs.unshift(grupo);
  troca(q('[data-f=tipo]'), opcoes([['', 'Todas'], ...Object.entries(TIPO).filter(([k]) => k !== 'des')], tipo)); troca(q('[data-f=quando]'), opcoes([['', 'Qualquer dia'], ['0', 'Hoje'], ['1', 'Ontem'], ['2', 'Anteontem'], ['3', 'Antes disso']], quando)); troca(q('[data-f=grupo]'), opcoes([['', 'Todos'], ...gs.map((g) => [g, g])], grupo)); troca(q('[data-f=sit]'), opcoes([['', 'Todas'], ['prob', 'Com problema registrado'], ['conf', 'Conferidas no histórico'], ['bipe', 'Só pelos bipes de hoje']], sit));
  troca(q('[data-f=lote]'), opcoes([['', 'As duas'], ['saca', 'Ensacada (lote BR)'], ['solto', 'Solta']], lote)); q('[data-f=lote]').closest('label').hidden = visao !== 'piso'; q('[data-f=tipo]').closest('label').hidden = visao === 'des' || visao === 'sacas'; q('[data-f=sit]').closest('label').hidden = visao === 'fora' || visao === 'sacas';
  troca(q('thead tr'), V.cols.map((k, i) => `<th class="tx"${k === k0 ? ` aria-sort="${desce ? 'descending' : 'ascending'}"` : ''}><button type="button" data-k="${k}">${COL[k][0]}${k === k0 ? (desce ? ' ↓' : ' ↑') : ''}</button></th>`).join(''));
  troca(q('tbody'), l.slice(pag * POR_PAGINA, (pag + 1) * POR_PAGINA).map((x) => `<tr>${V.cols.map((k) => `<td class="tx">${mostra(k, x, agora)}</td>`).join('')}</tr>`).join('') || `<tr><td class="tx" colspan="${V.cols.length}">Nada com esses filtros.</td></tr>`);
  q('.t2').textContent = l.length ? `${fmt(pag * POR_PAGINA + 1)} a ${fmt(Math.min(l.length, (pag + 1) * POR_PAGINA))} de ${fmt(l.length)}${l.length < dados[visao].length ? ` · ${fmt(dados[visao].length)} sem filtro` : ''}` : ''; q('[data-x=ant]').disabled = !pag; q('[data-x=prox]').disabled = pag >= n - 1; q('.t').textContent = `às ${dh(em).slice(6)}`; q('.nota').textContent = V.nota;
}

// ---------- Excel: as listas inteiras, sem filtro ----------
async function excel(bt) {
  bt.disabled = true; const rotulo = bt.innerHTML; bt.textContent = 'Montando…';
  try {
    await carregar(); await window.comExcel(); const wb = livro(new globalThis.ExcelJS.Workbook());
    op.entregar(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `piso-${op.hoje()}-${dh(Date.now()).slice(6).replace(':', 'h')}.xlsx`);
  } catch (e) { op.erro('A lista não saiu: ' + e.message + '.'); } finally { bt.disabled = false; bt.innerHTML = rotulo; }
}
function livro(wb) {
  const cinza = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF1F5' } }, agora = Date.now();
  for (const [k, V] of Object.entries(VISAO)) {
    const cols = V.cols.concat('seg'), que = k === 'sacas' ? 'sacas' : 'remessas', ws = wb.addWorksheet(V.nome.slice(0, 31), { views: [{ state: 'frozen', xSplit: 1, ySplit: 2, showGridLines: false }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    cols.forEach((c, i) => { const [, , w, t] = COL[c], col = ws.getColumn(i + 1); col.width = w; col.font = { size: 10 }; if (t === 'h' || t === 'c') col.numFmt = 'dd/mm/yyyy\\ hh:mm'; if (t === 'p') col.numFmt = '#,##0.0'; });
    ws.addRow([`${V.nome}: ${fmt(dados[k].length)} ${que} · MG CGE · ${dh(em)}`]).height = 24; ws.addRow(cols.map((c) => (c === 'parada' ? 'Parada há (horas)' : COL[c][0]))).height = 30; const s = COL[V.ordem][1], l = dados[k].slice().sort((a, b) => s(a) - s(b));
    for (const x of l) ws.addRow(cols.map((c) => { const [, f, , t] = COL[c], v = f(x); return t === 'h' || t === 'c' ? serial(v) : t === 'p' ? Math.round((agora - v) / H * 10) / 10 : v || null; }));
    ws.getCell(1, 1).font = { size: 14, bold: true, color: { argb: 'FF2B3035' } }; for (let i = 1; i <= cols.length; i++) Object.assign(ws.getCell(2, i), { font: { size: 10, bold: true, color: { argb: 'FF5F656D' } }, fill: cinza, alignment: { vertical: 'middle', wrapText: true } }); ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2 + l.length, column: cols.length } };
  }
  return wb;
}
return {
  /** o = { Guarda, prontas, docaDe, nomeDoca, segDe, hoje, entregar, erro }. prontas() = a lista do servidor (Jms.piso), null = usar a deste aparelho, undefined = não veio agora. Sem Guarda (módulo Piso), só a do servidor */
  montar(o) { op = o; if (!el) { esqueleto(); pintar(); } if (!dados || Date.now() - em > 15000) carregar(); return el; },
  mudou() { if (el && el.isConnected && Date.now() - em > (op.prontas ? 45000 : 10000)) carregar(); },
  /** de um clique em outro lugar da página */
  abrir(v, g = '', emb = '', s = '') { visao = v; grupo = g; lote = emb; sit = s; quando = busca = tipo = ''; pag = 0; ordem = null; desce = false; if (el) el.querySelector('[data-f=busca]').value = ''; pintar(); }
};
})();
