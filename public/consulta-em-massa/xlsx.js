'use strict';
/* Gerador de .xlsx sem biblioteca: aguenta centenas de milhares de linhas, que a biblioteca das outras páginas não aguenta no navegador.
   Uso: PLANILHA.excel([{ nome, titulos, linhas, larguras }]) -> Promise<Blob> */
(function (root) {
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  async function zip(arquivos) {
    const enc = new TextEncoder(), partes = [], indice = [];
    let pos = 0, tamIndice = 0;
    const bloco = (tam, campos) => { const b = new Uint8Array(tam), d = new DataView(b.buffer); campos.forEach(([o, v, n]) => n === 2 ? d.setUint16(o, v, true) : d.setUint32(o, v, true)); return b; };
    for (const [nome, conteudo] of arquivos) {
      const n = enc.encode(nome), origem = new Blob(Array.isArray(conteudo) ? conteudo : [conteudo]);
      const c = crc(new Uint8Array(await origem.arrayBuffer())), t = origem.size;
      const comp = await new Response(origem.stream().pipeThrough(new CompressionStream('deflate-raw'))).blob();
      const k = comp.size;
      const local = bloco(30, [[0, 0x04034b50], [4, 20, 2], [8, 8, 2], [12, 33, 2], [14, c], [18, k], [22, t], [26, n.length, 2]]);
      const central = bloco(46, [[0, 0x02014b50], [4, 20, 2], [6, 20, 2], [10, 8, 2], [14, 33, 2], [16, c], [20, k], [24, t], [28, n.length, 2], [42, pos]]);
      partes.push(local, n, comp); indice.push(central, n);
      pos += 30 + n.length + k; tamIndice += 46 + n.length;
    }
    const fim = bloco(22, [[0, 0x06054b50], [8, arquivos.length, 2], [10, arquivos.length, 2], [12, tamIndice], [16, pos]]);
    return new Blob([...partes, ...indice, fim], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xml = v => String(v).replace(/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu, '').slice(0, 32000)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const letra = i => (i >= 26 ? letra(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);
  function planilha(titulos, linhas, cols) {
    const cel = (v, c, r) => { const e = r === 1 ? ' s="1"' : ''; return typeof v === 'number'
      ? `<c r="${letra(c)}${r}" t="n"${e}><v>${v}</v></c>`
      : `<c r="${letra(c)}${r}" t="inlineStr"${e}><is><t xml:space="preserve">${xml(v == null ? '' : v)}</t></is></c>`; };
    const linhaXml = (l, i) => `<row r="${i + 1}">${l.map((v, c) => cel(v, c, i + 1)).join('')}</row>`;
    const corpo = [new Blob([linhaXml(titulos, 0)])];
    for (let i = 0; i < linhas.length; i += 2000) corpo.push(new Blob([linhas.slice(i, i + 2000).map((l, j) => linhaXml(l, i + j + 1)).join('')]));
    const larguras = cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
    return [`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${larguras}</cols><sheetData>`, ...corpo, `</sheetData></worksheet>`];
  }
  function excel(abas) {
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006/relationships';
    const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    return zip([
      ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${abas.map((a, i) => `<sheet name="${a.nome}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${P}">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Segoe UI"/><family val="2"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF212529"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ...abas.map((a, i) => [`xl/worksheets/sheet${i + 1}.xml`, planilha(a.titulos, a.linhas, a.larguras)])
    ]);
  }
  if (typeof module === 'object' && module.exports) module.exports = { excel }; else root.PLANILHA = { excel };
})(typeof window !== 'undefined' ? window : globalThis);
