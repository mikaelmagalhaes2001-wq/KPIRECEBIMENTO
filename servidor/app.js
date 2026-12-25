'use strict';
/* Servidor da página KPI Recebimento. Faz cinco coisas:
   1) entrega os arquivos de public/
   2) /api/token      diz se o sistema tem um token do JMS que vale e recebe o que alguém colar: ele serve a todos (servidor/cofre.js)
   3) /api/jms/...    repassa ao JMS só as consultas das telas (somente leitura)
   4) /api/planilha   lê a planilha do Feishu com o App Secret guardado no servidor, e /api/techis a chegada no CGE pelo rastreamento da Techis
   5) /api/tv/...     junta planilha, Techis e JMS para a TV de Recebimento e a Ordem de descarga (servidor/tv.js)
   Tudo isso só anda enquanto o sistema tiver um token do JMS que vale. As telas mandam authToken: sistema e o servidor põe o verdadeiro, que nunca vai para a página.
   O navegador não consegue fazer isso sozinho: o JMS só aceita pedidos com a origem do site dele, e o App Secret e a senha da Techis não podem ir para a página. */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), { createHash } = require('node:crypto');
const { criarLeitor, limpaValor, COLUNAS_TV, OBRIGA_TV } = require('./feishu.js'), { criarTechis, ID } = require('./techis.js'), { criarTv } = require('./tv.js'), { PRIMARIA, SECUNDARIA } = require('./descargas.js'), { LINHAS_SEC, LINHAS_PRI } = require('./saidas.js'), { criarDocas } = require('./docas.js'), { criarCofre, SISTEMA } = require('./cofre.js');
const { BASE, agoraBR } = require('../public/analiserecebcore.js');

const PUBLICO = path.join(__dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const SEGURANCA = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex'
};
// nada além do que as telas usam. corpo: consulta que o JMS recebe por POST (continua sendo só leitura); campos: só o que a tela usa de cada linha
const REMESSAS = ['billCode', 'packageCode', 'scanTime', 'nextStation', 'destsite'];
const CONSULTAS = new Map(Object.entries({
  'tmsShipment/page': { url: '/transportation/tmsShipment/page', rota: 'monitoringSearch' },
  'tmsShipment/traceDetail': { url: '/transportation/tmsShipment/traceDetail', rota: 'monitoringSearch' },
  'scanRecordQuery/listPage': { url: '/operatingplatform/scanRecordQuery/listPage', rota: 'scanQueryConstantlyNew', corpo: true, prazo: 40,
    campos: ['billNo', 'scanDate', 'inputDate', 'dataSource', 'baGunId', 'transferCode', 'scanEmp', 'belongNo', 'dispatchNetworkName', 'upOrNextStation'] },
  // carga e descarga de cada viagem, principal ("trackingDeatil" é assim mesmo no JMS) e secundária
  'tmsBranchTrackingDetail/page': { url: '/transportation/tmsBranchTrackingDetail/page', rota: 'brancTaskTrackSearch', corpo: true, prazo: 90,
    campos: ['shipmentNo', 'shipmentState', 'startCode', 'endCode', 'endName', 'actualUnlockTime', 'unlockTime', 'actualArrivalTime', 'appTrackArrivalTime', 'appArrivalTime', 'shipmentName', 'lineName', 'plateNumber', 'carrierName', 'actualDepartureTime', 'plannedDepartureTime', 'plannedArrivalTime'] },
  'trackingDeatil/loading/scan/list': { url: '/transportation/trackingDeatil/loading/scan/list', rota: 'monitoringSearchView' },
  'trackingDeatil/loading/scan/page': { url: '/transportation/trackingDeatil/loading/scan/page', rota: 'monitoringSearchLoading', prazo: 90, campos: REMESSAS },
  'tmsBranchTrackingDetail/loading/scan/list': { url: '/transportation/tmsBranchTrackingDetail/loading/scan/list', rota: 'monitoringSearchView' },
  'tmsBranchTrackingDetail/loading/scan/page': { url: '/transportation/tmsBranchTrackingDetail/loading/scan/page', rota: 'brancTaskTrackSearchLoading', prazo: 90, campos: REMESSAS }
}));
// bipes de descarga de uma viagem, cadastro de linhas: só o servidor usa, para a TV e a Ordem de descarga; não saem em /api/jms/
const SO_TV = new Map(Object.entries({
  [LINHAS_SEC]: { url: '/transportation/' + LINHAS_SEC, rota: 'lineBranchNew', prazo: 60 }, [LINHAS_PRI]: { url: '/transportation/' + LINHAS_PRI, rota: 'lineMainNew', prazo: 90 },
  [PRIMARIA]: { url: '/transportation/' + PRIMARIA, rota: 'monitoringSearchUnLoading', prazo: 90 }, [SECUNDARIA]: { url: '/transportation/' + SECUNDARIA, rota: 'brancTaskTrackSearchView', prazo: 90 }
}));
const LISTA = CONSULTAS.get('tmsShipment/page'), MAX_CORPO = 64 * 1024;
const MAX_IDS = 40, VALE_TOKEN = 10 * 60e3, VALE_PLANILHA = 60e3;
const TOKEN_RUIM = /token|login|expir|登录/i;

