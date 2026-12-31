'use strict';
/* Planilha, JMS, Techis e Mapbox de mentira para a TV de Recebimento, com viagens inventadas em todas as situações, contadas a partir de agora. */
const http = require('node:http'), zlib = require('node:zlib');
const { BASE } = require('../public/analiserecebcore.js'), R = require('../public/tv-q7m4xk/regras.js');
const TOKEN = 'token-de-teste', SEGREDO = 'segredo-de-teste', MAPA = 'pk.mapa-de-teste';
const serie = (s) => (s ? Date.parse(s.replace(' ', 'T') + 'Z') / 864e5 + 25569 : ''), br = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}` : null);
const LUGAR = { 'SP BRE': [-23.51, -46.87], 'RJ DCX': [-22.63, -43.28], 'PR CWB': [-25.5, -49.29], 'GO GYN': [-16.7, -49.3], 'BA FEC': [-12.25, -38.96], 'ES SRR': [-20.18, -40.25], 'DF BSB': [-15.86, -47.96], 'MG UDI': [-18.92, -48.27], 'SC BLU': [-26.92, -49.07], 'MG CHV': [-19.9005, -44.0615] };

/* min = minutos a partir de agora (negativo = já foi). plan, checkin, desl, ini, fim: planilha. st: STATUS. jms: false = não está no JMS. gps: [fração do caminho já feita, idade do sinal em min].
   bip: pacotes com bipe de descarga no JMS. tch: chegada registrada na Techis. eta: previsão da Techis. foraPlan: só o JMS conhece */
const CASOS = [
  { o: 'SP BRE', q: 12400, st: 'FINALIZADO', plan: -330, checkin: -340, desl: -320, ini: -310, fim: -190, rec: 12380, enc: 20, bip: 12380 },
  { o: 'RJ DCX', q: 8300, st: 'FINALIZADO', plan: -250, checkin: -255, desl: -235, ini: -230, fim: -120, rec: 8300, enc: 0, bip: 8050 },                 // JMS e planilha não batem
  { o: 'PR CWB', q: 9100, st: 'RECEBENDO', plan: -160, checkin: -150, desl: -90, ini: -80, bip: 3210 },
  { o: 'GO GYN', q: 5200, st: 'RECEBENDO', plan: -300, checkin: -290, desl: -280, ini: -200, bip: 4900 },                     // na doca há mais de 3 h
  { o: 'SP BRE', q: 15800, st: 'AGUARDANDO DESCARGA', plan: -60, checkin: -70, tch: -75 },
  { o: 'BA FEC', q: 6400, st: 'AGUARDANDO DESCARGA', plan: -400, checkin: -200 },                                    // espera há mais de 3 h
  { o: 'MG UDI', q: 2100, st: 'PRIORIDADE', plan: -20, checkin: -25 },
  { o: 'ES SRR', q: 6100, st: 'VIAJANDO', plan: -100, tch: -95 },                                                    // chegou pela Techis, sem check-in, planilha ainda diz VIAJANDO
  { o: 'RJ DCX', q: 7700, st: 'VIAJANDO', plan: 45, gps: [0.86, 4], eta: 50 },
  { o: 'SP BRE', q: 14200, st: 'VIAJANDO', plan: 20, gps: [0.7, 2], eta: 130, parada: true },
  { o: 'DF BSB', q: 0, st: 'VIAJANDO', plan: 90, gps: [0.6, 6], eta: 200 },                                          // sem QTD PREVISTA
  { o: 'SC BLU', q: 4300, st: 'VIAJANDO', plan: 200, gps: [0.35, 12], eta: 560 },
  { o: 'PR CWB', q: 8800, st: 'VIAJANDO', plan: -30, gps: [0.5, 420] },                                              // sinal de 7 h atrás
  { o: 'GO GYN', q: 3900, st: 'VIAJANDO', plan: 150, jms: false },
  { o: 'MG CHV', q: 1900, st: 'PLANEJADO', plan: 240, naoSaiu: true },
  { o: 'RJ DCX', q: 5000, st: 'CANCELADO', plan: -40 },
  { o: 'SP BRE', q: 3300, st: 'VIAJANDO', plan: 30, motorista: 'TESTE TESTE' },                                      // viagem de teste: não conta
  { o: 'ES SRR', q: 5600, foraPlan: true, plan: 60, gps: [0.55, 3], eta: 150 },
  { o: 'BA FEC', q: 2500, foraPlan: true, plan: -50, chegouJms: -35 },
  { o: 'MG UDI', q: 2600, st: 'FINALIZADO', plan: -210, checkin: -205, desl: -180, ini: -170, fim: -45, enc: 0 }];   // sem QTD RECEBIDA e sem bipe
const NOMES = ['JOSÉ INVENTADO DA SILVA', 'MARIA FICTÍCIA SOUZA', 'CARLOS EXEMPLO LIMA', 'ANA MODELO ROCHA', 'PEDRO FANTASIA'];

function montar(ms) {
  const agora = R.agoraBR(ms), em = (m) => (m === undefined ? '' : R.soma(agora.slice(0, 17) + '00', m));
  return CASOS.map((c, i) => {
    const id = 'TSTX26000000' + String(i + 1).padStart(3, '0'), de = LUGAR[c.o], g = c.gps && { lat: de[0] + (R.CGE.lat - de[0]) * c.gps[0], lng: de[1] + (R.CGE.lng - de[1]) * c.gps[0], em: em(-c.gps[1]) };
    return Object.assign({}, c, { id, rota: c.o.slice(3) + '-CGE-0000-1', motorista: c.motorista || NOMES[i % 5], placas: ['TST' + (i % 10) + 'A' + String(i).padStart(2, '0'), 'CAR' + (i % 10) + 'B' + String(i).padStart(2, '0')], saiu: c.naoSaiu ? '' : em(Math.min(c.plan, c.checkin || 0, c.tch || 0) - 600), planH: em(c.plan), checkinH: em(c.checkin), deslH: em(c.desl), iniH: em(c.ini), fimH: em(c.fim), tchH: em(c.tch), etaH: em(c.eta), chegouJmsH: em(c.chegouJms), g });
  });
}
/** [[lng, lat]] -> linha compacta (formato polyline, 5 casas) */
function linha(ps) { let s = '', a = 0, o = 0; const p = (v) => { let n = v < 0 ? ~(v << 1) : v << 1; while (n >= 32) { s += String.fromCharCode((32 | (n & 31)) + 63); n >>= 5; } s += String.fromCharCode(n + 63); }; for (const [lng, lat] of ps) { const y = Math.round(lat * 1e5), x = Math.round(lng * 1e5); p(y - a); p(x - o); a = y; o = x; } return s; }
const crc = (b) => { let c, n = 0xffffffff; for (const x of b) { c = (n ^ x) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = (n >>> 8) ^ c; } return (n ^ 0xffffffff) >>> 0; };
const parte = (t, d) => { const a = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc(a)); return Buffer.concat([n, a, c]); };
const PNG = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])), parte('IDAT', zlib.deflateSync(Buffer.from([0, 0xd9, 0xe6, 0xdc]))), parte('IEND', Buffer.alloc(0))]);

/** bipes de descarga de uma viagem: v.bip pacotes entre o início e o fim (ou agora), mais o que não pode contar: pacote repetido, etiqueta de saca e bipe da balança */
function bipes(v, ms) {
  if (!v.bip) return []; const ini = R.ms(v.iniH), fim = v.fimH ? R.ms(v.fimH) : R.ms(R.agoraBR(ms)) - 60e3, h = (k) => new Date(ini + (fim - ini) * k).toISOString().slice(0, 19).replace('T', ' '), um = (n, q, quem = 'EQUIPAMENTOCGE') => ({ billCode: n, scanTime: q, scanUser: quem, packageCode: null });
  const l = Array.from({ length: v.bip }, (_, i) => um('8880' + v.id.slice(-4) + String(i).padStart(6, '0'), h(i / v.bip)));
  for (let i = 0; i < 40; i++) l.push(um(l[i].billCode, h(1)), um('BR' + String(i).padStart(11, '0'), h(0.5)), um('8889' + String(i).padStart(10, '0'), h(0.4), 'BALANÇA CGE 01'));
  return l;
}

// ---------- o que sai do CGE, para a Composição do recebimento ----------
/* m = minutos a partir de agora em que a linha sai. v: a viagem do dia: undefined = ainda não criada | número = minutos de diferença para o cadastro | 'cancelada' | 'saiu'. dias/fim/off = linha que não vale hoje */
const LINHAS = [
  { n: 'CGE-TFL-2200', para: 'DC TFL 001', m: 150, v: 0 }, { n: 'CGE-GVR-1900', para: 'DC GVR', m: 200, v: 30 }, { n: 'CGE-IPN-0000', para: 'DC IPN 001-MG', m: 260 }, { n: 'CGE-VAG-2000', para: 'VAG -MG', m: -90 },
  { n: 'CGE-MTC-2200', para: 'DC MTC', m: -60, v: 'saiu' }, { n: 'CGE-NSR-0000', para: 'DC NSR 001-MG', m: 180, v: 'cancelada' }, { n: 'CGE-OFF-0100', para: 'DC OFF', m: 100, off: true }, { n: 'CGE-DIA-0100', para: 'DC DIA', m: 100, outroDia: true }, { n: 'CGE-VEL-0100', para: 'DC VEL', m: 100, venceu: true },
  { n: 'CGE-CHV-0900-1', p: ['MG CGE', 'MG CHV'], m: 170, v: 0 }, { n: 'CGE-CHV-2100-1', p: ['MG CGE', 'MG CHV'], m: 640 }, { n: 'RAO-CGE-CHV-0300-1', p: ['SN RAO', 'MG CGE', 'MG CHV'], m: 330, v: 0 }, { n: 'BRE-DCX-0100-1', p: ['SP BRE', 'RJ DCX'], m: 90 }];
/* embarques de verdade: [linha, pacotes por base]. ARX está na planilha com o DC GVR e sai com o DC TFL */
const EMBARCOU = { 'DC TFL 001': { 'TFL -MG': 300, 'ARX -MG': 120 }, 'DC MTC': { 'MTC -MG': 200 }, 'MG CHV': { 'MG CHV': 400, 'BET -MG': 150 } };
const DESTINOS = ['TFL -MG', 'ARX -MG', 'GVR -MG', 'IPN -MG', 'VAG -MG', 'BET -MG', 'MTC -MG', 'PPY -MG', 'NVA -MG'], PARTES = [24, 6, 18, 14, 10, 12, 8, 6, 2], CODIGO = { 'MG CGE': BASE, 'SN RAO': '70', 'MG CHV': '71', 'SP BRE': '72', 'RJ DCX': '73' };
const PLANO = [['GRUPO DE EMBARQUE', 'SEGUNDO SEGMENTO', 'BASE DESTINO', 'TIPO LINHA', 'DOCA', 'TIPO ESTEIRA', 'H EXPED'], ['DC TFL- MG', '01', 'TFL -MG', 'SEC', '09', 'M', '22:00:00 PM'], ['DC GVR', '02', 'GVR -MG', 'SEC', '10', 'M', '19:00'], ['DC GVR', '02', 'ARX -MG', 'SEC', '10', 'M', '19:00'], ['IPN -MG', '03', 'IPN -MG', 'SEC', '24', 'M', '0:00'], ['DC VAG', '04', 'VAG', 'SEC', '15', 'M', '20:00 H'], ['F DC PPY', '05', 'PPY -MG', 'SEC', '29', 'M', '19:00'], ['DC NSR-MG', '06', 'NSR -MG', 'SEC', '17', 'M', '00:00'], ['VAZIO', '', '-', '', '18', '', '']];
const ROTAS = [['Base Geral', '2º Seg', 'origem', 'Rota Atual', 'Grupo de Embarque CGE'], ['BET -MG', '11', 'MG CHV', 'NoInfo', 'NoInfo'], ['TFL -MG', '01', 'DC TFL', 'NoInfo', 'OUTRO']];
/** registros das duas gestões de linha e as viagens que saem daqui, no formato do JMS */
function saidasDe(ms) {
  const agora = R.agoraBR(ms).slice(0, 17) + '00', sec = [], pri = [], vSec = [], vPri = [], det = {}, NOMES10 = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'], hoje = agora.slice(0, 10), carga = {}; let k = 0;
  const viagem = (l, t, saiu, cancel) => {
    const id = (l.p ? 'TSTX' : 'STRX') + '26990000' + String(++k).padStart(3, '0'), r = { shipmentNo: id, shipmentName: l.n, shipmentState: cancel ? 5 : saiu ? 3 : 1, plannedDepartureTime: t, actualDepartureTime: saiu || null, scanMainWaybillNum: saiu ? 420 : 0 };
    if (!l.p) vSec.push(Object.assign(r, { startCode: BASE, startName: 'MG CGE', endCode: '60', endName: l.para }));
    else { const i = l.p.indexOf('MG CGE'), ps = l.p.map((n, x) => ({ sortNum: x + 1, networkCode: CODIGO[n], networkName: n, plannedDepartureTime: x === i ? t : x < i ? R.soma(t, -500) : null, actualDepartureTime: x < i ? R.soma(agora, -100) : x === i ? saiu || null : null })); det[id] = ps; vPri.push(Object.assign(r, { startCode: CODIGO[l.p[0]], startName: l.p[0], endCode: CODIGO[l.p[l.p.length - 1]], endName: l.p[l.p.length - 1], tmsShipmentStopVOList: ps, shipmentState: i ? 3 : r.shipmentState, plannedDepartureTime: ps[0].plannedDepartureTime })); }
    if (saiu) carga[id] = EMBARCOU[l.para || l.p[l.p.length - 1]] || {};
  };
  for (const [i, l] of LINHAS.entries()) {
    const t = R.soma(agora, l.m), hora = t.slice(11, 16), dow = new Date(t.slice(0, 10) + 'T12:00:00Z').getUTCDay() || 7, dias = l.outroDia ? String(((dow + 2) % 7) + 1) : '1,2,3,4,5,6,7', cad = { id: i + 1, name: l.n, workingDay: dias, effectiveDate: '2026-01-01 00:00:00', expirationDate: l.venceu ? R.somaDia(hoje, -5) + ' 00:00:00' : '2099-12-31 00:00:00', isEnable: l.off ? 0 : 1 };
    if (!l.p) sec.push(Object.assign(cad, { startCode: BASE, startName: 'MG CGE', endName: l.para, plannedDepartureTime: hora + ':00' })); else pri.push(Object.assign(cad, ...l.p.map((n, x) => ({ ['stop' + NOMES10[x] + 'NetworkCode']: CODIGO[n], ['stop' + NOMES10[x] + 'NetworkName']: n, ['stop' + NOMES10[x] + 'PlannedDepartureTime']: n === 'MG CGE' ? hora : '01:00' }))));
    if (l.v !== undefined) viagem(l, R.soma(t, typeof l.v === 'number' ? l.v : 0), l.v === 'saiu' ? R.soma(t, 5) : '', l.v === 'cancelada'); if (EMBARCOU[l.para] || ['CGE-CHV-0900-1', 'CGE-CHV-2100-1', 'CGE-IPN-0000', 'CGE-VAG-2000'].includes(l.n)) viagem(l, R.soma(t, -1440), R.soma(t, -1435));
  }
  viagem({ n: 'CGE-QDF-2300(99)', para: 'DC QDF 001' }, R.soma(agora, 240));   // extra: sem linha no cadastro
  // Tempo de Distribuição: ARX recebe do DC TFL (a planilha diz DC GVR); PPY, NVA e BET não estão nele
  const horaDe = (n) => R.soma(agora, LINHAS.find((l) => l.n === n).m).slice(11, 16), antes = (h) => R.soma(hoje + ' ' + h + ':00', -60).slice(11, 16), um = (b, de, linhaDe, sai) => ({ networkName: b, beforeNetworkName: de, beforeNetworkCode: de === 'MG CGE' ? BASE : '999', beforeDepartureTime: sai + ':00', latestArrivalTime: antes(sai) + ':00', lineName: linhaDe, applyDay: '1,2,3,4,5,6,7', status: 1 });
  const porPara = (para) => LINHAS.find((l) => l.para === para && !l.off), prazos = [['DC TFL 001', 'TFL -MG'], ['DC TFL 001', 'ARX -MG'], ['DC GVR', 'GVR -MG'], ['DC MTC', 'MTC -MG']].flatMap(([dc, b]) => { const l = porPara(dc); return [um(dc, 'MG CGE', l.n, horaDe(l.n)), um(b, dc, dc + '-' + b, '23:30')]; }).map((x, i) => Object.assign({ id: i + 1 }, x));
  return { sec, pri, vSec, vPri, det, carga, prazos };
}
/** pacotes carregados numa viagem que vem para o CGE: { cod: [linha] }. A de São Paulo com parada: 1.000 descem no caminho, 500 sobem lá e 300 seguem para outra base */
function carregados(v) {
  const n = v.bip || v.q, out = [], um = (b, d, prox) => ({ billCode: b, destsite: d, nextStation: prox || 'MG CGE' }); let i = 0; DESTINOS.forEach((d, k) => { const ate = k === DESTINOS.length - 1 ? n : i + Math.floor((n * PARTES[k]) / 100); for (; i < ate; i++) out.push(um('8880' + v.id.slice(-4) + String(i).padStart(6, '0'), d)); }); if (!out.length) return { 91: [] };
  out.push(um(out[0].billCode, out[0].destsite), um('BR00000000001', 'TFL -MG')); return v.parada ? { 91: out.concat(Array.from({ length: 300 }, (_, k) => um('8887' + String(k).padStart(10, '0'), 'RJ DCX', 'RJ DCX'))), 77: Array.from({ length: 500 }, (_, k) => um('8886' + String(k).padStart(10, '0'), 'GVR -MG')) } : { 91: out };
}
const CIDADE = { 'RJ DCX': ['Juiz de Fora', 'Minas Gerais'], 'SP BRE': ['Oliveira', 'Minas Gerais'] };

/** devolve { url, viagens, pedidos, estado, fechar }; estado = { token, semPlanilha, semTechis, semBipes } muda o comportamento no meio do teste */
async function subirTv(ms) {
  const viagens = montar(ms), saem = saidasDe(ms), pedidos = [], estado = { token: TOKEN, semPlanilha: false, semTechis: false, semBipes: false, semLinhas: false, semCargas: false, semPrazos: false };
  const corpoDe = async (req) => { let c = ''; for await (const p of req) c += p; return c ? JSON.parse(c) : {}; };
  const linhaJms = (v) => ({ shipmentNo: v.id, shipmentName: v.rota, shipmentState: v.st === 'CANCELADO' ? 5 : v.naoSaiu ? 1 : v.chegouJms || v.checkin ? 4 : 3, startCode: '9' + v.o.length, startName: v.o, endCode: BASE, plannedDepartureTime: R.soma(v.planH, -600), actualDepartureTime: v.saiu || null, plannedArrivalTime: v.planH, actualArrivalTime: v.chegouJmsH || v.checkinH || null, scanMainWaybillNum: v.q, driverName: v.motorista, driverContact: '319****0000', carrierName: 'TRANSPORTADORA DE TESTE', plateNumber: v.placas[0], plateNumberTwo: v.placas[1], vehicleClassName: 'CARRETA', driverIdCard: '000.111.222-33' });
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), c = decodeURIComponent(u.pathname), json = (o, s = 200) => res.writeHead(s, { 'Content-Type': 'application/json' }).end(JSON.stringify(o)); pedidos.push({ caminho: c, busca: u.search, cab: req.headers });
    if (c.startsWith('/styles/')) return u.searchParams.get('access_token') === MAPA ? res.writeHead(200, { 'Content-Type': 'image/png' }).end(PNG) : json({ message: 'Not Authorized' }, 401);
    if (c.startsWith('/directions/')) { const p = c.split('/').pop().split(';').map((x) => x.split(',').map(Number)); let km = 0; for (let i = 1; i < p.length; i++) km += 1.25 * R.km({ lat: p[i - 1][1], lng: p[i - 1][0] }, { lat: p[i][1], lng: p[i][0] }); return u.searchParams.get('access_token') === MAPA ? json({ code: 'Ok', routes: [{ distance: km * 1000, duration: km * 48, geometry: linha(p) }] }) : json({}, 401); }
    if (c.startsWith('/geocoding/')) return json({ features: [{ text: 'Cidade Inventada', place_name: 'Cidade Inventada, Minas Gerais, Brasil' }] });
    if (c.startsWith('/transportation/')) {
      if (req.headers.authtoken !== estado.token) return json({ code: 135010037, msg: 'token inválido', data: null });
      const q = u.searchParams, noJms = viagens.filter((v) => v.jms !== false);
      const paginado = (l, b) => { const n = Number(b.size), p = Number(b.current) || 1; return json({ code: 1, data: { records: l.slice((p - 1) * n, p * n), total: l.length } }); };
      if (c.endsWith('/unloading/scan/page') && q.get('scanNetworkCode') === '77') { const l = carregados(noJms.find((x) => x.id === q.get('shipmentNo')))[91].slice(0, 1000); return paginado(l, { current: 1, size: q.get('size') }); }
      if (c.endsWith('/unloading/scan/page')) { if (estado.semBipes) return json({ code: 500, msg: 'sistema ocupado' }); const v = noJms.find((x) => x.id === q.get('shipmentNo')), l = v && q.get('scanNetworkCode') === BASE ? bipes(v, ms) : [], n = Number(q.get('size')); return json({ code: 1, data: { records: l.slice(0, n), total: l.length, pages: Math.ceil(l.length / n) } }); }
      if (c.endsWith('/tmsOcNewAssessment/page')) { if (estado.semPrazos) return json({ code: 403, msg: 'sem acesso a esta tela', data: null }); const b = await corpoDe(req); return paginado(saem.prazos, { current: b.current, size: Math.min(4, Number(b.size)) }); }
      if (/\/tms(Branch|Vehicle)Line\/page$/.test(c)) { if (estado.semLinhas) return json({ code: 500, msg: 'sistema ocupado' }); return paginado(c.includes('Branch') ? saem.sec : saem.pri, { current: q.get('current'), size: Math.min(4, Number(q.get('size'))) }); }   // o JMS pode entregar páginas menores que as pedidas
      if (c.endsWith('/loading/scan/list')) { if (estado.semCargas) return json({ code: 500, msg: 'sistema ocupado' }); const v = noJms.find((x) => x.id === q.get('shipmentNo')); if (!v) return json({ code: 1, data: [] }); const l = Object.entries(carregados(v)).map(([cod, x]) => ({ loadingTypeName: '1', scanNetworkCode: cod, scanWaybillNum: x.length })); if (v.parada) l.push({ loadingTypeName: '2', scanNetworkCode: '77', scanWaybillNum: 1000 }); if (v.bip) l.push({ loadingTypeName: '2', scanNetworkCode: BASE, scanWaybillNum: v.bip }); return json({ code: 1, data: l }); }
      if (c.endsWith('/loading/scan/page')) { const id = q.get('shipmentNo'), v = noJms.find((x) => x.id === id), l = v ? carregados(v)[q.get('scanNetworkCode')] || [] : Object.entries(saem.carga[id] || {}).flatMap(([b, n]) => Array.from({ length: n }, (_, i) => ({ billCode: b.slice(0, 3) + id.slice(-3) + String(i).padStart(8, '0'), destsite: b }))); return paginado(l, { current: 1, size: q.get('size') }); }
      if (c.endsWith('/tmsBranchTrackingDetail/page')) { const b = await corpoDe(req), l = saem.vSec.filter((r) => r.plannedDepartureTime >= b.startDepartureTime && r.plannedDepartureTime <= b.endDepartureTime && (!b.startCode || String(r.startCode) === b.startCode));   // como no JMS: sem a base de origem, vêm todas
        return json({ code: 1, data: { records: l, total: l.length } }); }
      if (c.endsWith('/traceDetail') && saem.det[q.get('shipmentNo')]) return json({ code: 1, data: { shipmentDetail: { tmsShipmentStopVOList: saem.det[q.get('shipmentNo')] } } });
      if (c.endsWith('/traceDetail')) { const v = noJms.find((x) => x.id === q.get('shipmentNo')); return json({ code: 1, data: { shipmentDetail: v ? { driverName: v.motorista, driverContact: v.o === 'SC BLU' ? '479****0000' : '3190000' + v.id.slice(-4), carrierContact: '1130000000', carrierName: 'TRANSPORTADORA DE TESTE', plateNumber: v.placas[0], plateNumberTwo: v.placas[1], tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '91', networkName: v.o, actualDepartureTime: v.saiu || null }, ...(v.parada ? [{ sortNum: 2, networkCode: '77', networkName: 'MG PAR', actualArrivalTime: R.soma(v.saiu, 200), actualDepartureTime: R.soma(v.saiu, 240) }] : []), { sortNum: 3, networkCode: BASE, networkName: 'MG CGE', plannedArrivalTime: v.planH, estimateArrivalTime: v.etaH || null, actualArrivalTime: v.chegouJmsH || v.checkinH || null, unlockTime: v.deslH || null, optUnloadEndTime: v.fimH || null }] } : {} } }); }
      const l = noJms.filter((v) => (q.get('shipmentNo') ? v.id === q.get('shipmentNo') : q.get('pointNetworkCode') === BASE)).map(linhaJms).concat(q.get('pointNetworkCode') === BASE ? saem.vPri : []).filter((r) => r.plannedDepartureTime >= q.get('startDateTime') && r.plannedDepartureTime <= q.get('endDateTime'));
      return json({ code: 1, data: { records: l.slice(0, Number(q.get('size'))), total: l.length } });
    }
    if (c.endsWith('/autenticacao/login')) { const b = await corpoDe(req); return b.password === SEGREDO ? res.writeHead(200).end('acesso-1') : json({}, 401); }
    if (c.includes('/rest/v1/viagens/')) {
      if (estado.semTechis) return json({}, 500); const v = viagens.find((x) => x.id === c.split('/').pop()); if (!v || !(v.g || v.tch)) return json({ viagens: [] });
      const pessoa = { nomeMotorista: v.motorista, documento: '000.111.222-33', telefone: '31900000000' }, rota = { destino: 'MG CGE' };
      return json({ viagens: [
        { status: { descricao: 'Cancelada' }, rota: { destino: 'SP OUTRO' }, posicaoAtualVeiculo: { latitude: -23.5, longitude: -46.6, data: br(R.agoraBR(ms)) }, veiculo: { placaVeiculo: 'ERR0E00' }, motorista: { nomeMotorista: 'OUTRO CAMINHÃO', documento: '999' } },   // o primeiro registro nem sempre é o certo
        { status: { descricao: v.tch ? 'Finalizado' : 'Em Viagem' }, rota, dataSaidaOrigem: br(v.saiu), dataChegadaNoDestino: br(v.tchH), posicaoAtualVeiculo: v.g ? { latitude: v.g.lat, longitude: v.g.lng, velocidade: 72, data: br(v.g.em), municipio: (CIDADE[v.o] || [])[0] || null, uf: (CIDADE[v.o] || [])[1] || null } : null, checkpointsExecutados: v.g ? [{ sequencia: 1, tipo: 'Origem', local: v.o, latitude: LUGAR[v.o][0], longitude: LUGAR[v.o][1], chegadaPrevista: br(v.saiu), chegadaExecutada: br(v.saiu), saidaExecutada: br(v.saiu) }, { sequencia: 2, tipo: 'Destino', local: 'MG CGE', latitude: R.CGE.lat, longitude: R.CGE.lng, chegadaPrevista: br(v.planH) }] : [], distanciaRestanteEmKM: v.g ? Math.round(R.km(v.g, R.CGE) * 1.3) : 0, previsaoDeChegadaCalculada: br(v.etaH), veiculo: { placaVeiculo: v.placas[0], renavam: '123' }, carreta: { placaVeiculo: v.placas[1] }, motorista: pessoa, nomeTransportadora: 'TRANSPORTADORA DE TESTE' }] });
    }
    if (c.endsWith('/tenant_access_token/internal')) return (await corpoDe(req)).app_secret === SEGREDO ? json({ code: 0, tenant_access_token: 't', expire: 7200 }) : json({ code: 10014, msg: 'app secret invalid' });
    if (estado.semPlanilha) return json({ code: 90000, msg: 'fora do ar' }, 500);
    if (c.includes('/planodocas/')) { if (c.endsWith('/sheets/query')) return json({ code: 0, data: { sheets: [{ sheet_id: 'd1', title: 'DOCAS E ROTAS', grid_properties: { row_count: 50, column_count: 7 } }, { sheet_id: 'd2', title: 'ROTAS_PLANEJAMENTO', grid_properties: { row_count: 50, column_count: 5 } }] } }); return json({ code: 0, data: { valueRange: { values: c.includes('d1!') ? PLANO : ROTAS } } }); }
    if (c.endsWith('/sheets/query')) return json({ code: 0, data: { sheets: [{ sheet_id: 'aba1', title: 'REC', grid_properties: { row_count: 100, column_count: 15 } }] } });
    if (c.includes('/values/')) {
      const cab = ['STATUS', 'ID VIAGEM', 'VEÍCULOS', 'ORIGEM', 'TIPO', 'QTD PREVISTA', 'SACAS', 'CHEGADA PLANEJADA', 'CHECK-IN', 'DESLACRE', 'INÍCIO DESCARGA', 'TÉRMINO DESCARGA', 'QTD RECEBIDA', 'EXP N CHEG', 'COMENTÁRIO'];
      const lin = viagens.filter((v) => !v.foraPlan).map((v) => [v.st, [{ text: v.id }], v.rota, v.o, 'Primária', v.q || '', 40, serie(v.planH), serie(v.checkinH), serie(v.deslH), serie(v.iniH), serie(v.fimH), v.rec || '', v.enc === undefined ? '' : v.enc, 'comentário interno']);
      return json({ code: 0, data: { valueRange: { values: [cab, ...lin] } } });
    }
    json({ code: 404 }, 404);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + srv.address().port;
  return { url, viagens, pedidos, estado, op: { jms: url, feishu: url, techis: url, mapa: url, mapbox: MAPA, appId: 'app', secret: SEGREDO, planilha: 'https://x/sheets/abc?sheet=1', docas: 'https://x/sheets/planodocas', usuarioTechis: 'techis', senhaTechis: SEGREDO }, fechar: () => { srv.closeAllConnections(); srv.close(); } };
}
module.exports = { subirTv, saidasDe, TOKEN, SEGREDO, MAPA };
