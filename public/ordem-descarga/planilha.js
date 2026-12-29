'use strict';
/* Composição do recebimento em Excel: os veículos do dia, a carga por grupo e por base, as saídas e a conferência; e o arquivo por horário de chegada, no modelo que a operação usa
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
  /** a grade da tela: um caminhão por linha e um grupo (ou uma base) por coluna, com a cor do horário ideal e o total em fórmula */
  const COR_I = { ok: ['FFD9EFE2', 'FF14603A'], risco: ['FFFBE3A8', 'FF573A00'], perdeu: ['FFF4C7C5', 'FF7A1A1A'] }, SEM = ['FFF3F6FA', 'FF2B3035'], DIA = { plano: 'Planejado para hoje', adiantado: 'Adiantado', atrasado: 'De dia anterior', aqui: 'Sem plano', depois: 'De outro dia' };
  const nomeG = (g) => g || 'Sem grupo', nomeB = (b) => (b === '—' ? 'Sem base no JMS' : b), chegada = (v) => v.chegou || v.esperada, fonte = (v) => (v.chegou ? (v.ate ? 'no máximo, ' : '') + O.dito(v.fonte) : v.eta.f ? 'previsão: ' + v.eta.f : '');
  function carga(wb, nome, por, r, hora, quando, onde) {
    const g = O.grade(r, por), dg = new Map(g.grupos.map((x) => [x.g, x])), l = g.secoes.flatMap((s) => s.l.filter((x) => x.t.lida).map((x) => [s, x])), titulo = (c) => (por === 'base' ? nomeB(c.nome) + '\n' : '') + nomeG(c.g) + (dg.get(c.g).doca ? ' · doca ' + dg.get(c.g).doca : ''), idealDe = (x, c) => (por === 'base' ? x.cel.get(c.k).bases[0] : x.t.grupos.find((y) => y.g === c.g)).i;
    const ws = aba(wb, nome, `Pacotes de cada caminhão ${por === 'base' ? 'por base de destino' : 'por grupo de embarque'} · ${quando} · verde: dá tempo do horário ideal; amarelo: fechou; vermelho: a saída ideal já foi`, [['Situação', 15], ['Ordem', 8], ['Viagem (ID)', 20], ['Origem', 16], ['Placas', 18], ['Sair até', 14, HORA], ['Pacotes', 10, NUM], ...g.cols.map((c) => [titulo(c), 14, NUM])], l.map(([s, x]) => [onde[s.est][1], x.n, x.t.v.id, nomeV(x.t.v), x.t.v.placas.join(' · '), serial(x.t.prazo && x.t.prazo.t), x.t.total, ...g.cols.map((c) => (x.cel.get(c.k) || {}).q || null)]), 4); ws.getRow(2).height = por === 'base' ? 46 : 34;
    l.forEach(([, x], i) => g.cols.forEach((c, k) => { const y = x.cel.get(c.k); if (!y) return; const j = idealDe(x, c), f = (j && COR_I[j.s]) || SEM; Object.assign(ws.getCell(i + 3, k + 8), { fill: cheio(f[0]), font: { size: 10, bold: true, color: { argb: f[1] } }, alignment: { horizontal: 'center' } }); }));
    if (l.length) { const n = l.length + 3; ws.getCell(n, 1).value = 'Total'; [g.total, ...g.cols.map((c) => g.q.get(c.k) || 0)].forEach((t, k) => Object.assign(ws.getCell(n, k + 7), { value: { formula: `SUM(${letra(k + 7)}3:${letra(k + 7)}${n - 1})`, result: t }, numFmt: NUM, alignment: { horizontal: k ? 'center' : 'right' } })); for (let k = 1; k <= g.cols.length + 7; k++) Object.assign(ws.getCell(n, k), { fill: cheio(COR.grupo), font: { size: 10, bold: true } }); }
  }
  /** quantos pacotes têm cada saída como horário ideal */
  function contam(r) { const m = new Map(); for (const t of r.todos) for (const g of t.grupos) for (const x of g.bases) if (x.i) m.set(x.i.j, (m.get(x.i.j) || 0) + x.n); return m; }
  function tudo({ r, agora, hora, conf, saidas, onde, st }) {
    const wb = new root.ExcelJS.Workbook(), todos = O.ESTAGIOS.flatMap((e) => r[e].map((t, i) => [e, i + 1, t])), quando = `MG CGE · ${dm(agora.slice(0, 10))} às ${agora.slice(11, 16)}`;
    aba(wb, 'Veículos do dia', 'Veículos do dia · ' + quando, [['Situação', 15], ['Ordem', 8], ['Dia', 18], ['Viagem (ID)', 20], ['Origem', 16], ['Rota', 24], ['Placas', 18], ['Chegada planejada', 14, HORA], ['Chegada real ou prevista', 14, HORA], ['Fonte da chegada', 18], ['Diferença (min)', 11, '0'], ['Pacotes', 10, NUM], ['Fonte dos pacotes', 12], ['Sair até', 14, HORA], ['Pacotes nesse horário', 12, NUM], ['Já perderam a saída', 12, NUM], ['Grupos de embarque', 60]],
      todos.map(([e, n, t]) => [onde[e][1], n, DIA[t.dia] || '', t.v.id, nomeV(t.v), t.v.rota, t.v.placas.join(' · '), serial(t.plano), serial(chegada(t.v)), fonte(t.v), t.plano && chegada(t.v) ? t.dif : null, O.pacotes(t), t.lida ? 'JMS' : O.dito(t.v.prevF), serial(t.prazo && t.prazo.t), t.prazo ? t.prazo.q : null, t.perdeu, t.grupos.map((g) => `${nomeG(g.g)}: ${g.q}`).join(' | ')]), 4);
    carga(wb, 'Grupos de embarque', 'grupo', r, hora, quando, onde); carga(wb, 'Bases de destino', 'base', r, hora, quando, onde);
    const q = contam(r); aba(wb, 'Saídas do CGE', 'Saídas do CGE, pelo JMS · ' + quando, [['Saída', 14, HORA], ['Grupo', 20], ['Destino', 22], ['Situação', 16], ['Fecha a carga', 14, HORA], ['Cadastro da linha', 14, HORA], ['Saiu às', 14, HORA], ['Linha', 34], ['Viagem', 20], ['Passa em', 40], ['Pacotes com este horário ideal', 14, NUM]], saidas.map((j) => [serial(j.t), j.g, j.para, st[j.st][1], serial(R.soma(j.t, -j.margem)), serial(j.cad), serial(j.saiu), j.nome, j.id, j.nomes.join(', '), q.get(j) || null]));
    aba(wb, 'Conferência', 'Onde as fontes não batem · ' + quando, [['Tipo', 22], ['Onde', 40], ['O que cada fonte diz', 52], ['Qual vale', 24], ['Causa provável', 50], ['O que fazer', 60]], conf.map((x) => [x.tipo, x.onde, x.vs.map((y) => y.join(': ')).join(' | '), x.vale, x.causa, x.acao]));
    return { wb, nome: `composicao-do-recebimento-${agora.slice(0, 16).replace(/[-: ]/g, '')}.xlsx` };
  }

  // ---------- por horário de chegada ----------
  /** separa os caminhões por horário: a 1ª faixa vai até o 1º corte, as outras do corte anterior até o próprio. hora = chegada real ou previsão */
  function separar(dia, cortes, l) {
    return cortes.map((c, i) => { const ate = dia + ' ' + c, de = i ? dia + ' ' + cortes[i - 1] : '', meus = l.filter((v) => { const h = v.hora.slice(0, 16); return v.volume > 0 && h && h <= ate && (!de || h > de); }); return { corte: c, de: i ? cortes[i - 1] : '', recebidos: meus.filter((v) => v.recebido).sort((a, b) => b.volume - a.volume), caminho: meus.filter((v) => !v.recebido).sort((a, b) => a.hora.localeCompare(b.hora) || b.volume - a.volume) }; });
  }
  function cortes({ r, agora, cortes: cs, docas }) {
    const wb = new root.ExcelJS.Workbook(), dia = agora.slice(0, 10), FIX = [['#', 5, 'center'], ['Viagem (ID)', 22, 'left'], ['Origem', 18, 'left'], ['Linha', 24, 'left'], ['Situação', 14, 'center'], ['Chegada', 14, 'center'], ['Volume total', 12, 'right']], nF = FIX.length;
    const l = [...r.feito, ...r.doca, ...r.patio, ...r.caminho, ...r.previsto].filter((t) => t.lida).map((t) => ({ id: t.v.id, origem: nomeV(t.v), linha: t.v.rota, situacao: { feito: 'Descarregado', doca: 'Na doca', patio: 'No pátio', caminho: 'A caminho', previsto: 'Na origem' }[t.est], hora: t.v.chegou || t.v.esperada || '', recebido: !['caminho', 'previsto'].includes(t.est), volume: t.total, bases: Object.fromEntries(t.grupos.flatMap((g) => g.bases.map((x) => [x.b === '—' ? 'Sem base no JMS' : x.b, x.n]))) }));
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
