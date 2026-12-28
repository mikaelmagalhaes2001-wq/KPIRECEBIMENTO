'use strict';
/* Relatórios do JMS usados pelos módulos de indicadores: o endereço de cada um, a tela a que pertence e a leitura completa.
   O JMS pagina sem ordem fixa: a mesma linha volta em duas páginas e outra não vem em nenhuma (medido em 26/12/2026: 20.937 linhas lidas, só 13.582 diferentes). Por isso lerTudo junta as
   linhas diferentes e relê com outro tamanho de página até fechar com o total que o próprio JMS informa. Se não fechar, diz quantas faltaram: ninguém vê número pela metade como se fosse inteiro. */
const BD = '/businessindicator/bigdataReport/', PAGINA = 1000, JUNTAS = 4, TAMANHOS = [1000, 700, 900, 600, 983, 800, 953, 500, 877, 650];
const R = (rota, url, prazo = 60) => ({ url: /^\//.test(url) ? url : BD + url, rota, corpo: true, prazo });
/** nome curto -> { url, rota, corpo, prazo }. Só leitura: nenhum endereço de exportar nem de gravar */
const RELATORIOS = {
  // prazo
  hubResumo: R('TimelinessRatio', 'detail/inward_transport_timely_rate_sum'), hubDetalhe: R('TimelinessRatio', 'detail/inward_transport_timely_rate_detailed', 90),
  scResumo: R('OutboundTransshipmentNew', 'detail/departure_transport_timely_sum_verification'), scDetalhe: R('OutboundTransshipmentNew', 'detail/departure_transport_timely_rate_verification', 90),
  // falta de bipe
  faltaResumo: R('BuildSideLeakageNewNew', 'detail/center_missscan_next_sum'), faltaDetalhe: R('BuildSideLeakageNewNew', 'detail/center_missscan_next_detail', 90),
  // sacas, triagem e sorter
  sacas: R('CirculationBagReport', 'detail/sdploopbagBuildbagDetail'), sacaQuem: R('outPutDetail', '/smartdevice/api/rbStockChangeRecord/page'), triagemResumo: R('ErrorRateStandard', 'detail/center_error_rate_new_sum'), triagemDetalhe: R('ErrorRateStandard', 'detail/center_error_rate_new_detail', 90),
  esteira: R('SortingResultsInfo', 'detail/sdp_ass_scan_small_upper_detail'),
  // parados
  parados: R('TrackRealTimeMonitoringNew', 'detail/trajectory_monitor_detail', 90), paradosHora: R('TrackRealTimeMonitoringNew', 'detail/trajectory_monitor_update'),
  // indicadores da matriz
  volEquip: R('efficiencyReport', 'detail/sdp_eq_efficiency_statistics_total'), esteiraOk: R('CenterSortingVolume', 'detail/sdp_center_distribution_sum'), envioErrado: R('ErrorSendRate', 'detail/center_wrong_send_sum'),
  formaSaca: R('TransitPackageRateOut', 'detail/dac_transfer_bagging_out_sum'), pesagem: R('WeighingRate', 'detail/transfer_weight_distribute_totalsum'), pesoOrigem: R('CenterWeightRate', 'detail/opt_center_weight_total'),
  backlog24: R('RetentionMonitoring', 'detailDir/businessin/operate/center_stay_sum'), operacao: R('centerOperationReport', 'detail/dac_road_waybill_count'),
  saidaTronco: R('SendOnTimeRate', 'detailDir/businessin/truncLine_rate-total/truncLine_sendOnTime_transfer'), chegadaTronco: R('ArriveOnTimeRate', 'detailDir/businessin/truncLine_rate-total/truncLine_arriveOnTime_transfer'),
  // qualidade
  avariaResumo: R('damageRate', '/servicequality/breakage/rate/getBreakageRateData'), avariaDetalhe: R('damageRate', '/servicequality/breakage/rate/detailBreakageRateData'),
  extravioResumo: R('lossRate', '/servicequality/missingStatisticsReport/page'), extravioDetalhe: R('lossRate', '/servicequality/missingStatisticsReport/detailPage'),
  consolidado: R('MergeBill', 'detail/consolidated_statements', 90)
};
const linhasDe = (d) => (Array.isArray(d) ? d : (d && d.records) || []), semNumero = (r) => { const o = { ...r }; delete o.PAGEHELPER_ROW_ID; delete o.ROW_ID; delete o['1']; return o; };
/** um número de 53 bits no lugar da linha inteira: guardar 200 mil linhas só para achar as repetidas gastaria mais memória que a hospedagem tem */
function digital(s) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return 4294967296 * (2097151 & b) + (a >>> 0); }
async function emFila(l, juntos, f) { let i = 0; await Promise.all(Array.from({ length: Math.min(juntos, l.length) }, async () => { while (i < l.length) await f(l[i++]); })); }

/** fica só com os campos pedidos de cada linha, e o texto que se repete (base, viagem, tipo) é guardado uma vez só. O JMS manda até 60 campos por linha: guardar a linha inteira de um dia passa da memória que a hospedagem tem (28/12/2026) */
function soCampos(campos) { const tem = new Map(), um = (v) => { if (typeof v !== 'string') return v; const a = tem.get(v); if (a !== undefined) return a; if (tem.size < 2e4) tem.set(v, v); return v; }; return (r) => { const o = {}; for (const c of campos) o[c] = um(r[c]); return o; }; }

/** a mesma api, que pergunta de novo quando o JMS não responde. Uma leitura são milhares de consultas: sem isto, uma que falhasse no fim jogava fora todas as outras (28/12/2026: 6.533 de 6.551 pacotes) */
const insistir = (api, espera = 1500) => async (nome, corpo) => { for (let n = 1; ; n++) try { return await api(nome, corpo); } catch (e) { if (!(e.status === 502 && n < 4) && !(e.status === 504 && n < 2)) throw e; await new Promise((ok) => { const t = setTimeout(ok, espera * n); if (espera) t.unref(); }); } };   // unref: a espera não segura um servidor que está fechando

/** uma consulta só (resumos): a lista de linhas */
const lerUma = async (api, nome, corpo) => linhasDe(await api(nome, { current: 1, size: 100, countryId: '1', ...corpo }));
/** quantas linhas o detalhe tem agora: consulta leve, serve de marca para saber se mudou */
const contar = async (api, nome, corpo) => Number((await api(nome, { current: 1, size: 1, countryId: '1', ...corpo }) || {}).total) || 0;
/** todas as linhas de um detalhe. pega(r) = só o que interessa de cada linha (um vetor, para gastar pouca memória). avisar(lidas, total). Devolve { l, total, faltam } */
async function lerTudo(api, nome, corpo, { pega = (r) => r, chave = (r) => digital(JSON.stringify(semNumero(r))), avisar, leituras = 8, juntas = JUNTAS } = {}) {
  const tem = new Map(); let total = 0;
  for (let n = 0; n < leituras; n++) {
    const size = TAMANHOS[n % TAMANHOS.length], pagina = async (current) => {
      const d = await api(nome, { countryId: '1', ...corpo, current, size }) || {}; total = Math.max(current === 1 ? 0 : total, Number(d.total) || linhasDe(d).length);
      for (const r of linhasDe(d)) { const k = chave(r); if (!tem.has(k)) tem.set(k, pega(r)); } if (avisar) avisar(Math.min(tem.size, total), total);
    };
    await pagina(1); if (tem.size >= total) break;
    await emFila(Array.from({ length: Math.ceil(total / size) - 1 }, (_, i) => i + 2), juntas, pagina); if (tem.size >= total) break;
  }
  return { l: [...tem.values()], total, faltam: Math.max(0, total - tem.size) };
}
/** um detalhe que o JMS filtra por horário, lido em janelas que cabem numa página: nenhuma linha volta nem some, e não é preciso reler. campos = nomes do início e do fim no corpo; de/ate = 'AAAA-MM-DD HH:MM:SS' */
async function lerJanelas(api, nome, corpo, campos, de, ate, { pega = (r) => r, avisar, juntas = JUNTAS } = {}) {
  const seg = (s) => Date.parse(s.replace(' ', 'T') + 'Z') / 1e3, hora = (n) => new Date(n * 1e3).toISOString().slice(0, 19).replace('T', ' '), l = []; let total = 0, lidas = 0, faltam = 0, fila = [[seg(de), seg(ate)]], topo = true;
  while (fila.length) {
    const prox = []; await emFila(fila, juntas, async ([a, z]) => {
      const c = { countryId: '1', ...corpo, [campos[0]]: hora(a), [campos[1]]: hora(z) }, d = await api(nome, { ...c, current: 1, size: PAGINA }) || {}, r = linhasDe(d), t = Math.max(Number(d.total) || 0, r.length); if (topo) total = t;
      if (r.length >= t) { for (const x of r) l.push(pega(x)); lidas += t; }
      else if (a === z) { const u = await lerTudo(api, nome, c, { pega, leituras: 14, juntas: 2 }); for (const x of u.l) l.push(x); lidas += t; faltam += u.faltam; }
      else { const n = Math.min(z - a + 1, Math.ceil(t / (PAGINA * 0.6))), passo = Math.ceil((z - a + 1) / n); for (let i = a; i <= z; i += passo) prox.push([i, Math.min(z, i + passo - 1)]); }
      if (avisar) avisar(Math.min(lidas, total), total);
    }); topo = false; fila = prox;
  }
  return { l, total, faltam: Math.max(faltam, total - lidas) };
}
module.exports = { RELATORIOS, soCampos, insistir, lerJanelas, PAGINA, lerUma, lerTudo, contar, emFila, linhasDe, digital };
