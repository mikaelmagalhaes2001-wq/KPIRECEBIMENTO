'use strict';
/* PARA ONDE VAI CADA PACOTE, contado no JMS (somente leitura). Só saem totais por base: nenhum número de pacote passa daqui.
     cargas: o que cada caminhão a caminho ou no pátio traz para o CGE, por base de destino. Numa rota com paradas sai o que segue viagem e o que desceu antes.
     rotas:  em qual caminhão cada base REALMENTE saiu do CGE nos últimos embarques. É a prova de qual janela serve a cada base. */
const { BASE } = require('../public/analiserecebcore.js'), { txt, num, soma } = require('../public/tv-q7m4xk/regras.js'), { PRIMARIA } = require('./descargas.js');
const SACA = /^BR\d{11}$/, ehCGE = (s) => /^MG\s*CGE$/i.test(txt(s)), ehSec = (id) => /^S[ER]TR/i.test(id), VALE = 3 * 60e3, DESCANSO = 90e3, POR_DESTINO = 2, POR_VOLTA = 6, AMOSTRA = 6000;
const pre = (sec) => (sec ? 'tmsBranchTrackingDetail/' : 'trackingDeatil/');

async function inteira(api, caminho, id, codigo, total) {
  for (let k = 0, tam = Math.max(total, 1) + 500; k < 3; k++) { const d = (await api(caminho, { current: 1, size: tam, shipmentNo: id, scanNetworkCode: codigo })) || {}, l = d.records || []; if (l.length >= num(d.total) && (l.length || !total)) return l; tam = num(d.total) + 2000; }
  throw new Error('o JMS entregou a carga de ' + id + ' pela metade');
}

/** o que a viagem traz para o CGE, por base de destino, cada pacote uma vez. O que ia para uma parada do caminho só conta se foi bipado na descarga daqui: em 26/12/2026 uma viagem passou direto pela parada e
    trouxe os 342 dela. a = { id, rota: [códigos das paradas antes do CGE], direto, aqui: bipes de descarga no CGE }; l = [[tipo ('1' carga, '2' descarga), código, bipes]] fora do CGE */
async function cargaPorBase(api, a, l) {
  const sec = ehSec(a.id);
  if (!sec && !a.rota) {   // já descarregada: o servidor não acompanha mais as paradas dela
    const det = await api('tmsShipment/traceDetail', { shipmentNo: a.id }), ps = ((((det || {}).shipmentDetail || {}).tmsShipmentStopVOList) || []).slice().sort((x, y) => num(x.sortNum) - num(y.sortNum)).map((x) => txt(x.networkCode)), i = ps.indexOf(BASE);
    a = { id: a.id, rota: ps.slice(0, Math.max(0, i)), direto: ps.length <= 2 && i === ps.length - 1 };
  }
  const rota = a.rota || [], pacotes = new Map(), outras = {}, daOutra = new Map();
  for (const [, cod, n] of l.filter((x) => x[0] === '1')) for (const x of await inteira(api, pre(sec) + 'loading/scan/page', a.id, cod, n)) {
    const b = txt(x.billCode); if (!b || SACA.test(b) || pacotes.has(b)) continue;
    if (!sec && !a.direto && txt(x.nextStation) && !ehCGE(x.nextStation)) { const k = txt(x.nextStation); outras[k] = (outras[k] || 0) + 1; daOutra.set(b, txt(x.destsite) || '—'); continue; }   // segue para outra base: não desce aqui
    pacotes.set(b, [txt(x.destsite) || '—', rota.indexOf(cod)]);
  }
  if (!sec) for (const [, cod, n] of l.filter((x) => x[0] === '2' && rota.indexOf(x[1]) > 0)) for (const x of await inteira(api, PRIMARIA, a.id, cod, n)) { const p = pacotes.get(txt(x.billCode)); if (p && p[1] < rota.indexOf(cod)) { pacotes.delete(txt(x.billCode)); daOutra.set(txt(x.billCode), p[0]); } }   // desceu no caminho
  if (daOutra.size && a.aqui > 0) for (const x of await inteira(api, PRIMARIA, a.id, BASE, a.aqui)) { const b = txt(x.billCode), t = daOutra.get(b); if (t && !pacotes.has(b)) pacotes.set(b, [t, 0]); }
  const d = {}; for (const [b] of pacotes.values()) d[b] = (d[b] || 0) + 1;
  return { q: pacotes.size, d, o: Object.entries(outras).sort((x, y) => y[1] - x[1])[0] || null };
}

