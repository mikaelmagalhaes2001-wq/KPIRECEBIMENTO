'use strict';
/* QUANTIDADE RECEBIDA de cada veículo, para a TV de Recebimento (somente leitura). Vale a lista de bipes de descarga da própria viagem no JMS ("Monitoramento de
   descarga do veículo"): o bipe aparece lá em 10 a 20 s, enquanto o resumo do JMS chega horas atrasado (medido: 1.164 no resumo com 2.764 na lista).
   Conta cada pacote uma vez, na hora do 1º bipe, por qualquer conta: sorter, coletor ou BALANÇA CGE. Não conta a etiqueta de saca (BR + 11 números).
   A balança ficou de fora de 03/12 a 25/12/2026: num caminhão isso escondia 18.051 dos 20.452 pacotes, e a planilha da operação sempre os contou.
   Pacote bipado na descarga de dois caminhões (772 em 343.883, de 22 a 24/12/2026: voltou em outra viagem ou foi bipado no ID errado) entra no recebido só pelo primeiro bipe.
   Primeiro pergunta só o TOTAL de bipes, que é leve; a lista inteira só é lida de novo quando o total muda. */
const { BASE } = require('../public/analiserecebcore.js'), { txt, num, diaOp, turno, entre } = require('../public/tv-q7m4xk/regras.js');
const MUITOS = 200;   // bipes repetidos de um mesmo caminhão que já merecem aviso
const PRIMARIA = 'trackingDeatil/unloading/scan/page', SECUNDARIA = 'tmsBranchTrackingDetail/unloading/scan/page', PARALELO = 3, SACA = /^BR\d{11}$/;
const FECHA_MIN = 180, TARDE = 15 * 60e3;   // coletor pode mandar bipe atrasado: até 3 h depois do fim o total é conferido de 5 em 5 min; depois, de 15 em 15, enquanto o veículo estiver na tela (28/12/2026: 7 de 29 veículos receberam de 1 a 13 bipes depois dessas 3 h)

/** bipes -> { q: pacotes, t: { 'AAAA-MM-DD T1': pacotes }, ini, ult } pelo dia e turno da operação em que cada pacote foi bipado */
function contar(bipes, primeiro = new Map()) {
  const t = {}; let ini = '', ult = '';
  for (const x of bipes) { const b = txt(x.billCode), h = txt(x.scanTime); if (!b || h.length < 19 || SACA.test(b)) continue; const a = primeiro.get(b); if (!a || h < a) primeiro.set(b, h); }
  for (const h of primeiro.values()) { const k = diaOp(h) + ' ' + turno(h); t[k] = (t[k] || 0) + 1; if (!ini || h < ini) ini = h; if (h > ult) ult = h; }
  return { q: primeiro.size, t, ini, ult };
}

