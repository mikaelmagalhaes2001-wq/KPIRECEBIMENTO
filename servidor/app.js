'use strict';
/* Servidor da página KPI Recebimento. Faz três coisas:
   1) entrega os arquivos de public/
   2) /api/jms/...    repassa ao JMS as duas consultas da tela (somente leitura), com o token de quem está usando
   3) /api/planilha   lê a planilha do Feishu com o App Secret guardado no servidor, só para quem tem um token do JMS válido
   O navegador não consegue fazer 2 e 3 sozinho: o JMS só aceita pedidos com a origem do site dele, e o App Secret não pode ir para a página.
   O token do JMS passa por aqui a cada consulta e não é gravado nem registrado em log. */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), { createHash } = require('node:crypto');
const { criarLeitor, limpaValor } = require('./feishu.js');
const { BASE, agoraBR } = require('../public/analiserecebcore.js');

const PUBLICO = path.join(__dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const SEGURANCA = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex'
};
const CONSULTAS = new Set(['tmsShipment/page', 'tmsShipment/traceDetail']); // nada além do que a tela usa
const VALE_TOKEN = 10 * 60e3, VALE_PLANILHA = 60e3;
const TOKEN_RUIM = /token|login|expir|登录/i;

class Falha extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/** arquivos de public/ na memória: só existe o que foi achado aqui, então nenhum caminho escapa da pasta */
function carregarArquivos() {
  const m = new Map();
  for (const e of fs.readdirSync(PUBLICO, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !TIPOS[path.extname(e.name)]) continue;
    const arq = path.join(e.parentPath, e.name), corpo = fs.readFileSync(arq), tipo = TIPOS[path.extname(e.name)];
    m.set('/' + path.relative(PUBLICO, arq).split(path.sep).join('/'), { corpo, tipo, gz: tipo === 'image/png' ? null : zlib.gzipSync(corpo), etag: '"' + createHash('sha256').update(corpo).digest('hex').slice(0, 20) + '"' });
  }
  m.set('/', m.get('/index.html'));
  return m;
}

