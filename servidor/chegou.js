'use strict';
/* EXPEDIDO E NÃO CHEGOU, conferido pacote a pacote no JMS (somente leitura).
   A lista "carregado sem descarga" da viagem não prova que o pacote faltou: ela só olha o bipe de descarga feito NAQUELA viagem. Medido nas 30 viagens deslacradas no CGE em 23 e 24/12/2026:
   dos 47.417 pacotes dessa lista, 39.837 (84%) tinham outro bipe no CGE depois do carregamento (descarga em outra viagem ou sem número de viagem, saca, carregamento na saída).
   Dos que sobraram, 87% tinham o registro "Encomenda expedida mas não chegou" feito pelo próprio CGE.
   A prova é o histórico do pacote. Do mais barato ao mais caro: bipes de carregamento, de descarga e, só para quem não apareceu em nenhum dos dois, o histórico inteiro. */
const PASSOS = [['装车扫描', 24], ['卸车扫描', 24], ['', 7]], PAGINA = 100, PROBLEMA = /problem/i, NAO_CHEGOU = /não\.chegou|有发未到/i, VALE = 25 * 60e3, MAX = 150e3;
const { emPedacos } = require('./passagem.js');
const txt = (v) => (v == null || v === 'null' ? '' : String(v).trim()), norm = (s) => txt(s).toUpperCase().replace(/\s+/g, '');

/** pedir(tipo, remessas, pagina) -> { total, records }. relogio = agora em ms */
function criarChegou(relogio = Date.now) {
  const sabe = new Map(), pedindo = new Map();   // base|remessa -> hora em que chegou (texto; não muda mais) ou { em, v } de quem não chegou: quase todas chegaram, e só o texto ocupa bem menos
  const resposta = (g) => (typeof g === 'string' ? ['c', g] : g.v);
  const vale = (g, desde) => g && (typeof g === 'string' ? g > desde : relogio() - g.em < VALE);
  async function bipes(pedir, tipo, l, r) {
    const a = (await pedir(tipo, l, 1)) || {}, n = Number(a.total) || 0;
    if (n > PAGINA && l.length > 1) { const m = l.length >> 1; return void await Promise.all([bipes(pedir, tipo, l.slice(0, m), r), bipes(pedir, tipo, l.slice(m), r)]); }
    const todas = [...(a.records || [])]; for (let p = 2; p <= Math.ceil(n / PAGINA); p++) todas.push(...(((await pedir(tipo, l, p)) || {}).records || []));
    for (const x of todas) { const b = txt(x.billNo); if (!r.has(b)) r.set(b, []); r.get(b).push({ d: txt(x.scanDate), t: txt(x.scanType), b: txt(x.inputDept), m: txt(x.difficultType) }); }
  }
  async function conferir(pedir, base, lote) {
    let falta = lote; const guardar = (b, v) => { const k = base + '|' + b; sabe.delete(k); sabe.set(k, v[0] === 'c' ? v[1] : { em: relogio(), v }); };
    for (const [tipo, por] of PASSOS) {
      if (!falta.length) return; const r = new Map(), partes = []; for (let i = 0; i < falta.length; i += por) partes.push(falta.slice(i, i + por).map((x) => x[0]));
      await Promise.all(partes.map((l) => bipes(pedir, tipo, l, r)));
      falta = falta.filter(([b, desde]) => {
        const l = (r.get(b) || []).filter((x) => x.d > desde).sort((x, y) => (x.d < y.d ? -1 : 1)), fis = l.filter((x) => !PROBLEMA.test(x.t)), aqui = fis.find((x) => norm(x.b) === base);
        if (aqui) { guardar(b, ['c', aqui.d]); return false; } if (tipo) return true;
        const u = fis[fis.length - 1], e = l.find((x) => NAO_CHEGOU.test(x.m) && norm(x.b) === base); guardar(b, [u ? 'o' : '', u ? u.d : '', u ? u.b : '', e ? e.d : '']); return false;
      });
    }
  }
  /** base = nome do destino; lista = [[remessa, hora do carregamento na origem]]. Devolve { remessa: ['c', hora do 1º bipe no destino] = chegou | ['o', hora, base, registro] = apareceu em outra base |
      ['', '', '', registro] = nenhum bipe depois do carregamento }. registro = hora em que o próprio destino lançou "expedida mas não chegou" no JMS */
  async function chegou(pedir, base, lista) {
    base = norm(base); const novas = [], espera = new Set();
    for (const x of lista) { const k = base + '|' + x[0]; if (vale(sabe.get(k), x[1])) continue; if (pedindo.has(k)) espera.add(pedindo.get(k)); else novas.push(x); }
    if (novas.length) { const p = conferir(pedir, base, novas).finally(() => { for (const x of novas) pedindo.delete(base + '|' + x[0]); }); for (const x of novas) pedindo.set(base + '|' + x[0], p); espera.add(p); }
    await Promise.all(espera); const r = {}; for (const [b] of lista) { const g = sabe.get(base + '|' + b); if (g) r[b] = resposta(g); } while (sabe.size > MAX) sabe.delete(sabe.keys().next().value); return r;
  }
  return Object.assign(chegou, { sair: () => emPedacos(sabe, 10000), entrar(l) { for (const [k, v] of l) sabe.set(k, v); } });   // passagem.js
}
module.exports = { criarChegou, NAO_CHEGOU };
