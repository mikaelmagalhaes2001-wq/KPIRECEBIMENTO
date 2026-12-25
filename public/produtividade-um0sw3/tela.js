// Produtividade · CGE: a tela. Só desenha o que o motor.js guardou; é a mesma da extensão, mais o token colado à mão e a planilha do sorter.
const $ = (s) => document.querySelector(s);
const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
const p2 = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const hh = (ms) => { const d = new Date(ms); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}h`; };
const dh = (ms) => { const d = new Date(ms); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
let aba = 'prod', snap = null, prog = null;
let TURNOS = { t1: 6, t2: 13, t3: 22 };
const COR = { a: '#e60012', b: '#f2f2f2', c: '#9a9a9a', d: '#ff8a3d', e: '#ff6b78' };


const ZH = { 'Grupo de embarque': '装车组', 'Doca': '月台', 'ID do veículo': '任务单号', 'Parada anterior': '上一站', 'Próxima parada': '下一站', '1º bipe': '首次扫描', 'Último bipe': '末次扫描', 'Segmento': '段码', 'Base de destino': '目的网点', 'PISO AGORA por segmento': '按段码的当前库存', 'Piso do dia por segmento': '按段码的当日库存', 'Turnos': '班次', 'Configuração': '设置', 'Dia operacional': '作业日', 'Dia completo': '全天', 'Horário dos turnos': '班次时间', 'Dia': '日期', 'Salvar turnos': '保存班次', 'Início': '开始', 'Fim': '结束', 'Turnos por dia operacional': '按作业日的班次', 'Situação': '状态', 'Produtividade': '生产力', 'Recebimento': '收货', 'Produção': '生产', 'Expedição': '发货', 'Piso': '地面库存', 'Recebido': '已收货', 'Produção total': '总产量', 'PRODUÇÃO TOTAL': '总产量',
  'Expedido (carregado)': '已发货(装车)', 'Carregado': '已装车', 'Já carregados': '已装车', 'Remessas': '运单', 'Sacas': '包', 'Sacas (etiqueta BR)': '包(BR标签)', 'Por turno': '按班次', 'Hora a hora': '按小时', 'Hora': '小时',
  'Total': '总计', 'Turno': '班次', 'Volume': '数量', 'Conta': '账号', 'Por conta (12 maiores)': '按账号(前12)', 'Resumo': '摘要', 'Indicador': '指标', 'Valor': '数值', 'Tipo': '类型', 'Aplicar': '应用', 'De': '从', 'Até': '至',
  'Hoje': '今天', 'Ontem': '昨天', 'Últimas 6 h': '最近6小时', 'Sorter': '分拣机', 'Rejeito do sorter': '分拣机退件', 'Rej. sorter': '分拣退件', 'Processamento manual': '人工处理', 'Manual': '人工', 'Rejeito manual': '人工退件', 'Rej. manual': '人工退件',
  'Sorter (sem rejeito)': '分拣机(不含退件)', 'Por tipo': '按类型', 'Produção por hora e por tipo': '按小时和类型的产量', 'Recebido por hora': '每小时收货', 'Carregado por hora': '每小时装车', 'Piso por hora do processamento': '按处理小时的地面库存',
  'Recebido × Produzido × Carregado por hora': '每小时 收货×生产×装车', 'Piso (processado, sem carregar)': '地面库存(已处理未装车)', 'Em saca (sorter/ensacamento)': '入包(分拣/建包)', 'Processamento manual (DWS 1–8)': '人工处理(DWS 1–8)',
  'Contas do processamento manual': '人工处理账号', 'Contas do rejeito manual': '人工退件账号', 'Por turno do processamento': '按处理班次', 'Produção': '生产', '%': '%' };
function traduzir(raiz) {
  raiz.querySelectorAll('h1,h2,th,.kpi small,nav button,label,#selT button,.leg span,td:first-child').forEach((e) => {
    if (e.querySelector('.zh') || e.tagName === 'TD' && e.parentElement.classList.contains('tot') && !ZH[e.textContent.trim()]) return;
    const nodo = [...e.childNodes].find((n) => n.nodeType === 3 && ZH[n.textContent.trim()]);
    if (!nodo) return;
    const z = document.createElement('small'); z.className = 'zh'; z.textContent = ZH[nodo.textContent.trim()];
    nodo.after(z);
  });
}
// ---------- janela ----------
function dia0(off = 0) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + off); return d.getTime(); }
// Dia operacional D: T3 começa na noite de D-1 e termina de manhã em D; depois vêm T1 e T2.
const isoDia = (ms) => loc(ms).slice(0, 10);
function diaAtualOp() { const d = new Date(); if (d.getHours() >= TURNOS.t3) d.setDate(d.getDate() + 1); return isoDia(d.getTime()); }
function janelaTurno(dia, t) {
  const em = (h, off = 0) => { const d = new Date(dia + 'T00:00'); d.setDate(d.getDate() + off); d.setHours(h); return d.getTime(); };
  if (t === 't1') return [em(TURNOS.t1), em(TURNOS.t2)];
  if (t === 't2') return [em(TURNOS.t2), em(TURNOS.t3)];
  if (t === 't3') return [em(TURNOS.t3, -1), em(TURNOS.t1)];
  return [em(TURNOS.t3, -1), em(TURNOS.t3)];            // dia completo: T3 + T1 + T2
}
const turnoDe = (ms) => { const h = new Date(ms).getHours(); return h >= TURNOS.t1 && h < TURNOS.t2 ? 'T1' : h >= TURNOS.t2 && h < TURNOS.t3 ? 'T2' : 'T3'; };
const diaOpDe = (ms) => { const d = new Date(ms); if (d.getHours() >= TURNOS.t3) d.setDate(d.getDate() + 1); return isoDia(d.getTime()); };
const br = (iso) => iso.split('-').reverse().join('/');
const faixaTurno = (t) => { const i = { T1: [TURNOS.t1, TURNOS.t2], T2: [TURNOS.t2, TURNOS.t3], T3: [TURNOS.t3, TURNOS.t1] }[t]; return `${p2(i[0])}h–${p2(i[1])}h`; };

// Seleção do topo (dia no calendário + turno): vale para todas as abas.
let selDia = '', selT = 'dia';
function mostrarSel() {
  $('#dia').value = selDia;
  document.querySelectorAll('#selT button').forEach((b) => b.classList.toggle('pri', b.dataset.t === selT));
  $('#periodo').textContent = selDia ? janelaTurno(selDia, selT).map(dh).join(' → ') : '';
}
// A tela mostra na hora o que já está guardado do dia; o turno é só um filtro em cima disso.
let dia = null, hist = null, pisoAgora = null;
// Segmento pela base de destino (lista do usuário em segmentos.js): cada base é um segmento.
const segDe = (b) => (globalThis.SEGMENTO_DA_BASE || {})[String(b).replace(/\s+/g, ' ').trim()] || 'sem segmento';
function tabelaSegmento(porBase) {
  if (!porBase) return '<div class="nota">Este dia foi guardado antes de existir o segmento; só o número total está disponível.</div>';
  const l = Object.entries(porBase).sort((a, b) => b[1] - a[1]), tot = l.reduce((x, [, n]) => x + n, 0);
  if (!tot) return '<div class="nota">Nada no piso.</div>';
  return `<div style="max-height:520px;overflow:auto">${tabela(['Segmento', 'Base de destino', 'Volume', '%'], l.map(([b, n]) => [segDe(b), b || 'destino não informado', n, (100 * n / tot).toFixed(1).replace('.', ',') + '%']), ['Total', `${fmt(l.length)} bases`, tot, '100%'])}</div>`;
}
// Grupo de embarque e doca pela base (plano de docas, em docas.js).
const docaDe = (b) => (globalThis.DOCA_DA_BASE || {})[String(b).replace(/\s+/g, ' ').trim()] || ['Fora do plano de docas', '—'];
const nomeDoca = (d) => d === '05,06,07,08' ? '5 a 8' : d.replace('-', ' e ');
const ordemDoca = (d) => parseInt(d, 10) || 999;
function tabelasEmbarque(porBase, quando) {
  if (!porBase) return '';
  const tot = Object.values(porBase).reduce((x, n) => x + n, 0);
  if (!tot) return '';
  const pct = (n) => (100 * n / tot).toFixed(1).replace('.', ',') + '%';
  const grupos = new Map(), docas = new Map();
  for (const [b, n] of Object.entries(porBase)) {
    const [g, d] = docaDe(b);
    let x = grupos.get(g); if (!x) grupos.set(g, (x = { d, n: 0 })); x.n += n;
    let y = docas.get(d); if (!y) docas.set(d, (y = { g: new Set(), n: 0 })); y.g.add(g); y.n += n;
  }
  const tg = tabela(['Grupo de embarque', 'Doca', 'Volume', '%'], [...grupos].sort((a, b) => b[1].n - a[1].n).map(([g, x]) => [g, nomeDoca(x.d), x.n, pct(x.n)]), ['Total', '', tot, '100%']);
  const td = tabela(['Doca', 'Grupo de embarque', 'Volume', '%'], [...docas].sort((a, b) => ordemDoca(a[0]) - ordemDoca(b[0])).map(([d, y]) => [nomeDoca(d), [...y.g].sort().join(' · '), y.n, pct(y.n)]), ['Total', '', tot, '100%']);
  return `<h2 style="margin-top:14px">${quando} por grupo de embarque</h2>${tg}<h2 style="margin-top:14px">${quando} por número de doca</h2>${td}`;
}
function telaPisoAgora() {
  const p = pisoAgora;
  if (!p) return '<div class="card"><h2>PISO AGORA</h2>Ainda sem conferência. Primeiro os últimos 3 dias são lidos, depois cada remessa é conferida no JMS.</div>';
  const falta = p.total - p.conferidas, rotulo = ['Processado hoje', 'Processado ontem', 'Processado anteontem'];
  return `<div class="card" style="border-color:#e60012"><h2>PISO AGORA · parado sem bipe de carregamento (conferido ${new Date(p.at).toLocaleTimeString('pt-BR').slice(0, 5)})</h2>
    <div class="kpis">${kpi('PISO AGORA', p.total, falta ? `${fmt(falta)} ainda aguardando conferência: o número tende a cair` : 'todas conferidas no JMS')}${p.porDia.map((d) => kpi(rotulo[d.idade], d.n, br(d.dia))).join('')}</div>
    ${tabela(['Origem', 'Volume'], [['Em saca (sorter/ensacamento)', p.porTipo.saca], ['Processamento manual (DWS 1–8)', p.porTipo.dws], ['Rejeito manual', p.porTipo.rej]], ['Total', p.total])}
    ${tabelasEmbarque(p.porBase, 'PISO AGORA')}<h2 style="margin-top:14px">PISO AGORA por segmento</h2>${tabelaSegmento(p.porBase)}
    <div class="nota">${fmt(p.sacas)} sacas diferentes. Considera o que foi processado hoje, ontem e anteontem; mais antigo que isso fica fora.${p.faltamDias.length ? ` FALTA LER: ${p.faltamDias.map(br).join(', ')} (o número ainda está incompleto).` : ''}</div></div>`;
}
function filtrar(d, t) {
  if (!d || t === 'dia') return d;
  const T = t.toUpperCase(), horas = d.horas.filter((h) => turnoDe(h) === T), soma = (f) => horas.reduce((x, h) => x + (f(h) || 0), 0);
  const bl = (b) => ({ ...b, viagens: b.viagens && b.viagens.filter((v) => turnoDe(v[3]) === T), total: soma((h) => b.horas[h].n), remessas: soma((h) => b.horas[h].rem), sacas: soma((h) => b.horas[h].sac), contas: b.contasT[T] });
  const p = d.prod, v = (c) => soma((h) => p.horas[h][c]), [ini, fim] = janelaTurno(d.dia, t);
  const prod = { ...p, sorterNormal: v('sorter'), rejSorter: v('rejSorter'), sorterTotal: v('sorter') + v('rejSorter'), bloqueio: v('blk'), manual: v('manual'), rejManual: v('rejManual'), total: v('total') };
  const piso = { ...bl(d.piso), porBase: d.piso.porBaseT && d.piso.porBaseT[T], tipo: d.piso.tipoT[T], sacas: d.piso.sacasT[T], processados: d.piso.procT[T] };
  return { ...d, ini, fim, horas, rec: bl(d.rec), car: bl(d.car), piso, prod, manualDet: { dws: bl(d.manualDet.dws), rej: bl(d.manualDet.rej) } };
}
async function carregarDia() {
  let d = selDia ? await Guarda.ler('dia:' + selDia) : null;
  if (d && d.turnosKey !== `${TURNOS.t1}-${TURNOS.t2}-${TURNOS.t3}`) d = null;
  dia = d; snap = filtrar(d, selT);
  if (aba !== 'cfg') desenhar();
  status();
}
async function aplicar() {
  mostrarSel();
  if (!selDia) return;
  if (janelaTurno(selDia, selT)[0] >= Date.now()) { dia = snap = null; desenhar(); status(); return; }
  await Guarda.gravar({ cfgJanela: { dia: selDia, sel: selT } });
  $('#aviso').textContent = '';
  await carregarDia();
  pingar();
}
$('#dia').onchange = (e) => { selDia = e.target.value; aplicar(); };
$('#dia').onclick = (e) => { try { e.target.showPicker(); } catch (_) {} };     // abre o calendário em qualquer ponto do campo
document.querySelectorAll('#selT button').forEach((b) => (b.onclick = () => { selT = b.dataset.t; aplicar(); }));
function cartoesTurno(s) {
  const campo = { prod: ['Produção', s.prod.turnos], rec: ['Recebido', s.rec.turnos], pro: ['Produção', s.prod.turnos], exp: ['Carregado', s.car.turnos], piso: ['Piso', s.piso.turnos] }[aba];
  if (!campo || selT !== 'dia') return '';
  return `<div class="kpis">${['T3', 'T1', 'T2'].map((t) => {
    const hs = s.horas.filter((h) => turnoDe(h) === t), f = falta(s, hs);
    return `<div class="kpi${f ? ' parc' : ''}"><small>${t} · ${faixaTurno(t)}</small><b>${f === 100 ? '…' : fmt(campo[1][t])}</b><span>${campo[0]}${f === 100 ? ': ainda não lido' : f ? ` até agora: falta ler ${f}% do turno` : hs.length ? '' : ': ainda não começou'}</span></div>`;
  }).join('')}</div>`;
}
/** quanto falta ler do JMS nessas horas, em % (0 = tudo lido) */
function falta(s, horas) {
  const n = horas.reduce((x, h) => x + ((s.falta && s.falta[h]) || 0), 0), tot = horas.reduce((x, h) => x + 3 * Math.min(6, Math.ceil((Math.min(s.aoVivo ? s.at : Infinity, h + 3600000) - h) / 600000)), 0);
  return n ? Math.min(100, Math.max(1, Math.floor(100 * n / Math.max(1, tot)))) : 0;
}
/** hora que ainda não foi lida por inteiro: marca nas tabelas e nos gráficos */
const lendo = (h) => !!(snap && snap.falta && snap.falta[h]);
const rotT = (t) => `${t} ${faixaTurno(t)}` + (snap && falta(snap, snap.horas.filter((h) => turnoDe(h) === t)) ? ' · falta ler' : '');
const rotHora = (h) => hh(h).replace(' ', '\u00a0') + (lendo(h) ? ' · falta ler' : '');

function telaTurnos(s) {
  const G = new Map();
  for (const t of horasDe(s)) {
    const k = diaOpDe(t) + '|' + turnoDe(t);
    const g = G.get(k) || { dia: diaOpDe(t), t: turnoDe(t), rec: 0, sorter: 0, rejSorter: 0, manual: 0, rejManual: 0, total: 0, car: 0, piso: 0 }; G.set(k, g);
    const p = s.prod.horas[t];
    g.rec += s.rec.horas[t].n; g.car += s.car.horas[t].n; g.piso += s.piso.horas[t].n;
    for (const c of ['sorter', 'rejSorter', 'manual', 'rejManual', 'total']) g[c] += p[c];
  }
  const ordem = { T3: 0, T1: 1, T2: 2 }, dias = [...new Set([...G.values()].map((g) => g.dia))].sort();
  const INDIC = [['Recebido', 'rec'], ['Sorter (sem rejeito)', 'sorter'], ['Rejeito do sorter', 'rejSorter'], ['Processamento manual', 'manual'], ['Rejeito manual', 'rejManual'], ['Produção total', 'total'], ['Carregado', 'car'], ['Piso', 'piso']];
  return dias.map((dia) => {
    const l = [...G.values()].filter((g) => g.dia === dia).sort((a, b) => ordem[a.t] - ordem[b.t]);
    const situacao = (g) => { if (falta(s, horasDe(s).filter((h) => diaOpDe(h) + turnoDe(h) === dia + g.t))) return 'falta ler parte do JMS'; const [a, b] = janelaTurno(dia, g.t.toLowerCase()); return a < s.ini || b > s.fim ? (b > Date.now() && a >= s.ini ? 'em andamento' : 'parcial') : 'completo'; };
    return `<div class="card"><h2>Dia operacional ${br(dia)}</h2><div class="kpis">${l.map((g) => `<div class="kpi"><small>${g.t} · ${faixaTurno(g.t)}</small><b>${fmt(g.total)}</b><span>produção · ${situacao(g)}</span></div>`).join('')}</div>
      ${tabela(['Indicador', ...l.map((g) => g.t), 'Total'], INDIC.map(([n, c]) => [n, ...l.map((g) => g[c]), l.reduce((x, g) => x + g[c], 0)]))}</div>`;
  }).join('') + '<div class="nota">T3 começa na noite do dia anterior e conta no dia em que termina. Turno "parcial" = a janela escolhida não cobre o turno inteiro. Para ver um dia inteiro, clique em Dia completo no topo.</div>';
}
function telaCfg() {
  const sel = (id) => `<select id="${id}">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${TURNOS[id] === h ? ' selected' : ''}>${p2(h)}:00</option>`).join('')}</select>`;
  return `<div class="card"><h2>Horário dos turnos</h2><p>T1 começa ${sel('t1')}</p><p>T2 começa ${sel('t2')}</p><p>T3 começa ${sel('t3')} (dia anterior)</p>
    <button class="pri" id="salvarT">Salvar turnos</button> <span id="msgT" class="nota"></span>
    <div class="nota">Cada turno termina quando o próximo começa; o T3 termina no início do T1.</div></div>
    <div class="card"><h2>Histórico neste navegador</h2>
    <p><label><input type="checkbox" id="cfgHist"> Ler e guardar também os últimos 30 dias</label></p>
    <div class="nota">A primeira carga leva horas e só anda com esta página aberta. Desligado, são lidos o dia escolhido, hoje e os 2 dias anteriores.</div>
    <p class="botoes"><button id="baixarCsv">Baixar CSV (Excel)</button><button id="baixarJson">Baixar JSON</button><button id="importar">Importar da extensão</button><input type="file" id="arqImp" accept=".json,application/json" hidden></p>
    <div class="nota">Importar: escolha o arquivo <b>historico-produtividade.json</b>, que a extensão grava em Downloads\\ProdutividadeCGE. Os dias fechados entram prontos, com o sorter.</div>
    <div id="msgH" role="status"></div></div>`;
}
function ligarCfg() {
  $('#salvarT').onclick = async () => {
    const n = { t1: +$('#t1').value, t2: +$('#t2').value, t3: +$('#t3').value };
    if (!(n.t1 < n.t2 && n.t2 < n.t3)) { $('#msgT').textContent = 'Os inícios precisam estar em ordem: T1 < T2 < T3.'; return; }
    TURNOS = n; await Guarda.gravar({ cfgTurnos: n }); await aplicar();
    desenhar(); $('#msgT').textContent = 'Turnos salvos.';
  };
  const msg = (m) => { const e = $('#msgH'); if (e) e.textContent = m; };
  Guarda.ler('cfgHist').then((v) => { $('#cfgHist').checked = !!v; });
  $('#cfgHist').onchange = async (e) => { await Guarda.gravar({ cfgHist: e.target.checked }); msg(e.target.checked ? 'Ligado. A leitura começa depois do dia escolhido e do dia de hoje.' : 'Desligado. O que já foi lido continua guardado.'); pingar(); };
  const baixar = async (tipo, mime) => {
    const r = await pedir('csv'); if (!r.dias) return msg('Ainda não há nenhum dia guardado.');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r[tipo]], { type: mime })); a.download = 'historico-produtividade.' + tipo; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000); msg(`${fmt(r.dias)} ${r.dias === 1 ? 'dia' : 'dias'} no arquivo.`);
  };
  $('#baixarCsv').onclick = () => baixar('csv', 'text/csv;charset=utf-8'); $('#baixarJson').onclick = () => baixar('json', 'application/json');
  $('#importar').onclick = () => $('#arqImp').click();
  $('#arqImp').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; msg('Lendo o arquivo…');
    try { const r = await pedir('importar', { texto: await f.text() }); msg(`${fmt(r.dias)} ${r.dias === 1 ? 'dia importado' : 'dias importados'}.` + (r.outroTurno ? ` ${fmt(r.outroTurno)} ficaram de fora: foram lidos com outro horário de turno.` : '')); }
    catch (x) { msg('Não importou: ' + x.message + '.'); }
  };
}
let larguraAntes = innerWidth, redesenho = 0;   // virou o celular ou mudou a janela: refaz os gráficos na largura nova
addEventListener('resize', () => { if (innerWidth === larguraAntes || aba === 'cfg') return; larguraAntes = innerWidth; clearTimeout(redesenho); redesenho = setTimeout(desenhar, 200); });
$('#agora').onclick = () => pingar();
document.querySelectorAll('#abas button').forEach((b) => (b.onclick = () => { aba = b.dataset.a; document.querySelectorAll('#abas button').forEach((x) => x.classList.toggle('on', x === b)); snap = filtrar(dia, selT); desenhar(); }));

