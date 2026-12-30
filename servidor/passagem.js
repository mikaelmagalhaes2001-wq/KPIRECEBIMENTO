'use strict';
/* PASSAGEM (29/12/2026: "quero o dado pronto ao abrir cada módulo"): a hospedagem não tem disco, e cada publicação trocava o servidor por um de memória vazia: de 5 a 40 minutos relendo o JMS.
   Agora o servidor novo, antes de atender, pede ao que ainda está no ar tudo o que ele já leu, e continua dali. O antigo só sai quando o novo começa a atender, então quem está com a página aberta não percebe.
   Só abre para quem tem o mesmo App Secret: o pedido leva a hora assinada (HMAC) e vale 2 minutos, e cada pedaço vai cifrado (AES-256-GCM) com chave tirada dele. Vai em pedaços pequenos, para não faltar memória em nenhum dos dois.
   Cada parte leva o selo do código que a produziu (sha256 dos arquivos): se a regra mudou na versão nova, aquela parte é descartada e lida de novo; as outras valem.
   Cada pedaço vai comprimido quando os dois lados sabem fazer isso (30/12/2026): eram 68 MB por publicação, e a hospedagem inclui 5 GB por mês.
   Se não há ninguém no ar (o servidor dormia ou caiu), tenta três vezes, em pouco mais de um minuto, e começa do zero, como antes. Cada falha custa uns 40 min de leitura (duas em 29/12/2026): o motivo de cada tentativa fica em /saude. */
const v8 = require('node:v8'), fs = require('node:fs'), zlib = require('node:zlib'), path = require('node:path'), { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } = require('node:crypto');
const VALE = 2 * 60e3, ROTA = '/api/passagem', MAX_QUADRO = 64 * 1024 * 1024, TOQUE = 25e3, VEZES = 3, PRAZO = 100e3, RAIZ = path.join(__dirname, '..'), ACEITA = 'x-passagem-aceita', Z = 1;   // o texto do v8 começa sempre por 0xFF; o comprimido leva 1 na frente
const apertar = (b) => new Promise((ok, no) => zlib.deflateRaw(b, { level: 3 }, (e, z) => (e ? no(e) : ok(Buffer.concat([Buffer.from([Z]), z]))))), abrir = (b) => (b[0] !== Z ? b : new Promise((ok, no) => zlib.inflateRaw(b.subarray(1), { maxOutputLength: 4 * MAX_QUADRO }, (e, x) => (e ? no(e) : ok(x)))));

/** selo de um arquivo com tudo o que ele usa do projeto; so = apenas os arquivos dados; prova = texto que também entra na conta (o resultado de uma regra que mora num arquivo que muda por outros motivos) */
function selo(arqs, { so = false, prova = '' } = {}) {
  const vistos = new Set(), por = (arq) => { if (vistos.has(arq) || !arq.startsWith(RAIZ) || arq.includes('node_modules') || arq === __filename) return; vistos.add(arq); const m = require.cache[arq]; if (m && !so) for (const f of m.children) por(f.id); };
  for (const a of [].concat(arqs)) por(path.join(RAIZ, a)); const h = createHash('sha256').update(process.versions.modules + prova); for (const a of [...vistos].sort()) h.update(path.relative(RAIZ, a) + '\n').update(fs.readFileSync(a)); return h.digest('hex').slice(0, 16);
}
/** cópia que não prende o quadro inteiro na memória */
const solto = (b) => { const c = Buffer.allocUnsafeSlow(b.length); Buffer.from(b.buffer, b.byteOffset, b.length).copy(c); return c; };

/** serve = selos antigos que continuam valendo, quando só mudou o jeito de assinar.
    partes = { nome: { selo, serve?, sair(): iterável de pedaços, entrar(pedaço): pode ser assíncrona, fim?(): a parte veio inteira } } */
