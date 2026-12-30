'use strict';
/* UMA LEITURA PARA TODOS OS MÓDULOS (30/12/2026). A TV, o KPI, a Curva, o Expedido, a Composição e as Saídas perguntavam ao JMS a mesma lista de viagens e o mesmo detalhe, cada um no seu relógio.
   A hospedagem inclui 5 GB de saída por mês e cada pergunta gasta uns 900 bytes dela: aqui a primeira que chega pergunta, e as outras recebem a mesma resposta.
   LISTAS: guardadas por dia de saída planejada, que é como o JMS filtra (medido em 30/12/2026: 3 dias juntos = os 3 dias um a um, 54 principais e 74 secundárias; as que saem do CGE estão todas dentro da lista sem filtro).
   Um pedido só traz todos os dias vencidos, e quem pede uma faixa recebe os dias dela.
   VIAGEM: detalhe, resumo da carga e totais. A linha da lista já conta quando a viagem mudou de estado, saiu, chegou, foi deslacrada, trocou de placa ou teve carga bipada: mudou, a resposta guardada não vale mais, e nos dois minutos seguintes ela é conferida de perto.
   O que a lista não conta é o término da descarga e as paradas do meio do caminho: por isso quem está no pátio é relido a cada volta, e quem está na estrada ou já terminou, bem menos. */
const { periodo } = require('./viagens.js'), { BASE } = require('../public/analiserecebcore.js'), { somaDia, soma, txt } = require('../public/tv-q7m4xk/regras.js');
const MIN = 60e3, PERTO = 4, LONGE = 10, GUARDA = 16, VALE = [22e3, 2 * MIN, 30 * MIN], CURTA = 40e3, MAX_VIAGENS = 1500, CONCLUIDA = 4, DE_VIAGEM = /\/traceDetail$|\/scan\/(list|page)$/, NOVA = 2 * MIN;
/** de quanto em quanto tempo cada coisa é perguntada de novo, pela situação da viagem: [detalhe, resumo e totais] */
const RITMOS = { descarrega: [25e3, 25e3], patio: [40e3, 60e3], parada: [3 * MIN, 5 * MIN], passa: [2 * MIN, 5 * MIN], vem: [5 * MIN, 5 * MIN], espera: [10 * MIN, 10 * MIN], carrega: [5 * MIN, 2 * MIN], foi: [10 * MIN, 10 * MIN], segue: [3 * MIN, 5 * MIN], acabou: [10 * MIN, 5 * MIN], fechada: [20 * MIN, 20 * MIN] };   // acabou: terminou há menos de 3 h, e coletor ainda manda bipe atrasado
/** o que cada lista pede: com outra coisa no pedido, ele segue direto para o JMS */
const LISTAS = {
  'tmsShipment/page': { de: 'startDateTime', ate: 'endDateTime', fixo: ['searchType', 'pointNetworkCode'], filtro: '' },
  'tmsBranchTrackingDetail/page': { de: 'startDepartureTime', ate: 'endDepartureTime', fixo: ['countryId'], filtro: 'startCode' }
};
/** sem os campos vazios, que são metade do tamanho */
const enxuta = (r) => { const o = {}; for (const k in r) { const v = r[k]; if (v !== null && !(Array.isArray(v) && !v.length)) o[k] = v; } return o; };