/** op = { appId, secret, planilha, aquecer?, jms?, feishu? } (aquecer lê a planilha já ao iniciar; jms e feishu trocam os endereços nos testes) */
function criarServidor(op = {}) {
  const JMS = (op.jms || 'https://gw.jtjms-br.com') + '/transportation/';
  const arquivos = carregarArquivos();
  const [appId, secret, link] = [op.appId, op.secret, op.planilha].map(limpaValor);
  const lerREC = appId && secret && link ? criarLeitor({ appId, secret, planilha: link, base: op.feishu }) : null;
  const tokensBons = new Map(); // resumo do token -> até quando vale sem perguntar de novo ao JMS
  let rec = { em: 0, pedido: null };
  let estado = { planilha: lerREC ? 'ainda não lida' : 'desligada' }; // última leitura, para /saude: sem dados e sem a mensagem de erro

  /** consulta o JMS. Devolve { status, texto, json } ou estoura Falha */
  async function jms(caminho, busca, token, rota, agente) {
    let r, texto;
    try {
      r = await fetch(JMS + caminho + '?' + busca, { redirect: 'manual', signal: AbortSignal.timeout(55e3), headers: { authToken: token, lang: 'PT', langType: 'PT', timezone: 'GMT-0300', routeName: rota, 'Content-Type': 'application/json;charset=UTF-8',
        Origin: 'https://jmsbr.jtjms-br.com', Referer: 'https://jmsbr.jtjms-br.com/', 'User-Agent': agente || 'Mozilla/5.0' } });
      texto = await r.text();
    } catch (e) { throw e.name === 'TimeoutError' ? new Falha(504, 'o JMS não respondeu em 55 s') : new Falha(502, 'o servidor da página não alcançou o JMS'); }
    try { return { status: r.status, texto, json: JSON.parse(texto) }; } catch (_) { throw new Falha(502, 'o JMS respondeu ' + r.status + ' sem dados: pode estar bloqueando o endereço deste servidor'); }
  }

  /** a planilha só sai para quem tem token que o JMS aceita agora */
  async function exigirToken(token, agente) {
    if (!token) throw new Falha(401, 'falta o token do JMS');
    const h = createHash('sha256').update(token).digest('hex'), agora = Date.now();
    if (tokensBons.get(h) > agora) return;
    const hoje = agoraBR().slice(0, 10), q = new URLSearchParams({ current: 1, size: 1, searchType: 'manage', pointNetworkCode: BASE, startDateTime: hoje + ' 00:00:00', endDateTime: hoje + ' 23:59:59' });
    const { status, json } = await jms('tmsShipment/page', q, token, 'monitoringSearch', agente), msg = String((json && json.msg) || '');
    if (!json || json.code !== 1) { tokensBons.delete(h); throw status === 401 || status === 403 || (json && json.code === 401) || TOKEN_RUIM.test(msg) ? new Falha(401, 'o JMS recusou o token') : new Falha(502, 'o JMS não confirmou o token: ' + (msg.slice(0, 120) || 'sem mensagem')); }
    for (const [k, ate] of tokensBons) if (ate <= agora) tokensBons.delete(k);
    tokensBons.set(h, agora + VALE_TOKEN);
  }
  /** uma leitura por minuto, dividida entre todos que estão com a página aberta */
  function planilha() {
    if (rec.pedido && Date.now() - rec.em < VALE_PLANILHA) return rec.pedido;
    const novo = { em: Date.now(), pedido: null };
    novo.pedido = lerREC().then((linhas) => { estado = { planilha: 'lida' }; return { configurada: true, linhas }; }).catch((e) => { estado = { planilha: 'erro', codigo: e.codigo }; if (rec === novo) rec = { em: 0, pedido: null }; throw new Falha(502, e.message); });
    return (rec = novo).pedido;
  }

  function responder(req, res, status, texto) {
    const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' }, SEGURANCA);
    if (texto.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) return zlib.gzip(texto, (e, gz) => { if (e) { res.writeHead(500).end(); return; } res.writeHead(status, Object.assign(h, { 'Content-Encoding': 'gzip' })).end(gz); });
    res.writeHead(status, h).end(texto);
  }
  function arquivo(req, res, caminho) {
    const a = arquivos.get(caminho); if (!a) return res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, SEGURANCA)).end('Página não encontrada');
    const h = Object.assign({ 'Content-Type': a.tipo, 'Cache-Control': 'no-cache', ETag: a.etag, Vary: 'Accept-Encoding' }, SEGURANCA);
    if (req.headers['if-none-match'] === a.etag) return res.writeHead(304, h).end();
    const gz = a.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); if (gz) h['Content-Encoding'] = 'gzip';
    const corpo = gz ? a.gz : a.corpo; h['Content-Length'] = corpo.length;
    res.writeHead(200, h).end(req.method === 'HEAD' ? undefined : corpo);
  }

  if (op.aquecer && lerREC) planilha().catch((e) => console.log('Planilha do Feishu não lida: ' + e.message));

  return http.createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Falha(405, 'só consulta');
      const u = new URL(req.url, 'http://x'), token = String(req.headers.authtoken || '').trim(), agente = req.headers['user-agent'];
      if (u.pathname === '/saude') return responder(req, res, 200, JSON.stringify({ ok: true, ...estado }));
      if (u.pathname === '/api/planilha') {
        await exigirToken(token, agente);
        return responder(req, res, 200, JSON.stringify(lerREC ? await planilha() : { configurada: false, linhas: [] }));
      }
      if (u.pathname.startsWith('/api/jms/')) {
        const caminho = u.pathname.slice('/api/jms/'.length); if (!CONSULTAS.has(caminho)) throw new Falha(404, 'consulta não permitida');
        if (!token) throw new Falha(401, 'falta o token do JMS');
        const r = await jms(caminho, u.searchParams, token, 'monitoringSearch', agente);
        return responder(req, res, r.status, r.texto);
      }
      arquivo(req, res, u.pathname);
    } catch (e) {
      if (!(e instanceof Falha)) console.error('erro inesperado:', e && e.message);
      if (!res.headersSent) responder(req, res, e instanceof Falha ? e.status : 500, JSON.stringify({ erro: e instanceof Falha ? e.message : 'erro no servidor da página' }));
    }
  });
}

module.exports = { criarServidor };
