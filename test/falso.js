'use strict';
/* JMS e Feishu de mentira, com viagens inventadas: servem aos testes e ao `npm run simulado`. */
const http = require('node:http');
const A = require('../public/analiserecebcore.js');

const TOKEN = 'token-de-teste', SEGREDO = 'segredo-de-teste';
const mais = (s, min) => new Date(Date.parse(s.replace(' ', 'T') + 'Z') + min * 60e3).toISOString().slice(0, 19).replace('T', ' ');
const serie = (s) => Date.parse(s.replace(' ', 'T') + 'Z') / 864e5 + 25569;
const ORIGENS = ['SP BRE', 'RJ DCX', 'SP RBP', 'PR CWB', 'GO GYN'];

const OUTRO = 'Porteiro Teste Um', MOTORISTAS = ['JOÃO PEREIRA DA SILVA', 'MARIA TESTE SOUZA', 'CARLOS INVENTADO LIMA', 'ANA FICTÍCIA ROCHA'];
/** n viagens, umas 12 por dia, contadas de trás para a frente a partir de hoje */
function viagens(n) {
  const hoje = A.agoraBR().slice(0, 10), l = [];
  for (let i = 0; i < n; i++) {
    const chegada = `${A.somaDia(hoje, -Math.floor(i / 12) - 1)} ${String((i * 5) % 22).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}:00`;
    const lacre = mais(chegada, -600), deslacre = mais(chegada, 20 + (i * 13) % 140), fim = mais(deslacre, 60 + (i * 37) % 170);
    l.push({ id: 'TESTE' + String(i + 1).padStart(5, '0'), origem: ORIGENS[i % 5], lacre, // depois do 10º dia o resultado oscila: um dia ruim de vez em quando e, entre o 30º e o 42º, um período pior
      saida: mais(lacre, i >= 120 && (Math.floor(i / 12) % 17 === 5 || (Math.floor(i / 12) >= 30 && Math.floor(i / 12) < 42 && i % 2) || (i * 7919) % 23 < 4) ? 45 : i % 4 ? 5 : 35), plano: mais(chegada, i % 3 ? 25 : -50), chegada, deslacre, fim, semFim: i % 6 === 0, semChegada: i % 11 === 0, invertida: i === 7,
      // check-in: 1 em cada 9 feito por outra pessoa, 1 em cada 5 sem dizer quem (-1, como no app), 1 em cada 10 com a hora 40 min depois da que o pátio anotou
      motorista: MOTORISTAS[i % 4], quemFez: i % 9 === 4 ? OUTRO : i % 5 === 2 ? '' : i % 2 ? MOTORISTAS[i % 4] : ['Joao Silva', '', 'Carlos Lima', ''][i % 4] || MOTORISTAS[i % 4], chegadaPatio: mais(chegada, i % 10 === 3 ? -40 : 2) });
  }
  return l;
}

/* Bipes do MG CGE: uma remessa a cada `passo` segundos. Carregada na origem 10 h antes de T, descarregada aqui no instante T; uma hora depois é processada (ensacada, balança ou
   rejeito manual); três horas depois é carregada, menos 1 em cada 10, que fica no piso. Horários sem fuso, como no JMS. */
