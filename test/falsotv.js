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
  { o: 'SP BRE', q: 14200, st: 'VIAJANDO', plan: 20, gps: [0.7, 2], eta: 130 },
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
const CIDADE = { 'RJ DCX': ['Juiz de Fora', 'Minas Gerais'], 'SP BRE': ['Oliveira', 'Minas Gerais'] };

/** devolve { url, viagens, pedidos, estado, fechar }; estado = { token, semPlanilha, semTechis, semBipes } muda o comportamento no meio do teste */
async function subirTv(ms) {
  const viagens = montar(ms), pedidos = [], estado = { token: TOKEN, semPlanilha: false, semTechis: false, semBipes: false };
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
      if (c.endsWith('/unloading/scan/page')) { if (estado.semBipes) return json({ code: 500, msg: 'sistema ocupado' }); const v = noJms.find((x) => x.id === q.get('shipmentNo')), l = v && q.get('scanNetworkCode') === BASE ? bipes(v, ms) : [], n = Number(q.get('size')); return json({ code: 1, data: { records: l.slice(0, n), total: l.length, pages: Math.ceil(l.length / n) } }); }
      if (c.endsWith('/tmsBranchTrackingDetail/page')) return json({ code: 1, data: { records: [], total: 0 } });
      if (c.endsWith('/traceDetail')) { const v = noJms.find((x) => x.id === q.get('shipmentNo')); return json({ code: 1, data: { shipmentDetail: v ? { driverName: v.motorista, driverContact: v.o === 'SC BLU' ? '479****0000' : '3190000' + v.id.slice(-4), carrierContact: '1130000000', carrierName: 'TRANSPORTADORA DE TESTE', plateNumber: v.placas[0], plateNumberTwo: v.placas[1], tmsShipmentStopVOList: [{ sortNum: 1, networkCode: '91', networkName: v.o, actualDepartureTime: v.saiu || null }, { sortNum: 2, networkCode: BASE, networkName: 'MG CGE', plannedArrivalTime: v.planH, estimateArrivalTime: v.etaH || null, actualArrivalTime: v.chegouJmsH || v.checkinH || null, unlockTime: v.deslH || null, optUnloadEndTime: v.fimH || null }] } : {} } }); }
      const l = noJms.filter((v) => (q.get('shipmentNo') ? v.id === q.get('shipmentNo') : q.get('pointNetworkCode') === BASE)).map(linhaJms).filter((r) => r.plannedDepartureTime >= q.get('startDateTime') && r.plannedDepartureTime <= q.get('endDateTime'));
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
  return { url, viagens, pedidos, estado, op: { jms: url, feishu: url, techis: url, mapa: url, mapbox: MAPA, appId: 'app', secret: SEGREDO, planilha: 'https://x/sheets/abc?sheet=1', usuarioTechis: 'techis', senhaTechis: SEGREDO }, fechar: () => { srv.closeAllConnections(); srv.close(); } };
}
module.exports = { subirTv, TOKEN, SEGREDO, MAPA };