const resumoDe = (token) => createHash('sha256').update(token).digest('hex');
/** a tela não está no usuário de quem colou o token: o de outra pessoa pode ter */
const semAcesso = (json) => !!json && json.code === 403;
const recusou = (status, json, msg) => status === 401 || status === 403 || (json && json.code === 401) || TOKEN_RUIM.test(msg);
class Falha extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/** arquivos de public/ na memória: só existe o que foi achado aqui, então nenhum caminho escapa da pasta */
function carregarArquivos() {
  const m = new Map();
  for (const e of fs.readdirSync(PUBLICO, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !TIPOS[path.extname(e.name)]) continue;
    const arq = path.join(e.parentPath, e.name), corpo = fs.readFileSync(arq), tipo = TIPOS[path.extname(e.name)];
    m.set('/' + path.relative(PUBLICO, arq).split(path.sep).join('/'), { corpo, tipo, gz: tipo === 'image/png' ? null : zlib.gzipSync(corpo), etag: '"' + createHash('sha256').update(corpo).digest('hex').slice(0, 20) + '"' });
  }
  for (const [c, a] of [...m]) if (c.endsWith('/index.html')) m.set(c.slice(0, -'index.html'.length), a);
  return m;
}

async function lerCorpo(req) {
  const partes = []; let n = 0;
  for await (const p of req) { n += p.length; if (n > MAX_CORPO) throw new Falha(413, 'pedido grande demais'); partes.push(p); }
  let j = null; try { j = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch (_) { /* cai na conferência abaixo */ }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Falha(400, 'pedido inválido');
  return j;
}

/** op = { appId, secret, planilha, usuarioTechis?, senhaTechis?, chaveTv?, mapbox?, docas?, aquecer?, jms?, feishu?, techis?, mapa?, relogio? } (aquecer lê a planilha já ao iniciar; jms, feishu, techis, mapa e relogio só mudam nos testes) */
function criarServidor(op = {}) {
  const JMS = op.jms || 'https://gw.jtjms-br.com';
  const arquivos = carregarArquivos();
  const [appId, secret, link] = [op.appId, op.secret, op.planilha].map(limpaValor);
  const lerREC = appId && secret && link ? criarLeitor({ appId, secret, planilha: link, base: op.feishu }) : null;
  const [usuario, senha] = [op.usuarioTechis, op.senhaTechis].map(limpaValor), lerTechis = usuario && senha ? criarTechis({ usuario, senha, base: op.techis }) : null;
  const lerTV = lerREC ? criarLeitor({ appId, secret, planilha: link, base: op.feishu, colunas: COLUNAS_TV, obriga: OBRIGA_TV }) : null;
  const tokensBons = new Map(); // resumo do token -> até quando vale sem perguntar de novo ao JMS
  const cofre = criarCofre({ segredo: limpaValor(op.chaveTv) || secret, relogio: op.relogio, conferir: (t, denovo) => { if (denovo) tokensBons.delete(resumoDe(t)); return exigirToken(t); }, aoTrocar: () => tv.recomecar() }, Falha);
  const tv = criarTv({ chave: limpaValor(op.chaveTv), cofre, mapbox: limpaValor(op.mapbox), mapa: op.mapa, relogio: op.relogio, techis: lerTechis, versaoApp: createHash('sha256').update([...arquivos].filter(([c]) => /^\/(tv-|menu|tokenjms|ordem)/.test(c)).map(([, a]) => a.etag).join()).digest('hex').slice(0, 12),
    lerPlanilha: lerTV && (async () => (await lerTV()).linhas), lerDocas: appId && secret ? criarDocas({ appId, secret, planilha: limpaValor(op.docas), base: op.feishu }) : null,
    api: async (c, d, t) => { const k = CONSULTAS.get(c) || SO_TV.get(c), { status, json } = await jms(k, k.corpo ? d : new URLSearchParams(d), t), msg = String((json && json.msg) || ''); if (json && json.code === 1) return json.data; const ruim = recusou(status, json, msg) || semAcesso(json); if (ruim) tokensBons.delete(resumoDe(t));   // venceu: o mesmo token não volta sem o JMS aceitar
      throw ruim ? new Falha(401, 'o JMS recusou o token') : new Falha(502, 'o JMS recusou a consulta: ' + (msg.slice(0, 120) || status)); } }, Falha);
  let rec = { em: 0, pedido: null };
  let estado = { planilha: lerREC ? 'ainda não lida' : 'desligada' }; // última leitura, para /saude: sem dados e sem a mensagem de erro

  /** consulta o JMS (consulta = item de CONSULTAS; dados = busca do endereço ou corpo). Devolve { status, texto, json } ou estoura Falha */
  async function jms(consulta, dados, token, agente) {
    const { url, rota, corpo, prazo = 55 } = consulta; let r, texto;
    try {
      r = await fetch(JMS + url + (corpo ? '' : '?' + dados), { method: corpo ? 'POST' : 'GET', body: corpo ? JSON.stringify(dados) : undefined, redirect: 'manual', signal: AbortSignal.timeout(prazo * 1000), headers: { authToken: token, lang: 'PT', langType: 'PT', timezone: 'GMT-0300', routeName: rota, 'Content-Type': 'application/json;charset=UTF-8',
        Origin: 'https://jmsbr.jtjms-br.com', Referer: 'https://jmsbr.jtjms-br.com/', 'User-Agent': agente || 'Mozilla/5.0' } });
      texto = await r.text();
    } catch (e) { throw e.name === 'TimeoutError' ? new Falha(504, 'o JMS não respondeu em ' + prazo + ' s') : new Falha(502, 'o servidor da página não alcançou o JMS'); }
    try { return { status: r.status, texto, json: JSON.parse(texto) }; } catch (_) { throw new Falha(502, 'o JMS respondeu ' + r.status + ' sem dados: pode estar bloqueando o endereço deste servidor'); }
  }

  /** a planilha só sai para quem tem token que o JMS aceita agora */
  async function exigirToken(token, agente) {
    if (!token) throw new Falha(401, 'falta o token do JMS');
    const h = resumoDe(token), agora = Date.now();
    if (tokensBons.get(h) > agora) return;
    const hoje = agoraBR().slice(0, 10), q = new URLSearchParams({ current: 1, size: 1, searchType: 'manage', pointNetworkCode: BASE, startDateTime: hoje + ' 00:00:00', endDateTime: hoje + ' 23:59:59' });
    const { status, json } = await jms(LISTA, q, token, agente), msg = String((json && json.msg) || '');
    if (!json || json.code !== 1) { tokensBons.delete(h); throw recusou(status, json, msg) ? new Falha(401, 'o JMS recusou o token') : new Falha(502, 'o JMS não confirmou o token: ' + (msg.slice(0, 120) || 'sem mensagem')); }
    for (const [k, ate] of tokensBons) if (ate <= agora) tokensBons.delete(k);
    tokensBons.set(h, agora + VALE_TOKEN);
  }
  /** uma leitura por minuto, dividida entre todos que estão com a página aberta */
  function planilha() {
    if (rec.pedido && Date.now() - rec.em < VALE_PLANILHA) return rec.pedido;
    const novo = { em: Date.now(), pedido: null };
    novo.pedido = lerREC().then(({ linhas, expurgo }) => { estado = { planilha: 'lida' }; return { configurada: true, linhas, expurgo }; }).catch((e) => { estado = { planilha: 'erro', codigo: e.codigo }; if (rec === novo) rec = { em: 0, pedido: null }; throw new Falha(502, e.message); });
    return (rec = novo).pedido;
  }

  /** relatório de bipes: 100 linhas por página e milhares de páginas por dia, então só segue o que a tela usa */
  function enxugar({ json, texto }, campos) {
    if (!campos || json.code !== 1 || !json.data || !Array.isArray(json.data.records)) return texto;
    const { total, pages, records } = json.data;
    return JSON.stringify({ code: 1, data: { total, pages, records: records.map((x) => Object.fromEntries(campos.map((c) => [c, x[c]]))) } });
  }

  function responder(req, res, status, texto, mais) {
    const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' }, SEGURANCA, mais);
    if (texto.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) return zlib.gzip(texto, (e, gz) => { if (e) { res.writeHead(500).end(); return; } res.writeHead(status, Object.assign(h, { 'Content-Encoding': 'gzip' })).end(gz); });
    res.writeHead(status, h).end(texto);
  }
  function arquivo(req, res, caminho) {
    const a = arquivos.get(caminho);
    if (!a && arquivos.has(caminho + '/')) return res.writeHead(308, Object.assign({ Location: caminho + '/' }, SEGURANCA)).end();
    if (!a) return res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, SEGURANCA)).end('Página não encontrada');
    const h = Object.assign({ 'Content-Type': a.tipo, 'Cache-Control': /^\/(lib|icons)\//.test(caminho) ? 'public, max-age=604800' : 'no-cache', ETag: a.etag, Vary: 'Accept-Encoding' }, SEGURANCA);
    if (req.headers['if-none-match'] === a.etag) return res.writeHead(304, h).end();
    const gz = a.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); if (gz) h['Content-Encoding'] = 'gzip';
    const corpo = gz ? a.gz : a.corpo; h['Content-Length'] = corpo.length;
    res.writeHead(200, h).end(req.method === 'HEAD' ? undefined : corpo);
  }

  if (op.aquecer && lerREC) planilha().catch((e) => console.log('Planilha do Feishu não lida: ' + e.message));

  return http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x'); if (u.pathname.startsWith('/api/')) { await cofre.abrir(req); cofre.levar(req, res); }
      if (u.pathname === '/api/token' || u.pathname === '/api/tv/token') { if (req.method === 'POST') { await cofre.guardar((await lerCorpo(req)).token); cofre.levar(req, res); } else if (req.method !== 'GET') throw new Falha(405, 'só consulta'); return responder(req, res, 200, JSON.stringify(cofre.estado())); }
      const consulta = u.pathname.startsWith('/api/jms/') ? CONSULTAS.get(u.pathname.slice('/api/jms/'.length)) : null;
      if (u.pathname.startsWith('/api/tv/')) return await tv.tratar(req, u, { json: (st, t, h) => responder(req, res, st, t, h), corpo: () => lerCorpo(req), bruto: (st, h, c) => res.writeHead(st, Object.assign({}, SEGURANCA, h, { 'Content-Length': c.length })).end(c) });
      const post = !!(consulta && consulta.corpo);
      if (post ? req.method !== 'POST' : req.method !== 'GET' && req.method !== 'HEAD') throw new Falha(405, 'só consulta');
      const token = String(req.headers.authtoken || '').trim() || (/^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '') || [])[1] || '', agente = req.headers['user-agent'], entrar = () => (token === SISTEMA ? cofre.usar((t) => exigirToken(t, agente)) : exigirToken(token, agente));
      if (u.pathname === '/saude') return responder(req, res, 200, JSON.stringify({ ok: true, ...estado, techis: lerTechis ? 'ligado' : 'desligado' }));
      if (u.pathname === '/api/planilha') {
        await entrar();
        return responder(req, res, 200, JSON.stringify(lerREC ? await planilha() : { configurada: false, linhas: [] }));
      }
      if (u.pathname === '/api/techis') {
        await entrar(); if (!lerTechis) return responder(req, res, 200, '{"configurada":false,"viagens":{}}');
        const ids = [...new Set((u.searchParams.get('ids') || '').toUpperCase().split(',').filter(Boolean))]; if (!ids.length || ids.length > MAX_IDS || !ids.every((x) => ID.test(x))) throw new Falha(400, 'pedido inválido');
        const viagens = await lerTechis.chegadas(ids).catch((e) => { throw new Falha(502, e.message); }); return responder(req, res, 200, JSON.stringify({ configurada: true, viagens }));
      }
      if (u.pathname.startsWith('/api/jms/')) {
        if (!consulta) throw new Falha(404, 'consulta não permitida');
        if (!token) throw new Falha(401, 'falta o token do JMS');
        const dados = consulta.corpo ? await lerCorpo(req) : u.searchParams, r = token === SISTEMA ? await cofre.usar((t) => jms(consulta, dados, t, agente), (x) => recusou(x.status, x.json, x.json && x.json.code !== 1 ? String(x.json.msg || '') : '') || semAcesso(x.json), consulta.url) : await jms(consulta, dados, token, agente);
        return responder(req, res, r.status, enxugar(r, consulta.campos));
      }
      arquivo(req, res, u.pathname);
    } catch (e) {
      if (!(e instanceof Falha)) console.error('erro inesperado:', e && e.message);
      if (!res.headersSent) responder(req, res, e instanceof Falha ? e.status : 500, JSON.stringify({ erro: e instanceof Falha ? e.message : 'erro no servidor da página' }));
    }
  });
}

module.exports = { criarServidor };
