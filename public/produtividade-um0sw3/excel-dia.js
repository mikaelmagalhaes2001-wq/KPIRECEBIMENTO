'use strict';
/* O dia da tela em Excel: resumo por turno, hora a hora, veículos, piso por base e contas */
globalThis.ExcelDia = ({ d, piso, nome, grupo, hora, turnoDe, faixa }) => {
  const wb = new globalThis.ExcelJS.Workbook(), T = ['T3', 'T1', 'T2'], NUM = '#,##0', HORA = 'dd/mm\\ hh:mm', serial = (ms) => (ms ? (ms - new Date(ms).getTimezoneOffset() * 6e4) / 864e5 + 25569 : null), fundo = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
  const aba = (n, titulo, cols, linhas, total) => {
    const ws = wb.addWorksheet(n, { views: [{ state: 'frozen', xSplit: 1, ySplit: 2, showGridLines: false }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.getCell(1, 1).value = titulo; ws.getCell(1, 1).font = { size: 14, bold: true, color: { argb: 'FF2B3035' } }; ws.getRow(1).height = 24;
    cols.forEach(([t, w, f], i) => { ws.getColumn(i + 1).width = w; Object.assign(ws.getCell(2, i + 1), { value: t, font: { size: 10, bold: true, color: { argb: 'FF5F656D' } }, fill: fundo('FFEEF1F5'), alignment: { vertical: 'middle', wrapText: true } }); linhas.forEach((l, k) => { const c = ws.getCell(k + 3, i + 1); c.value = l[i] === undefined || l[i] === '' ? null : l[i]; if (f) c.numFmt = f; c.font = { size: 10 }; }); });
    if (total && linhas.length) cols.forEach(([, , f], i) => { const c = ws.getCell(linhas.length + 3, i + 1), l = String.fromCharCode(65 + i); c.fill = fundo('FFEEF1F5'); c.font = { size: 10, bold: true }; if (!i) c.value = 'Total'; else if (f === NUM) { c.value = { formula: `SUM(${l}3:${l}${linhas.length + 2})`, result: linhas.reduce((s, x) => s + (Number(x[i]) || 0), 0) }; c.numFmt = NUM; } });
    ws.getRow(2).height = 30; ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: Math.max(2, linhas.length + 2), column: cols.length } };
  };
  const p = d.prod, soma = (t, f) => d.horas.filter((h) => turnoDe(h) === t).reduce((s, h) => s + (f(h) || 0), 0), ind = [['Recebido', (h) => d.rec.horas[h].rem], ['Sorter (triado, com rejeito)', (h) => p.horas[h].sorter + p.horas[h].rejSorter], ['Rejeito do sorter', (h) => p.horas[h].rejSorter], ['Chute block', (h) => p.horas[h].blk], ['Processamento manual', (h) => p.horas[h].manual], ['Rejeito manual', (h) => p.horas[h].rejManual], ['Produção total', (h) => p.horas[h].total], ['Expedido (carregado)', (h) => d.car.horas[h].n], ['Piso do dia', (h) => d.piso.horas[h].n]];
  aba('Resumo', nome, [['Indicador', 30], ...T.map((t) => [`${t} ${faixa(t)}`, 14, NUM]), ['Total', 14, NUM]], ind.map(([n, f]) => { const l = T.map((t) => soma(t, f)); return [n, ...l, l.reduce((a, b) => a + b, 0)]; }));
  const FONTE = { jms: 'oficial do JMS', planilha: 'planilha do sorter', agora: 'JMS, ao vivo', vivo: 'bipes, sem o rejeito' };
  aba('Hora a hora', nome, [['Hora', 14, HORA], ['Turno', 8], ...ind.map(([n]) => [n, 14, NUM]), ['Fonte do sorter', 18]], d.horas.map((h) => [serial(h), turnoDe(h), ...ind.map(([, f]) => f(h) || 0), FONTE[p.horas[h].f] || '']), true);
  for (const [n, b, parada] of [['Veículos recebidos', d.rec, 'Parada anterior'], ['Veículos carregados', d.car, 'Próxima parada']]) aba(n, `${n} · ${nome}`, [['ID do veículo', 22], [parada, 24], ['Remessas', 12, NUM], ['Sacas', 10, NUM], ['1º bipe', 14, HORA], ['Último bipe', 14, HORA]], (b.viagens || []).map((v) => [v[0] || 'sem ID no bipe', v[5], v[1], v[2], serial(v[3]), serial(v[4])]), true);
  const bases = (o) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).map(([b, n]) => [b || 'destino não informado', ...grupo(b), n]), cols = [['Base de destino', 24], ['Segmento', 14], ['Grupo de embarque', 22], ['Doca', 12], ['Pacotes', 12, NUM]];
  if (piso) aba('Piso agora', `Piso agora, conferido às ${hora(piso.at)}`, cols, bases(piso.porBase), true); aba('Piso do dia', `Piso do dia · ${nome}`, cols, bases(d.piso.porBase), true);
  aba('Contas', `Quem bipou · ${nome}`, [['Etapa', 24], ['Conta (12 maiores)', 34], ['Volume', 12, NUM]], [['Recebimento', d.rec], ['Processamento manual', d.manualDet.dws], ['Rejeito manual', d.manualDet.rej], ['Expedição', d.car]].flatMap(([n, b]) => (b.contas || []).map(([c, q]) => [n, c || '—', q])));
  return wb;
};
