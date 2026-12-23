'use strict';
/* SemMov CGE: SÓ o que está sem movimentação e parado dentro do CGE (regras.js).
   Monitoramento x Report Consolidado, cruzados pelo número do pedido, para trazer
   a nota fiscal e a descrição do produto. SOMENTE LEITURA no JMS. As consultas estão em jms.js.
   O token do JMS é colado à mão e é o mesmo da outra página deste endereço (tokenjms.js). */
const $ = id => document.getElementById(id), C = JMS;
const CHUNK = 5000;   // limite de pedidos por consulta no Report
let linhas = [], arquivo = null, ctrl = null, recusado = false;
const log = m => { const p = $('log'); p.textContent += `[${new Date().toLocaleTimeString('pt-BR')}] ${m}\n`; p.scrollTop = p.scrollHeight; };
const txt = v => (v === null || v === undefined || v === 'null' ? '' : String(v).trim());
const nf = n => Number(n || 0).toLocaleString('pt-BR');
const esc = s => txt(s).replace(/[&<>"]/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]));
const status = (m, erro) => { $('status').textContent = m; $('status').style.color = erro ? '#c8102e' : ''; };
const progresso = (p, m) => { $('barra').style.width = Math.round(p * 100) + '%'; if (m) status(m); };
/** número da nota dentro da chave de 44 dígitos (NF-e/NFC-e: modelo 55 ou 65); declaração de conteúdo não tem número */
const numeroNota = chave => (/^\d{44}$/.test(chave) && /^(55|65)$/.test(chave.slice(20, 22)) ? String(Number(chave.slice(25, 34))) : '');

const reais = (v) => 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** descrição com o valor de cada produto: "Nome (R$ 10,00) | Outro (2 x R$ 5,00 = R$ 10,00)" */
const comValores = (itens) => itens.map((i) => i.total === '' ? i.nome : i.qtd > 1 && i.unit !== '' ? `${i.nome} (${Number(i.qtd).toLocaleString('pt-BR')} x ${reais(i.unit)} = ${reais(i.total)})` : `${i.nome} (${reais(i.total)})`).join(' | ').slice(0, 32000);
const somaItens = (x) => (x.itens && x.itens.some((i) => i.total !== '') ? Math.round(x.itens.reduce((t, i) => t + (i.total || 0), 0) * 100) / 100 : '');

// "Parado dentro do CGE" do Hub: recebido sem triagem, ensacado sem expedição ou problemático registrado no próprio CGE
const situacaoDe = (r) => { const f = SMFLUXO.fluxoDe(r, C.CFG.BASE); return SMFLUXO.INTERNOS.includes(f) ? SMFLUXO.FLUXOS.find((x) => x.id === f).nome : ''; };
/** cada pedido uma vez (vale a primeira linha, como no Hub) e só os parados no CGE */
function paradosNoCge(mon) {
  const m = new Map(); for (const r of mon) { const p = txt(r.billcode); if (p && !m.has(p)) m.set(p, r); }
  return { total: m.size, parados: Array.from(m.values()).filter(situacaoDe) };
}

// título, largura na planilha, valor
const COLUNAS = [
  ['Pedido', 18, x => x.pedido], ['Nota fiscal', 12, x => x.nota], ['Chave da nota', 48, x => x.chave], ['Descrição do produto', 70, x => x.produto], ['Origem da descrição', 34, x => x.fonte], ['Nome no JMS', 40, x => x.produtoJms],
  ['Valor mercadoria', 15, x => x.valor], ['Valor dos produtos (nota)', 22, x => somaItens(x)], ['Cliente', 34, x => x.cliente], ['Origem do pedido', 18, x => x.marketplace], ['Base de origem', 22, x => x.origem],
  ['Destino', 22, x => x.destino], ['Situação no CGE', 32, x => x.situacao], ['Última operação', 36, x => x.operacao], ['Horário do último bipe', 20, x => x.hora], ['Aging', 24, x => x.aging], ['Base mais recente', 22, x => x.base]
];

// ---------- token do JMS ----------
const token = () => (TokenJms.ler() || {}).valor || '';
/** com token aceito o botão some do topo e fica o link do rodapé; volta quando falta o token ou o JMS o recusa */
function botoesTk() { const tem = !!token(); $('tkAbrir').hidden = tem && !recusado; $('tkTrocar').hidden = !tem; $('tkEstado').textContent = recusado ? 'token recusado pelo JMS' : tem ? '● token do JMS salvo' : 'falta o token do JMS'; $('tkEstado').className = tem && !recusado ? 'ok' : ''; }
const infoTk = (t, ruim) => { $('tkInfo').textContent = t; $('tkInfo').className = ruim ? 'ruim' : ''; };
function abrirTk() {
  const t = TokenJms.ler(); $('tkValor').value = ''; $('tkApagar').hidden = !t;
  infoTk(recusado ? 'O JMS recusou o token salvo: está vencido ou foi copiado incompleto. Cole um novo.' : t ? 'Token colado em ' + new Date(t.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + '. Cole outro para trocar.' : '', recusado);
  if (!$('dlgTk').open) $('dlgTk').showModal(); $('tkValor').focus();
}
/** só guarda depois de o JMS aceitar */
async function salvarTk(e) {
  e.preventDefault(); const valor = TokenJms.limpa($('tkValor').value); if (!valor) return infoTk('Cole o token.', true);
  $('tkOk').disabled = true; infoTk('Testando no JMS…');
  try {
    const d = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), q = new URLSearchParams({ current: 1, size: 1, searchType: 'manage', pointNetworkCode: '53102', startDateTime: d + ' 00:00:00', endDateTime: d + ' 23:59:59' });
    const r = await fetch('/api/jms/tmsShipment/page?' + q, { headers: { authToken: valor }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(60000) }), j = await r.json();
    if (j.erro && r.status !== 401) throw new Error(j.erro);
    if (j.code !== 1) throw new Error('o JMS recusou o token: está vencido ou foi copiado incompleto');
    TokenJms.guardar(valor); recusado = false; $('tkValor').value = ''; $('dlgTk').close(); botoesTk(); status('Token aceito. Clique em Gerar planilha.');
  } catch (x) { infoTk('Não salvou: ' + (x.name === 'TimeoutError' ? 'o JMS não respondeu a tempo' : x.message) + '.', true); } finally { $('tkOk').disabled = false; }
}

function cruzar(mon, report) {
  const rep = new Map(report.map(r => [txt(r.waybillNo), r])), vistos = new Set(), out = [];
  for (const m of mon) {
    const pedido = txt(m.billcode); if (!pedido || vistos.has(pedido)) continue; vistos.add(pedido);
    const r = rep.get(pedido) || {}, chave = txt(r.invoiceAccessKey), valor = txt(r.goodsValue);
    out.push({ pedido, achou: rep.has(pedido), nota: numeroNota(chave), chave, produto: txt(r.goodsName), produtoJms: txt(r.goodsName), fonte: 'JMS', valor: valor === '' || isNaN(Number(valor)) ? '' : Number(valor),
      cliente: txt(r.customerName), marketplace: txt(r.orderSourceName || m.orderSourceName), origem: txt(r.pickNetworkName || m.pickNetworkName), destino: txt(r.receiverCityName || m.dispatchNetworkName),
      situacao: situacaoDe(m), operacao: txt(m.operateType), hora: txt(m.operateTime), aging: txt(m.overType), base: txt(m.scanName) });
  }
  return out.sort((a, b) => a.hora.localeCompare(b.hora));
}

/** aba PRODUTOS: uma linha por produto, com quantidade, valor unitário e valor do produto */
function abaProdutos(wb) {
  const ws = wb.addWorksheet('PRODUTOS', { views: [{ state: 'frozen', ySplit: 1 }] });
  const cab = [['Pedido', 18], ['Nota fiscal', 12], ['Produto', 70], ['Quantidade', 12], ['Valor unitário', 15], ['Valor do produto', 17], ['Valor mercadoria do pedido (JMS)', 32], ['Origem do valor', 46], ['Cliente', 34], ['Base mais recente', 22], ['Chave da nota', 48]];
  ws.columns = cab.map((c) => ({ header: c[0], width: c[1] }));
  ws.getRow(1).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC8102E' } }; c.alignment = { horizontal: 'center', vertical: 'middle' }; });
  const v = (a) => (a === '' || a === undefined ? null : a);
  let n = 1;
  for (const x of linhas) {
    const itens = x.itens && x.itens.length ? x.itens : [null];
    for (const i of itens) {
      // sem os itens da nota só há o valor do pedido inteiro, vindo do JMS
      ws.addRow([x.pedido, v(x.nota), v(i ? i.nome : x.produto), v(i && i.qtd), v(i && i.unit), v(i ? i.total : x.valor), v(x.valor), i ? 'Nota fiscal (item)' : x.valor === '' ? 'sem valor' : 'JMS (valor do pedido inteiro, não por produto)', v(x.cliente), v(x.base), v(x.chave)]); n++;
    }
  }
  [1, 11].forEach((k) => { ws.getColumn(k).numFmt = '@'; }); [5, 6, 7].forEach((k) => { ws.getColumn(k).numFmt = '#,##0.00'; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: n, column: cab.length } };
}

// uma aba por tempo parado: as faixas são as do próprio JMS, que pula de 7 para 10 e de 10 para 14
const NOME_FAIXA = { 1: '1 dia', 7: '7 a 9 dias', 10: '10 a 13 dias', 14: '14 dias ou mais' };
function faixas() {
  const m = new Map(); for (const x of linhas) { const d = SMFLUXO.diasDe(x.aging); if (!m.has(d)) m.set(d, []); m.get(d).push(x); }
  return Array.from(m).sort((a, b) => (a[0] === null) - (b[0] === null) || a[0] - b[0]).map(([d, lista]) => ({ nome: d === null ? 'Sem tempo no JMS' : NOME_FAIXA[d] || d + ' dias', lista }));
}
async function planilha() {
  const wb = new ExcelJS.Workbook(); wb.creator = 'SemMov CGE';
  folha(wb, 'PARADO NO CGE', linhas);
  faixas().forEach(f => folha(wb, f.nome, f.lista));
  abaProdutos(wb);
  return new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function folha(wb, nome, lista) {
  const ws = wb.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUNAS.map(c => ({ header: c[0], width: c[1] }));
  ws.getRow(1).eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC8102E' } }; c.alignment = { horizontal: 'center', vertical: 'middle' }; });
  lista.forEach(x => ws.addRow(COLUNAS.map(c => (c[2](x) === '' ? null : c[2](x)))));
  COLUNAS.forEach((c, i) => { if (/^Valor/.test(c[0])) ws.getColumn(i + 1).numFmt = '#,##0.00'; else if (c[0] === 'Pedido' || c[0] === 'Chave da nota') ws.getColumn(i + 1).numFmt = '@'; });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: lista.length + 1, column: COLUNAS.length } };
}
function baixar() { if (!arquivo) return; const a = document.createElement('a'); a.href = URL.createObjectURL(arquivo.blob); a.download = arquivo.nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

const LIMITE_TELA = 500;
function desenhar() {
  const q = $('filtro').value.trim().toLowerCase();
  const l = q ? linhas.filter(x => [x.pedido, x.nota, x.chave, x.produto, x.cliente].join(' ').toLowerCase().includes(q)) : linhas;
  const cols = ['Pedido', 'Nota fiscal', 'Descrição do produto', 'Origem da descrição', 'Valor mercadoria', 'Valor dos produtos (nota)', 'Cliente', 'Situação no CGE', 'Última operação', 'Horário do último bipe', 'Aging'].map(t => COLUNAS.find(c => c[0] === t));
  $('tabela').innerHTML = linhas.length ? `<thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${l.slice(0, LIMITE_TELA).map(x => `<tr>${cols.map(c => `<td${c[0] === 'Descrição do produto' ? ' class="desc"' : ''}>${esc(c[2](x))}</td>`).join('')}</tr>`).join('')}</tbody>` : '';
  if (l.length > LIMITE_TELA) status(`Mostrando ${nf(LIMITE_TELA)} de ${nf(l.length)} linhas na tela. A planilha tem todas.`);
}

/** troca o nome do JMS pelo da nota; onde não há nota, mantém o do JMS e diz por quê */
function aplicar(nomes) {
  for (const x of linhas) {
    const c = Notas.limpa(x.chave), p = nomes.get(c);
    if (p) { x.itens = p.itens; x.produto = p.itens ? comValores(p.itens) : p.produto; x.fonte = p.itens ? 'Nota fiscal' : 'Nota fiscal (lida antes, sem os valores)'; }
    else x.fonte = !c ? 'JMS (pedido sem chave)' : !Notas.ehNFe(c) ? 'JMS (não é NF-e: declaração ou outro documento)' : !Notas.naJanela(c) ? 'JMS (nota antiga: importe o XML)' : 'JMS (nota ainda não lida)';
  }
}
const chavesNFe = () => Array.from(new Set(linhas.map(x => Notas.limpa(x.chave)).filter(Notas.ehNFe)));
async function lerNotas(sinal) {
  const chaves = chavesNFe(), nomes = await Notas.guardadas(chaves);
  const faltam = chaves.filter(c => (!nomes.has(c) || !nomes.get(c).itens) && Notas.naJanela(c));   // as guardadas sem valores são lidas de novo
  if (faltam.length) {
    log(`Notas: ${nf(nomes.size)} já guardadas; consultando ${nf(faltam.length)} (cerca de ${nf(Math.ceil(faltam.length * 1.3 / 60))} min). "Cancelar" gera a planilha com o que já foi lido.`);
    const r = await Notas.consultar(faltam, { token: token(), sinal, aoAndar: (i, n, ok) => progresso(0.9, `Lendo as notas: ${nf(i + 1)} de ${nf(n)} (${nf(ok)} encontradas)...`) });
    r.achadas.forEach((p, c) => nomes.set(c, p));
    if (r.parou) log(`Consulta de notas parou: ${r.parou}. O que foi lido ficou guardado; rode de novo mais tarde.`);
  }
  aplicar(nomes);
}
async function salvarPlanilha() {
  const d = new Date(), p = v => String(v).padStart(2, '0');
  arquivo = { blob: await planilha(), nome: `SemMov_Parado_CGE_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.xlsx` };
  baixar();
}
function resumo() {
  const n = f => linhas.filter(f).length;
  $('kpis').innerHTML = [['Parados no CGE', linhas.length], ...SMFLUXO.INTERNOS.map(id => SMFLUXO.FLUXOS.find(f => f.id === id).nome).map(s => [s, n(x => x.situacao === s)]), ['Com nota fiscal', n(x => x.chave)], ['Nome vindo da nota', n(x => x.fonte.startsWith('Nota fiscal'))], ['Não vieram no Report', n(x => !x.achou)]].map(([t, v]) => `<div><b>${nf(v)}</b><span>${t}</span></div>`).join('');
}
async function importarXml(arquivos) {
  let lidas = 0;
  for (const a of arquivos) { const n = Notas.lerXml(await a.text()); if (n) { await Notas.guardar(n); lidas++; } }
  status(`${nf(lidas)} de ${nf(arquivos.length)} XML importados e guardados.`);
  if (linhas.length && lidas) { aplicar(await Notas.guardadas(chavesNFe())); resumo(); desenhar(); await salvarPlanilha(); }
}

async function gerar() {
  if (!token()) { status('Falta o token do JMS.', true); return abrirTk(); }
  ctrl = new AbortController(); $('gerar').disabled = true; $('cancelar').disabled = false; $('log').textContent = '';
  try {
    const op = { signal: ctrl.signal, log };
    progresso(0.08, 'Buscando os pedidos sem movimentação...');
    const mon = await new C.ExpedicaoApi(token(), op).lote(null); recusado = false; botoesTk();
    const { total, parados } = paradosNoCge(mon), ids = parados.map(r => txt(r.billcode));
    if (!total) throw new Error('O Monitoramento não retornou pedidos.');
    log(`Sem movimentação: ${nf(total)} pedidos; parados no CGE: ${nf(ids.length)}. A caminho ou parados em outra unidade ficam fora: ${nf(total - ids.length)}.`);
    if (!ids.length) { linhas = []; arquivo = null; resumo(); desenhar(); $('filtro').hidden = $('baixar').disabled = true; progresso(1, 'Nenhum pedido sem movimentação parado no CGE agora.'); return; }
    const report = [], n = Math.ceil(ids.length / CHUNK);
    for (let i = 0; i < n; i++) {
      progresso(0.4 + 0.5 * i / n, `Buscando nota e produto no Report Consolidado (lote ${i + 1} de ${n})...`);
      report.push(...await new C.ReportApi(token(), op).lote(ids.slice(i * CHUNK, (i + 1) * CHUNK)));
    }
    linhas = cruzar(parados, report);
    const achados = linhas.filter(x => x.achou).length;
    log(`Report: ${nf(achados)} de ${nf(linhas.length)} pedidos encontrados.`);
    await lerNotas(ctrl.signal);
    progresso(0.95, 'Montando a planilha...');
    await salvarPlanilha();
    resumo();
    $('filtro').hidden = false; $('baixar').disabled = false;
    progresso(1, 'Planilha ' + arquivo.nome + ' gerada.'); desenhar();
  } catch (e) {
    if (e instanceof C.Cancelado) status('Cancelado.');
    else if (e instanceof C.TokenInvalido) { recusado = true; botoesTk(); status('O JMS recusou o token.', true); abrirTk(); }
    else { status('Erro: ' + e.message, true); log('ERRO: ' + e.message); }
  } finally { $('gerar').disabled = false; $('cancelar').disabled = true; ctrl = null; }
}

$('gerar').onclick = gerar;
$('cancelar').onclick = () => { if (ctrl) { ctrl.abort(); status('Cancelando...'); } };
$('baixar').onclick = baixar;
$('xml').onclick = () => $('arqXml').click();
$('arqXml').onchange = async e => { await importarXml(Array.from(e.target.files)); e.target.value = ''; };
$('filtro').oninput = desenhar;
$('tkAbrir').onclick = $('tkTrocar').onclick = abrirTk;
$('tkForm').onsubmit = salvarTk;
$('tkFechar').onclick = () => $('dlgTk').close();
$('tkApagar').onclick = () => { TokenJms.apagar(); recusado = false; $('dlgTk').close(); botoesTk(); status('Token apagado deste navegador.'); };
window.addEventListener('storage', () => { recusado = false; botoesTk(); }); // colado ou apagado em outra aba
botoesTk(); if (!token()) abrirTk();
