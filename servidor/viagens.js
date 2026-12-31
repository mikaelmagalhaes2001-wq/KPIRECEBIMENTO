'use strict';
/* Viagens a caminho do CGE no JMS, para a TV de Recebimento (somente leitura). api(consulta, dados) devolve o "data" da resposta.
   A lista vai SEMPRE em página única: paginada de 100 em 100 o JMS repete umas viagens e pula outras (medido em 23/12/2026). */
const { BASE, checkin } = require('../public/analiserecebcore.js'), { txt, up, num, somaDia, soma, entre, diaOp } = require('../public/tv-q7m4xk/regras.js');
const ANTES = 10, DEPOIS = 2, CANCELADA = 5, EM_VIAGEM = 3, PARALELO = 5, MAX_BUSCAS = 30, VALE_DETALHE = 60e3, VALE_AQUI = 45e3, VALE_NAO_ACHADA = 10 * 60e3, VALE_PLANEJADA = 5 * 60e3, VALE_PRONTA = 3 * 60e3, MAX_NOMES = 4000;   // descarga já finalizada: a operação ainda pode corrigir o horário
const semHtml = (s) => txt(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const diaDe = (h) => (h ? diaOp(h) : ''), ehSec = (id) => /^S[ER]TR/i.test(id);

/** o JMS filtra pela saída planejada; bloco que não vier inteiro é dividido até um dia só */
async function periodo(um, de, ate) {
  const d = await um(de, ate), r = (d && d.records) || []; if (r.length >= num(d && d.total)) return r;
  if (de === ate) throw new Error('o JMS não entregou a lista inteira de ' + de + ' (' + r.length + ' de ' + d.total + ')');
  const meio = somaDia(de, Math.floor((Date.parse(ate) - Date.parse(de)) / 864e5 / 2));
  return (await periodo(um, de, meio)).concat(await periodo(um, somaDia(meio, 1), ate));
}

/** telefone do motorista no JMS (campo driverContact; só número completo). Mascarado com asteriscos devolve '*': não dá para ligar, mas a tela explica por quê */
function telefone(o, fundo = 0) {
  if (!o || typeof o !== 'object' || fundo > 3) return '';
  const campos = Object.entries(o).filter(([k, v]) => v && typeof v !== 'object' && /(driver|contact).*(phone|mobile|tel|contact)|^(phone|mobile|telephone)$/i.test(k)).sort(([a], [b]) => /^driver/i.test(b) - /^driver/i.test(a)); let oculto = '';
  for (const [, v] of campos) { if (String(v).includes('*')) { oculto = '*'; continue; } const d = String(v).replace(/\D/g, ''); if (d.length >= 10 && d.length <= 13) return d; }
  for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object' && /driver/i.test(k)) for (const x of [].concat(v)) { const f = telefone(x, fundo + 1); if (f && f !== '*') return f; oculto = oculto || f; }
  return oculto;
}

/** atraso (min) que a viagem já tem: previsão da próxima parada, última parada feita ou saída */
function atraso(ps, i, r) {
  let k = -1; ps.slice(0, i < 0 ? ps.length : i).forEach((p, n) => { if (p.actualArrivalTime || p.actualDepartureTime) k = n; });
  const prox = k >= 0 && k + 1 < ps.length ? ps[k + 1] : null, ult = k >= 0 ? ps[k] : null;
  if (prox && prox.estimateArrivalTime && prox.plannedArrivalTime) return entre(prox.plannedArrivalTime, prox.estimateArrivalTime);
  if (ult && ult.actualArrivalTime && ult.plannedArrivalTime) return entre(ult.plannedArrivalTime, ult.actualArrivalTime);
  return r.actualDepartureTime && r.plannedDepartureTime ? entre(r.plannedDepartureTime, r.actualDepartureTime) : 0;
}

/** registro da lista + detalhe -> o que a TV usa. null = não passa pelo CGE ou sai dele */
function montar(r, det) {
  const sh = (det && det.shipmentDetail) || {}, ps = (sh.tmsShipmentStopVOList || []).slice().sort((a, b) => num(a.sortNum) - num(b.sortNum));
  const i = ps.findIndex((p) => String(p.networkCode) === BASE), c = i >= 0 ? ps[i] : {}, fim = String(r.endCode) === BASE;
  if ((i < 0 && !fim) || i === 0 || String(r.startCode) === BASE) return null;
  const st = Number(r.shipmentState), saiu = txt(r.actualDepartureTime) || txt(r.appDepartureTime) || txt((ps[0] || {}).actualDepartureTime);
  const chk = checkin((det && det.eventList) || [], c), k = i >= 0 ? ps[i] : {};
  let chegou = txt(c.actualArrivalTime) || (fim ? txt(r.actualArrivalTime) || txt(r.appTrackArrivalTime) || txt(r.appArrivalTime) : ''); if (chegou && saiu && chegou < saiu) chegou = '';
  const lacre = ps.slice(0, i < 0 ? ps.length : i).map((p) => txt(p.lockTime)).filter(Boolean).sort().pop() || '';   // última vez que foi lacrado antes do CGE: prova que saiu de lá carregado
  return { nome: semHtml(r.shipmentName) || semHtml(r.lineName), origem: semHtml(r.startName) || semHtml((ps[0] || {}).networkName), estado: st, cancelada: st === CANCELADA,
    plan: txt(c.plannedArrivalTime) || (fim ? txt(r.plannedArrivalTime) : ''), prev: txt(c.estimateArrivalTime) || (fim ? txt(r.estimateArrivalTime) : ''), saiu, lacre, partiu: !!saiu || st === EM_VIAGEM,
    chegou, checkin: chk ? chk.quando : '', saiuCge: txt(k.actualDepartureTime), deslacre: txt(c.unlockTime) || (fim ? txt(r.actualUnlockTime) || txt(r.unlockTime) : ''), fim: txt(c.optUnloadEndTime),
    seguiu: !!(i >= 0 && (txt(c.actualDepartureTime) || ps.slice(i + 1).some((p) => txt(p.actualArrivalTime)))), atraso: atraso(ps, i, r), qtd: num(r.scanMainWaybillNum), rota: ps.slice(0, Math.max(0, i)).map((p) => txt(p.networkCode)), direto: fim && ps.length <= 2,
    motorista: semHtml(sh.driverName || r.driverName), transp: semHtml(sh.carrierName || r.carrierName), placas: [sh.plateNumber || r.plateNumber, sh.plateNumberTwo || r.plateNumberTwo].map(txt).filter(Boolean), fone: [telefone(sh), telefone(r)].sort((a, b) => (b.length > 1) - (a.length > 1))[0], veiculo: semHtml(r.vehicleClassName || r.vehicleTypegroup) };
}

/** pode ter o CGE planejado para hoje? A hora do CGE só está na lista quando ele é o fim da viagem; no meio do caminho quem confirma é o detalhe */
function talvezHoje(r, dia) {
  const sai = txt(r.plannedDepartureTime), chega = txt(r.plannedArrivalTime); if (String(r.endCode) === BASE && chega) return diaOp(chega) === dia;
  return !!sai && diaOp(sai) <= dia && (!chega || diaOp(chega) >= dia);
}

/** leitor com memória: o detalhe só é pedido de novo quando a linha da lista muda ou depois de 3 min (previsão e paradas do caminho) */
function criarViagens(relogio = Date.now) {
  const detalhes = new Map(), naoAchadas = new Map(), nomes = new Map(), semNome = new Map();   // nomes: toda viagem vista na lista -> { n: nome, o: origem, d: dia no CGE, cge: para aqui }, para dizer de quem é um pacote de viagem que a TV não acompanha
  /** abertas, feitas (terminadas há pouco) e fechadas (que não interessam mais) = Set com os IDs da planilha; canceladas = as que ela diz canceladas. Devolve Map id -> viagem, com "fora" nas que não estão na planilha */
  async function ler(api, agora, abertas, fechadas, feitas = new Set(), canceladas = new Set()) {
    const hoje = agora.slice(0, 10), de = somaDia(hoje, -ANTES), ate = somaDia(hoje, DEPOIS), rs = new Map(), out = new Map(), ontem = soma(agora, -1440), dia = diaOp(agora);
    const p = await periodo((a, b) => api('tmsShipment/page', { current: 1, size: 1000, searchType: 'manage', pointNetworkCode: BASE, startDateTime: a + ' 00:00:00', endDateTime: b + ' 23:59:59' }), de, ate);
    const s = await periodo((a, b) => api('tmsBranchTrackingDetail/page', { current: 1, size: 1000, startDepartureTime: a + ' 00:00:00', endDepartureTime: b + ' 23:59:59', countryId: '1' }), somaDia(hoje, -4), ate);
    for (const r of [...p, ...s]) if (txt(r.shipmentNo)) rs.set(up(r.shipmentNo), r);
    for (const [id, r] of rs) nomes.set(id, { n: semHtml(r.shipmentName) || semHtml(r.lineName), o: semHtml(r.startName), d: diaDe(txt(r.actualArrivalTime) || txt(r.plannedArrivalTime) || txt(r.plannedDepartureTime)), cge: String(r.startCode) !== BASE && (!ehSec(id) || String(r.endCode) === BASE) }); while (nomes.size > MAX_NOMES) nomes.delete(nomes.keys().next().value);
    // aberta na planilha que a lista não trouxe: pergunta pelo ID
    const t0 = relogio(), faltam = [...abertas].filter((id) => !rs.has(id) && !ehSec(id) && !(naoAchadas.get(id) > t0)).slice(0, MAX_BUSCAS);
    await emParalelo(faltam, async (id) => {
      const d = await api('tmsShipment/page', { current: 1, size: 10, shipmentNo: id, searchType: 'manage', startDateTime: somaDia(hoje, -27) + ' 00:00:00', endDateTime: somaDia(hoje, 3) + ' 23:59:59' });
      const r = ((d && d.records) || []).find((x) => up(x.shipmentNo) === id); if (r) rs.set(id, r); else naoAchadas.set(id, t0 + VALE_NAO_ACHADA);
    });
    const alvo = [];
    for (const [id, r] of rs) {
      const st = Number(r.shipmentState), chegada = txt(r.actualArrivalTime) || txt(r.appArrivalTime) || txt(r.actualUnlockTime) || txt(r.unlockTime);
      if (fechadas.has(id) || (canceladas.has(id) && st !== EM_VIAGEM && !chegada && !txt(r.actualDepartureTime))) continue;   // cancelada na planilha não conta, a não ser que o JMS diga que saiu ou que chegou: ele manda
      if (abertas.has(id) || feitas.has(id)) { alvo.push([id, r]); continue; }
      // fora da planilha: interessa quem está vindo, chegou nos últimos dias (pode ter terminado hoje) ou está planejado para hoje e ainda não saiu
      if (st === CANCELADA || String(r.startCode) === BASE || !(st === EM_VIAGEM || (chegada ? chegada.slice(0, 10) >= somaDia(hoje, -4) : !txt(r.actualDepartureTime) && talvezHoje(r, dia)))) continue;
      if (ehSec(id) && String(r.endCode) !== BASE) continue;
      alvo.push([id, r]);
    }
    let falhas = 0;
    await emParalelo(alvo, async ([id, r]) => {
      const sig = JSON.stringify([r.shipmentState, r.actualDepartureTime, r.actualArrivalTime, r.actualUnlockTime, r.scanMainWaybillNum, r.plateNumber, r.driverName, r.estimateArrivalTime]), pronta = (g) => txt((((g.det || {}).shipmentDetail || {}).tmsShipmentStopVOList || []).map((p) => (String(p.networkCode) === BASE && p.optUnloadEndTime) || '').join(''));
      let g = detalhes.get(id);
      if (!ehSec(id) && (!g || g.sig !== sig || relogio() - g.em > (pronta(g) ? VALE_PRONTA : r.actualArrivalTime ? VALE_AQUI : abertas.has(id) || Number(r.shipmentState) === EM_VIAGEM ? VALE_DETALHE : VALE_PLANEJADA))) try { g = { sig, em: relogio(), det: await api('tmsShipment/traceDetail', { shipmentNo: id }) }; detalhes.set(id, g); } catch (e) { if (e.status === 401) throw e; falhas++; }
      const v = montar(r, g && g.det); if (!v) return;
      const fora = !abertas.has(id) && !feitas.has(id), mexeu = v.fim || (v.seguiu && v.saiuCge) || v.deslacre;   // descarregada: continua até o dia seguinte, para o que ela trouxe não sumir da conta. Chegou há mais de um dia e continua lacrada: ainda está no pátio
      if (fora && (mexeu ? diaOp(mexeu) < somaDia(dia, -1) : v.seguiu || (v.chegou && v.chegou < ontem && v.estado !== EM_VIAGEM))) return;
      const planejada = fora && !v.partiu && !v.chegou; if (planejada && !(v.plan && diaOp(v.plan) === dia)) return;
      out.set(id, Object.assign(v, fora ? { fora: true } : {}, planejada ? { planejada: true } : {}, g && g.det && g.det.shipmentDetail ? {} : { semDetalhe: true }));   // semDetalhe: o fim da descarga só vem no detalhe; sem ele não dá para dizer que falta
    });
    for (const id of [...detalhes.keys()]) if (!rs.has(id) || fechadas.has(id)) detalhes.delete(id);
    return { viagens: out, falhas };
  }
  /** nome, origem e dia de viagens que a lista não trouxe (antigas): pelo detalhe, uma vez. Map id -> { n, o, d, cge }; sem resposta do JMS a viagem fica só com o ID */
  async function quem(api, ids) {
    const t0 = relogio(); await emParalelo(ids.filter((id) => !nomes.has(id) && !ehSec(id) && !(semNome.get(id) > t0)), async (id) => {
      try { const d = ((await api('tmsShipment/traceDetail', { shipmentNo: id })) || {}).shipmentDetail; if (!d) throw new Error('sem detalhe'); const ps = d.tmsShipmentStopVOList || [], c = ps.find((x) => String(x.networkCode) === BASE) || {}; nomes.set(id, { n: semHtml(d.shipmentName) || semHtml(d.lineName), o: semHtml(d.startName), d: diaDe(txt(c.actualArrivalTime) || txt(c.plannedArrivalTime) || txt(d.plannedArrivalTime)), cge: ps.findIndex((x) => String(x.networkCode) === BASE) > 0 || String(d.endCode) === BASE }); }
      catch (e) { if (e.status === 401) throw e; semNome.set(id, t0 + VALE_NAO_ACHADA); }
    }); return new Map(ids.filter((id) => nomes.has(id)).map((id) => [id, nomes.get(id)]));
  }
  return { ler, quem, nome: (id) => nomes.get(id) || null, sair: () => [{ detalhes, naoAchadas, nomes, semNome }], entrar(x) { [detalhes, naoAchadas, nomes, semNome].forEach((m, i) => { for (const [k, v] of [x.detalhes, x.naoAchadas, x.nomes, x.semNome][i]) m.set(k, v); }); } };   // sair e entrar: passagem.js
}
async function emParalelo(l, f) { let i = 0; await Promise.all(Array.from({ length: Math.min(PARALELO, l.length) }, async () => { while (i < l.length) await f(l[i++]); })); }

module.exports = { criarViagens, talvezHoje, montar, atraso, telefone, periodo, semHtml, emParalelo };
