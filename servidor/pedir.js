'use strict';
/* PEDIDO DIRETO: o mesmo que o fetch faz para uma consulta, gastando bem menos processador. O fetch do Node passa a resposta por várias camadas de fluxo; numa página de bipes (100 linhas, 160 KB) isso custava 2,2 ms, e o pedido direto
   custa 0,85 (29/12/2026). A hospedagem grátis dá 15% de um núcleo, e o servidor lê milhares de páginas por dia: é o que mais pesa.
   Conexões ficam abertas entre um pedido e outro. Não segue redirecionamento. Só para consultas: se a conexão guardada já tinha sido fechada do outro lado, o pedido é refeito uma vez. */
const http = require('node:http'), https = require('node:https'), zlib = require('node:zlib');
const NA_HORA = 256 * 1024, opcoes = { keepAlive: true, maxSockets: 64, maxFreeSockets: 32, scheduling: 'lifo', ...(process.env.NODE_USE_ENV_PROXY === '1' && { proxyEnv: process.env }) }, agentes = { 'http:': new http.Agent(opcoes), 'https:': new https.Agent(opcoes) };
/** quem quer saber quanto sai (gasto.js): f(servidor, bytes que foram, bytes que voltaram, conexão nova?, de quem é o pedido); quem() é perguntado na hora em que ele nasce */
let olhos = null, dono = () => ''; const observar = (f, quem) => { olhos = f; dono = quem || (() => ''); };
const erro = (nome, msg, causa) => Object.assign(new Error(msg), { name: nome, causa });

function abrir(tipo, b) {
  if (!b.length || !tipo || tipo === 'identity') return b; const [curta, longa] = { gzip: [zlib.gunzipSync, zlib.gunzip], br: [zlib.brotliDecompressSync, zlib.brotliDecompress], deflate: [zlib.inflateSync, zlib.inflate] }[tipo] || []; if (!curta) throw erro('Error', 'resposta em formato desconhecido');
  return b.length <= NA_HORA ? curta(b) : new Promise((ok, nao) => longa(b, (e, x) => (e ? nao(e) : ok(x))));   // resposta pequena: abrir na hora sai mais barato que mandar para outra linha de execução
}

/** pedir(endereço, { method, headers, body, prazo: ms }) -> { status, headers, texto }. Passou do prazo: erro com name 'TimeoutError' */
function pedir(endereco, { method = 'GET', headers = {}, body, prazo = 55e3 } = {}, denovo = true) {
  const u = new URL(endereco), corpo = body === undefined ? null : Buffer.from(body);
  return new Promise((ok, nao) => {
    let fim = false, volta = 0; const meu = dono(), acabar = (f, x) => { if (fim) return; fim = true; clearTimeout(relogio); if (olhos) olhos(u.hostname, (q._header ? q._header.length : 400) + (corpo ? corpo.length : 0), volta, !q.reusedSocket, meu); f(x); };
    const q = (u.protocol === 'http:' ? http : https).request(u, { method, agent: agentes[u.protocol], headers: { 'Accept-Encoding': 'gzip, deflate, br', Accept: '*/*', ...headers, ...(corpo && { 'Content-Length': corpo.length }) } }, (r) => {
      const l = []; r.on('data', (c) => { volta += c.length; l.push(c); }); r.on('error', (e) => acabar(nao, e)); r.on('aborted', () => acabar(nao, erro('Error', 'a resposta parou no meio')));
      r.on('end', async () => { try { const b = await abrir(String(r.headers['content-encoding'] || '').trim().toLowerCase(), l.length === 1 ? l[0] : Buffer.concat(l)); acabar(ok, { status: r.statusCode, headers: r.headers, texto: b.toString('utf8') }); } catch (e) { acabar(nao, e); } });
    });
    const relogio = setTimeout(() => { acabar(nao, erro('TimeoutError', 'passou do prazo')); q.destroy(); }, prazo);
    q.on('error', (e) => { if (!fim && denovo && q.reusedSocket && (e.code === 'ECONNRESET' || e.code === 'EPIPE')) { fim = true; clearTimeout(relogio); pedir(endereco, { method, headers, body, prazo }, false).then(ok, nao); } else acabar(nao, e); });
    q.end(corpo || undefined);
  });
}
module.exports = { pedir, observar };
