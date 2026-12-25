'use strict';
/* Ordem de descarga em Excel: a ordem com o que fazer, a carga por base, as saídas e a conferência; e a planilha por horário de chegada, no modelo que a operação usa
   (uma aba por horário: recebidos e a caminho, uma coluna por base, totais em fórmula). */
(function (root) {
  const O = root.ORDEM, R = root.TV, COR = { tinta: 'FF2B3035', mut: 'FF5F656D', cab: 'FFEEF1F5', grupo: 'FFDCE3EC', cel: 'FFF3F6FA', lin: 'FFDDE2E9' };
  const cheio = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } }), fio = (c) => ({ style: 'thin', color: { argb: c } }), letra = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  /** hora de Brasília em data do Excel */
  const serial = (t) => (t ? R.ms(t) / 864e5 + 25569 : null), dm = (d) => d.split('-').reverse().join('/'), HORA = 'dd/mm\\ hh:mm', NUM = '#,##0;\\-#,##0;'; const nomeV = (v) => v.origem || v.rota || v.id;

  /** aba simples: cols = [[título, largura, formato?]] */
  function aba(wb, nome, titulo, cols, linhas, congela = 1) {
    const ws = wb.addWorksheet(nome, { views: [{ state: 'frozen', xSplit: congela, ySplit: 2, showGridLines: false }], pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } }); cols.forEach((c, i) => { ws.getColumn(i + 1).width = c[1]; });
    Object.assign(ws.getCell(1, 1), { value: titulo, font: { size: 14, bold: true, color: { argb: COR.tinta } } }); ws.getRow(1).height = 24; ws.getRow(2).height = 30;
    cols.forEach((c, i) => Object.assign(ws.getCell(2, i + 1), { value: c[0], font: { size: 10, bold: true, color: { argb: COR.mut } }, fill: cheio(COR.cab), alignment: { vertical: 'middle', wrapText: true }, border: { bottom: fio(COR.lin) } }));
    linhas.forEach((l, k) => l.forEach((x, i) => { const c = ws.getCell(k + 3, i + 1); c.value = x === '' || x === undefined ? null : x; if (cols[i][2]) c.numFmt = cols[i][2]; c.font = { size: 10, color: { argb: COR.tinta } }; c.alignment = { vertical: 'top', wrapText: cols[i][1] > 30 }; c.border = { bottom: fio(COR.lin) }; }));
    ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: cols.length } }; return ws;
  }
  function tudo({ r, agora, hora, conf, saidas, nomes, st }) {
    const wb = new root.ExcelJS.Workbook(), todos = [['No pátio', r.patio], ['Na doca', r.doca], ['A caminho', r.caminho]].flatMap(([e, l]) => l.map((t, i) => [e, i + 1, t])), quando = `MG CGE · ${dm(agora.slice(0, 10))} às ${agora.slice(11, 16)}`;
    aba(wb, 'Ordem', 'Ordem de descarga · ' + quando, [['Onde', 11], ['Ordem', 8], ['Prioridade', 20], ['Viagem (ID)', 20], ['Origem', 16], ['Rota', 24], ['Placas', 18], ['Chegada planejada', 14, HORA], ['Chegada real ou prevista', 14, HORA], ['Fonte da chegada', 14], ['Pacotes', 10, NUM], ['Pacotes em risco', 10, NUM], ['Começar até', 14, HORA], ['Saída', 14, HORA], ['Destino da saída', 20], ['O que fazer', 70]],
      todos.map(([e, n, t]) => [e, n, nomes[t.nivel], t.v.id, t.v.origem, t.v.rota, t.v.placas.join(' · '), serial(t.v.plan), serial(t.v.chegou || t.v.esperada), t.v.chegou ? t.v.fonte : 'previsão ' + t.v.eta.f, t.lida ? t.total : t.v.prev, t.risco, serial(t.limite), serial(t.urg && t.urg.alvo.t), t.urg ? t.urg.nome : '', O.conselho(t, hora)]), 4);
    const B = O.porBase(r, agora); aba(wb, 'Carga por base', 'Carga de cada caminhão por base de destino · ' + quando, [['Onde', 11], ['Viagem (ID)', 20], ['Origem', 16], ['Pacotes', 10, NUM], ...B.map((y) => [(y.b === '—' ? 'Sem base no JMS' : y.b) + (y.prox ? ' · ' + hora(y.prox.t) : ''), 12, NUM])], todos.filter(([, , t]) => t.lida).map(([e, , t]) => { const m = new Map(t.grupos.flatMap((g) => g.bases.map((x) => [x.b, x.n]))); return [e, t.v.id, t.v.origem, t.total, ...B.map((y) => m.get(y.b) || null)]; }), 4);
    const q = O.esperados(r); aba(wb, 'Saídas do CGE', 'Saídas do CGE, pelo JMS · ' + quando, [['Saída', 14, HORA], ['Destino', 22], ['Situação', 16], ['Cadastro da linha', 14, HORA], ['Saiu às', 14, HORA], ['Linha', 34], ['Viagem', 20], ['Passa em', 40], ['Pacotes que contam com ela', 14, NUM]], saidas.map((j) => [serial(j.t), j.para, st[j.st][1], serial(j.cad), serial(j.saiu), j.nome, j.id, j.nomes.join(', '), q.get(j) || null]));
    aba(wb, 'Conferência', 'Onde as fontes não batem · ' + quando, [['Tipo', 22], ['Onde', 40], ['Fonte 1', 18], ['Valor 1', 24], ['Fonte 2', 24], ['Valor 2', 28], ['Qual vale', 24], ['Causa provável', 50], ['O que fazer', 60]], conf.map((x) => [x.tipo, x.onde, x.a[0], x.a[1], x.b[0], x.b[1], x.vale, x.causa, x.acao]));
    return { wb, nome: `ordem-de-descarga-${agora.slice(0, 16).replace(/[-: ]/g, '')}.xlsx` };
  }

  // ---------- por horário de chegada ----------
  /** separa os caminhões por horário: a 1ª faixa vai até o 1º corte, as outras do corte anterior até o próprio. hora = chegada real ou previsão */
  function separar(dia, cortes, l) {
    return cortes.map((c, i) => { const ate = dia + ' ' + c, de = i ? dia + ' ' + cortes[i - 1] : '', meus = l.filter((v) => { const h = v.hora.slice(0, 16); return v.volume > 0 && h && h <= ate && (!de || h > de); }); return { corte: c, de: i ? cortes[i - 1] : '', recebidos: meus.filter((v) => v.recebido).sort((a, b) => b.volume - a.volume), caminho: meus.filter((v) => !v.recebido).sort((a, b) => a.hora.localeCompare(b.hora) || b.volume - a.volume) }; });
  }
  function cortes({ r, agora, cortes: cs, docas }) {
    const wb = new root.ExcelJS.Workbook(), dia = agora.slice(0, 10), FIX = [['#', 5, 'center'], ['Viagem (ID)', 22, 'left'], ['Origem', 18, 'left'], ['Linha', 24, 'left'], ['Situação', 14, 'center'], ['Chegada', 14, 'center'], ['Volume total', 12, 'right']], nF = FIX.length;
    const l = [...r.feitos, ...r.doca, ...r.patio, ...r.caminho].filter((t) => t.lida).map((t) => ({ id: t.v.id, origem: nomeV(t.v), linha: t.v.rota, situacao: { feito: 'Descarregado', doca: 'Na doca', patio: 'No pátio', caminho: 'A caminho' }[t.est], hora: t.v.chegou || t.v.esperada || '', recebido: t.est !== 'caminho', volume: t.total, bases: Object.fromEntries(t.grupos.flatMap((g) => g.bases.map((x) => [x.b === '—' ? 'Sem base no JMS' : x.b, x.n]))) }));
    const ordem = new Map(Object.keys((docas && docas.bases) || {}).map((b, i) => [O.norm(b), i])), pos = (b) => (ordem.has(O.norm(b)) ? ordem.get(O.norm(b)) : 1e9);
    for (const s of separar(dia, cs, l)) {
      const vs = s.recebidos.concat(s.caminho), B = [...new Set(vs.flatMap((v) => Object.keys(v.bases)))].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b)), nC = nF + B.length, ws = wb.addWorksheet('Até ' + s.corte.replace(':', 'h'), { views: [{ state: 'frozen', xSplit: 3, ySplit: 2, showGridLines: false, zoomScale: 85 }], pageSetup: { orientation: 'landscape', paperSize: 9 } });
      FIX.forEach((f, i) => { ws.getColumn(i + 1).width = f[1]; }); for (let c = nF + 1; c <= nC; c++) ws.getColumn(c).width = 12; ws.getRow(2).height = 30;
      Object.assign(ws.getCell(1, 1), { value: `MG CGE · ${dm(dia)} · Veículos ${s.de ? `depois das ${s.de} e até ` : 'até '}${s.corte}`, font: { bold: true, size: 14 } });
      FIX.map((f) => [f[0], f[2]]).concat(B.map((b) => [b, 'center'])).forEach((h, i) => Object.assign(ws.getCell(2, i + 1), { value: h[0], font: { bold: true, size: 9, color: { argb: COR.mut } }, fill: cheio(COR.cab), alignment: { horizontal: h[1], vertical: 'middle', wrapText: true } }));
      let n = 2; const partes = [], soma = (vv, b) => vv.reduce((a, v) => a + (b == null ? v.volume : v.bases[b] || 0), 0);
      const faixa = (txt, vv, f) => { n++; for (let c = 1; c <= nC; c++) Object.assign(ws.getCell(n, c), { fill: cheio(COR.grupo), font: { bold: true, size: 10 }, alignment: { horizontal: c > nF ? 'center' : c === nF ? 'right' : 'left' } }); ws.getCell(n, 2).value = txt; for (let c = nF; c <= nC; c++) Object.assign(ws.getCell(n, c), { value: { formula: f(letra(c)), result: soma(vv, c === nF ? null : B[c - nF - 1]) }, numFmt: NUM }); return n; };
      for (const [nome, vv] of [['Recebidos', s.recebidos], ['A caminho', s.caminho]]) {
        if (!vv.length) continue; const a = n + 2, b = n + 1 + vv.length; partes.push(faixa(`${nome}: ${vv.length} ${vv.length === 1 ? 'veículo' : 'veículos'}`, vv, (c) => `SUM(${c}${a}:${c}${b})`));
        vv.forEach((v, i) => { n++; [i + 1, v.id, v.origem, v.linha, v.situacao, serial(v.hora), v.volume].forEach((x, k) => Object.assign(ws.getCell(n, k + 1), { value: x === '' ? null : x, font: { size: 10 }, alignment: { horizontal: FIX[k][2] }, border: { bottom: fio(COR.lin) } })); ws.getCell(n, 6).numFmt = HORA; ws.getCell(n, 7).numFmt = NUM; B.forEach((x, k) => { if (v.bases[x]) Object.assign(ws.getCell(n, nF + 1 + k), { value: v.bases[x], numFmt: NUM, fill: cheio(COR.cel), font: { size: 10 }, alignment: { horizontal: 'center' } }); }); });
      }
      if (partes.length) faixa('Volume total por base', vs, (c) => partes.map((x) => c + x).join('+')); else ws.getCell(3, 2).value = 'Nenhum veículo neste horário.';
    }
    return { wb, nome: `CGE_por_base_${dia.replace(/-/g, '')}_ate_${cs.map((c) => c.replace(':', 'h')).join('_e_')}.xlsx` };
  }
  root.ORDEMXLS = { tudo, cortes, separar };
})(window);
