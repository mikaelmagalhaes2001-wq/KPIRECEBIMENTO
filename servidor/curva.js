'use strict';
/* CURVA DE CHEGADA: o que a página /curva-chegada/ usa, lido no JMS (somente leitura). As contas ficam em public/curva-chegada/regras.js; aqui só se lê.
     viagens  lista de viagens primárias que passam pelo CGE e secundárias com destino CGE (blocos de 10 dias pela saída planejada), e de cada uma as paradas e o resumo de bipes
     cargas   para onde vai cada pacote que a viagem traz: totais por base, contados na lista de carregamento
     descargas o que foi bipado na descarga no CGE: sacas (lotes), pacotes em saca, batido e totais por base
   O resumo de bipes do JMS atrasa horas numa viagem que ainda está carregando ou descarregando (medido em 26/12/2026: 1.684 no resumo, 2.136 na lista): nas viagens abertas vale o total da lista.
   Um lê, todos aproveitam. Viagem concluída há mais de 5 dias não muda mais: o aparelho que já a tem manda só a assinatura dela, e ela não é lida de novo. */
const { createHash } = require('node:crypto'), { BASE } = require('../public/analiserecebcore.js'), { txt, num, soma, somaDia } = require('../public/tv-q7m4xk/regras.js'), { periodo, semHtml } = require('./viagens.js'), { cargaPorBase, inteira, pre, SACA } = require('./cargas.js'), { PRIMARIA, SECUNDARIA } = require('./descargas.js'), CONTAS = require('../public/curva-chegada/regras.js');
const BLOCO = 10, ANTES = 10, FIRME_DIAS = 5, PARALELO = 6, PESADAS = 2, ESPERA = 2500, INTERESSE = 40e3, MAX_PESADAS = 900, MIN = 60e3, CANCELADA = 5, CONCLUIDA = 4;
const VALE_BLOCO = MIN, VALE_BLOCO_VELHO = 30 * MIN, VELHA = 10 * MIN, DESISTE = 3;   // leitura com mais de 10 min não conta como feita: quem abre a página espera a nova
const DIA = 864e5, nBloco = (d) => Math.floor(Date.parse(d + 'T00:00:00Z') / DIA / BLOCO), diaDe = (n) => new Date(n * DIA).toISOString().slice(0, 10), dormir = (t) => new Promise((ok) => setTimeout(ok, t));

const linha = (r, sec) => {
  const o = { id: txt(r.shipmentNo).toUpperCase(), sec, st: Number(r.shipmentState), de: txt(r.startCode), para: txt(r.endCode), o: semHtml(r.startName), plan: txt(r.plannedArrivalTime), cheg: txt(r.actualArrivalTime), desl: txt(r.actualUnlockTime) || txt(r.unlockTime) };
  o.s = createHash('sha256').update(JSON.stringify(['2', o.st, o.plan, o.cheg, o.desl, num(r.scanMainWaybillNum), txt(r.updateTime)])).digest('hex').slice(0, 10); return o;
};
const interessa = (r) => r.st !== CANCELADA && r.de !== BASE && (!r.sec || r.para === BASE), ultima = (r) => [r.plan, r.cheg, r.desl].sort().pop() || '';
const firme = (r, agora) => r.st === CONCLUIDA && !!ultima(r) && ultima(r) < soma(agora, -FIRME_DIAS * 1440);

/** listas inteiras de pacotes: duas por vez, para não encher a memória do servidor */
let abertas = 0; const vezDe = []; async function pesada(f) { if (abertas >= PESADAS) await new Promise((ok) => vezDe.push(ok)); else abertas++; try { return await f(); } finally { const p = vezDe.shift(); if (p) p(); else abertas--; } }

const contarCerto = (api, v) => pesada(() => cargaPorBase(api, { id: v.id, rota: v.rota, direto: false, aqui: v.dc }, v.l));

