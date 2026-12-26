'use strict';
/* RECEBIDO DO DIA (somente leitura): um número só para a TV, o Início e a Produtividade (pedido de 26/12/2026: "tudo aqui tem que bater").
   Antes havia dois: a TV somava os caminhões que acompanha, e a Produtividade contava todo pacote com bipe de descarga no dia. Medido em 24/12/2026, em 205 mil pacotes: 12.182 foram bipados sem o ID
   do caminhão (92% chegaram mesmo naquele dia, e a TV não via), e 934 traziam o ID de uma viagem antiga (44% já estavam no CGE e só passaram de novo pelo sorter, e a Produtividade contava outra vez).
   A conta: todo pacote com bipe de descarga no CGE no dia da operação (22h às 22h), uma vez, por qualquer conta, sem etiqueta de saca, MENOS o que já estava aqui:
     1) teve descarga no CGE no dia anterior;
     2) a lista de bipes do próprio caminhão mostra a descarga dele antes das 22h;
     3) sem caminhão conhecido: o histórico do pacote mostra que a descarga anterior também foi no CGE. Se a anterior foi em outra base, ele voltou: é chegada.
   Os bipes vêm em blocos de 10 minutos, os mesmos da Produtividade (bipes.js): um lê, todos aproveitam. */
const zlib = require('node:zlib'), R = require('../public/tv-q7m4xk/regras.js'), { numero } = require('./descargas.js');
const SACA = /^BR/i, BLOCO = 600e3, DIA = 864e5, JUNTOS = 8, LOTE = 240, CALMO = 20 * 60e3, DE_NOVO = 5 * 60e3, FECHA = 75 * 60e3;
const NADA = { p: new Map() }, ms = (s) => Date.parse(s.replace(' ', 'T') + 'Z'), hora = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

/** f em cada item, n por vez */
async function emFila(l, n, f) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, l.length) }, async () => { while (i < l.length) await f(l[i++]); })); }