const naive = (s) => Date.parse(s.replace(' ', 'T') + 'Z'), txt = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const DESTINOS = ['ABC-MG', 'BHM-MG', 'VAG -MG', 'UDI -MG', 'BASE NOVA-ZZ'];
function bipe(tipo, i, passo, porNumero) {
  const base = i * passo * 1000, saca = i % 40 === 7, b = (saca ? 'BR' : '888') + String(i).padStart(11, '0'), dest = DESTINOS[i % 5];
  const x = (atraso, scanEmp, mais) => ({ billNo: b, scanDate: txt(base + atraso * 3600e3), inputDate: txt(base + atraso * 3600e3), dataSource: 1, baGunId: 'G' + (i % 9), scanEmp, dispatchNetworkName: dest, receiverPhone: 'dado que a tela não usa', ...mais });
  if (tipo === '卸车扫描') return [x(0, i % 10 < 8 ? 'EQUIPAMENTOCGE' : 'Descarga ' + (i % 15), i % 10 === 4 ? {} : { transferCode: 'VD' + Math.floor(i / 300), upOrNextStation: 'SP BRE' }), ...(i % 3 === 1 ? [x(1, 'BALANÇA CGE 0' + (1 + (i % 8)))] : i % 30 === 2 ? [x(1, 'BALANÇA CGE 23')] : [])];
  if (tipo === '建包扫描') return i % 3 === 0 && !saca ? [x(1, 'SORTER', { belongNo: 'BR9' + Math.floor(i / 60) })] : [];
  return [...(porNumero ? [x(-10, 'Carga da origem', { transferCode: 'VD' + Math.floor(i / 300), upOrNextStation: 'MG CGE' })] : []), ...(i % 10 ? [x(3, 'Carga ' + (i % 7), { transferCode: 'VC' + Math.floor(i / 400), upOrNextStation: dest })] : [])];
}
/* Histórico de uma remessa (scanType vazio), em português e em todas as bases. 1 em cada 50 sai do CGE sem bipe de carregamento e reaparece no destino 6 h depois de chegar */
function historico(i, passo) {
  const h = (l, scanType, onde) => l.map((x) => ({ ...x, scanType, inputDept: typeof onde === 'string' ? onde : onde(x) })), d = bipe('卸车扫描', i, passo)[0], t = txt(naive(d.scanDate) + 6 * 3600e3);
  return [...h(bipe('卸车扫描', i, passo), 'Digitalização de descarga', 'MG CGE'), ...h(bipe('建包扫描', i, passo), 'Encomenda inserida em lote', 'MG CGE'), ...h(bipe('装车扫描', i, passo, true), 'Digitalização de carregamento', (x) => (x.upOrNextStation === 'MG CGE' ? 'SP BRE' : 'MG CGE')),
    ...(i % 50 ? [] : [{ ...d, scanDate: t, scanType: 'Coleta de chegadas', inputDept: d.dispatchNetworkName, transferCode: null }]), ...(i % 70 ? [] : [{ ...d, scanDate: txt(naive(d.scanDate) + 2 * 3600e3), scanType: 'bipe de pacote problemático', inputDept: 'OUTRA BASE', difficultType: 'Encomenda.expedida.mas.não.chegou.有发未到件' }])];
}
/** backlog oficial inventado: seis remessas de cinco dias atrás que não foram carregadas (uma delas já saiu sem bipe) */
const paradas = (passo) => { const n = passo * 1000, a = Math.ceil((naive(A.agoraBR()) - 5 * 864e5) / n / 50) * 50; return [0, 10, 20, 30, 40, 60].map((k) => '888' + String(a + k).padStart(11, '0')); };
/* Como o JMS de verdade: consulta por número de remessa ignora a data e a base (vem o carregamento da origem também), e lista de mais
   de uma página muda de ordem a cada pedido, então juntar as páginas repete uns bipes e perde outros. */
const txtOk = (ms) => (Math.abs(ms) < 8e15 ? ms : NaN);   // número que não é destes bipes: o JMS responde vazio
function bipes(q, passo) {
  const num = q.bilNos.length > 0, agora = naive(A.agoraBR()), de = num ? 0 : naive(q.startDates), ate = num ? agora : Math.min(naive(q.endDates), agora), n = passo * 1000, lista = [];
  const indices = q.bilNos.length ? q.bilNos.map((b) => Number(b.replace(/^(BR|888)/, ''))).filter((i) => Number.isFinite(txtOk(i * n))) : Array.from({ length: Math.max(0, Math.floor(ate / n) - Math.ceil((de - 3 * 3600e3) / n) + 1) }, (_, k) => Math.ceil((de - 3 * 3600e3) / n) + k);
  for (const i of indices) for (const x of q.scanType ? bipe(q.scanType, i, passo, num) : historico(i, passo)) { const t = naive(x.scanDate); if (t >= de && t <= ate) lista.push(x); }
  return lista;
}