/** código do pacote num número: os de 15 dígitos são eles mesmos; os outros, um resumo de 52 bits, negativo para não se misturar */
function numero(b) { if (/^[1-9]\d{0,14}$/.test(b)) return Number(b); let x = 0xdeadbeef, y = 0x41c6ce57; for (let i = 0; i < b.length; i++) { const c = b.charCodeAt(i); x = Math.imul(x ^ c, 2654435761); y = Math.imul(y ^ c, 1597334677); } return -(4294967296 * (y >>> 0 & 0xfffff) + (x >>> 0)); }
const { emPedacos } = require('./passagem.js');
const segundo = (h) => Date.parse(h.slice(0, 19).replace(' ', 'T') + 'Z') / 1000, escrita = (s) => new Date(s * 1000).toISOString().slice(0, 19).replace('T', ' ');
/** quem já foi bipado antes em outro caminhão. Guarda só número e segundo de cada pacote, em ordem (12 bytes cada) */
function criarDobros() {
  let conta = null; const mudou = () => { conta = null; };
  const listas = new Map(), dobro = new Map();   // dobro: pacote -> Map(viagem -> segundo do 1º bipe)
  function tirar(id) { mudou(); if (!listas.delete(id)) return; for (const [k, m] of dobro) if (m.delete(id) && m.size < 2) dobro.delete(k); }
  function por(id, primeiro) {
    tirar(id); const l = [...primeiro].map(([b, h]) => [numero(b), segundo(h)]).sort((a, b) => a[0] - b[0]), c = Float64Array.from(l, (x) => x[0]), s = Float64Array.from(l, (x) => x[1]);
    for (const [o, g] of listas) for (let i = 0, j = 0; i < c.length && j < g.c.length;) { if (c[i] < g.c[j]) i++; else if (c[i] > g.c[j]) j++; else { let m = dobro.get(c[i]); if (!m) dobro.set(c[i], m = new Map()); m.set(id, s[i++]); m.set(o, g.s[j++]); } }
    listas.set(id, { c, s });
  }
  /** { o: { viagem: { 'dia turno': pacotes que já tinham entrado por outro caminhão } }, de: { viagem: [o caminhão de onde vem a maior parte deles, quantos] } } */
  function contas() {
    if (conta) return conta; const o = {}, por = {}; for (const m of dobro.values()) { const l = [...m].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)); for (const [id, s] of l.slice(1)) { const h = escrita(s), k = diaOp(h) + ' ' + turno(h), x = o[id] || (o[id] = {}); x[k] = (x[k] || 0) + 1; const y = por[id] || (por[id] = {}); y[l[0][0]] = (y[l[0][0]] || 0) + 1; } }
    return (conta = { o, de: Object.fromEntries(Object.entries(por).map(([id, y]) => [id, Object.entries(y).sort((a, b) => b[1] - a[1])[0]])) });
  }
  /** segundo do 1º bipe do pacote na lista deste caminhão; 0 = não está nela; null = caminhão que não acompanhamos */
  function quando(id, n) { const g = listas.get(id); if (!g) return null; let a = 0, b = g.c.length - 1; while (a <= b) { const m = (a + b) >> 1; if (g.c[m] === n) return g.s[m]; if (g.c[m] < n) a = m + 1; else b = m - 1; } return 0; }
  /** segundo do primeiro bipe de um pacote que está na lista de dois caminhões ou mais; null = está em um só */
  const primeira = (n) => { const m = dobro.get(n); return m ? Math.min(...m.values()) : null; };
  return { por, tirar, repetidos: () => contas().o, contas, mudou, quando, primeira, listas, dobro };
}