/** bipes = criarBipes(); relogio = agora em ms */
function criarRecebidos(bipes, relogio = Date.now) {
  const dias = new Map();   // dia -> { ini, blocos: Map(início -> { total, em, fim }), p: Map(pacote -> [segundo do 1º bipe, veículo]), nomes: Map(pacote -> código), fila: [pacotes por decidir], novas, velhas: Set, turnos }
  let em = 0;
  const abrir = (dia) => { let d = dias.get(dia); if (!d) { d = { dia, ini: ms(dia + ' 22:00:00') - DIA, blocos: new Map(), p: new Map(), nomes: new Map(), fila: [], pronto: false, novas: 0, semVeiculo: 0, velhas: new Set(), turnos: { T1: 0, T2: 0, T3: 0 } }; dias.set(dia, d); } return d; };
  const inicios = (d, agora) => { const l = []; for (let t = d.ini; t < d.ini + DIA && t < agora; t += BLOCO) l.push(t); return l; };
  function colher(d, t, j) {
    for (let i = 0; i < j.b.length; i++) {
      const b = j.b[i]; if (SACA.test(b)) continue; const n = numero(b), s = (t - d.ini) / 1000 + j.s[i], v = j.t[j.v[i]] || '', x = d.p.get(n);
      if (!x) { d.p.set(n, [s, v]); if (n < 0) d.nomes.set(n, b); d.fila.push(n); } else { if (s < x[0]) x[0] = s; if (!x[1] && v) x[1] = v; }
    }
  }
  /** lê os blocos que faltam ou que ainda podem mudar. avisar() a cada bloco novo */
  async function lerDia(api, d, avisar) {
    const agora = ms(R.agoraBR(relogio())), t0 = relogio(), l = inicios(d, agora).filter((t) => { const g = d.blocos.get(t); return !g || (!g.fim && (agora - t - BLOCO < CALMO || t0 - g.em > DE_NOVO)); });
    await emFila(l, JUNTOS, async (t) => {
      const g = d.blocos.get(t), r = await bipes.ler(api, 'd', hora(t), g ? g.total : -1);
      if (!r.igual) colher(d, t, JSON.parse(zlib.gunzipSync(r.gz).toString()));
      d.blocos.set(t, { total: r.total, em: relogio(), fim: agora >= t + BLOCO + FECHA }); if (!g) avisar();
    });
  }
  const contar = (d, n, x) => { d.novas++; if (!x[1]) d.semVeiculo++; d.turnos[R.turno(hora(d.ini + x[0] * 1000))]++; };
  /** decide pacote por pacote se chegou neste dia. viu(veículo, pacote) = segundo do 1º bipe dele na lista do caminhão; 0 = o caminhão é acompanhado e o pacote não está na lista; null = caminhão desconhecido */
  async function decidir(api, d, ontem, viu, avisar) {
    const fila = d.fila.splice(0), duvida = [], ini = d.ini / 1000;
    for (const n of fila) {
      const x = d.p.get(n); if (ontem.p.has(n)) { d.velhas.add(n); continue; }
      const s = x[1] ? viu(x[1], n) : null; if (s === null) duvida.push(n); else if (s && s < ini) d.velhas.add(n); else contar(d, n, x);
    }
    const lotes = []; for (let i = 0; i < duvida.length; i += LOTE) lotes.push(duvida.slice(i, i + LOTE)); const nome = (n) => (n < 0 ? d.nomes.get(n) : String(n));
    try { while (lotes.length) { const l = lotes[0], ja = await bipes.jaEstavam(api, l.map(nome), hora(d.ini)); lotes.shift(); for (const n of l) if (ja.has(nome(n))) d.velhas.add(n); else contar(d, n, d.p.get(n)); avisar(); } }
    finally { for (const l of lotes) d.fila.push(...l); }   // o JMS falhou no meio: o que sobrou volta para a fila
    d.pronto = true;
  }
  return {
    /** uma volta: lê o que mudou e decide o que é novo. listas() = espera as listas de bipes dos caminhões, que só a decisão usa */
    async ler(api, viu, listas = async () => {}, avisar = () => {}) {
      const hoje = R.diaOp(R.agoraBR(relogio())), antes = R.somaDia(hoje, -1), d = abrir(hoje), o = abrir(antes); for (const k of dias.keys()) if (k !== hoje && k !== antes) dias.delete(k);
      await lerDia(api, d, avisar); await lerDia(api, o, avisar); await listas();
      if (o.pronto) await decidir(api, o, NADA, viu, avisar); else { o.fila.length = 0; o.nomes.clear(); }   // bipe que chegou atrasado ao JMS ainda entra no dia que acabou
      await decidir(api, d, o, viu, avisar); em = relogio();
    },
    /** { em, lidos: [n, m], dias: { dia: { total, turnos, semVeiculo } } }: só os dias contados até o fim (hoje e, se este servidor já rodava, ontem) */
    ver() {
      const br = R.agoraBR(relogio()), agora = ms(br), hoje = R.diaOp(br), d = abrir(hoje), o = abrir(R.somaDia(hoje, -1)), falta = (x) => inicios(x, agora).filter((t) => !x.blocos.has(t) && agora - t > 60e3).length, de = inicios(d, agora).length + inicios(o, agora).length + 1;
      return { em, lidos: [de - falta(d) - falta(o) - (d.pronto ? 0 : 1), de], dias: Object.fromEntries([d, o].filter((x) => x.pronto).map((x) => [x.dia, { total: x.novas, turnos: { ...x.turnos }, semVeiculo: x.semVeiculo }])) };
    },
    /** pacotes bipados neste dia que já estavam no CGE, menos os do dia anterior (que a Produtividade já tira) */
    jaEstavam(dia) { const d = dias.get(dia), o = dias.get(R.somaDia(dia, -1)); return d ? [...d.velhas].filter((n) => !(o && o.p.has(n)) && (n > 0 || d.nomes.has(n))).map((n) => (n < 0 ? d.nomes.get(n) : String(n))) : []; }
  };
}
module.exports = { criarRecebidos };
