'use strict';
/* EXPEDIDO E NÃO CHEGOU, conferido pacote a pacote no JMS (somente leitura).
   A lista "carregado sem descarga" da viagem não prova que o pacote faltou: ela só olha o bipe de descarga feito NAQUELA viagem. Medido nas 30 viagens deslacradas no CGE em 23 e 24/12/2026:
   dos 47.417 pacotes dessa lista, 39.837 (84%) tinham outro bipe no CGE depois do carregamento (descarga em outra viagem ou sem número de viagem, saca, carregamento na saída).
   Dos que sobraram, 87% tinham o registro "Encomenda expedida mas não chegou" feito pelo próprio CGE.
   A prova é o histórico do pacote. Do mais barato ao mais caro: bipes de carregamento, de descarga e, só para quem não apareceu em nenhum dos dois, o histórico inteiro. */
const PASSOS = [['装车扫描', 24], ['卸车扫描', 24], ['', 7]], PAGINA = 100, PROBLEMA = /problem/i, NAO_CHEGOU = /não\.chegou|有发未到/i, VALE = 60 * 60e3, OLHA = 5 * 60e3, MAX = 150e3, GRUPO = 64, POUCOS = 5;
const { emPedacos } = require('./passagem.js'), { lotePor } = require('./lote.js');
const txt = (v) => (v == null || v === 'null' ? '' : String(v).trim()), norm = (s) => txt(s).toUpperCase().replace(/\s+/g, '');

/* QUEM TEM BIPE NOVO, SEM RELER O HISTÓRICO (30/12/2026: cada pergunta ao JMS gasta saída da hospedagem, que inclui 5 GB por mês). O JMS dá a soma de bipes de um grupo de pacotes num pedido só (medido: 200 pacotes, 6.606 bipes, igual à soma das metades).
   Se é a mesma de antes, nenhum deles andou, em base nenhuma. Se não é, o grupo é dividido até sobrar quem mudou, e só esses são lidos.
   soma(remessas) -> quantos bipes elas têm; q(remessa) = quantos ela tinha na última leitura. Devolve as que mudaram (e, com elas, no máximo mais algumas vizinhas) */
async function quemMudou(soma, ids, q) {
  const out = [], ver = async (l, n) => {
    const novos = Math.abs(n - l.reduce((a, b) => a + q(b), 0)); if (!novos) return; if (l.length <= POUCOS || novos > l.length / 4 + 4) return void out.push(...l);
    const m = l.length >> 1, a = l.slice(0, m), e = await soma(a); await Promise.all([ver(a, e), ver(l.slice(m), n - e)]);
  }, grupos = []; for (let i = 0; i < ids.length; i += GRUPO) grupos.push(ids.slice(i, i + GRUPO));
  await Promise.all(grupos.map(async (l) => ver(l, await soma(l)))); return out;
}

/** pedir(tipo, remessas, pagina, linhas) -> { total, records }. relogio = agora em ms.
    proprios(lista) -> Map remessa -> hora do 1º bipe dela no CGE depois de carregada, nos bipes que o servidor já leu (bipes.js); null = ainda não tem todos os de hoje. Com eles, só quem não apareceu aqui precisa de pergunta ao JMS.
    antigo = remessas de veículo de outro dia: os bipes daqui são os das últimas 26 horas e não resolvem, então valem primeiro as perguntas baratas (24 remessas por pedido; o histórico inteiro são 3: 7 dias custavam mais de 40 MB, 30/12/2026) */