function criarDescargas(relogio = Date.now) {
  const dobros = criarDobros();
  const vezes = new Map(), guardadas = new Map();   // id -> { totais, q, t, ini, ult, em, visto, erro }
  const de = (id, tamanho) => ({ current: 1, size: tamanho, shipmentNo: id, scanNetworkCode: BASE });
  async function inteira(api, caminho, id, total) {
    for (let k = 0, tam = total + 500; k < 3; k++) { const d = (await api(caminho, de(id, tam))) || {}, l = d.records || []; if (l.length >= num(d.total) && l.length >= total) return l; tam = Math.max(num(d.total), total) + 2000; }
    throw new Error('o JMS entregou os bipes de ' + id + ' pela metade');
  }
  /** lê quem está na hora. alvos = [{ id, sit, fim }]; agora = hora de Brasília; avisar() = tem número novo. Devolve quantas falharam */
  async function ler(api, alvos, agora, avisar = () => {}) {
    const vivos = new Set(alvos.map((a) => a.id)), t0 = relogio(); for (const id of [...guardadas.keys()]) if (!vivos.has(id)) { guardadas.delete(id); dobros.tirar(id); }
    const fechou = (a) => { const g = guardadas.get(a.id); return !!(a.fim && g && g.visto && entre(a.fim, g.visto) >= FECHA_MIN); }, espera = (a) => (fechou(a) ? TARDE : a.sit === 'descg' ? 0 : a.sit === 'feito' ? 5 * 60e3 : 40e3);
    const naHora = (a) => { const g = guardadas.get(a.id); if (!g || g.erro) return true; if (a.fim && (!g.visto || g.visto < a.fim)) return true; return t0 - g.em >= espera(a) - 5e3; };
    const ordem = { descg: 0, patio: 1, feito: 2 }, l = alvos.filter(naHora).sort((a, b) => (ordem[a.sit] ?? 1) - (ordem[b.sit] ?? 1) || (b.fim || '').localeCompare(a.fim || ''));
    let i = 0, falhas = 0, ultimoErro = null, lidas = 0;
    await Promise.all(Array.from({ length: Math.min(PARALELO, l.length) }, async () => {
      while (i < l.length) {
        const { id } = l[i++], g = guardadas.get(id), caminhos = /^S[ER]TR/i.test(id) ? [PRIMARIA, SECUNDARIA] : [PRIMARIA];   // secundária: cada endereço pode trazer só uma parte
        try {
          const totais = []; for (const c of caminhos) totais.push(num(((await api(c, de(id, 1))) || {}).total));
          if (g && !g.erro && g.totais.join() === totais.join()) { vezes.delete(id); g.em = relogio(); g.visto = agora; lidas++; continue; }
          const bipes = []; for (let k = 0; k < caminhos.length; k++) if (totais[k]) for (const x of await inteira(api, caminhos[k], id, totais[k])) bipes.push(x);
          const primeiro = new Map(); vezes.delete(id); guardadas.set(id, Object.assign({ totais, em: relogio(), visto: agora }, contar(bipes, primeiro))); dobros.por(id, primeiro); lidas++; avisar();
        } catch (e) { if (e.status === 401) throw e; falhas++; ultimoErro = e; vezes.set(id, (vezes.get(id) || 0) + 1); if (g) g.erro = true; }
      }
    }));
    if (falhas && !lidas) throw ultimoErro; return falhas;
  }
  /** { ID: { q, t, rep?, ini, ult, visto, velho? } }: rep = por dia e turno, os que já tinham sido bipados em outro caminhão; repDe = [caminhão, quantos], se são muitos do mesmo; visto = até que hora o total foi conferido; velho = a última conferência falhou */
  const todas = () => { const { o: rep, de } = dobros.contas(); return Object.fromEntries([...guardadas].map(([id, g]) => [id, Object.assign({ q: g.q, t: g.t, ini: g.ini, ult: g.ult, visto: g.visto }, rep[id] ? { rep: rep[id] } : {}, de[id] && de[id][1] >= MUITOS ? { repDe: de[id] } : {}, g.erro ? { velho: true } : {})])); };
  /** a descarga que os bipes mostram, para o caminhão sem deslacre: começa na primeira hora com DOCA pacotes ou mais, contada a partir de `desde` (regras.js, bipeDesde). { q: pacotes dali em diante, ini } */
  const docas = new Map();
  function doca(id, desde, minimo) {
    const g = dobros.listas.get(id); if (!g || desde === null) return { q: 0, ini: '' }; const m = docas.get(id); if (m && m.g === g && m.desde === desde) return m.r;
    const de = desde ? segundo(desde) : 0, s = g.s.filter((x) => x >= de).sort(); let i = 0; while (i + minimo <= s.length && s[i + minimo - 1] - s[i] > 3600) i++;
    const r = i + minimo <= s.length ? { q: s.length - i, ini: escrita(s[i]) } : { q: 0, ini: '' }; docas.set(id, { g, desde, r }); for (const k of docas.keys()) if (!dobros.listas.has(k)) docas.delete(k); return r;
  }
  /** bipes que entraram depois do fim que a operação registrou no JMS: [quantos, quantos nos últimos 15 min]. A conta é refeita uma vez por minuto */
  const tardios = new Map();
  function depois(id, fim, agora) {
    const g = dobros.listas.get(id); if (!g) return [0, 0]; const k = fim + agora.slice(0, 16), m = tardios.get(id); if (m && m.g === g && m.k === k) return m.r; const f = segundo(fim), u = segundo(agora) - 900, r = [0, 0]; for (const x of g.s) if (x > f) { r[0]++; if (x > u) r[1]++; }
    tardios.set(id, { g, k, r }); for (const x of tardios.keys()) if (!dobros.listas.has(x)) tardios.delete(x); return r;
  }
  return { ler, todas, doca, depois, falhou: (id) => vezes.get(id) || 0, quando: dobros.quando, primeira: dobros.primeira, listas: dobros.listas,
    /* passagem.js: um caminhão por vez, com a lista de bipes dele */
    *sair() { for (const [id, g] of guardadas) yield { id, g, l: dobros.listas.get(id) }; for (const l of emPedacos(dobros.dobro, 5000)) yield { dobro: l }; },
    entrar(x) { if (x.id) { guardadas.set(x.id, x.g); if (x.l) dobros.listas.set(x.id, { c: x.l.c.slice(), s: x.l.s.slice() }); } for (const [k, m] of x.dobro || []) dobros.dobro.set(k, m); dobros.mudou(); } };
}

module.exports = { criarDescargas, criarDobros, contar, numero, SACA, PRIMARIA, SECUNDARIA };
