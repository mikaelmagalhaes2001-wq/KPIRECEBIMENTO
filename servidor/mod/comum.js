'use strict';
/* O que todos os módulos de indicadores usam: dia e turnos do sistema, diferenças de horário, contagens e o histórico de bipes dos pacotes no JMS */
const { emFila, soCampos } = require('../relatorios.js'), { emOrdem } = require('../empate.js'), { somaDia } = require('../../public/analiserecebcore.js');
const CGE = 'MG CGE', SITE = '53102', REGIONAL = '310000', LISTA = 'scanRecordQuery/listPage', TS = ['T3', 'T1', 'T2'];   // na ordem do dia da operação
const txt = (v) => (v === null || v === undefined ? '' : String(v).trim()), up = (v) => txt(v).toUpperCase(), num = (v) => { const n = Number(String(v ?? '').replace('%', '')); return Number.isFinite(n) ? n : 0; };
/** nome do JMS sem a parte em chinês */
const pt = (s) => txt(s).replace(/[\u3000-\u9fff\uff00-\uffef]+/g, '').replace(/^[\s,.;:()\-]+|[\s,;:(\-]+$/g, '').trim();
/** o dia da operação começa às 22:00 da véspera, com o T3, e termina às 21:59, com o T2 (pedido de 29/12/2026): T3 das 22 às 06, T1 das 06 às 13, T2 das 13 às 22 */
const janelaOp = (dia) => [somaDia(dia, -1) + ' 22:00:00', dia + ' 21:59:59'], diaOp = (s) => (txt(s).slice(11, 13) >= '22' ? somaDia(s.slice(0, 10), 1) : txt(s).slice(0, 10)), HORAS = Array.from({ length: 24 }, (_x, i) => (i + 22) % 24), DIA_OP = 'dia da operação, das 22:00 da véspera às 21:59';
const turno = (s) => { const h = Number(txt(s).slice(11, 13)); return txt(s).length < 13 || !Number.isFinite(h) ? '' : h >= 6 && h < 13 ? 'T1' : h >= 13 && h < 22 ? 'T2' : 'T3'; };
const ms = (s) => (txt(s).length >= 10 ? Date.parse(s.slice(0, 10) + 'T' + (s.slice(11, 19) || '00:00:00') + 'Z') : NaN), mins = (a, b) => { const x = (ms(b) - ms(a)) / 6e4; return Number.isFinite(x) ? Math.round(x) : null; };
const soma = (l, f) => l.reduce((s, x) => s + (Number(f(x)) || 0), 0), razao = (a, b) => (b ? a / b : null);
const mediana = (l) => { const s = l.filter((x) => x !== null && x !== undefined && Number.isFinite(x)).sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
/** agrupa e ordena do maior para o menor: [{ k, n, v }] (v = soma de valor(x)) */
function ranking(l, chave, valor = () => 0, vazio = 'Não informado') { const m = new Map(); for (const x of l) { const k = chave(x) || vazio; let g = m.get(k); if (!g) m.set(k, (g = { k, n: 0, v: 0, l: [] })); g.n++; g.v += Number(valor(x)) || 0; g.l.push(x); } return [...m.values()].sort((a, b) => b.n - a.n || b.v - a.v || (a.k < b.k ? -1 : 1)); }
const br = (d) => d.slice(8, 10) + '/' + d.slice(5, 7), dh = (s) => (txt(s).length >= 16 ? br(s) + ' ' + s.slice(11, 16) : ''), periodo = (de, ate) => (de === ate ? br(de) : br(de) + ' a ' + br(ate)), fmt = (n) => Math.round(n).toLocaleString('pt-BR'), plural = (n, um, l) => fmt(n) + ' ' + (n === 1 ? um : l);

/** histórico de bipes de cada pacote, em qualquer base: Map pacote -> bipes em ordem, cada um uma vez. O JMS dá 100 por página e pagina fora de ordem: cada pergunta leva só os pacotes que cabem numa página.
    campos = os únicos que serão usados de cada bipe: com milhares de pacotes, sem isso a memória da hospedagem acaba */
async function historico(api, ids, avisar, { juntos = 4, porVez = 6, campos } = {}) {
  const pega = campos ? soCampos(campos) : (x) => x;
  const r = new Map(ids.map((b) => [b, []])), lotes = []; for (let i = 0; i < ids.length; i += porVez) lotes.push(ids.slice(i, i + porVez)); let feitos = 0;
  const corpo = (l, n = 1) => ({ current: n, size: 100, startDates: '2020-01-01 00:00:00', endDates: '2099-12-31 23:59:59', scanSite: REGIONAL, scanType: '全部', sortName: 'scanDate', sortOrder: 'asc', bilNos: l, billType: 1, sendSites: [], reachAddressList: [], querySub: '', countryId: '1' });
  async function traz(l) {
    const a = await api(LISTA, corpo(l)) || {}, total = Number(a.total) || 0; let regs = a.records || [];
    if (total > 100) { if (l.length > 1) { const m = l.length >> 1; await traz(l.slice(0, m)); return traz(l.slice(m)); } for (let p = 2; p <= Math.ceil(total / 100); p++) regs = regs.concat((await api(LISTA, corpo(l, p)) || {}).records || []); }
    const visto = new Set(); for (const x of regs) { const k = [x.billNo, x.scanDate, x.scanType, x.inputDept, x.transferCode].join('|'); if (visto.has(k)) continue; visto.add(k); const g = r.get(txt(x.billNo)); if (g) g.push(pega(x)); } feitos += l.length; if (avisar) avisar(feitos, ids.length);
  }
  await emFila(lotes, juntos, traz); for (const l of r.values()) l.sort(emOrdem); return r;
}
/** carregamento e descarga pelo nome que o JMS dá ao bipe */
const ehCarga = (x) => /digitaliza[cç][aã]o de carregamento/i.test(txt(x.scanType)), ehDescarga = (x) => /digitaliza[cç][aã]o de descarga|chegadas ao centro/i.test(txt(x.scanType));
module.exports = { CGE, SITE, REGIONAL, TS, janelaOp, diaOp, HORAS, DIA_OP, txt, up, num, pt, turno, ms, mins, soma, razao, mediana, ranking, br, dh, periodo, fmt, plural, historico, ehCarga, ehDescarga };