function criarChegou(relogio = Date.now, proprios = async () => null) {
  const sabe = new Map(), pedindo = new Map(), cabe = Object.fromEntries(PASSOS.map(([tipo, por]) => [tipo, lotePor(por)]));   // base|remessa -> hora em que chegou (texto; não muda mais) ou { em, v } de quem não chegou: quase todas chegaram, e só o texto ocupa bem menos
  const resposta = (g) => (typeof g === 'string' ? ['c', g] : g.v);
  const vale = (g, desde) => g && (typeof g === 'string' ? g > desde : relogio() - g.em < VALE);
  async function bipes(pedir, tipo, l, r) {
    const a = (await pedir(tipo, l, 1)) || {}, n = Number(a.total) || 0; cabe[tipo](l.length, n);
    if (n > PAGINA && l.length > 1) { const m = l.length >> 1; return void await Promise.all([bipes(pedir, tipo, l.slice(0, m), r), bipes(pedir, tipo, l.slice(m), r)]); }
    const todas = [...(a.records || [])]; for (let p = 2; p <= Math.ceil(n / PAGINA); p++) todas.push(...(((await pedir(tipo, l, p)) || {}).records || []));
    for (const x of todas) { const b = txt(x.billNo); if (!r.has(b)) r.set(b, []); r.get(b).push({ d: txt(x.scanDate), t: txt(x.scanType), b: txt(x.inputDept), m: txt(x.difficultType) }); }
  }
  async function conferir(pedir, base, lote, antigo) {
    let falta = lote; const guardar = (b, v, q) => { const k = base + '|' + b; sabe.delete(k); sabe.set(k, v[0] === 'c' ? v[1] : { em: relogio(), v, q }); };
    const velha = (b) => { const g = sabe.get(base + '|' + b); return g && typeof g !== 'string' && g.q > 0 ? g : null; }, antigas = lote.filter((x) => velha(x[0]));   // já procurada, sem resposta: só se teve bipe novo desde então
    if (antigas.length) { const mudou = new Set(await quemMudou(async (l) => Number(((await pedir('', l, 1, 1)) || {}).total) || 0, antigas.map((x) => x[0]), (b) => velha(b).q)); falta = lote.filter(([b]) => { const g = velha(b); if (!g || mudou.has(b)) return true; guardar(b, g.v, g.q); return false; }); }
    const nossos = base === 'MGCGE' && falta.length ? await proprios(falta) : null; if (nossos) falta = falta.filter(([b]) => { const d = nossos.get(b); if (!d) return true; guardar(b, ['c', d]); return false; });
    for (const [tipo] of nossos && !antigo ? PASSOS.slice(-1) : PASSOS) { const por = cabe[tipo]();
      if (!falta.length) return; const r = new Map(), partes = []; for (let i = 0; i < falta.length; i += por) partes.push(falta.slice(i, i + por).map((x) => x[0]));
      await Promise.all(partes.map((l) => bipes(pedir, tipo, l, r)));
      falta = falta.filter(([b, desde]) => {
        const l = (r.get(b) || []).filter((x) => x.d > desde).sort((x, y) => (x.d < y.d ? -1 : 1)), fis = l.filter((x) => !PROBLEMA.test(x.t)), aqui = fis.find((x) => norm(x.b) === base);
        if (aqui) { guardar(b, ['c', aqui.d]); return false; } if (tipo) return true;
        const u = fis[fis.length - 1], e = l.find((x) => NAO_CHEGOU.test(x.m) && norm(x.b) === base); guardar(b, [u ? 'o' : '', u ? u.d : '', u ? u.b : '', e ? e.d : ''], (r.get(b) || []).length); return false;
      });
    }
  }
  /** base = nome do destino; lista = [[remessa, hora do carregamento na origem]]. Devolve { remessa: ['c', hora do 1º bipe no destino] = chegou | ['o', hora, base, registro] = apareceu em outra base |
      ['', '', '', registro] = nenhum bipe depois do carregamento }. registro = hora em que o próprio destino lançou "expedida mas não chegou" no JMS */
  async function chegou(pedir, base, lista, antigo = false) {
    base = norm(base); const novas = [], espera = new Set(), rever = [];
    for (const x of lista) { const k = base + '|' + x[0]; const g = sabe.get(k); if (vale(g, x[1])) { if (typeof g !== 'string' && base === 'MGCGE' && relogio() - (g.viu || g.em) >= OLHA) rever.push(x); continue; } if (pedindo.has(k)) espera.add(pedindo.get(k)); else novas.push(x); }
    if (novas.length) { const p = conferir(pedir, base, novas, antigo).finally(() => { for (const x of novas) pedindo.delete(base + '|' + x[0]); }); for (const x of novas) pedindo.set(base + '|' + x[0], p); espera.add(p); }
    if (rever.length) { const n = await proprios(rever); for (const [b] of rever) { const k = base + '|' + b, g = sabe.get(k), d = n && n.get(b); if (d) { sabe.delete(k); sabe.set(k, d); } else if (g && typeof g !== 'string') g.viu = relogio(); } }   // o histórico inteiro no JMS é conferido de hora em hora; entre uma e outra, vale o que há nos bipes daqui, que já estão na memória
    await Promise.all(espera); const r = {}; for (const [b] of lista) { const g = sabe.get(base + '|' + b); if (g) r[b] = resposta(g); } while (sabe.size > MAX) sabe.delete(sabe.keys().next().value); return r;
  }
  return Object.assign(chegou, { sair: () => emPedacos(sabe, 10000), entrar(l) { for (const [k, v] of l) sabe.set(k, v); } });   // passagem.js
}
module.exports = { criarChegou, quemMudou, NAO_CHEGOU };
