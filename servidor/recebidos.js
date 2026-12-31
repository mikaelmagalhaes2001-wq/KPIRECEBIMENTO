'use strict';
/* RECEBIDO DO DIA (somente leitura): um número só para a TV, o Início e a Produtividade (pedido de 26/12/2026: "tudo aqui tem que bater").
   Antes havia dois: a TV somava os caminhões que acompanha, e a Produtividade contava todo pacote com bipe de descarga no dia. Medido em 24/12/2026, em 205 mil pacotes: 12.182 foram bipados sem o ID
   do caminhão (92% chegaram mesmo naquele dia, e a TV não via), e 934 traziam o ID de uma viagem antiga (44% já estavam no CGE e só passaram de novo pelo sorter, e a Produtividade contava outra vez).
   A conta: todo pacote com bipe de descarga no CGE no dia da operação (22h às 22h), uma vez, por qualquer conta, sem etiqueta de saca, MENOS o que já estava aqui:
     1) teve descarga no CGE no dia anterior;
     2) a lista de bipes do próprio caminhão mostra a descarga dele antes das 22h;
     3) sem caminhão conhecido, ou já descarregado de outro caminhão em dia anterior: o histórico do pacote mostra que a descarga anterior também foi no CGE. Se a anterior foi em outra base, ele voltou: é chegada.
   DE QUEM É CADA UM (26/12/2026: "sem ID? tem que ter os dados"): bipado sem o ID do caminhão, ou com o de uma viagem antiga, o último bipe de carregamento diz em qual viagem ele veio (bipes.js, deOnde).
   Sem carregamento bipado sabe-se a base de onde saiu. A soma por viagem, por base e sem origem é sempre o total do dia, pacote por pacote.
   Os bipes vêm em blocos de 10 minutos, os mesmos da Produtividade (bipes.js): um lê, todos aproveitam. */
const zlib = require('node:zlib'), R = require('../public/tv-q7m4xk/regras.js'), { numero } = require('./descargas.js');
const SACA = /^BR/i, BLOCO = 600e3, DIA = 864e5, JUNTOS = 8, LOTE = 240, CALMO = 20 * 60e3, DE_NOVO = 5 * 60e3, FECHA = 75 * 60e3, VS = 16384, TURNOS = ['T1', 'T2', 'T3'];   // VS: cada pacote é um número só, segundo do dia * VS + veículo: 200 mil por dia cabem em poucos MB
const { emPedacos } = require('./passagem.js');
const NADA = { p: new Map() }, ms = (s) => Date.parse(s.replace(' ', 'T') + 'Z'), hora = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

/** f em cada item, n por vez */
async function emFila(l, n, f) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, l.length) }, async () => { while (i < l.length) await f(l[i++]); })); }