/** hoje() = 'AAAA-MM-DD'; calma() = quantas vezes mais devagar o servidor está lendo (gasto.js) */
function criarFonte({ agora, relogio = Date.now, calma = () => 1 }) {
  const hoje = () => agora().slice(0, 10), viagens = new Map(), n = { pedidas: 0, feitas: 0 };   // viagens: id -> { s: assinatura da linha, mudou: quando, r: o que importa dela, aqui: o que o detalhe diz da parada no CGE }
  const guardadas = new Map(), memo = new Map();   // guardadas: lista + o que ela tem de fixo -> { dias: Map(dia -> { em, l }), lendo }
  const vale = (dia) => { const h = hoje(); return VALE[dia >= somaDia(h, -PERTO) ? 0 : dia >= somaDia(h, -LONGE) ? 1 : 2] * calma(); };
  /** { L, de, ate, base } se o pedido é uma lista inteira por dias; null = outra coisa */
  function porDias(c, d) {
    const L = LISTAS[c]; if (!L || !d) return null;   // mês antigo segue direto: guardar três meses de listas encheria a memória
    const sabe = new Set(['current', 'size', L.de, L.ate, ...L.fixo, L.filtro]); if (Object.keys(d).some((k) => !sabe.has(k)) || L.fixo.some((k) => !txt(d[k])) || Number(d.current) !== 1 || Number(d.size) !== 1000) return null;
    const a = txt(d[L.de]), b = txt(d[L.ate]); return a.endsWith(' 00:00:00') && b.endsWith(' 23:59:59') && a < b && a.slice(0, 10) >= somaDia(hoje(), -GUARDA) ? { L, de: a.slice(0, 10), ate: b.slice(0, 10), base: Object.fromEntries(L.fixo.map((k) => [k, d[k]])), so: L.filtro && txt(d[L.filtro]) } : null;
  }
  async function lista(api, c, { L, de, ate, base, so }) {
    const k = c + JSON.stringify(base), G = guardadas.get(k) || guardadas.set(k, { dias: new Map(), lendo: null }).get(k), dias = []; for (let x = de; x <= ate; x = somaDia(x, 1)) dias.push(x);
    for (;;) {
      const velhos = dias.filter((x) => { const g = G.dias.get(x); return !g || relogio() - g.em >= vale(x); }); if (!velhos.length) break;
      if (G.lendo) { await G.lendo.catch(() => {}); continue; }   // outro módulo já está perguntando: espera e olha de novo
      const a = velhos[0], b = velhos[velhos.length - 1], em = relogio();
      G.lendo = periodo((x, y) => api(c, { current: 1, size: 1000, ...base, [L.de]: x + ' 00:00:00', [L.ate]: y + ' 23:59:59' }), a, b).then((l) => {
        const por = new Map(); for (let x = a; x <= b; x = somaDia(x, 1)) por.set(x, []); for (const r of l) { (por.get(txt(r.plannedDepartureTime).slice(0, 10)) || por.get(a)).push(enxuta(r)); anotar(r); } for (const [x, y] of por) G.dias.set(x, { em, l: y });
        for (const x of G.dias.keys()) if (x < somaDia(hoje(), -GUARDA)) G.dias.delete(x);
      }).finally(() => { G.lendo = null; });
      await G.lendo;
    }
    const l = dias.flatMap((x) => G.dias.get(x).l), r = so ? l.filter((x) => txt(x[L.filtro]) === so) : l; return { total: r.length, records: r };
  }
  /** a linha da lista mudou desde a última vez? */
  function anotar(r) {
    const id = txt(r.shipmentNo).toUpperCase(); if (!id) return; const s = JSON.stringify([r.shipmentState, r.actualDepartureTime, r.actualArrivalTime, r.actualUnlockTime, r.unlockTime, r.scanMainWaybillNum, r.plateNumber, r.driverName, r.plannedArrivalTime, r.updateTime]), v = viagens.get(id); if (v && v.s === s) return;
    viagens.delete(id); viagens.set(id, { s, mudou: v ? relogio() : 0, aqui: (v && v.aqui) || null, r: { st: Number(r.shipmentState), de: txt(r.startCode), para: txt(r.endCode), saiu: txt(r.actualDepartureTime), cheg: txt(r.actualArrivalTime), desl: txt(r.actualUnlockTime) || txt(r.unlockTime), plan: txt(r.plannedArrivalTime), sec: /^S[ER]TR/.test(id) } }); if (viagens.size > MAX_VIAGENS) viagens.delete(viagens.keys().next().value);
  }
  /** o que o detalhe diz da parada no CGE */
  function parada(id, d) {
    const v = viagens.get(id), ps = (((d || {}).shipmentDetail || {}).tmsShipmentStopVOList || []).slice().sort((a, b) => a.sortNum - b.sortNum), i = ps.findIndex((p) => txt(p.networkCode) === BASE); if (!v || i < 0) return;
    const p = ps[i]; v.aqui = { i, ultima: i === ps.length - 1, cheg: txt(p.actualArrivalTime), desl: txt(p.unlockTime), fim: txt(p.optUnloadEndTime), sai: txt(p.actualDepartureTime) };
  }
  /** em que pé está a viagem, para o ritmo dela; '' = não está nas listas lidas */
  function situacao(id) {
    const v = viagens.get(id); if (!v) return ''; const { r, aqui: c } = v, h = agora(), ontem = soma(h, -1440); if (r.de === BASE || (c && c.i === 0)) return r.st === CONCLUIDA || r.cheg ? 'fechada' : r.saiu ? 'foi' : 'carrega';
    const cheg = (c && c.cheg) || (r.para === BASE && r.cheg) || '', desl = (c && c.desl) || (r.para === BASE && r.desl) || ''; if (c && c.sai) return c.sai < ontem ? 'fechada' : 'segue'; if (c && c.fim) return !c.ultima ? 'segue' : c.fim < soma(h, -180) ? 'fechada' : 'acabou';
    if (desl) return desl < soma(h, -(r.sec ? 6 : 14) * 60) ? 'parada' : 'descarrega'; if (cheg) return cheg < ontem ? 'parada' : 'patio'; if (r.st === CONCLUIDA) return 'fechada'; return !r.saiu ? 'espera' : r.sec || r.para === BASE ? 'vem' : 'passa';
  }
  /** resposta guardada ainda serve? */
  function serve(g, id, detalhe) {
    const t = relogio(), v = viagens.get(id), s = situacao(id); if (!s) return t - g.em < CURTA * calma(); if (v.mudou > g.em) return false; const x = RITMOS[s][detalhe ? 0 : 1]; return t - g.em < (t - v.mudou < NOVA ? Math.min(x, CURTA) : x) * calma();
  }
  /** o que já venceu sai da memória, uma vez por minuto */
  let varreu = 0; function varrer() { if (relogio() - varreu < MIN) return; varreu = relogio(); for (const [k, g] of memo) { const [id, c] = k.split('|'); if (!g.indo && !serve(g, id, c.endsWith('/traceDetail'))) memo.delete(k); } }
  function lembrar(api, c, d) {
    const id = txt(d.shipmentNo).toUpperCase(), detalhe = c.endsWith('/traceDetail'), k = id + '|' + c + (detalhe ? '' : JSON.stringify(Object.entries(d).sort())), g = memo.get(k); n.pedidas++; if (g && (g.indo || serve(g, id, detalhe))) return g.p;
    const x = { em: relogio(), indo: true, p: null }; n.feitas++; memo.delete(k); memo.set(k, x); varrer();
    x.p = Promise.resolve().then(() => api(c, d)).then((r) => { if (detalhe) parada(id, r); x.indo = false; return r; }, (e) => { if (memo.get(k) === x) memo.delete(k); throw e; }); return x.p;
  }
  return {
    /** a mesma api, com as respostas divididas entre todos */
    envolver: (api) => (c, d) => { const q = porDias(c, d); return q ? lista(api, c, q) : d && d.shipmentNo && DE_VIAGEM.test(c) && !(Number(d.size) > 1) ? lembrar(api, c, d) : api(c, d); },
    situacao, medida: () => ({ ...n, viagens: viagens.size, guardadas: memo.size }),
    /** outro token: o que está guardado é de antes */
    esquecer() { memo.clear(); for (const G of guardadas.values()) for (const g of G.dias.values()) g.em = 0; }
  };
}
module.exports = { criarFonte };