/* Carga e descarga por viagem (página Expedido e Não Chegou): [de, para, secundária, horas desde o deslacre (null = sem), carregadas, sem descarga, passa pelo CGE,
   horas desde o fim da descarga, fim só na planilha, horas desde o deslacre só na planilha] */
const CGE = [A.BASE, 'MG CGE'], CASOS = [
  [['1', 'SP BRE'], CGE, 0, 1, 300, 40], [['2', 'PR CWB'], CGE, 0, 4.7, 200, 25], [['3', 'RJ DCX'], CGE, 0, 5.5, 500, 80], [['4', 'GO GYN'], CGE, 1, 2, 150, 0], [['5', 'SP RBP'], CGE, 0, null, 400, 400],
  [CGE, ['6', 'BHM-MG'], 1, 3, 250, 30], [CGE, ['7', 'UDI -MG'], 1, 2, 120, 0], [CGE, ['8', 'MG CHV'], 0, null, 90, 90], [['1', 'SP BRE'], ['8', 'MG CHV'], 0, null, 180, 60, 1.5],
  [['3', 'RJ DCX'], CGE, 0, 2.5, 220, 12, 0, 0.5], [['4', 'GO GYN'], CGE, 1, 3, 160, 9, 0, 1, true],
  [['1', 'SP BRE'], CGE, 0, 6, 260, 15, 0, 4], [['5', 'SP RBP'], ['8', 'MG CHV'], 0, null, 200, 40, 1, 8],
  [CGE, ['8', 'MG CHV'], 0, 2, 140, 11, 0, 1], [CGE, ['6', 'BHM-MG'], 1, 6, 170, 14],
  [['5', 'SP RBP'], CGE, 0, null, 130, 10, 0, 1, true, 2]];   // concluída há mais de 5 h do deslacre; deslacre registrado depois da descarga
function expedicao() {
  const agora = A.agoraBR(), antes = (h) => (h === null ? null : mais(agora, -Math.round(h * 60)));
  return CASOS.map(([de, para, sec, desl, carregadas, faltam, passa, fim, soPlanilha, deslPlan], i) => {
    const id = (sec ? 'SRTR' : 'DKGX') + 'TESTE' + (i + 1), saida = antes((desl || passa || 4) + 9);
    // na que passa pelo CGE, metade da carga vai para o CGE e o resto segue
    const itens = Array.from({ length: carregadas }, (_, k) => ({ billCode: '999' + String(i * 1000 + k).padStart(11, '0'), packageCode: k % 3 ? 'BR' + (100 + Math.floor(k / 40)) : null, scanTime: mais(saida, -30), nextStation: passa ? (k % 2 ? 'MG CHV' : 'MG CGE') : para[1], destsite: 'BASE ' + (k % 7), receiverPhone: 'dado que a tela não usa' }));
    return { id, sec: !!sec, de, itens, pendentes: itens.slice(0, faltam), fimPlanilha: soPlanilha && antes(fim), deslPlanilha: deslPlan && antes(deslPlan),
      r: { shipmentNo: id, shipmentState: desl === null ? 3 : 4, startCode: de[0], endCode: para[0], endName: para[1], shipmentName: de[1] + '-' + para[1], plateNumber: 'TST' + i + 'A00', carrierName: 'TRANSPORTADORA TESTE', actualDepartureTime: saida, plannedDepartureTime: saida, plannedArrivalTime: antes((desl || passa || 1) + 1), actualUnlockTime: antes(desl), unlockTime: antes(desl), driverName: 'dado que a tela não usa' },
      paradas: [{ sortNum: 1, networkCode: de[0], networkName: de[1] }, ...(passa ? [{ sortNum: 2, networkCode: A.BASE, networkName: 'MG CGE', unlockTime: antes(passa), optUnloadEndTime: fim ? antes(fim) : null }] : []), { sortNum: 3, networkCode: para[0], networkName: para[1], unlockTime: antes(desl), optUnloadEndTime: fim && !soPlanilha && !passa ? antes(fim) : null }] };
  });
}