function criarPassagem({ segredo, partes, relogio = Date.now, pausa = 2e3 }) {
  const chave = segredo ? createHash('sha256').update('passagem entre servidores ' + segredo).digest() : null, assina = (h) => createHmac('sha256', chave).update('pedido ' + h).digest('hex');
  const fechar = async (x, z) => { const s = v8.serialize(x), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', chave, iv), t = c.update(z && s.length > 500 ? await apertar(s) : s); c.final(); const n = Buffer.alloc(4); n.writeUInt32LE(t.length); return Buffer.concat([n, iv, c.getAuthTag(), t]); };
  function pode(req) { const [h, a] = String(req.headers['x-passagem'] || '').split('.'), d = Number(h); if (!chave || !(Math.abs(relogio() - d) < VALE) || !/^[0-9a-f]{64}$/.test(a || '')) return false; return timingSafeEqual(Buffer.from(a), Buffer.from(assina(h))); }
  /** responde ao servidor novo. false = não é ele */
  async function entregar(req, res) {
    if (!pode(req)) return false; const z = req.headers[ACEITA] === 'z'; res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
    const manda = async (x) => { if (res.destroyed) throw new Error('o servidor novo desistiu'); if (!res.write(await fechar(x, z))) await new Promise((ok) => { const f = () => { res.off('drain', f); res.off('close', f); ok(); }; res.on('drain', f); res.on('close', f); }); await new Promise((ok) => setImmediate(ok)); };   // entre um pedaço e outro, as telas passam
    try { for (const [n, p] of Object.entries(partes)) { for (const x of p.sair()) await manda([n, p.selo, x]); await manda([n, p.selo, null]); } await manda(['fim']); } catch (e) { console.log('Passagem interrompida: ' + e.message); } res.end(); return true;
  }
  /** pede ao servidor que está no ar. Devolve { partes: [nomes que vieram], bytes, ms, tentou? }; partes vazia = não veio nada, e tentou diz por quê, tentativa a tentativa */
  async function receber(url) {
    if (!chave || !url) return null; const t0 = Date.now(), veio = [], ruins = new Set(), tentou = [], cabe = (ms) => AbortSignal.timeout(ms), porque = (e) => String((e && ((e.cause && e.cause.code) || e.code || e.name)) || 'erro').slice(0, 40); let bytes = 0, r = null;
    for (let i = 0; i < VEZES && !r; i++) {
      if (i) await new Promise((ok) => setTimeout(ok, pausa)); let onde = 'saude';   // no ar? E, se está, os dados
      try { const s = await fetch(url + '/saude', { signal: cabe(TOQUE) }); await s.arrayBuffer(); if (!s.ok) throw { code: 'HTTP ' + s.status }; onde = 'dados'; const h = String(relogio()), x = await fetch(url + ROTA, { headers: { 'x-passagem': h + '.' + assina(h), [ACEITA]: 'z' }, signal: cabe(PRAZO) }); if (!x.ok) { await x.arrayBuffer(); throw { code: 'HTTP ' + x.status }; } r = x; }
      catch (e) { tentou.push(onde + ': ' + porque(e)); }
    }
    if (!r) return { partes: veio, bytes, ms: Date.now() - t0, tentou };
    try {
      let l = [], tem = 0; const junta = () => { if (l.length > 1) l = [Buffer.concat(l)]; return l[0] || Buffer.alloc(0); };
      for await (const c of r.body) {
        l.push(Buffer.from(c.buffer, c.byteOffset, c.length)); tem += c.length; bytes += c.length;
        for (;;) {
          if (tem < 32) break; let b = l[0].length >= 4 ? l[0] : junta(); const n = b.readUInt32LE(0); if (n > MAX_QUADRO) throw new Error('quadro grande demais'); if (tem < 32 + n) break; b = junta();
          const d = createDecipheriv('aes-256-gcm', chave, b.subarray(4, 16)); d.setAuthTag(b.subarray(16, 32)); const t = d.update(b.subarray(32, 32 + n)); d.final(); const [nome, s, x] = v8.deserialize(await abrir(t)); l = [b.subarray(32 + n)]; tem -= 32 + n;
          const p = partes[nome]; if (!p || (p.selo !== s && !(p.serve || []).includes(s)) || ruins.has(nome)) continue;
          try { if (x !== null) await p.entrar(x); else { if (p.fim) await p.fim(); veio.push(nome); } } catch (e) { ruins.add(nome); console.log(`Passagem: a parte ${nome} não entrou (${e.message}) e será lida de novo`); }
        }
      }
    } catch (e) { tentou.push('no meio: ' + porque(e)); console.log('Passagem incompleta: ' + e.message); }
    return { partes: veio, bytes, ms: Date.now() - t0, ...(tentou.length && { tentou }) };
  }
  return { entregar, receber };
}
/** um Map em pedaços de até n itens */
function* emPedacos(m, n, f = (x) => x) { let l = []; for (const x of m) { l.push(f(x)); if (l.length >= n) { yield l; l = []; } } if (l.length) yield l; }
module.exports = { criarPassagem, selo, solto, emPedacos, ROTA };
