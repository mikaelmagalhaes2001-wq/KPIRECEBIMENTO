'use strict';
/* JANELAS DE EXPEDIÇÃO: o que sai do CGE, lido só do JMS (somente leitura).
     cadastro: Gestão de Linha Secundária (tmsBranchLine) e Gestão de Linha Principal (tmsVehicleLine), só linha habilitada. É o horário em que a linha TEM de sair.
     viagens:  as que o JMS criou, com a hora planejada, a hora em que saiu e as canceladas.
   Quem casa uma coisa com a outra é public/ordem-descarga/regras.js. Aqui nada é presumido: lista que não veio inteira é avisada. */
const { BASE } = require('../public/analiserecebcore.js'), { txt, num, somaDia, soma } = require('../public/tv-q7m4xk/regras.js'), { periodo, semHtml, emParalelo } = require('./viagens.js');
const LINHAS_SEC = 'tmsBranchLine/page', LINHAS_PRI = 'tmsVehicleLine/page', PARADAS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'], MAX_PAGINAS = 60, VALE_DETALHE = 90e3;

/** todas as páginas de um cadastro, cada registro uma vez. inteira = o JMS entregou tantos registros quantos disse ter */
async function paginas(um) {
  const m = new Map(), poe = (l) => { for (const r of l) m.set(r.id != null ? String(r.id) : JSON.stringify(r), r); };
  let d, tam = 1000; try { d = await um(1, tam); } catch (e) { if (e.status === 401) throw e; tam = 200; d = await um(1, tam); }   // página grande recusada: tenta a do tamanho da tela do JMS
  const l = (d && d.records) || [], total = num(d && d.total) || l.length; poe(l);
  for (let p = 2; l.length && m.size < total && p <= Math.min(MAX_PAGINAS, Math.ceil(total / l.length)); p++) poe(((await um(p, tam)) || {}).records || []);
  return { l: [...m.values()], inteira: m.size >= total };
}
const hora = (s) => { const m = /(\d{1,2}):(\d{2})/.exec(txt(s)); return m && Number(m[1]) < 24 ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
const ligada = (r) => r.isEnable === undefined || r.isEnable === null || Number(r.isEnable) === 1;
const cadastro = (r, mais) => Object.assign({ nome: semHtml(r.name), dias: txt(r.workingDay), ini: txt(r.effectiveDate).slice(0, 10), fim: txt(r.expirationDate).slice(0, 10) }, mais);

/** linhas habilitadas que saem do CGE: [{ nome, tipo, hora, para, serve: [bases por onde passa], dias, ini, fim, passa? }]. passa = a linha não começa aqui: o dia da semana é o da origem */
async function lerLinhas(api) {
  // um cadastro que falhar não derruba o outro: a tela diz qual ficou de fora
  const erros = [], um = async (f) => { try { return await paginas(f); } catch (e) { if (e.status === 401) throw e; erros.push(e); return { l: [], inteira: false }; } };
  const s = await um((current, size) => api(LINHAS_SEC, { current, size, isEnable: 1, timeType: 1, startDate: '', endDate: '', queryAll: 1, transportType: 2, startCode: BASE }));
  const p = await um((current, size) => api(LINHAS_PRI, { current, size, isEnable: 1 })), linhas = [];
  for (const r of s.l) { const h = hora(r.plannedDepartureTime), para = semHtml(r.endName); if (String(r.startCode) === BASE && ligada(r) && h && para) linhas.push(cadastro(r, { tipo: 'S', hora: h, para, serve: [para], ...(String(r.vehiclelineType) === '5' ? { propria: true } : {}) })); }   // modo 5: a base busca por conta própria e o JMS não cria viagem (em 28/12/2026, 22 linhas assim e nenhuma viagem delas)
  for (const r of p.l) {
    const ps = PARADAS.map((n) => ({ c: txt(r['stop' + n + 'NetworkCode']), n: semHtml(r['stop' + n + 'NetworkName']), h: hora(r['stop' + n + 'PlannedDepartureTime']) })).filter((x) => x.c), i = ps.findIndex((x) => x.c === BASE);
    if (i < 0 || i >= ps.length - 1 || !ps[i].h || !ligada(r)) continue;
    const serve = ps.slice(i + 1).map((x) => x.n).filter(Boolean); if (serve.length) linhas.push(cadastro(r, Object.assign({ tipo: 'P', hora: ps[i].h, para: serve[0], serve }, i ? { passa: true } : {})));
  }
  if (!linhas.length) throw erros[0] || new Error('o JMS não devolveu nenhuma linha saindo do CGE');
  return { linhas, falta: [s.inteira ? '' : 'secundárias', p.inteira ? '' : 'principais'].filter(Boolean) };
}

/** já deslacrou, chegou ou descarrega no destino: saiu daqui, mesmo sem a hora de partida. Em 29/12/2026 a CGE-CHV das 06:00, com 18 mil pacotes, seguia "planejada" no JMS depois de deslacrada em CHV */
const noDestino = (r) => ['unlockTime', 'actualUnlockTime', 'unloadStartTime', 'actualArrivalTime', 'appArrivalTime'].some((k) => txt(r[k]));

function criarSaidas(relogio = Date.now) {
  const detalhes = new Map();
  /** viagens que saem do CGE, de anteontem até depois de amanhã: [{ id, nome, tipo, para, serve, t, saiu, cancel, qtd, passa? }] */
  async function ler(api, agora) {
    const hoje = agora.slice(0, 10), de = somaDia(hoje, -2), ate = somaDia(hoje, 2), out = [];
    const p = await periodo((a, b) => api('tmsShipment/page', { current: 1, size: 1000, searchType: 'manage', pointNetworkCode: BASE, startDateTime: a + ' 00:00:00', endDateTime: b + ' 23:59:59' }), de, ate);
    const s = await periodo((a, b) => api('tmsBranchTrackingDetail/page', { current: 1, size: 1000, startDepartureTime: a + ' 00:00:00', endDepartureTime: b + ' 23:59:59', countryId: '1', startCode: BASE }), de, ate);
    const uma = (r, tipo, mais) => ({ id: txt(r.shipmentNo), nome: semHtml(r.shipmentName) || semHtml(r.lineName), tipo, para: semHtml(r.endName), t: txt(r.plannedDepartureTime), saiu: txt(r.actualDepartureTime) || txt(r.appDepartureTime), ...([3, 4].includes(Number(r.shipmentState)) || noDestino(r) ? { foi: true } : {}), cancel: Number(r.shipmentState) === 5, qtd: num(r.scanMainWaybillNum), ...mais });
    const depois = (r) => (r.tmsShipmentStopVOList || []).slice().sort((a, b) => num(a.sortNum) - num(b.sortNum)).slice(1).map((x) => semHtml(x.networkName)).filter(Boolean);
    const vistas = new Set(), poe = (v) => { if (v.id && v.t && v.para && !vistas.has(v.id)) { vistas.add(v.id); if (!v.serve || !v.serve.length) v.serve = [v.para]; out.push(v); } };
    for (const r of p) if (String(r.startCode) === BASE) { const d = depois(r); poe(uma(r, 'P', d.length ? { para: d[0], serve: d } : {})); }
    for (const r of s) if (String(r.startCode) === BASE) poe(uma(r, 'S'));
    // passa pelo CGE e segue (ex.: RBP-CGE-CHV): também leva carga daqui. A hora é a da parada do CGE
    const passam = p.filter((r) => String(r.startCode) !== BASE && String(r.endCode) !== BASE && Number(r.shipmentState) < 5), t0 = relogio();
    await emParalelo(passam, async (r) => {
      const id = txt(r.shipmentNo); let g = detalhes.get(id);
      if (!g || t0 - g.em > VALE_DETALHE) try { g = { em: t0, det: await api('tmsShipment/traceDetail', { shipmentNo: id }) }; detalhes.set(id, g); } catch (e) { if (e.status === 401) throw e; if (!g) return; }
      const ps = ((((g.det || {}).shipmentDetail || {}).tmsShipmentStopVOList) || []).slice().sort((a, b) => num(a.sortNum) - num(b.sortNum)), i = ps.findIndex((x) => String(x.networkCode) === BASE); if (i <= 0 || i >= ps.length - 1) return;
      const serve = ps.slice(i + 1).map((x) => semHtml(x.networkName)).filter(Boolean); poe(uma(r, 'P', { para: serve[0] || semHtml(r.endName), serve, t: txt(ps[i].plannedDepartureTime), saiu: txt(ps[i].actualDepartureTime) || (ps.slice(i + 1).some((x) => txt(x.actualArrivalTime)) ? soma(agora, 0) : ''), passa: true }));
    });
    for (const id of [...detalhes.keys()]) if (!passam.some((r) => txt(r.shipmentNo) === id)) detalhes.delete(id);
    return out;
  }
  return { ler, sair: () => [{ detalhes }], entrar(x) { for (const [k, v] of x.detalhes) detalhes.set(k, v); } };   // sair e entrar: passagem.js
}

module.exports = { criarSaidas, lerLinhas, paginas, hora, LINHAS_SEC, LINHAS_PRI };