// ---------- gráficos e tabelas ----------
/** largura do desenho dos gráficos: a da tela, para letra e barra não encolherem no celular */
const largura = () => Math.max(260, Math.min(1100, $('#conteudo').clientWidth - 54)), marcas = (n, W) => Math.ceil(n / Math.min(24, Math.floor(W / 42)));
function barras(horas, series, h = 220) {       // series: [{nome, cor, v:(hora)=>n}] empilhadas
  const W = largura(), pl = 46, pb = 28, pt = 8, n = Math.max(1, horas.length);
  const tot = horas.map((t) => series.reduce((s, x) => s + (x.v(t) || 0), 0)), mx = Math.max(1, ...tot), bw = (W - pl) / n, ev = marcas(n, W);
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = pt + ((h - pt - pb) * i) / 4; g += `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" stroke="#2a3142"/><text x="${pl - 6}" y="${y + 4}" text-anchor="end">${fmt(Math.round(mx * (1 - i / 4)))}</text>`; }
  horas.forEach((t, i) => {
    let y = h - pb; const x = pl + i * bw;
    const tip = `${hh(t)} — ` + series.map((s) => `${s.nome}: ${fmt(s.v(t))}`).join(' · ') + ` · total ${fmt(tot[i])}`;
    g += `<g><title>${esc(tip)}${lendo(t) ? ' · falta ler' : ''}</title>` + (lendo(t) ? `<rect x="${x}" y="${pt}" width="${bw}" height="${h - pt - pb}" fill="#ffffff" opacity=".07"/>` : '');
    for (const s of series) { const v = s.v(t) || 0, alt = ((h - pt - pb) * v) / mx; y -= alt; if (alt > 0) g += `<rect x="${x + bw * .1}" y="${y}" width="${bw * .8}" height="${alt}" fill="${s.cor}"/>`; }
    g += '</g>';
    if (i % ev === 0) g += `<text x="${x + bw / 2}" y="${h - 9}" text-anchor="middle">${new Date(t).getHours()}h</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${h}" width="100%">${g}</svg><div class="leg">${series.map((s) => `<span><i style="background:${s.cor}"></i>${esc(s.nome)}</span>`).join('')}</div>`;
}
const kpi = (t, v, s = '') => `<div class="kpi"><small>${esc(t)}</small><b>${fmt(v)}</b><span>${s}</span></div>`;
const tabela = (cab, linhas, totalLinha, cls = '') => `<table class="c${cab.length} ${cls}"><tr>${cab.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${linhas.map((l) => `<tr>${l.map((c, i) => `<td data-l="${esc(cab[i])}">${typeof c === 'number' ? fmt(c) : esc(c)}</td>`).join('')}</tr>`).join('')}${totalLinha ? `<tr class="tot">${totalLinha.map((c) => `<td>${typeof c === 'number' ? fmt(c) : esc(c)}</td>`).join('')}</tr>` : ''}</table>`;
const horasDe = (s) => (s.horas || []);
const porHora = (s, bloco) => tabela(['Hora', 'Total', 'Remessas', 'Sacas'], horasDe(s).map((t) => { const o = bloco.horas[t] || {}; return [rotHora(t), o.n || 0, o.rem || 0, o.sac || 0]; }), ['Total', bloco.total, bloco.remessas, bloco.sacas]);
const turnos = (b) => tabela(['Turno', 'Volume'], ['T3', 'T1', 'T2'].map((t) => [rotT(t), b.turnos[t]]));
const contas = (b) => tabela(['Conta', 'Volume'], (b.contas || []).map((c) => [c[0] || '—', c[1]]));
/** falta a planilha do sorter, ou a que foi importada não cobre o dia */
function avisoSorter(s) {
  const p = s.prod; if (p.sorterOk) return '';
  if (!p.sorterEm) return 'Falta a planilha do sorter: a produção mostra só o manual. Clique em "Planilha do sorter", no topo.';
  const [ini, fim] = janelaTurno(s.dia, 'dia'), hora = (ms) => dh(ms).slice(6).replace(':00', 'h'), falta = [];
  if (p.sorterDe >= ini + 3600000) falta.push(`das ${hora(ini)} às ${hora(p.sorterDe)}`);
  if (!s.aoVivo && p.sorterEm < fim) falta.push(`das ${hora(p.sorterEm)} às ${hora(fim)}`);
  return falta.length ? `A planilha do sorter deste dia não tem peças ${falta.join(' nem ')}. Se o sorter rodou nesse horário, importe também a planilha que falta.` : '';
}
const semSor = (s) => !s.prod.sorterOk && !s.prod.sorterEm;
const media = (n, s) => { const f = falta(s, s.horas); if (f) return `até agora: falta ler ${f}% do JMS`; const h = Math.max(1 / 60, (Math.min(s.fim, Date.now()) - s.ini) / 3600000); return fmt(Math.round(n / h)) + ' por hora'; };

// ---------- abas ----------
const hm = (ms) => `${p2(new Date(ms).getDate())}/${p2(new Date(ms).getMonth() + 1)} ${p2(new Date(ms).getHours())}:${p2(new Date(ms).getMinutes())}`;
function tabelaVeiculos(titulo, b, colParada) {
  if (!b.viagens) return '<div class="card"><h2>IDs dos veículos</h2><div class="nota">Este dia foi guardado antes de existir o ID do veículo. Ele será relido enquanto estiver escolhido.</div></div>';
  const com = b.viagens.filter((v) => v[0]), sem = b.viagens.find((v) => !v[0]);
  return `<div class="card"><h2>${titulo} · ${fmt(com.length)} veículos</h2><div style="max-height:520px;overflow:auto">${tabela(['ID do veículo', colParada, 'Remessas', 'Sacas', '1º bipe', 'Último bipe'],
    com.map((v) => [v[0], v[5] || '—', v[1], v[2], hm(v[3]), hm(v[4])]), null, 'veics')}</div>${sem ? `<div class="nota">Sem ID de veículo no bipe: ${fmt(sem[1])} remessas e ${fmt(sem[2])} sacas.</div>` : ''}</div>`;
}
/** de onde vem o recebido e o que não entrou, por turno (sempre do dia inteiro) */
function tabelaConf() {
  const c = dia && dia.rec.conf; if (!c || !c.sorter) return '';
  const l = (n, x) => [n, x.T3, x.T1, x.T2, x.T3 + x.T1 + x.T2];
  return `<div class="card"><h2>Conferência do recebido no dia</h2>${tabela(['Pela conta do 1º bipe', 'T3', 'T1', 'T2', 'Total'], [l('Sorter (EQUIPAMENTO CGE)', c.sorter), l('Coletor (pessoas)', c.coletor), l('Balança', c.bal)], l('Recebido', dia.rec.turnos))}
    ${tabela(['Para conferir', 'T3', 'T1', 'T2', 'Total'], [l('Recebido sem ID de veículo no bipe', c.semVeic), l('Fora da conta: já tinha chegado no dia anterior', c.repetidas), l('Bipes de descarga no JMS, com repetição', c.bipes)])}</div>`;
}
function bloco(titulo, s, b, cor, extra = '') {
  return `<div class="kpis">${kpi(titulo, b.total, media(b.total, s))}${kpi('Remessas', b.remessas)}${kpi('Sacas (etiqueta BR)', b.sacas)}${extra}</div>
  <div class="card"><h2>${esc(titulo)} por hora</h2>${barras(horasDe(s), [{ nome: 'Remessas', cor, v: (t) => (b.horas[t] || {}).rem }, { nome: 'Sacas', cor: COR.d, v: (t) => (b.horas[t] || {}).sac }])}</div>
  <div class="grid2"><div class="card"><h2>Por turno</h2>${turnos(b)}<h2 style="margin-top:14px">Por conta (12 maiores)</h2>${contas(b)}</div><div class="card"><h2>Hora a hora</h2>${porHora(s, b)}</div></div>`;
}
/** por que ainda não há números do dia escolhido */
function semDados() {
  if (!selDia) return 'Escolha o dia no calendário.';
  if (janelaTurno(selDia, selT)[0] >= Date.now()) return 'Esse período ainda não começou.';
  if (dia) return 'Este turno ainda não tem números.';
  if (!token() || recusado) return 'Este dia ainda não foi lido. Insira o token do JMS para começar.';
  return 'Buscando o dia escolhido no JMS. Ele tem prioridade; os números aparecem assim que os primeiros blocos chegam.';
}
function desenhar() {
  const el = $('#conteudo');
  if (aba === 'cfg') { el.innerHTML = telaCfg(); ligarCfg(); traduzir(el); return; }
  if (!snap && aba === 'piso') { el.innerHTML = telaPisoAgora(); return; }
  if (!snap) { el.innerHTML = '<div class="card">' + semDados() + '</div>'; $('#aviso').textContent = ''; return; }
  if (snap.erro) { el.innerHTML = ''; $('#aviso').textContent = snap.erro; return; }
  const s = snap, pr = s.prod;
  $('#aviso').textContent = [s.v !== 3 ? 'Este dia foi lido com a conta antiga, que deixava o sorter fora do recebido: não use estes números. Ele é relido enquanto estiver escolhido.' : '', s.jms.erro && !(s.jms.erro === 'Falta o token do JMS.' && token()) ? s.jms.erro : '', s.jms.faltam ? textoFalta(s.jms.faltam, s.jms.blocos) + '. Os números ainda sobem.' : '', s.jms.inexatos ? `${s.jms.inexatos} bloco(s) que o JMS não entregou inteiro (conferir).` : '', s.v === 3 && s.rec.semAnterior && !s.jms.faltam ? 'O recebido ainda pode cair um pouco: falta ler o dia anterior, para não contar de novo o que já tinha chegado nele.' : '', avisoSorter(s)].filter(Boolean).join(' · ');
  let h = '';
  if (aba === 'turnos') h = telaTurnos(s);
  else if (aba === 'prod') {
    h = `<div class="kpis">${kpi('Recebido', s.rec.total, media(s.rec.total, s))}${kpi('Produção total', pr.total, semSor(s) ? 'SEM o sorter: só o manual' : media(pr.total, s))}${kpi('Expedido (carregado)', s.car.total, media(s.car.total, s))}${kpi('PISO AGORA', pisoAgora ? pisoAgora.total : 0, pisoAgora ? 'parado neste momento' : 'conferindo…')}</div>
    <div class="card"><h2>Recebido × Produzido × Carregado por hora</h2>${linhas(s)}</div>
    <div class="grid2"><div class="card"><h2>Por turno</h2>${tabela(['Turno', 'Recebido', 'Produção', 'Carregado'], ['T3', 'T1', 'T2'].map((t) => [rotT(t), s.rec.turnos[t], pr.turnos[t], s.car.turnos[t]]), ['Total', s.rec.total, pr.total, s.car.total])}</div>
    <div class="card"><h2>Resumo</h2>${tabela(['Indicador', 'Valor'], [['Sorter (triado, com rejeito)', pr.sorterTotal], ['Processamento manual (DWS 1–8)', pr.manual], ['Rejeito manual', pr.rejManual], ['Produção total', pr.total]])}<div class="nota">Janela: ${dh(s.ini)} até ${dh(s.fim)}${s.aoVivo ? ' (ao vivo)' : ''}</div></div></div>`;
  } else if (aba === 'rec') h = tabelaVeiculos('Veículos recebidos (descarga)', s.rec, 'Parada anterior') + bloco('Recebido', s, s.rec, COR.a) + tabelaConf() + '<div class="nota">Digitalização de descarga, base 53102, remessas e sacas únicas, na hora do 1º bipe, por qualquer conta: sorter, coletor ou balança. O que já tinha descarga no dia anterior não conta de novo.</div>';
  else if (aba === 'exp') h = tabelaVeiculos('Veículos carregados', s.car, 'Próxima parada') + bloco('Carregado', s, s.car, COR.c) + '<div class="nota">Digitalização de carregamento, base 53102, remessas únicas (1º bipe).</div>';
  else if (aba === 'piso') { const p = s.piso, t = p.tipo || {};
    h = telaPisoAgora() + `<h2>Piso do dia escolhido, no fechamento do dia</h2><div class="kpis">${kpi('Piso do dia', p.total, `de ${fmt(p.processados)} processados na janela`)}${kpi('Em saca (sorter/ensacamento)', t.saca, `${fmt(p.sacas)} sacas diferentes`)}${kpi('Processamento manual (DWS 1–8)', t.dws, 'sem bipe de veículo')}${kpi('Rejeito manual', t.rej, 'sem bipe de veículo')}${kpi('Já carregados', Math.max(0, p.processados - p.total), 'tiveram bipe em ID de veículo')}</div>
    <div class="card">${tabelasEmbarque(p.porBase, 'Piso do dia')}<h2 style="margin-top:14px">Piso do dia por segmento</h2>${tabelaSegmento(p.porBase)}</div>
    <div class="card"><h2>Piso por hora do processamento</h2>${barras(horasDe(s), [{ nome: 'Piso', cor: COR.e, v: (t) => (p.horas[t] || {}).n }])}</div>
    <div class="grid2"><div class="card"><h2>Por turno do processamento</h2>${turnos(p)}<h2 style="margin-top:14px">Por conta (12 maiores)</h2>${contas(p)}</div><div class="card"><h2>Hora a hora</h2>${tabela(['Hora', 'Piso'], horasDe(s).map((t) => [rotHora(t), (p.horas[t] || {}).n || 0]), ['Total', p.total])}</div></div>
    <div class="nota">Piso = remessa processada na janela (ensacada, nos DWS 1–8 ou rejeito manual) sem nenhum bipe de carregamento na janela. Peças do sorter que ainda não entraram em saca não aparecem aqui (o JMS só as conhece quando ensacadas).</div>`; }
  else {
    const md = s.manualDet;
    h = `<div class="kpis">${kpi('PRODUÇÃO TOTAL', pr.total, semSor(s) ? 'SEM o sorter: só o manual' : media(pr.total, s))}${kpi('Sorter (sem rejeito)', pr.sorterNormal, 'peças triadas e aproveitadas')}${kpi('Rejeito do sorter', pr.rejSorter, `dele, Chute block: ${fmt(pr.bloqueio)}`)}${kpi('Processamento manual', pr.manual, 'BALANÇA CGE 01–08 (DWS 1–8)')}${kpi('Rejeito manual', pr.rejManual, 'balanças 23,24,25,31,32,33 + Laiane')}</div>
    <div class="card"><h2>Produção por hora e por tipo</h2>${barras(horasDe(s), [{ nome: 'Sorter', cor: COR.a, v: (t) => pr.horas[t].sorter }, { nome: 'Rejeito do sorter', cor: COR.b, v: (t) => pr.horas[t].rejSorter }, { nome: 'Processamento manual', cor: COR.c, v: (t) => pr.horas[t].manual }, { nome: 'Rejeito manual', cor: COR.d, v: (t) => pr.horas[t].rejManual }])}</div>
    <div class="grid2"><div class="card"><h2>Por tipo</h2>${tabela(['Tipo', 'Volume', '%'], [['Sorter (sem rejeito)', pr.sorterNormal], ['Rejeito do sorter', pr.rejSorter], ['Processamento manual', pr.manual], ['Rejeito manual', pr.rejManual]].map((l) => [l[0], l[1], pr.total ? (100 * l[1] / pr.total).toFixed(1).replace('.', ',') + '%' : '—']), ['Total', pr.total, '100%'])}<h2 style="margin-top:14px">Por turno</h2>${tabela(['Turno', 'Produção'], ['T3', 'T1', 'T2'].map((t) => [rotT(t), pr.turnos[t]]))}</div>
    <div class="card"><h2>Hora a hora</h2>${tabela(['Hora', 'Sorter', 'Rej. sorter', 'Manual', 'Rej. manual', 'Total'], horasDe(s).map((t) => { const o = pr.horas[t]; return [rotHora(t), o.sorter, o.rejSorter, o.manual, o.rejManual, o.total]; }), ['Total', pr.sorterNormal, pr.rejSorter, pr.manual, pr.rejManual, pr.total])}</div></div>
    <div class="grid2"><div class="card"><h2>Contas do processamento manual</h2>${contas(md.dws)}</div><div class="card"><h2>Contas do rejeito manual</h2>${contas(md.rej)}</div></div>
    <div class="nota">Produção = sorter (o rejeito dele é produção e já está no total do sorter) + processamento manual + rejeito manual. Cada remessa conta uma vez nos manuais (1º bipe).</div>`;
  }
  el.innerHTML = (aba === 'piso' ? '' : cartoesTurno(s)) + h; traduzir(el);
}
function linhas(s) {                              // linhas: recebido, produção, carregado
  const hs = horasDe(s), W = largura(), H = 240, pl = 46, pb = 28, pt = 10, n = Math.max(1, hs.length);
  const ser = [['Recebido', COR.a, (t) => s.rec.horas[t].n], ['Produção', COR.b, (t) => s.prod.horas[t].total], ['Carregado', COR.c, (t) => s.car.horas[t].n]];
  const mx = Math.max(1, ...ser.flatMap((x) => hs.map(x[2]))), bw = (W - pl) / n, ev = marcas(n, W);
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = pt + ((H - pt - pb) * i) / 4; g += `<line x1="${pl}" x2="${W}" y1="${y}" y2="${y}" stroke="#2a3142"/><text x="${pl - 6}" y="${y + 4}" text-anchor="end">${fmt(Math.round(mx * (1 - i / 4)))}</text>`; }
  hs.forEach((t, i) => { if (lendo(t)) g += `<rect x="${pl + i * bw}" y="${pt}" width="${bw}" height="${H - pt - pb}" fill="#ffffff" opacity=".07"><title>${hh(t)}: falta ler</title></rect>`; });
  for (const [nome, cor, f] of ser) g += `<polyline fill="none" stroke="${cor}" stroke-width="2.5" points="${hs.map((t, i) => `${pl + i * bw + bw / 2},${H - pb - ((H - pt - pb) * f(t)) / mx}`).join(' ')}"/>` + hs.map((t, i) => `<circle cx="${pl + i * bw + bw / 2}" cy="${H - pb - ((H - pt - pb) * f(t)) / mx}" r="3" fill="${cor}"><title>${nome} ${hh(t)}: ${fmt(f(t))}</title></circle>`).join('');
  hs.forEach((t, i) => { if (i % ev === 0) g += `<text x="${pl + i * bw + bw / 2}" y="${H - 9}" text-anchor="middle">${new Date(t).getHours()}h</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%">${g}</svg><div class="leg">${ser.map((x) => `<span><i style="background:${x[1]}"></i>${x[0]}</span>`).join('')}</div>`;
}

// ---------- motor (motor.js, num Web Worker) ----------
const motor = new Worker('motor.js'), espera = new Map(); let nPedido = 0;
/** pede algo ao motor e espera a resposta */
const pedir = (t, dados) => new Promise((ok, no) => { const id = ++nPedido; espera.set(id, [ok, no]); motor.postMessage({ t, id, ...dados }); });
const pingar = () => motor.postMessage({ t: 'tick' });
motor.onmessage = ({ data: m }) => {
  if (m.t === 'recusado') { recusado = true; botoesTk(); abrirTk(); desenhar(); return; }
  const p = espera.get(m.id); if (!p) return; espera.delete(m.id);
  if (m.erro) p[1](new Error(m.erro)); else p[0](m.r);
};
motor.onerror = () => { $('#aviso').textContent = 'O motor da página parou. Recarregue a página (F5).'; };

// ---------- token do JMS, colado à mão ----------
let recusado = false;
const token = () => (TokenJms.ler() || {}).valor || '';
/** com token aceito o botão some do topo e fica o link do rodapé; volta quando falta o token ou o JMS o recusa */
function botoesTk() { const tem = !!token(); $('#tkAbrir').hidden = tem && !recusado; $('#tkTrocar').hidden = !tem; status(); }
const info = (id, t, ruim) => { $(id).textContent = t; $(id).className = ruim ? 'ruim' : ''; };
function abrirTk() {
  const t = TokenJms.ler(); $('#tkValor').value = ''; $('#tkApagar').hidden = !t;
  info('#tkInfo', recusado ? 'O JMS recusou o token salvo: está vencido ou foi copiado incompleto. Cole um novo.' : t ? 'Token colado em ' + new Date(t.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + '. Cole outro para trocar.' : '', recusado);
  if (!$('#dlgTk').open) $('#dlgTk').showModal(); $('#tkValor').focus();
}
function usarToken() { recusado = false; motor.postMessage({ t: 'token', valor: token() }); botoesTk(); desenhar(); }
$('#tkForm').onsubmit = async (e) => {                      // só guarda o token depois de o JMS aceitar
  e.preventDefault(); const valor = TokenJms.limpa($('#tkValor').value); if (!valor) return info('#tkInfo', 'Cole o token.', true);
  $('#tkOk').disabled = true; info('#tkInfo', 'Testando no JMS…');
  try {
    const quando = (ms) => loc(ms).replace('T', ' ') + ':00', agora = Date.now();
    await Jms.pagina(valor, Jms.corpo('卸车扫描', quando(agora - 600000), quando(agora), { size: 1 }), { vezes: 1 });
    TokenJms.guardar(valor); $('#tkValor').value = ''; $('#dlgTk').close(); usarToken();
  } catch (x) { info('#tkInfo', 'Não salvou: ' + x.message + '.', true); } finally { $('#tkOk').disabled = false; }
};
$('#tkAbrir').onclick = $('#tkTrocar').onclick = abrirTk;
$('#tkFechar').onclick = () => $('#dlgTk').close();
$('#tkApagar').onclick = () => { TokenJms.apagar(); $('#dlgTk').close(); usarToken(); };
window.addEventListener('storage', (e) => { if (!e.key || e.key === TokenJms.CHAVE) usarToken(); });   // colado ou apagado em outra aba

// ---------- planilha do sorter (ele só responde na rede da empresa) ----------
function abrirSor() {
  if (!selDia) return;
  const [ini, fim] = janelaTurno(selDia, 'dia');
  $('#sorPeriodo').textContent = `${dh(ini)} até ${dh(fim - 60000)}`; $('#sorDia').textContent = br(selDia); info('#sorInfo', ''); $('#dlgSor').showModal();
}
$('#stSor').onclick = abrirSor; $('#sorFechar').onclick = () => $('#dlgSor').close();
$('#sorEscolher').onclick = () => $('#sorArq').click();
$('#sorArq').onchange = async (e) => {
  const arquivos = [...e.target.files]; e.target.value = ''; if (!arquivos.length) return;
  $('#sorEscolher').disabled = true; info('#sorInfo', arquivos.length > 1 ? `Lendo ${arquivos.length} planilhas…` : 'Lendo a planilha…');
  try {
    const { dias, erros } = await pedir('sorter', { arquivos }), l = dias.map((d) => `${br(d.dia)}: peças de ${dh(d.de)} até ${dh(d.ate)}. Total do dia: ${fmt(d.tot)}, com ${fmt(d.abn)} de rejeito.`);
    if (dias.length && !dias.some((d) => d.dia === selDia)) {   // a planilha é de outro dia: a tela vai para ele
      selDia = dias.reduce((a, b) => (b.tot > a.tot ? b : a)).dia; await aplicar(); l.push(`A tela passou para o dia ${br(selDia)}.`);
    } else await carregarDia();
    info('#sorInfo', [...l, ...erros.map((x) => 'Não entrou: ' + x + '.')].join('\n'), !dias.length);
  } catch (x) { info('#sorInfo', 'Não importou: ' + x.message + '.', true); } finally { $('#sorEscolher').disabled = false; }
};

// "Faltam X blocos de Y · aproximadamente Z minutos". O tempo sai do ritmo medido; antes de haver ritmo, ~2,3 s por bloco.
function textoFalta(faltam, total) {
  const p = prog, ritmo = p && p.lidos > 2 ? (Date.now() - p.comeco) / p.lidos : 2300, min = Math.max(1, Math.ceil(faltam * ritmo / 60000));
  return `Faltam ${fmt(faltam)} blocos de ${fmt(total)} · aproximadamente ${min} ${min === 1 ? 'minuto' : 'minutos'}`;
}

// ---------- status ----------
function status() {
  const s = dia || {};
  const j = $('#stJms'), so = $('#stSor'); so.hidden = !s.prod;
  if (!token() || recusado) { j.textContent = recusado ? 'JMS: token recusado' : 'JMS: falta o token'; j.className = 'chip er'; j.title = ''; }
  else if (!s.jms) { j.textContent = 'JMS …'; j.className = 'chip'; }
  else { j.textContent = s.jms.erro ? 'JMS: erro' : s.jms.faltam ? `JMS: lendo (${s.jms.faltam})` : 'JMS: ok'; j.className = 'chip ' + (s.jms.erro ? 'er' : 'ok'); j.title = s.jms.erro || ''; }
  if (s.prod) { const { sorterOk: ok, sorterEm: em } = s.prod; so.textContent = ok ? 'Sorter: ok' : em ? (s.aoVivo ? 'Sorter até ' + dh(em).slice(6) + ' · atualizar' : 'Sorter: faltam horas') : 'Planilha do sorter'; so.className = 'chip ' + (ok ? 'ok' : em && s.aoVivo ? '' : 'pri'); }
  const seg = s.at ? Math.max(0, 30 - Math.round((Date.now() - s.at) / 1000)) : null;
  $('#stAt').textContent = s.completo ? 'Dia fechado (guardado)' : s.at ? `Atualizado ${new Date(s.at).toLocaleTimeString('pt-BR')} · próxima em ${seg}s` : 'sem leitura';
  const b = $('#barra'); let p = prog;
  if ((p && p.fase) || (selDia && !dia && token() && !recusado)) {
    if (!(p && p.fase)) p = { fase: 'Aguardando o motor começar a leitura', total: 0 };
    b.style.display = 'block'; b.classList.toggle('girando', !p.total);
    const pc = p.total ? Math.floor(100 * p.feito / p.total) : 0;
    $('#barraIn').style.width = p.total ? pc + '%' : '30%';
    $('#barraTxt').textContent = p.total ? `${p.fase}: ${textoFalta(p.total - p.feito, p.total)}` : p.fase + '…';
  } else b.style.display = 'none';
}
async function carregar() {
  hist = await Guarda.ler('hist'); pisoAgora = (await Guarda.ler('pisoAgora')) || null;
  $('#stHist').textContent = hist && hist.total ? `Histórico: ${hist.prontos}/${hist.total} dias` : hist && hist.erro ? 'Histórico: parado' : 'Histórico …';
  $('#stHist').title = (hist && hist.erro) || (hist && hist.lendo ? 'lendo ' + br(hist.lendo) : '');
  status();
}
Guarda.ouvir((m) => {
  if (m.prog) { prog = m.prog; status(); }
  const k = m.mudou || [];
  if (k.includes('dia:' + selDia)) carregarDia();
  if (k.includes('hist')) carregar();
  if (k.includes('pisoAgora')) carregar().then(() => { if (aba === 'piso' || aba === 'prod') desenhar(); });
});
$('#stHist').onclick = () => $('#abas button[data-a="cfg"]').click();
setInterval(status, 1000);
traduzir(document.querySelector('header')); traduzir(document.querySelector('nav'));
(async () => {
  TURNOS = (await Guarda.ler('cfgTurnos')) || TURNOS;
  await carregar();
  // ao abrir: sempre o dia operacional anterior (o último fechado), dia completo
  const d = new Date(diaAtualOp() + 'T12:00'); d.setDate(d.getDate() - 1);
  selDia = isoDia(d.getTime()); selT = 'dia';
  await aplicar(); usarToken(); if (!token()) abrirTk();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})().catch((e) => { $('#aviso').textContent = 'Este navegador não deixou a página guardar os dados (janela anônima?): ' + e.message; });