/** paradas e bipes de uma viagem -> o que regras.js usa. null = não para no CGE, ou sai dele */
async function lerViagem(api, r, agora) {
  const [det, bipes] = await Promise.all([r.sec ? null : api('tmsShipment/traceDetail', { shipmentNo: r.id }), api(pre(r.sec) + 'loading/scan/list', { shipmentNo: r.id })]), ps = (((det || {}).shipmentDetail || {}).tmsShipmentStopVOList || []).slice().sort((a, b) => num(a.sortNum) - num(b.sortNum)), i = ps.findIndex((p) => txt(p.networkCode) === BASE), fim = r.para === BASE;
  if (!r.sec && (i === 0 || (i < 0 && !fim))) return null;
  const c = i > 0 ? ps[i] : {}, passa = i > 0 && i < ps.length - 1, antes = i > 0 ? ps.slice(0, i).map((p) => txt(p.networkCode)) : [r.de], depois = new Set(i > 0 ? ps.slice(i + 1).map((p) => txt(p.networkCode)).filter((x) => !antes.includes(x)) : []);
  const resumo = (bipes || []).map((x) => ({ t: txt(x.loadingTypeName), cod: txt(x.scanNetworkCode), n: num(x.scanWaybillNum), ini: txt(x.scanStartTime), fim: txt(x.scanEndTime) }));
  const de = (t, serve) => { const m = new Map(); for (const x of resumo) if (x.t === t && x.n > 0 && serve(x.cod)) m.set(x.cod, (m.get(x.cod) || 0) + x.n); return m; }, car = de('1', (x) => x !== BASE && !depois.has(x)), fora = de('2', (x) => antes.includes(x)), aqui = resumo.filter((x) => x.t === '2' && x.cod === BASE), total = async (caminho, cod) => num(((await api(caminho, { current: 1, size: 1, shipmentNo: r.id, scanNetworkCode: cod })) || {}).total);
  const v = { id: r.id, s: r.s, st: r.st, o: (ps[0] && semHtml(ps[0].networkName)) || r.o, t: r.sec ? 'S' : passa ? 'P' : 'D', plan: txt(c.plannedArrivalTime) || (fim ? r.plan : ''), cheg: txt(c.actualArrivalTime) || (fim ? r.cheg : ''), desl: txt(c.unlockTime) || (fim ? r.desl : ''), fim: txt(c.optUnloadEndTime), sai: passa ? txt(c.actualDepartureTime) : '', dc: aqui.reduce((n, x) => n + x.n, 0), b1: aqui.map((x) => x.ini).filter(Boolean).sort()[0] || '' };
  if (!firme(r, agora)) {   // aberta ou recente: o total da lista, que não atrasa
    const chegou = v.cheg || v.desl; if (!chegou) for (const cod of new Set(antes)) { const n = await total(pre(r.sec) + 'loading/scan/page', cod); if (n > (car.get(cod) || 0)) car.set(cod, n); }
    if (chegou || v.dc) for (const p of r.sec ? [PRIMARIA, SECUNDARIA] : [PRIMARIA]) v.dc = Math.max(v.dc, await total(p, BASE));
  }
  const s = (m) => [...m.values()].reduce((a, b) => a + b, 0); v.car = s(car); v.fora = s(fora); v.l = [...car].map(([k, n]) => ['1', k, n]).concat([...fora].map(([k, n]) => ['2', k, n])).sort((a, b) => (a.join() < b.join() ? -1 : 1)); v.k = createHash('sha256').update(JSON.stringify(!r.sec && antes.length > 1 ? [v.l, v.dc] : v.l)).digest('hex').slice(0, 10); v.rota = antes;
  if (passa && !v.fim && !v.sai && !firme(r, agora) && v.car) v.prev = (await pesada(() => cargaPorBase(api, { id: r.id, rota: antes, direto: false }, v.l))).q;   // ainda não descarregou: o que ela traz com destino CGE
  if (!passa && !r.sec && antes.length > 1 && v.car) { if (firme(r, agora)) v.falta = 1; else v.certo = (await contarCerto(api, v)).q; }   // parou no caminho: pacote a pacote, sem o que era das outras paradas. Nas firmes isso vem depois, em segundo plano
  return v;
}

