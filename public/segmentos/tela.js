'use strict';
/* Segmentos que saem do CGE (pedido de 31/12/2026: segmento, abreviação e cidade, com busca). A lista está em dados.js; quem desenha, busca, ordena e monta o Excel é o motor dos outros módulos (modulo.js, data-local) */
(function (root) {
  const D = root.SEGMENTOS, TIPO = { mg: ['Minas Gerais', (r) => r[3] === 'MG'], fora: ['Outros estados', (r) => r[3] !== 'MG'], centro: ['Só centros (HUB e DC)', (r) => r[4]] }, qt = (k) => D.l.filter(TIPO[k][1]).length, seg = D.l.reduce((n, r) => n + r[5].length, 0);
  /** poucos segmentos: todos na linha. Muitos (BHZ tem 22): a quantidade, e um a um ao abrir */
  const escreve = (c) => (c.length > 4 ? c.length + ' segmentos' : c.join(', '));
  root.MOD_LOCAL = (S) => {
    const f = S.f.tipo, l = f ? D.l.filter(TIPO[f][1]) : D.l;
    return { aba: '', vivo: true, lidoEm: '', frase: 'Segmento, abreviação e cidade de tudo o que sai do CGE', fontes: [[`cadastro de ${D.em}`]],
      cards: [{ t: 'Abreviações', v: D.l.length, s: `${seg} segmentos`, tom: 'az' }, { t: 'Minas Gerais', v: qt('mg') }, { t: 'Outros estados', v: qt('fora') }, { t: 'Centros', v: qt('centro'), s: 'HUB e DC' }],
      blocos: [{ k: 'tab', t: 'Para onde o CGE manda carga', s: 'busque por segmento, abreviação, cidade, bairro ou base; abra a linha com mais de um segmento', busca: 'C187-17, NSR, Nova Serrana…', vazio: 'Nada com esse filtro.', lim: 200, cols: [['Segmento', 'id'], ['Abreviação', 't'], ['Cidade', 't'], ['Bairro', 't'], ['UF', 't'], ['Tipo', 't'], ['Observação', 't']], det: ['Segmento', 'Base no JMS', 'Cidade', 'Bairro'],
        l: l.map(([s, cid, br, uf, centro, cod, obs, bases]) => Object.assign([escreve(cod), [s, 'sg'], cid, br, uf, centro ? 'Centro' : 'Base', obs, bases], { chave: s + uf })) }],
      filtros: [{ id: 'tipo', n: 'Mostrar', v: f, op: [['', `Todos (${D.l.length})`], ...Object.keys(TIPO).map((k) => [k, `${TIPO[k][0]} (${qt(k)})`])] }],
      notas: [`**Quais entram:** o destino das sacas montadas no CGE e dos veículos que saíram dele, pelo JMS, de ${D.de} a ${D.ate}.`, `**Base:** o 2º segmento da etiqueta. Vem da tela Segundo Segmento do JMS, exportada em ${D.em}, e foi conferido com a etiqueta dos pacotes. Mudança feita no JMS depois dessa data ainda não aparece aqui.`, '**Centro (HUB ou DC):** o 1º segmento da etiqueta, lido nos pacotes de dezembro. O 2º muda conforme a base final.', '**Sigla antiga:** parou de receber saca em dezembro; o segmento é o da sigla atual da mesma cidade.', '**PMN e SLR:** pelas faixas de CEP do JMS, atendem Pará de Minas e São Lourenço.'] };
  };
  /** Excel: a lista inteira e, em outra aba, cada segmento numa linha */
  root.MOD_EXCEL = async () => {
    await root.comExcel(); const wb = new root.ExcelJS.Workbook(), folha = (n, cols, l) => { const w = wb.addWorksheet(n, { views: [{ state: 'frozen', ySplit: 1 }] }); w.columns = cols.map(([header, width]) => ({ header, width })); w.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }; w.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF212529' } }; l.forEach((r) => w.addRow(r)); w.getColumn(1).alignment = { wrapText: true, vertical: 'top' }; w.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } }; };
    folha('Segmentos', [['Segmento', 36], ['Abreviação', 13], ['Cidade', 28], ['Bairro', 22], ['UF', 6], ['Tipo', 10], ['Observação', 46]], D.l.map(([s, cid, br, uf, centro, cod, obs]) => [cod.join(', '), s, cid, br, uf, centro ? 'Centro' : 'Base', obs]));
    folha('Um por linha', [['Segmento', 12], ['Abreviação', 13], ['Base no JMS', 18], ['Cidade', 28], ['Bairro', 24], ['UF', 6]], D.l.flatMap(([s, cid, br, uf, , cod, , bases]) => (bases.length ? bases.map((b) => [b[0], s, b[1], b[2], b[3], uf]) : [[cod[0], s, '', cid, br, uf]])));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()])); a.download = 'Segmentos-CGE.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
  };
  /** no computador, já abre pronto para digitar; no celular não, para o teclado não cobrir a lista */
  root.MOD_PRONTO = () => { if (matchMedia('(pointer:fine)').matches) setTimeout(() => { const i = document.querySelector('.busca input'); if (i && document.activeElement === document.body) i.focus(); }, 0); };
})(window);
