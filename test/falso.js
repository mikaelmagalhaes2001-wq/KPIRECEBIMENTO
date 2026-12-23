'use strict';
/* JMS e Feishu de mentira, com viagens inventadas: servem aos testes e ao `npm run simulado`. */
const http = require('node:http');
const A = require('../public/analiserecebcore.js');

const TOKEN = 'token-de-teste', SEGREDO = 'segredo-de-teste';
const mais = (s, min) => new Date(Date.parse(s.replace(' ', 'T') + 'Z') + min * 60e3).toISOString().slice(0, 19).replace('T', ' ');
const serie = (s) => Date.parse(s.replace(' ', 'T') + 'Z') / 864e5 + 25569;
const ORIGENS = ['SP BRE', 'RJ DCX', 'SP RBP', 'PR CWB', 'GO GYN'];

/** n viagens, umas 12 por dia, contadas de trás para a frente a partir de hoje */
function viagens(n) {
  const hoje = A.agoraBR().slice(0, 10), l = [];
  for (let i = 0; i < n; i++) {
    const chegada = `${A.somaDia(hoje, -Math.floor(i / 12) - 1)} ${String((i * 5) % 22).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}:00`;
    const lacre = mais(chegada, -600), deslacre = mais(chegada, 20 + (i * 13) % 140), fim = mais(deslacre, 60 + (i * 37) % 170);
    l.push({ id: 'TESTE' + String(i + 1).padStart(5, '0'), origem: ORIGENS[i % 5], lacre, saida: mais(lacre, i % 4 ? 5 : 35), plano: mais(chegada, i % 3 ? 25 : -50), chegada, deslacre, fim, semFim: i % 6 === 0, semChegada: i % 11 === 0, invertida: i === 7 });
  }
  return l;
}

/* Bipes do MG CGE: uma remessa a cada `passo` segundos. Descarga no instante T; uma hora depois é processada (ensacada, balança ou
   rejeito manual); três horas depois é carregada, menos 1 em cada 10, que fica no piso. Horários sem fuso, como no JMS. */
const naive = (s) => Date.parse(s.replace(' ', 'T') + 'Z'), txt = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const DESTINOS = ['ABC-MG', 'BHM-MG', 'VAG -MG', 'UDI -MG', 'BASE NOVA-ZZ'];
function bipe(tipo, i, passo) {
  const base = i * passo * 1000, saca = i % 40 === 7, b = (saca ? 'BR' : '888') + String(i).padStart(11, '0'), dest = DESTINOS[i % 5];
  const x = (atraso, scanEmp, mais) => ({ billNo: b, scanDate: txt(base + atraso * 3600e3), inputDate: txt(base + atraso * 3600e3), dataSource: 1, baGunId: 'G' + (i % 9), scanEmp, dispatchNetworkName: dest, receiverPhone: 'dado que a tela não usa', ...mais });
  if (tipo === '卸车扫描') return [x(0, i % 50 === 3 ? 'EQUIPAMENTOCGE' : 'Descarga ' + (i % 15), { transferCode: 'VD' + Math.floor(i / 300), upOrNextStation: 'SP BRE' }), ...(i % 3 === 1 ? [x(1, 'BALANÇA CGE 0' + (1 + (i % 8)))] : i % 30 === 2 ? [x(1, 'BALANÇA CGE 23')] : [])];
  if (tipo === '建包扫描') return i % 3 === 0 && !saca ? [x(1, 'SORTER', { belongNo: 'BR9' + Math.floor(i / 60) })] : [];
  return i % 10 ? [x(3, 'Carga ' + (i % 7), { transferCode: 'VC' + Math.floor(i / 400), upOrNextStation: dest })] : [];
}
function bipes(q, passo) {
  const de = naive(q.startDates), ate = Math.min(naive(q.endDates), naive(A.agoraBR())), n = passo * 1000, lista = [];
  const indices = q.bilNos.length ? q.bilNos.map((b) => Number(b.replace(/^(BR|888)/, ''))) : Array.from({ length: Math.max(0, Math.floor(ate / n) - Math.ceil((de - 3 * 3600e3) / n) + 1) }, (_, k) => Math.ceil((de - 3 * 3600e3) / n) + k);
  for (const i of indices) for (const x of bipe(q.scanType, i, passo)) { const t = naive(x.scanDate); if (t >= de && t <= ate) lista.push(x); }
  return lista;
}

