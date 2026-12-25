'use strict';
/* Todas as páginas com viagens inventadas, para ver as telas sem JMS, Feishu, Techis nem Mapbox: npm run simulado.
   KPI e Expedido usam um JMS de mentira e a TV outro; daqui para fora é um endereço só, como no ar. */
const http = require('node:http'), { criarServidor } = require('../servidor/app.js'), { subir, TOKEN, SEGREDO } = require('./falso.js'), { subirTv } = require('./falsotv.js');
const CHAVE = 'chave-inventada-da-tv', ouvir = (s, porta) => new Promise((ok) => s.listen(porta || 0, '127.0.0.1', () => ok(s.address().port)));
async function simular({ porta, viagens = 1150, passo = 20, semTechis = false } = {}) {
  const expurgo = [['ID ou pacote', 'Motivo', 'Quem decidiu'], ['TESTE00003', 'Caminhão quebrou na estrada', 'Coordenação'], ['TESTE00009', 'Lacre lançado errado na origem', 'Coordenação']];
  const f = await subir(viagens, passo, true, expurgo), t = await subirTv(), kpi = criarServidor({ jms: f.url, feishu: f.url, appId: 'app', secret: SEGREDO, planilha: 'https://x/sheets/abc', chaveTv: CHAVE, techis: f.url, usuarioTechis: semTechis ? '' : 'techis', senhaTechis: SEGREDO }), tv = criarServidor(Object.assign({ chaveTv: CHAVE }, t.op)), pKpi = await ouvir(kpi), pTv = await ouvir(tv);
  const frente = http.createServer(async (req, res) => {
    if (req.url === '/api/token' && req.method === 'POST') { const ps = []; for await (const x of req) ps.push(x); await fetch('http://127.0.0.1:' + pKpi + req.url, { method: 'POST', body: Buffer.concat(ps) }); const r = await fetch('http://127.0.0.1:' + pTv + req.url, { method: 'POST', body: Buffer.concat(ps) }); return res.writeHead(r.status, { 'Content-Type': 'application/json', ...(r.headers.get('set-cookie') && { 'Set-Cookie': r.headers.get('set-cookie') }) }).end(await r.text()); }   // aqui são dois servidores: o token vai para os dois
    const p = http.request({ port: /^\/api\/t(v\/|oken)/.test(req.url) ? pTv : pKpi, host: '127.0.0.1', path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); p.on('error', () => res.writeHead(502).end()); req.pipe(p);
  }), url = 'http://localhost:' + await ouvir(frente, porta);
  return { url, falso: f, falsoTv: t, fechar() { f.fechar(); t.fechar(); for (const s of [kpi, tv, frente]) { s.closeAllConnections(); s.close(); } } };
}
module.exports = { simular, TOKEN };
if (require.main === module) simular({ porta: Number(process.env.PORT) || 3000, viagens: Number(process.env.VIAGENS) || undefined, passo: Number(process.env.PASSO) || undefined, semTechis: !!process.env.SEM_TECHIS })
  .then(({ url }) => console.log(`Dados inventados em ${url} · token: ${TOKEN}`));