/** digitalização de descarga no CGE: cada pacote uma vez */
async function lerDescarga(api, id, sec) {
  const m = new Map(); for (const c of sec ? [PRIMARIA, SECUNDARIA] : [PRIMARIA]) {
    const n = num(((await api(c, { current: 1, size: 1, shipmentNo: id, scanNetworkCode: BASE })) || {}).total); if (!n) continue;
    for (const x of await inteira(api, c, id, BASE, n)) { const b = txt(x.billCode); if (!b || SACA.test(b)) continue; const g = m.get(b); if (!g) m.set(b, [txt(x.packageCode), txt(x.destsite) || '—']); else if (!g[0]) g[0] = txt(x.packageCode); }
  }
  const sacas = new Set(), d = {}; let ens = 0; for (const [s, b] of m.values()) { if (s) { sacas.add(s); ens++; } d[b] = (d[b] || 0) + 1; } return { sacas: sacas.size, ens, bat: m.size - ens, d };
}

const { emPedacos } = require('./passagem.js');
/** agoraDe() = hora de Brasília em texto. api(consulta, dados) devolve o "data" do JMS e estoura com status 401 se o token não vale */
function criarCurva(agoraDe, relogio = Date.now) {
  const blocos = new Map(), lidas = new Map(), fila = new Map(), falhas = new Map(), pesos = new Map(), filaP = new Map(), filaC = new Map(); let api = null, barrado = null;
  const barrou = (e) => { if (e.status === 401) barrado = e; return e.status === 401; };
  /** trabalha uma fila enquanto houver alguém com a página aberta esperando por ela */
  function operar(f, n, um) {
    let ativos = 0; return function andar() {
      while (ativos < n) {
        const agora = relogio(); let x = null; for (const [k, y] of f) { if (y.ate < agora) { if (!y.indo) f.delete(k); } else if (!y.indo && !(y.descansa > agora)) { x = y; break; } } if (!x) return;
        x.indo = true; ativos++; um(x).then(() => { f.delete(x.k); falhas.delete(x.k); }, (e) => { if (!barrou(e)) { const g = falhas.get(x.k) || { n: 0 }; falhas.set(x.k, { n: g.n + 1, em: relogio(), msg: e.message }); if (g.n + 1 >= DESISTE) f.delete(x.k); else { x.descansa = relogio() + 4e3 * (g.n + 1); setTimeout(andar, 4100 * (g.n + 1)).unref(); } } else f.clear(); }).finally(() => { x.indo = false; ativos--; andar(); });
      }
    };
  }
  const andar = operar(fila, PARALELO, async (x) => { const v = await lerViagem(api, x.r, agoraDe()), a = lidas.get(x.k); if (v && v.falta && a && a.v && a.v.k === v.k && a.v.certo !== undefined) { v.certo = a.v.certo; delete v.falta; } lidas.set(x.k, { s: x.r.s, em: relogio(), v }); });
  /** as firmes que passaram por outra base: a diferença é pequena (até 0,2% em 24 viagens de 12/2026) e a lista é grande, então a tela não espera por ela */
  const andarC = operar(filaC, 1, async (x) => { const g = lidas.get(x.id); if (!g || !g.v || !g.v.falta) return; const q = (await contarCerto(api, g.v)).q; g.v.certo = q; delete g.v.falta; });
  const andarP = operar(filaP, PESADAS, async (x) => {
    let g; if (x.tipo === 'd') g = await lerDescarga(api, x.id, /^S[ER]TR/i.test(x.id)); else { const l = lidas.get(x.id) || lidas.set(x.id, { s: x.id, em: 0, v: await lerViagem(api, await umaLinha(x.id), agoraDe()) }).get(x.id); if (!l.v) throw new Error('a viagem não passa pelo CGE'); x.t = l.v.k; g = await cargaPorBase(api, { id: x.id, rota: l.v.rota, direto: l.v.t === 'D' && l.v.rota.length <= 1, aqui: l.v.t === 'D' ? l.v.dc : 0 }, l.v.l); }
    pesos.delete(x.k); pesos.set(x.k, Object.assign({}, g, { k: x.t, em: relogio() })); for (const k of pesos.keys()) { if (pesos.size <= MAX_PESADAS) break; pesos.delete(k); }
  });
  const umaLinha = async (id) => { for (const b of blocos.values()) { const r = (b.l || []).find((x) => x.id === id); if (r) return r; } throw new Error('viagem fora do período aberto'); };
  const desistiu = (k) => { const g = falhas.get(k); if (g && g.n >= DESISTE && relogio() - g.em > 5 * MIN) falhas.delete(k); return (falhas.get(k) || { n: 0 }).n >= DESISTE; };

  function garantir(tipo, n, hoje) {
    const k = tipo + n, b = blocos.get(k) || blocos.set(k, { em: 0, l: null, p: null, erro: '' }).get(k), novo = n >= nBloco(somaDia(hoje, -ANTES)), idade = relogio() - b.em; b.novo = novo;
    if (b.p || (b.l && idade < (novo ? VALE_BLOCO : VALE_BLOCO_VELHO)) || b.descansa > relogio()) return b;
    const um = tipo === 'P' ? (a, z) => api('tmsShipment/page', { current: 1, size: 1000, searchType: 'manage', pointNetworkCode: BASE, startDateTime: a + ' 00:00:00', endDateTime: z + ' 23:59:59' }) : (a, z) => api('tmsBranchTrackingDetail/page', { current: 1, size: 1000, startDepartureTime: a + ' 00:00:00', endDepartureTime: z + ' 23:59:59', countryId: '1' });
    b.p = periodo(um, diaDe(n * BLOCO), diaDe(n * BLOCO + BLOCO - 1)).then((l) => { b.l = l.filter((r) => txt(r.shipmentNo)).map((r) => linha(r, tipo === 'S')).filter(interessa); b.em = relogio(); b.erro = ''; }, (e) => { if (!barrou(e)) { b.erro = e.message; b.descansa = relogio() + 5e3; } }).finally(() => { b.p = null; }); return b;
  }
  const pronto = (b) => !!b.l && relogio() - b.em < (b.novo ? VELHA : 2 * VALE_BLOCO_VELHO), cair = () => { if (barrado) { const e = barrado; barrado = null; throw e; } };
  const validade = (r, v, agora) => (firme(r, agora) ? 6 * 60 * MIN : r.st === CONCLUIDA ? 4 * MIN : v && (v.cheg || v.desl) ? 1.5 * MIN : r.st >= 1 ? 3 * MIN : 8 * MIN);

  /** viagens com alguma data em [de, ate] e as que ficaram de antes (no pátio ou atrasadas na estrada). tenho = { id: assinatura } das firmes que o aparelho já guarda; guarda = manda também as firmes que não caem no período (nada = não para no CGE), para ele não fazer ler de novo; fins = Map id -> término da descarga no controle de pátio, para quem não tem o do JMS. Volta em até 2,5 s, pronta ou com o andamento */
  async function viagens(chamar, { de, ate, tenho = {}, guarda = false, fins = new Map() }) {
    api = chamar; const agora = agoraDe(), hoje = agora.slice(0, 10), t0 = Date.now(), bl = []; for (let n = nBloco(somaDia(de, -ANTES)); n <= nBloco(somaDia(ate, 1)); n++) bl.push(garantir('P', n, hoje), garantir('S', n, hoje));
    while (!bl.every(pronto) && !barrado && Date.now() - t0 < ESPERA) await dormir(60); cair();
    const feitas = bl.filter(pronto).length, base = { agora, de, ate, listas: [feitas, bl.length], erro: (bl.find((b) => b.erro && !pronto(b)) || {}).erro || '' }; if (feitas < bl.length) return Object.assign(base, { pronta: false, lidas: [0, 0] });
    const rs = new Map(); for (const b of bl) for (const r of b.l) rs.set(r.id, r);
    const l = [...rs.values()].filter((r) => !(ultima(r) < somaDia(de, -FIRME_DIAS) && r.st === CONCLUIDA && ultima(r))).sort((a, b) => (a.plan < b.plan ? 1 : -1)), iguais = [], alvo = [];   // concluída bem antes do período: nada dela cai aqui
    for (const r of l) if (firme(r, agora) && tenho[r.id] === r.s) iguais.push(r.id); else alvo.push(r);
    const boa = (r) => { const g = lidas.get(r.id); return !!g && ((g.s === r.s && firme(r, agora)) || relogio() - g.em < VELHA + validade(r, g.v, agora)); };   // mudou no JMS: relê já, e até lá vale a leitura de instantes atrás
    for (const r of alvo) { const g = lidas.get(r.id); if (desistiu(r.id) || (g && g.s === r.s && relogio() - g.em < validade(r, g.v, agora))) continue; const f = fila.get(r.id) || { k: r.id }; f.r = r; f.ate = relogio() + INTERESSE; fila.set(r.id, f); }
    andar(); const falta = () => alvo.filter((r) => !boa(r) && !desistiu(r.id)).length; while (falta() && !barrado && Date.now() - t0 < ESPERA) await dormir(80); cair();
    const n = falta(), sem = alvo.filter((r) => !boa(r) && desistiu(r.id)).map((r) => r.id); if (n) return Object.assign(base, { pronta: false, lidas: [alvo.length - n - sem.length, alvo.length], erro: [...falhas.values()].filter((x) => x.n < DESISTE).map((x) => x.msg).pop() || '' });
    const em = Math.min(...bl.filter((b) => b.novo).map((b) => b.em), relogio()), vs = []; for (const r of alvo) { const g = lidas.get(r.id), f = firme(r, agora); if (!g || !boa(r)) continue; if (!g.v) { if (f && guarda) vs.push({ id: r.id, s: r.s, firme: 1, nada: 1, plan: ultima(r) }); continue; } const { l: _, rota: __, falta, ...v } = g.v; if (falta) { const k = 'q:' + r.id, y = filaC.get(k) || filaC.set(k, { k, id: r.id }).get(k); y.ate = relogio() + INTERESSE; } if (!v.fim && fins.has(r.id)) v.fimP = fins.get(r.id); if (!CONTAS.doPeriodo(CONTAS.ver(v, agora), de, ate) && !(f && guarda)) continue; vs.push(f && !falta ? Object.assign(v, { firme: 1 }) : v); } andarC();
    for (const id of lidas.keys()) { if (lidas.size <= 2500) break; lidas.delete(id); }
    return Object.assign(base, { pronta: true, em, lidas: [alvo.length, alvo.length], v: vs, iguais, fins: Object.fromEntries(iguais.filter((id) => fins.has(id)).map((id) => [id, fins.get(id)])), sem });
  }

  /** c e d = [[id, assinatura]]: cargas e descargas que faltam na página. Volta o que já dá, em até 2,5 s; o resto segue sendo lido enquanto alguém perguntar */
  async function detalhes(chamar, { c = [], d = [] }) {
    api = chamar; const t0 = Date.now(), quer = [...c.map((x) => ['c', ...x]), ...d.map((x) => ['d', ...x])].map(([tipo, id, k]) => ({ tipo, id, t: k, k: tipo + ':' + id })), boa = (x) => { const g = pesos.get(x.k); return !!g && (g.k === x.t || relogio() - g.em < 3 * MIN); };   // viagem ainda carregando ou descarregando muda de assinatura: relê no máximo a cada 3 min
    for (const x of quer) { if (boa(x) || desistiu(x.k)) continue; const f = filaP.get(x.k) || filaP.set(x.k, x).get(x.k); f.ate = relogio() + INTERESSE; f.t = x.t; } andarP();
    const falta = () => quer.filter((x) => !boa(x) && !desistiu(x.k)).length, antes = falta(); while (falta() && falta() === antes && !barrado && Date.now() - t0 < ESPERA) await dormir(80); cair();
    const o = { c: {}, d: {}, faltam: falta(), sem: quer.filter((x) => !boa(x) && desistiu(x.k)).map((x) => x.k) }; for (const x of quer) if (boa(x)) { const { em: _, k: __, ...g } = pesos.get(x.k); o[x.tipo][x.id] = Object.assign(g, { k: x.t }); } return o;
  }
  return { viagens, detalhes,
    /** a chegada planejada e a real de uma viagem que veio para o CGE, como o JMS a tem, ou null (expedir.js) */
    chegada(id) { const g = lidas.get(id); return (g && g.v && { plan: g.v.plan, cheg: g.v.cheg }) || null; },
    /* passagem.js: listas do JMS, viagens lidas e pesos */
    *sair() { for (const [k, b] of blocos) if (b.l) yield { bloco: [k, { em: b.em, l: b.l, p: null, erro: '' }] }; for (const l of emPedacos(lidas, 200)) yield { lidas: l }; for (const l of emPedacos(pesos, 200)) yield { pesos: l }; },
    entrar(x) { if (x.bloco) blocos.set(...x.bloco); for (const [k, v] of x.lidas || []) lidas.set(k, v); for (const [k, v] of x.pesos || []) pesos.set(k, v); } };
}

module.exports = { criarCurva, lerViagem, lerDescarga, linha, firme };