/** devolve { url, pedidos, viagens, fechar } */
async function subir(n = 60, passo = 5) {
  const vs = viagens(n), pedidos = [];
  const lerCorpo = async (req) => { let c = ''; for await (const p of req) c += p; return JSON.parse(c); };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), json = (o, s = 200) => res.writeHead(s, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    pedidos.push({ caminho: u.pathname, cab: req.headers });
    if (u.pathname === '/operatingplatform/scanRecordQuery/listPage') {
      const q = await lerCorpo(req); pedidos.at(-1).corpo = q;
      if (req.headers.origin !== 'https://jmsbr.jtjms-br.com') return res.writeHead(403).end('<html>bloqueado</html>');
      if (req.headers.authtoken !== TOKEN) return json({ code: 135010037, msg: 'token inválido', data: null });
      if (req.headers.routename !== 'scanQueryConstantlyNew' || q.scanSite !== A.BASE || q.bilNos.length > 200) return json({ code: 999007000, msg: 'consulta recusada' });
      const l = bipes(q, passo); return json({ code: 1, data: { total: l.length, pages: Math.ceil(l.length / q.size), records: l.slice((q.current - 1) * q.size, q.current * q.size) } });
    }
    if (u.pathname.startsWith('/transportation/')) {
      if (req.headers.origin !== 'https://jmsbr.jtjms-br.com') return res.writeHead(403).end('<html>bloqueado</html>');
      if (req.headers.authtoken !== TOKEN) return json({ code: 135010037, msg: 'token inválido', data: null });
      if (u.pathname.endsWith('/page')) {
        const de = u.searchParams.get('startDateTime'), ate = u.searchParams.get('endDateTime');
        const r = vs.filter((v) => v.lacre >= de && v.lacre <= ate).map((v) => ({ shipmentNo: v.id, shipmentName: v.origem + '-CGE', shipmentState: 4, startCode: '1', plateNumber: 'ABC1D23', carrierName: 'TRANSPORTADORA TESTE' }));
        return json({ code: 1, data: { records: r.slice(0, Number(u.searchParams.get('size'))), total: r.length } });
      }
      const v = vs.find((x) => x.id === u.searchParams.get('shipmentNo'));
      return json({ code: 1, data: { shipmentDetail: { tmsShipmentStopVOList: [
        { sortNum: 1, networkCode: '1', networkName: v.origem, optLoadEndTime: mais(v.lacre, -15), lockTime: v.lacre, actualDepartureTime: v.saida },
        { sortNum: 2, networkCode: A.BASE, networkName: 'MG CGE', plannedArrivalTime: v.plano, actualArrivalTime: v.semChegada ? null : v.chegada, unlockTime: v.deslacre, optUnloadEndTime: v.semFim ? null : v.invertida ? mais(v.deslacre, -30) : v.fim }] } } });
    }
    if (u.pathname.endsWith('/tenant_access_token/internal')) {
      return (await lerCorpo(req)).app_secret === SEGREDO ? json({ code: 0, tenant_access_token: 't', expire: 7200 }) : json({ code: 10014, msg: 'app secret invalid' });
    }
    if (u.pathname.endsWith('/sheets/query')) return json({ code: 0, data: { sheets: [{ sheet_id: 'aba1', title: 'REC', grid_properties: { row_count: 3000, column_count: 46 } }] } });
    if (u.pathname.includes('/values/')) {
      // cabeçalho na 2ª linha e com uma coluna nova no meio: a leitura tem de achar pelo nome
      const cab = ['STATUS', 'OFENSOR', 'ID VIAGEM', 'COLUNA NOVA', 'VEÍCULOS', 'ORIGEM', 'TIPO', 'QTD PREVISTA', 'CHECK-IN', 'DESLACRE', 'INÍCIO DESCARGA', 'TÉRMINO DESCARGA', 'COMENTÁRIO'];
      const lin = vs.map((v) => ['OK', '', [{ text: v.id }], 'x', '', v.origem, '', 1, serie(v.chegada), serie(v.deslacre), '', serie(v.fim), 'comentário interno']);
      return json({ code: 0, data: { valueRange: { values: [['CONTROLE DE PÁTIO'], cab, ...lin] } } });
    }
    json({ code: 404, msg: 'rota desconhecida' }, 404);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return { url: 'http://127.0.0.1:' + srv.address().port, pedidos, viagens: vs, fechar: () => { srv.closeAllConnections(); srv.close(); } };
}

module.exports = { subir, TOKEN, SEGREDO };