/** bipes = criarBipes(); relogio = agora em ms; listas = Map viagem -> { c: [pacotes], s: [segundo do 1º bipe de cada um] } dos caminhões acompanhados; primeira(pacote) = segundo do 1º bipe de quem está na lista de mais de um (descargas.js) */
function criarRecebidos(bipes, relogio = Date.now, listas = new Map(), primeira = () => null) {
  /* dia -> { ini, blocos: Map(início -> { total, em, fim }), p: Map(pacote -> segundo do 1º bipe * VS + índice do veículo), vs: [veículos, '' = sem ID], nomes: Map(pacote -> código), fila: Set(pacotes por decidir), velhas: Set,
     soma: Map(chave -> [com ID T1, T2, T3, sem ID T1, T2, T3]), via: Map(pacote -> chave de quem foi contado sem o ID) }. chave = ID da viagem, 'b:BASE' (saiu de lá sem bipe de carregamento) ou '' (nada no histórico) */
  const dias = new Map(); let em = 0;
  const abrir = (dia) => { let d = dias.get(dia); if (!d) { d = { dia, ini: ms(dia + ' 22:00:00') - DIA, blocos: new Map(), p: new Map(), vs: [''], vi: new Map([['', 0]]), nomes: new Map(), fila: new Set(), pronto: false, velhas: new Set(), soma: new Map(), via: new Map() }; dias.set(dia, d); } return d; };
  const inicios = (d, agora) => { const l = []; for (let t = d.ini; t < d.ini + DIA && t < agora; t += BLOCO) l.push(t); return l; };
  const indice = (d, v) => { let i = d.vi.get(v); if (i === undefined) { i = d.vs.length < VS ? d.vs.push(v) - 1 : 0; d.vi.set(v, i); } return i; }, veiculo = (d, x) => d.vs[x % VS], quando = (d, x) => hora(d.ini + Math.floor(x / VS) * 1000);
  const contar = (d, chave, x, sem, n = 1) => { const s = d.soma.get(chave) || d.soma.set(chave, [0, 0, 0, 0, 0, 0]).get(chave); s[TURNOS.indexOf(R.turno(quando(d, x))) + (sem ? 3 : 0)] += n; };
  function colher(d, t, j) {
    const vs = j.t.map((v) => R.up(v));
    for (let i = 0; i < j.b.length; i++) {
      const b = j.b[i]; if (SACA.test(b)) continue; const n = numero(b), s = Math.max(0, (t - d.ini) / 1000 + j.s[i]), v = indice(d, vs[j.v[i]] || ''), x = d.p.get(n);
      if (x === undefined) { d.p.set(n, s * VS + v); if (n < 0) d.nomes.set(n, b); d.fila.add(n); continue; }
      // bipado em dois caminhões: vale o do primeiro bipe. Ao ligar, os blocos chegam fora de ordem, e o caminhão de depois podia ficar com o pacote do de antes (28/12/2026: 1 a mais em 63). Já decidido, não troca: a conta dele já saiu
      const antes = Math.floor(x / VS), y = Math.min(s, antes) * VS + (v && s < antes && d.fila.has(n) ? v : x % VS || v);
      if (v && d.via.has(n)) { const k = d.via.get(n); if (d.vs[v] === k || (!(x % VS) && (!k || k.startsWith('b:')))) { contar(d, k, x, true, -1); d.via.delete(n); contar(d, d.vs[v], x, false); } }   // bipado de novo, agora com o ID do caminhão
      if (y !== x) d.p.set(n, y);
    }
  }
  /** lê os blocos que faltam ou que ainda podem mudar. avisar() a cada bloco novo */
  async function lerDia(api, d, avisar) {
    const agora = ms(R.agoraBR(relogio())), t0 = relogio(), l = inicios(d, agora).filter((t) => { const g = d.blocos.get(t), s = g && bipes.emDia && bipes.emDia('d', hora(t)); return s ? s !== g.marca : !g || (!g.fim && (agora - t - BLOCO < CALMO || t0 - g.em > DE_NOVO)); });
    await emFila(l, JUNTOS, async (t) => {
      const g = d.blocos.get(t), r = await bipes.ler(api, 'd', hora(t), g ? g.total : -1);
      if (!r.igual) colher(d, t, JSON.parse(zlib.gunzipSync(r.gz).toString()));
      const s = bipes.emDia && bipes.emDia('d', hora(t)); d.blocos.set(t, { total: r.total, em: relogio(), fim: agora >= t + BLOCO + FECHA, marca: s || '' }); if (!g) avisar();
    });
  }
  /** decide pacote por pacote se chegou neste dia e de quem é. viu(veículo, pacote) = segundo do 1º bipe dele na lista do caminhão; 0 = o caminhão é acompanhado e o pacote não está na lista; null = caminhão desconhecido.
      passaAqui(viagens) = Set das que param no CGE: carregamento para outra base só vale se a viagem passa por aqui */
  async function decidir(api, d, ontem, viu, passaAqui, avisar) {
    const duvida = [], ini = d.ini / 1000, decidiu = (n, f) => { d.fila.delete(n); f(); };   // fica na fila até ser decidido: se o JMS falhar no meio, o que sobrou continua lá
    for (const n of [...d.fila]) {
      const x = d.p.get(n), v = veiculo(d, x), velha = ontem.p.has(n), s = v && !velha ? viu(v, n) : null; if (velha || (s && s < ini)) decidiu(n, () => d.velhas.add(n)); else if (s === null || (v && primeira(n) !== null && primeira(n) < ini)) duvida.push(n); else decidiu(n, () => contar(d, v, x, false));
    }
    const lotes = []; for (let i = 0; i < duvida.length; i += LOTE) lotes.push(duvida.slice(i, i + LOTE)); const nome = (n) => (n < 0 ? d.nomes.get(n) : String(n));
    while (lotes.length) {
      const l = lotes[0], por = new Map(l.map((n) => [nome(n), n])), r = await bipes.deOnde(api, [...por.keys()], hora(d.ini), (b) => quando(d, d.p.get(por.get(b)))), longe = new Set(); for (const o of r.values()) if (o.v && !o.cge) longe.add(o.v); const passa = longe.size ? await passaAqui([...longe]) : longe;
      lotes.shift(); for (const n of l) {
        const o = r.get(nome(n)), x = d.p.get(n), v = veiculo(d, x); d.fila.delete(n); if (o === 'aqui') { d.velhas.add(n); continue; } if (v && viu(v, n) !== null) { contar(d, v, x, false); continue; }
        if (o.v && (o.cge || passa.has(o.v))) { const na = o.v === v ? 1 : viu(o.v, n), com = o.v === v || (na > 0 && na < ini + DIA / 1000); contar(d, o.v, x, !com); if (!com) d.via.set(n, o.v); } else if (v) contar(d, v, x, false); else { const k = o.de ? 'b:' + o.de : ''; d.via.set(n, k); contar(d, k, x, true); }
      } avisar();
    }
    d.pronto = true;
  }
  /** pacotes que a lista do caminhão já traz e os blocos de 10 minutos ainda não: contam já, pela mesma regra (não estava aqui na véspera; em dois caminhões, vale o primeiro). Sem isto,
      um caminhão descarregando mostrava os pacotes dos últimos minutos como "já tinham entrado antes" (26/12/2026: 682). Lista já olhada: só o que faltava nela é olhado de novo */
  const olhadas = new WeakMap();
  function porContar(d, ontem) {
    const ini = d.ini / 1000, m = new Map(); for (const [id, g] of listas) {
      const falta = [], ver = (i) => { const n = g.c[i], s = g.s[i]; if (s < ini || ontem.p.has(n) || (d.p.has(n) && !d.fila.has(n))) return; falta.push(i); const x = m.get(n); if (!x || s < x.s) m.set(n, { s, id }); }, antes = olhadas.get(g);
      if (antes) antes.forEach(ver); else for (let i = 0; i < g.c.length; i++) ver(i); olhadas.set(g, falta);
    } return m;
  }
  /** o dia para as telas: { total, turnos, v: { viagem: [com T1, T2, T3, sem T1, T2, T3] }, b: { base: [T1, T2, T3] }, n: [T1, T2, T3] sem nenhum registro anterior } */
  function resumo(d, novos = new Map()) {
    const o = { total: 0, turnos: { T1: 0, T2: 0, T3: 0 }, v: {}, b: {}, n: [0, 0, 0] }, somas = new Map(d.soma), mexidas = new Set(); for (const { s, id } of novos.values()) { if (!mexidas.has(id)) { mexidas.add(id); somas.set(id, (somas.get(id) || [0, 0, 0, 0, 0, 0]).slice()); } somas.get(id)[TURNOS.indexOf(R.turno(hora(s * 1000)))]++; }
    for (const [k, s] of somas) { let q = 0; TURNOS.forEach((t, i) => { q += s[i] + s[i + 3]; o.turnos[t] += s[i] + s[i + 3]; }); if (!q) continue; o.total += q; if (!k) o.n = s.slice(3); else if (k.startsWith('b:')) o.b[k.slice(2)] = s.slice(3); else o.v[k] = s.slice(); } return o;
  }
  /** o que os blocos do dia dizem de cada caminhão: Map id -> [bipes depois do fim, quantos deles nos 15 min antes da última leitura, hora do último]. fins = Map id -> fim no JMS ('' = aberto).
      31/12/2026: com a leitura mais calma, a lista de um caminhão finalizado cedo ficava parada mais de 30 min, e a carga que ainda entrava virava "não chegou". Os blocos são os mais novos. A conta é refeita uma vez por minuto ou com bipe novo */
  let tardios = { k: '', r: new Map() };
  function depois(fins, agora) {
    const a = ms(agora) / 1000, hoje = R.diaOp(agora), l = [dias.get(hoje)].filter(Boolean); if (l.length && a - l[0].ini / 1000 < 1800 && dias.has(R.somaDia(hoje, -1))) l.push(dias.get(R.somaDia(hoje, -1)));
    const k = agora.slice(0, 16) + '|' + l.map((d) => d.p.size) + '|' + [...fins].join(); if (k === tardios.k) return tardios.r; const r = new Map(); let ate = a - 1800;
    for (const d of l) for (const [t, g] of d.blocos) ate = Math.max(ate, Math.min(a, (t + BLOCO) / 1000, a - (relogio() - g.em) / 1000));
    for (const d of l) {
      const ini = d.ini / 1000, fim = d.vs.map((v) => (fins.has(v) ? (fins.get(v) ? ms(fins.get(v)) / 1000 : Infinity) : null)), n = d.vs.map(() => [0, 0, 0]);
      for (const x of d.p.values()) { const v = x % VS; if (fim[v] === null) continue; const s = ini + Math.floor(x / VS), y = n[v]; if (s > y[2]) y[2] = s; if (s > fim[v]) { y[0]++; if (s > ate - 900) y[1]++; } }
      d.vs.forEach((v, i) => { const y = n[i]; if (!y[2]) return; const z = r.get(v) || [0, 0, '']; r.set(v, [z[0] + y[0], z[1] + y[1], [z[2], hora(y[2] * 1000)].sort()[1]]); });
    }
    tardios = { k, r }; return r;
  }
  return {
    depois,
    /** uma volta: lê o que mudou e decide o que é novo. listas() = espera as listas de bipes dos caminhões, que só a decisão usa */
    async ler(api, viu, listas = async () => {}, avisar = () => {}, passaAqui = async () => new Set()) {
      const hoje = R.diaOp(R.agoraBR(relogio())), antes = R.somaDia(hoje, -1), d = abrir(hoje), o = abrir(antes); for (const k of dias.keys()) if (k !== hoje && k !== antes) dias.delete(k);
      await lerDia(api, d, avisar); await lerDia(api, o, avisar); await listas();
      if (o.pronto) await decidir(api, o, NADA, viu, passaAqui, avisar); else { o.fila.clear(); o.nomes.clear(); }   // bipe que chegou atrasado ao JMS ainda entra no dia que acabou
      await decidir(api, d, o, viu, passaAqui, avisar); em = relogio(); avisar();
    },
    /** { em, lidos: [n, m], dias: { dia: resumo } }: só os dias contados até o fim (hoje e, se este servidor já rodava, ontem) */
    ver() {
      const br = R.agoraBR(relogio()), agora = ms(br), hoje = R.diaOp(br), d = abrir(hoje), o = abrir(R.somaDia(hoje, -1)), falta = (x) => inicios(x, agora).filter((t) => !x.blocos.has(t) && agora - t > 60e3).length, de = inicios(d, agora).length + inicios(o, agora).length + 1;
      return { em, lidos: [de - falta(d) - falta(o) - (d.pronto ? 0 : 1), de], dias: Object.fromEntries([d, o].filter((x) => x.pronto).map((x) => [x.dia, resumo(x, x === d ? porContar(d, o) : undefined)])) };
    },
    /** hora do 1º bipe de descarga deste pacote no CGE depois de `desde`, ontem ou hoje; '' = nenhum. Sai da memória: o Expedido e não chegou sabe na hora que o pacote apareceu */
    bipou(b, desde) { const n = numero(b); for (const k of [...dias.keys()].sort()) { const d = dias.get(k), x = d.p.get(n); if (x !== undefined && quando(d, x) > desde) return quando(d, x); } return ''; },
    /** pacotes bipados neste dia que já estavam no CGE: a Produtividade os tira da conta dela (producao.js) */
    /* passagem.js: os pacotes de cada dia, em pedaços */
    *sair() { yield { em }; for (const [dia, { p, ...d }] of dias) { yield { dia, d }; for (const l of emPedacos(p, 40000)) yield { dia, p: l }; } },
    entrar(x) { if ('em' in x) em = x.em; else if (x.d) dias.set(x.dia, Object.assign(x.d, { p: new Map() })); else { const p = dias.get(x.dia).p; for (const [n, v] of x.p) p.set(n, v); } },
    velhas(dia) { const d = dias.get(dia); return d ? { pronto: d.pronto, velhas: d.velhas } : null; },
    /** todos os veículos com bipe de descarga no dia, também os que só trouxeram pacote já recebido antes (a TV não os conta; a lista da Produtividade mostra) */
    veiculos: (dia) => { const d = dias.get(dia); return d ? d.vs.filter(Boolean) : []; },
    jaEstavam(dia) { const d = dias.get(dia); return d ? [...d.velhas].filter((n) => n > 0 || d.nomes.has(n)).map((n) => (n < 0 ? d.nomes.get(n) : String(n))) : []; }
  };
}
/** a contagem por ID do JMS casada com a do dia: cada caminhão passa a ter também os pacotes dele bipados sem o ID, e a soma dos caminhões, das bases e dos sem origem é o recebido do dia.
    O que está na lista do caminhão e já tinha entrado antes (ou por outro) fica em rep, como antes. bipes = descargas.todas(); dias = ver().dias. semId = quantos dele vieram sem o ID no bipe */