function criarCargas(relogio = Date.now) {
  const lidas = new Map(), saidas = new Map(), vezes = new Map();   // id -> { sig, em, q, d: { base: pacotes }, o: [outra base que mais recebe, pacotes], erro } | id -> { para, t, n, d }

  /** a = { id, rota: [códigos das paradas antes do CGE], direto } */
  async function uma(api, a) {
    const sec = ehSec(a.id), resumo = await api(pre(sec) + 'loading/scan/list', { shipmentNo: a.id }), aqui = (Array.isArray(resumo) ? resumo : []).filter((x) => String(x.loadingTypeName) === '2' && String(x.scanNetworkCode) === BASE).reduce((n, x) => n + num(x.scanWaybillNum), 0), l = (Array.isArray(resumo) ? resumo : []).map((x) => [String(x.loadingTypeName), String(x.scanNetworkCode), num(x.scanWaybillNum)]).filter((x) => x[1] !== BASE && x[2] > 0).sort((x, y) => (x.join() < y.join() ? -1 : 1));
    const g = lidas.get(a.id), sig = JSON.stringify(l); if (g && !g.erro && g.sig === sig && (g.aqui === aqui || (!g.o && (a.rota || []).length <= 1))) { g.em = relogio(); return false; }
    lidas.set(a.id, Object.assign({ sig, aqui, em: relogio() }, await cargaPorBase(api, Object.assign({}, a, { aqui }), l))); return true;
  }
  /** alvos na ordem de leitura. Devolve quantas falharam */
  async function ler(api, alvos, avisar = () => {}) {
    const vivos = new Set(alvos.map((a) => a.id)); for (const id of [...lidas.keys()]) if (!vivos.has(id)) lidas.delete(id);
    let falhas = 0, boas = 0, ultimo = null;
    const fila = alvos.slice(); await Promise.all([0, 1].map(async () => { while (fila.length) {   // dois caminhões por vez: um só deixava a primeira leitura passar de um minuto
      const a = fila.shift();
      const g = lidas.get(a.id); if (g && relogio() - g.em < (g.erro ? DESCANSO : VALE)) continue;
      try { if (await uma(api, a)) avisar(); boas++; vezes.delete(a.id); } catch (e) { if (e.status === 401) throw e; falhas++; vezes.set(a.id, (vezes.get(a.id) || 0) + 1); ultimo = e; if (g) Object.assign(g, { erro: true, em: relogio() }); else lidas.set(a.id, { erro: true, em: relogio(), q: 0, d: null }); }
    } }));
    if (falhas && !boas) throw ultimo; return falhas;
  }

  /** lê os últimos embarques de cada destino que já saíram (até 48 h). viagens = lista de saidas.js; chave(viagem) junta as que fazem o mesmo caminho */
  async function aprender(api, viagens, agora, chave, avisar = () => {}) {
    const de = soma(agora, -48 * 60), por = new Map();
    for (const v of viagens.filter((x) => x.saiu && x.saiu >= de && !x.cancel && x.qtd > 0).sort((a, b) => b.saiu.localeCompare(a.saiu))) { const k = chave(v), l = por.get(k) || []; if (l.length < POR_DESTINO) por.set(k, l.concat(v)); }
    const alvos = [...por.values()].flat(), vivos = new Set(alvos.map((v) => v.id)); for (const id of [...saidas.keys()]) if (!vivos.has(id)) saidas.delete(id);
    let n = 0; for (const v of alvos) {
      if (saidas.has(v.id) || n >= POR_VOLTA) continue; n++;
      try {
        const sec = v.tipo === 'S', r = (await api(pre(sec) + 'loading/scan/page', { current: 1, size: AMOSTRA, shipmentNo: v.id, scanNetworkCode: BASE })) || {}, d = {}, vistos = new Set();
        for (const x of r.records || []) { const b = txt(x.billCode), k = txt(x.destsite); if (!b || !k || SACA.test(b) || vistos.has(b)) continue; vistos.add(b); d[k] = (d[k] || 0) + 1; }
        saidas.set(v.id, { nome: v.nome, para: v.para, t: v.saiu, n: vistos.size, d }); avisar();
      } catch (e) { if (e.status === 401) throw e; saidas.set(v.id, { nome: v.nome, para: v.para, t: v.saiu, n: 0, d: {} }); }
    }
    return alvos.filter((v) => !saidas.has(v.id)).length;
  }
  return { ler, aprender, falhou: (id) => vezes.get(id) || 0, cargas: () => Object.fromEntries([...lidas].map(([id, g]) => [id, g.d ? { q: g.q, d: g.d } : { erro: true }])), outras: () => Object.fromEntries([...lidas].filter(([, g]) => g.o && !g.q).map(([id, g]) => [id, g.o])), embarques: () => [...saidas.values()].filter((x) => x.n),
    sair: () => [{ lidas, saidas, vezes }], entrar(x) { for (const [m, de] of [[lidas, x.lidas], [saidas, x.saidas], [vezes, x.vezes]]) for (const [k, v] of de) m.set(k, v); } };   // passagem.js
}

module.exports = { criarCargas, cargaPorBase, inteira, ehSec, pre, SACA };
