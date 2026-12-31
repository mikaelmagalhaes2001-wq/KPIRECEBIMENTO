'use strict';
/* SÓ O QUE MUDOU (30/12/2026: a hospedagem inclui 5 GB de saída por mês). As telas perguntam ao servidor a cada poucos segundos, e a resposta quase sempre é a anterior com alguns números trocados: uma aba do Início aberta o dia inteiro baixava 230 MB.
   Esta página guarda o último texto de cada consulta e diz ao servidor qual tem (x-tenho). Ele responde só com a diferença (x-dif) e aqui o texto inteiro é remontado e conferido pelo resumo: quem pediu recebe a resposta completa, sem saber de nada.
   Aba escondida há mais de 5 minutos não pergunta: ao voltar, pergunta na hora. E, com a hospedagem perto do limite do mês, o servidor pede calma (x-calma) e as perguntas repetidas ficam mais espaçadas.
   A conta da diferença (dif, montar, resumo) é a mesma no servidor, servidor/dif.js. */
(function (root, api) { if (typeof module === 'object' && module.exports) module.exports = api; else api.ligar(root); })(typeof self === 'undefined' ? globalThis : self, (() => {
  const N = 16, VALE = 24, PERTO = 600;
  /** resumo de um texto (cyrb53): 53 bits, em base 36 */
  function resumo(t) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); }
  /** corta em vírgula, chave e colchete */
  const corte = (c) => c === 44 || c === 123 || c === 91;
  /** o que transforma o texto a em b: [início, tamanho, …] copia de a; texto entra como está */
  function dif(a, b) {
    const onde = new Map(), out = []; for (let i = 0; i + N <= a.length; i++) if (!i || corte(a.charCodeAt(i - 1))) { const k = a.substr(i, N); if (!onde.has(k)) onde.set(k, i); }
    let feito = 0, p = 0, q = 0;   // feito: até onde b já saiu; q: onde a última cópia parou em a
    while (p + N <= b.length) {
      const k = b.substr(p, N); let s = a.startsWith(k, q) ? q : a.slice(q, q + PERTO).indexOf(k); if (s >= 0 && s < q) s += q; else if (s === -1) s = onde.has(k) ? onde.get(k) : -1;   // perto de onde parou, ou em qualquer lugar
      let n = 0, i = p; if (s >= 0) { n = N; while (i + n < b.length && s + n < a.length && a.charCodeAt(s + n) === b.charCodeAt(i + n)) n++; while (i > feito && s > 0 && a.charCodeAt(s - 1) === b.charCodeAt(i - 1)) { i--; s--; n++; } }
      if (n >= VALE) { if (i > feito) out.push(b.slice(feito, i)); out.push(s, n); p = feito = i + n; q = s + n; } else { p++; while (p < b.length && !corte(b.charCodeAt(p - 1))) p++; }
    }
    if (feito < b.length) out.push(b.slice(feito)); return out;
  }
  const montar = (a, l) => { let t = ''; for (let i = 0; i < l.length; i++) t += typeof l[i] === 'string' ? l[i] : a.substr(l[i], l[++i]); return t; };

  /** troca o fetch da página: nada muda para quem chama */
  function ligar(w) {
    const cru = w.fetch.bind(w), daqui = (a) => { try { return typeof a === 'string' && new URL(a, w.location.href).origin === w.location.origin; } catch (_) { return false; } };
    /** toda pergunta ao servidor diz que vem de uma página com esta economia: aba aberta antes dela tem cota (servidor/antigas.js) */
    const direto = (a, op = {}) => { if (!daqui(a)) return cru(a, op); const h = new w.Headers(op.headers || {}), C = w.ContaDia; h.set('x-rede', '1'); if (C) h.set('x-conta', C.k); return cru(a, { ...op, headers: h }).then((r) => { const c = C && r.headers.get('x-conta'); if (c) C.por(c); versao(r.headers.get('x-versao')); return r; }); };
    /* PUBLICOU, RECARREGOU (pedido de 31/12/2026): toda resposta diz a versão do site que está no ar (x-versao), e a página sabe a dela (<meta name="versao">, posta pelo servidor). Mudou: a página se recarrega sozinha.
       Espera só não atrapalhar: janela aberta, ou alguém escrevendo há menos de um minuto. Na troca de servidores os dois atendem por instantes: a mesma versão não recarrega duas vezes em 30 s */
    let nova = '', relogio = 0, mexeu = 0; const minha = w.document && w.document.querySelector ? (w.document.querySelector('meta[name="versao"]') || {}).content || '' : '';
    function versao(v) { if (!v || !minha) return; nova = v === minha ? '' : v; if (nova && !relogio) { relogio = w.setInterval(recarregar, 2e3); recarregar(); } }
    function recarregar() {
      if (!nova) { w.clearInterval(relogio); relogio = 0; return; } const d = w.document, a = d.activeElement, escreve = a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value && !/^(checkbox|radio|button|date)$/.test(a.type); if (d.querySelector('dialog[open]') || Date.now() - mexeu < (escreve ? 60e3 : 3e3)) return;
      try { const [v, em] = (w.sessionStorage.getItem('recarga') || '|0').split('|'); if (v === nova && Date.now() - em < 30e3) return; w.sessionStorage.setItem('recarga', nova + '|' + Date.now()); } catch (_) { /* aparelho que não guarda */ } w.clearInterval(relogio); relogio = 0; w.location.reload();
    }
    if (minha) for (const e of ['keydown', 'pointerdown']) w.document.addEventListener(e, () => { mexeu = Date.now(); }, true);
    const tenho = new Map(), ultima = new Map(), indo = new Map(), MIN = 1500, ESCONDIDA = 5 * 60e3, FORA = /^(v|o|desde|serie|total)$/; let calma = 1, sumiu = 0;
    const doc = w.document || { addEventListener() {}, removeEventListener() {}, hidden: false };   // no Worker da Produtividade não há documento
    doc.addEventListener('visibilitychange', () => { sumiu = doc.hidden ? Date.now() : 0; }); const naTv = /^\/tv-/.test(w.location.pathname);   // a TV fala mesmo atrás de outra janela
    const esperar = (ms, sinal, volta) => new Promise((ok, nao) => { let t = 0; const fim = () => { clearTimeout(t); doc.removeEventListener('visibilitychange', ve); if (sinal) sinal.removeEventListener('abort', cai); }, ve = () => { if (volta && !doc.hidden) { fim(); ok(); } }, cai = () => { fim(); nao(sinal.reason); }; if (sinal) { if (sinal.aborted) return nao(sinal.reason); sinal.addEventListener('abort', cai); } if (volta) doc.addEventListener('visibilitychange', ve); if (ms !== Infinity) t = setTimeout(() => { fim(); ok(); }, ms); });
    const resposta = (t) => new w.Response(t, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
    /** de quanto em quanto tempo o servidor está lendo, para a tela dizer: 30 s, ou mais quando ele economiza a saída da hospedagem */
    w.ritmoDaLeitura = () => (calma <= 1.2 ? '30 s' : 30 * calma < 75 ? '1 min' : Math.ceil(calma / 2) + ' min');
    /** duas partes da página pedindo a mesma coisa ao mesmo tempo: um pedido só */
    w.fetch = function (alvo, op = {}) {
      if (typeof alvo !== 'string' || (op.method && op.method !== 'GET')) return pedir(alvo, op); if (indo.has(alvo)) return indo.get(alvo).then((r) => (r.ok ? r.clone() : pedir(alvo, op)), () => pedir(alvo, op));
      const p = pedir(alvo, op); indo.set(alvo, p); const fim = () => { if (indo.get(alvo) === p) indo.delete(alvo); }; p.then(fim, fim); return p.then((r) => (r.ok ? r.clone() : r));
    };
    async function pedir(alvo, op) {
      const u = typeof alvo === 'string' ? new URL(alvo, w.location.href) : null; if (!u || u.origin !== w.location.origin || !u.pathname.startsWith('/api/') || /^\/api\/(tv\/)?token$/.test(u.pathname) || (u.pathname === '/api/pronto/exp' && !u.searchParams.has('leve'))) return direto(alvo, op);
      const get = !op.method || op.method === 'GET'; if (!get && u.pathname !== '/api/curva') return direto(alvo, op); let corpo = ''; if (!get) { try { const j = JSON.parse(op.body); corpo = [j.de, j.ate].join(); } catch (_) { /* sem período */ } } for (const k of [...u.searchParams.keys()]) if (FORA.test(k)) u.searchParams.delete(k);
      const k = (op.method || 'GET') + u.pathname + u.search + corpo, antes = ultima.get(k);
      if (get && antes) { if (!naTv && sumiu && Date.now() - sumiu > ESCONDIDA) await esperar(Infinity, op.signal, true); else if (calma > 1) { const falta = Math.min(10 * 60e3, 10e3 * calma) - (Date.now() - antes); if (falta > 0) await esperar(falta, op.signal, false); } }
      ultima.set(k, Date.now()); const g = tenho.get(k), h = new w.Headers(op.headers || {}); h.set('x-tenho', g ? g.h : '-'); op = { ...op, credentials: 'same-origin' }; const r = await direto(alvo, { ...op, headers: h }); calma = Number(r.headers.get('x-calma')) || 1; if (!r.ok) return r;
      let t = await r.text(); const pedaco = !!r.headers.get('x-dif'); if (pedaco) { try { t = g && g.h === h.get('x-tenho') ? montar(g.t, JSON.parse(t)) : ''; } catch (_) { t = ''; } if (resumo(t) !== r.headers.get('x-dif')) { tenho.delete(k); h.set('x-tenho', '-'); const de = await direto(alvo, { ...op, headers: h }); if (!de.ok) return de; t = await de.text(); } }
      /* a TV e a Composição não repetem a parte que não mudou: a resposta curta não toma o lugar da inteira, ou a próxima inteira viria toda de novo */
      if (t.length >= MIN && !(pedaco && g && t.length < 0.8 * g.t.length)) { tenho.delete(k); tenho.set(k, { t, h: resumo(t) }); let soma = 0; for (const [x, y] of [...tenho].reverse()) { soma += y.t.length; if (soma > 24e6) tenho.delete(x); } }
      if (t.slice(0, 400).includes('"pronta":false')) ultima.delete(k);   // ainda lendo: a página acompanha o andamento sem esperar a vez
      return resposta(t);
    }
  }
  return { dif, montar, resumo, ligar };
})());