/** quando a remessa passou no sorter: a hora do bipe de descarga da conta EQUIPAMENTO CGE */
const resultados = (b, passo) => bipe('卸车扫描', Number(String(b).replace(/^888/, '')), passo).filter((x) => /EQUIPAMENTO/.test(x.scanEmp)).map((x) => x.scanDate);
/** devolve { url, pedidos, viagens, fechar }. comExpedicao: a lista traz também as viagens de expedicao(). expurgo: linhas da aba EXPURGO; sem ele a planilha não tem a aba */
async function subir(n = 60, passo = 5, comExpedicao = false, expurgo = null) {
  const vs = viagens(n), exp = comExpedicao ? expedicao() : [], pedidos = [];
  const lerCorpo = async (req) => { let c = ''; for await (const p of req) c += p; return JSON.parse(c); };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), json = (o, s = 200) => res.writeHead(s, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    pedidos.push({ caminho: u.pathname, cab: req.headers });
    if (u.pathname === '/operatingplatform/scanRecordQuery/listPage') {
      const q = await lerCorpo(req); pedidos.at(-1).corpo = q;
      if (req.headers.origin !== 'https://jmsbr.jtjms-br.com') return res.writeHead(403).end('<html>bloqueado</html>');
      if (req.headers.authtoken !== TOKEN) return json({ code: 135010037, msg: 'token inválido', data: null });
      if (req.headers.routename !== 'scanQueryConstantlyNew' || q.scanSite !== A.BASE || q.bilNos.length > 200) return json({ code: 999007000, msg: 'consulta recusada' });
      const l = bipes(q, passo); if (l.length > q.size) for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
      return json({ code: 1, data: { total: l.length, pages: Math.ceil(l.length / q.size), records: l.slice((q.current - 1) * q.size, q.current * q.size) } });
    }
    if (u.pathname.startsWith('/businessindicator/bigdataReport/detail/')) {   // sorter: só o que já fechou (até ontem); a hora h tem 1000 + 10 x h peças, h de rejeito e metade disso de chute block
      const q = await lerCorpo(req), c = u.pathname.split('/').pop(), hoje = A.agoraBR().slice(0, 10); if (req.headers.authtoken !== TOKEN) return json({ code: 135010037, msg: 'token inválido', data: null });
      if (c === 'sdp_ass_scan_small_upper_detail') {   // resultado do sorter, pacote por pacote: o de número múltiplo de 10 foi rejeitado; o de 50, por dar voltas demais
        if (q.size > 1000 || !q.waybillNo.length || q.waybillNo.length > 500 || req.headers.routename !== 'SortingResultsInfo') return json({ code: 999005070, msg: 'consulta recusada' });
        const l = q.waybillNo.flatMap((b) => { const n = Number(String(b).slice(-6)); return resultados(b, passo).map((scanTime) => ({ waybillNo: b, scanTime, gridNo: '1', gridCode: n % 50 === 0 ? '超最大循环' : n % 10 === 0 ? '三段码未配置' : '正常' })); }); return json({ code: 1, data: { records: l.slice(0, q.size), total: l.length } });
      }
      if (!q.startTime) return json({ code: 1, data: { records: [], total: 0 } });   // os detalhes de prazo pedem a janela por outros campos
      const dia0 = q.startTime.slice(0, 10); if (c === 'bus_warehousemonitor_detail') { const l = dia0 < hoje && q.distributeCode === A.BASE ? paradas(passo).map((billcode) => ({ billcode, warehouse_days: 5, customerName: 'dado que a tela não usa' })) : []; return json({ code: 1, data: { records: l, total: l.length } }); }
      const horas = (de, ate) => Array.from({ length: 24 }, (_, h) => h).filter((h) => h >= de && h <= ate && h !== 3), dia = q.startTime.slice(0, 10), l = dia >= hoje ? [] : c === 'sdp_equipment_sorting_total' ? [Object.assign({ scanTime: dia, sortingTotal: horas(0, 23).reduce((n, h) => n + 1000 + 10 * h, 0) }, Object.fromEntries(horas(0, 23).map((h) => ['cnt' + h, 1000 + 10 * h])))] : [horas(Number(q.startTime.slice(11, 13)), Number(q.endTime.slice(11, 13)))].filter((x) => x.length).map((x) => ({ abnormalVotes: x.reduce((n, h) => n + h, 0), overLoopVotes: x.reduce((n, h) => n + (h >> 1), 0) }));
      return json({ code: 1, data: { records: l, total: l.length } });
    }
    if (/^\/smartdevice\/(first|second)Code\/page$/.test(u.pathname)) { const c = await lerCorpo(req); if (req.headers.authtoken !== TOKEN) return json({ code: 401, msg: 'token inválido', data: null }); return json({ code: 1, data: { total: 1, pages: 1, records: [{ networkName: 'TESTE -MG', networkCode: c.networkCode, code: 'A100-00', expressCenterShortCode: 'MGX', createByName: 'NOME TESTE', updateByName: 'NOME TESTE' }] } }); }
    if (u.pathname.startsWith('/transportation/')) {
      if (req.headers.origin !== 'https://jmsbr.jtjms-br.com') return res.writeHead(403).end('<html>bloqueado</html>');
      if (req.headers.authtoken !== TOKEN) return json({ code: 135010037, msg: 'token inválido', data: null });
      const q = u.searchParams, e = exp.find((x) => x.id === q.get('shipmentNo'));
      if (u.pathname.endsWith('/tmsBranchTrackingDetail/page')) { const c = await lerCorpo(req), l = exp.filter((x) => x.sec && x.r.actualDepartureTime >= c.startDepartureTime && x.r.actualDepartureTime <= c.endDepartureTime).map((x) => x.r); return json({ code: 1, data: { records: l, total: l.length } }); }
      if (u.pathname.endsWith('/loading/scan/list')) return json({ code: 1, data: !e ? [] : [{ loadingTypeName: '1', scanNetworkCode: e.de[0], scanNetworkName: e.de[1], scanWaybillNum: e.itens.length }, { loadingTypeName: '2', scanNetworkCode: e.r.endCode, scanNetworkName: e.r.endName, scanWaybillNum: 1 }] });
      if (u.pathname.endsWith('/loading/scan/page')) { const l = !e || q.get('scanNetworkCode') !== e.de[0] ? [] : q.get('from') === '1' ? e.pendentes : e.itens; return json({ code: 1, data: { records: l.slice(0, Number(q.get('size'))), total: l.length } }); }
      if (e) return json({ code: 1, data: { shipmentDetail: { tmsShipmentStopVOList: e.paradas } } });
      if (u.pathname.endsWith('/page')) {
        const de = u.searchParams.get('startDateTime'), ate = u.searchParams.get('endDateTime');
        const r = vs.filter((v) => v.lacre >= de && v.lacre <= ate).map((v) => ({ shipmentNo: v.id, shipmentName: v.origem + '-CGE', shipmentState: 4, startCode: '1', plateNumber: 'ABC1D23', carrierName: 'TRANSPORTADORA TESTE', plannedDepartureTime: v.lacre, driverName: v.motorista, driverContact: '000****0000', driverNameTwo: null, createByName: 'SYSTEM' })).concat(exp.filter((x) => !x.sec && x.r.actualDepartureTime >= de && x.r.actualDepartureTime <= ate).map((x) => x.r));
        return json({ code: 1, data: { records: r.slice(0, Number(u.searchParams.get('size'))), total: r.length } });
      }
      const v = vs.find((x) => x.id === u.searchParams.get('shipmentNo'));
      if (!v) return json({ code: 1, data: {} });   // viagem que a lista não tem
      return json({ code: 1, data: { eventList: v.semChegada ? [] : [{ eventType: 4, eventDate: v.deslacre, networkCode: A.BASE, operatorCode: '99999999' }, { eventType: 6, eventDate: v.chegada, networkCode: A.BASE, eventContent: '到车打卡', operatorCode: v.quemFez === OUTRO ? '000001' : '-1', createBy: v.quemFez === OUTRO ? 1 : -1, createByName: v.quemFez || null, updateByName: null, phone: '00000000000' }], shipmentDetail: { driverName: v.motorista, driverContact: '00000000000', driverNameTwo: null, tmsShipmentStopVOList: [
        { sortNum: 1, networkCode: '1', networkName: v.origem, optLoadEndTime: mais(v.lacre, -15), lockTime: v.lacre, actualDepartureTime: v.saida },
        { sortNum: 2, networkCode: A.BASE, networkName: 'MG CGE', plannedArrivalTime: v.plano, actualArrivalTime: v.semChegada ? null : v.chegada, unlockTime: v.deslacre, optUnloadEndTime: v.semFim ? null : v.invertida ? mais(v.deslacre, -30) : v.fim }] } } });
    }
    if (u.pathname.endsWith('/autenticacao/login')) { const c = await lerCorpo(req); return c.user === 'techis' && c.password === SEGREDO ? res.writeHead(200).end('acesso-' + pedidos.length) : json({ erro: 'não' }, 401); }
    if (u.pathname.includes('/rest/v1/viagens/')) {
      if (!/^acesso-/.test(req.headers.authorization || '')) return json({}, 401);
      const i = vs.findIndex((x) => x.id === u.pathname.split('/').pop()), v = vs[i]; if (!v || i % 7 === 6) return json({ viagens: [] }, 202);   // 1 em 7 sem registro, 1 em 6 sem chegada, 1 em 8 só depois do deslacre
      const br = (s) => s && `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`, h = i % 6 === 5 ? '' : i % 8 === 1 ? mais(v.deslacre, 90) : mais(v.chegada, i % 10 === 3 ? -70 : -4);
      return json({ viagens: [{ status: { descricao: 'Finalizado' }, rota: { destino: i % 3 ? 'MG CGE' : 'VIA VEREADOR JOAQUIM COSTA', checkpoints: [] }, dataChegadaNoDestino: br(h), dataFim: br(mais(v.deslacre, 200)), motorista: { nomeMotorista: v.motorista, cpfMotorista: '00000000000' }, checkpointsExecutados: null }] }, 202);
    }
    if (u.pathname.endsWith('/tenant_access_token/internal')) {
      return (await lerCorpo(req)).app_secret === SEGREDO ? json({ code: 0, tenant_access_token: 't', expire: 7200 }) : json({ code: 10014, msg: 'app secret invalid' });
    }
    if (u.pathname.endsWith('/sheets/query')) return json({ code: 0, data: { sheets: [{ sheet_id: 'aba1', title: 'REC', grid_properties: { row_count: 3000, column_count: 46 } }, ...(expurgo ? [{ sheet_id: 'aba2', title: 'Expurgo', grid_properties: { row_count: 200, column_count: 20 } }] : [])] } });
    if (decodeURIComponent(u.pathname).includes('/values/aba2!')) return json({ code: 0, data: { valueRange: { values: expurgo } } });
    if (u.pathname.includes('/values/')) {
      // cabeçalho na 2ª linha e com uma coluna nova no meio: a leitura tem de achar pelo nome
      const cab = ['STATUS', 'OFENSOR', 'ID VIAGEM', 'COLUNA NOVA', 'VEÍCULOS', 'ORIGEM', 'TIPO', 'QTD PREVISTA', 'CHECK-IN', 'DESLACRE', 'INÍCIO DESCARGA', 'TÉRMINO DESCARGA', 'COMENTÁRIO'];
      const lin = vs.map((v) => ['OK', '', [{ text: v.id }], 'x', '', v.origem, '', 1, serie(v.chegadaPatio), serie(v.deslacre), '', serie(v.fim), 'comentário interno']).concat(exp.filter((x) => x.fimPlanilha).map((x) => ['OK', '', x.id, 'x', '', x.de[1], '', 1, '', x.deslPlanilha ? serie(x.deslPlanilha) : '', '', serie(x.fimPlanilha), '']));
      return json({ code: 0, data: { valueRange: { values: [['CONTROLE DE PÁTIO'], cab, ...lin] } } });
    }
    json({ code: 404, msg: 'rota desconhecida' }, 404);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return { url: 'http://127.0.0.1:' + srv.address().port, pedidos, viagens: vs, fechar: () => { srv.closeAllConnections(); srv.close(); } };
}

module.exports = { paradas,  subir, expedicao, TOKEN, SEGREDO };