function casar(bipes, dias) {
  const out = {}; for (const [id, b] of Object.entries(bipes)) {
    const t = Object.assign({}, b.t), rep = Object.assign({}, b.rep); let semId = 0;
    for (const [dia, g] of Object.entries(dias)) {
      const s = g.v[id] || [0, 0, 0, 0, 0, 0], ks = TURNOS.map((x) => dia + ' ' + x), lista = ks.map((k) => t[k] || 0), soma = (l) => l.reduce((x, y) => x + y, 0); let sobra = soma(lista) - s[0] - s[1] - s[2] - soma(ks.map((k) => rep[k] || 0));   // a lista do caminhão = contados no dia com o ID + repetidos, exato (28/12/2026: ia de 32 a menos a 86 a mais num caminhão)
      if (sobra > 0) { const i = [0, 1, 2].sort((x, y) => (lista[y] - s[y]) - (lista[x] - s[x]))[0]; rep[ks[i]] = (rep[ks[i]] || 0) + sobra; } else for (const k of [...ks].sort((x, y) => (rep[y] || 0) - (rep[x] || 0))) { const tira = Math.min(-sobra, rep[k] || 0); if (tira > 0) { rep[k] -= tira; sobra += tira; } }
      ks.forEach((k, i) => { t[k] = s[i] + s[i + 3] + (rep[k] || 0); });
      for (const k of ks) { if (!t[k]) delete t[k]; if (!rep[k]) delete rep[k]; } semId += s[3] + s[4] + s[5];
    }
    const x = Object.assign({}, b, { t, q: Object.values(t).reduce((n, y) => n + y, 0) }); delete x.rep; if (Object.keys(rep).length) x.rep = rep; if (semId) x.semId = semId; out[id] = x;
  } return out;
}
module.exports = { criarRecebidos, casar };
