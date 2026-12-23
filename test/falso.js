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

/** devolve { url, pedidos, viagens, fechar } */
async function subir(n = 60) {
  const vs = viagens(n), pedidos = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), json = (o, s = 200) => res.writeHead(s, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    pedidos.push({ caminho: u.pathname, cab: req.headers });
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
      let c = ''; req.on('data', (d) => (c += d)); req.on('end', () => (JSON.parse(c).app_secret === SEGREDO ? json({ code: 0, tenant_access_token: 't', expire: 7200 }) : json({ code: 10014, msg: 'app secret invalid' })));
      return;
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
