// Lê a planilha do sorter (Sort_Trace_Data_….xlsx: uma linha por peça) no próprio navegador, em pedaços: um dia inteiro passa de 80 mil linhas.
// Só as três colunas que a conta usa saem daqui. Nada é enviado ao servidor.
const COLUNAS = { entrada: 'feeding time', saida: 'discharge time', erro: 'exception message' };
const NAO_E = 'não é uma planilha .xlsx';

/** arquivos dentro do .xlsx (que é um zip): nome -> { metodo, tam, local } */
async function abrirZip(arq) {
  const f = new DataView(await arq.slice(Math.max(0, arq.size - 65558)).arrayBuffer()); let p = f.byteLength - 22;
  while (p >= 0 && f.getUint32(p, true) !== 0x06054b50) p--;
  if (p < 0) throw new Error(NAO_E);
  const ini = f.getUint32(p + 16, true), d = new DataView(await arq.slice(ini, ini + f.getUint32(p + 12, true)).arrayBuffer()), m = new Map();
  for (let i = 0; i + 46 <= d.byteLength && d.getUint32(i, true) === 0x02014b50;) {
    const n = d.getUint16(i + 28, true);
    m.set(new TextDecoder().decode(new Uint8Array(d.buffer, i + 46, n)), { metodo: d.getUint16(i + 10, true), tam: d.getUint32(i + 20, true), local: d.getUint32(i + 42, true) });
    i += 46 + n + d.getUint16(i + 30, true) + d.getUint16(i + 32, true);
  }
  return m;
}
/** texto de um arquivo do zip, em pedaços que sempre terminam em `fecha` */
async function* pedacos(arq, e, fecha) {
  const c = new DataView(await arq.slice(e.local, e.local + 30).arrayBuffer()), ini = e.local + 30 + c.getUint16(26, true) + c.getUint16(28, true);
  let s = arq.slice(ini, ini + e.tam).stream(); if (e.metodo) s = s.pipeThrough(new DecompressionStream('deflate-raw'));
  const r = s.pipeThrough(new TextDecoderStream()).getReader(); let b = '';
  for (;;) {
    const { done, value } = await r.read(); if (done) break;
    b += value; const p = b.lastIndexOf(fecha); if (p < 0) continue;
    yield b.slice(0, p + fecha.length); b = b.slice(p + fecha.length);
  }
}
const semXml = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, (_, n, x, w) => (w ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[w.toLowerCase()] : String.fromCodePoint(n ? +n : parseInt(x, 16))));
const textos = (x) => { let s = ''; for (const m of x.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)) s += m[1]; return semXml(s); };
/** data e hora: texto "2026-12-23 09:26:41" ou número de data do Excel -> ms (0 = vazio) */
function quando(v) {
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 86400) * 1000); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).getTime(); }
  const m = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(v || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime() : 0;
}
/** chama `peca({ entrada, saida, erro })` para cada linha da planilha e devolve quantas foram */
async function lerTrace(arq, peca) {
  const zip = await abrirZip(arq), ss = [], nomes = [...zip.keys()], abas = nomes.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n));
  if (!abas.length) throw new Error(NAO_E);
  const comuns = nomes.find((n) => /^xl\/sharedStrings\.xml$/i.test(n));
  if (comuns) for await (const t of pedacos(arq, zip.get(comuns), '</si>')) for (const m of t.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\/>/g)) ss.push(textos((m[1] || '').replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  for (const aba of abas) {
    let cab = null, linhas = 0, n = 0;
    for await (const t of pedacos(arq, zip.get(aba), '</row>')) for (const l of t.matchAll(/<row\b[^>]*?>([\s\S]*?)<\/row>/g)) {
      const v = {}; let col = 0;
      for (const c of l[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const r = /\br="([A-Z]+)/.exec(c[1]); col = r ? [...r[1]].reduce((x, y) => x * 26 + y.charCodeAt(0) - 64, 0) : col + 1;
        if (c[2] === undefined || (cab && !cab.usa.has(col))) continue;
        const tipo = (/\bt="(\w+)"/.exec(c[1]) || [])[1], x = (/<v[^>]*>([^<]*)<\/v>/.exec(c[2]) || [])[1];
        v[col] = tipo === 'inlineStr' ? textos(c[2]) : x === undefined ? '' : tipo === 's' ? ss[+x] || '' : tipo ? semXml(x) : Number(x);
      }
      if (!cab) {
        const acha = (nome) => Number(Object.keys(v).find((k) => String(v[k]).trim().toLowerCase() === nome)) || 0, c = Object.fromEntries(Object.entries(COLUNAS).map(([k, nome]) => [k, acha(nome)]));
        if (Object.values(c).every(Boolean)) cab = { ...c, usa: new Set(Object.values(c)) }; else if (++n >= 20) break;
        continue;
      }
      const entrada = quando(v[cab.entrada]); if (!entrada) continue;
      linhas++; peca({ entrada, saida: quando(v[cab.saida]), erro: String(v[cab.erro] || '').trim() });
    }
    if (cab) return linhas;
  }
  throw new Error('não achei as colunas "feeding time", "discharge time" e "Exception message"');
}
