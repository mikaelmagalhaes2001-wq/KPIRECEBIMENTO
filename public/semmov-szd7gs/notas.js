'use strict';
/* Nome do produto pela NOTA FISCAL: troca o nome do JMS pelo(s) xProd da NF-e, pela chave de acesso.
   - Consulta automática: consultadanfe.com, pelo servidor da página (mês corrente e, até o dia 14, o anterior), 1 por segundo (limite do serviço: 60/min).
   - Tudo que já foi lido fica guardado neste navegador para sempre: rodando todo dia, o histórico cobre 90 dias ou mais.
   - XML da nota (qualquer data) pode ser importado. */
(function (root) {
  const API = '/api/nota';
  const limpa = (s) => String(s || '').replace(/[\s.\-\/]/g, '').toUpperCase();
  function dvOk(c) {
    if (!/^[0-9A-Z]{44}$/.test(c)) return false;
    let soma = 0, peso = 2;
    for (let i = 42; i >= 0; i--) { soma += (c.charCodeAt(i) - 48) * peso; peso = peso === 9 ? 2 : peso + 1; }
    const r = soma % 11; return String(r < 2 ? 0 : 11 - r) === c[43];
  }
  /** só NF-e (modelo 55) com dígito verificador certo pode ser consultada pela chave */
  const ehNFe = (c) => dvOk(c) && c.slice(20, 22) === '55';
  function naJanela(c, hoje = new Date()) {
    const nota = +c.slice(2, 4) * 12 + (+c.slice(4, 6) - 1), atual = (hoje.getFullYear() % 100) * 12 + hoje.getMonth();
    return nota === atual || (nota === atual - 1 && hoje.getDate() < 15);
  }
  function lerXml(texto) {
    const limpo = String(texto).replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;');
    const doc = new DOMParser().parseFromString(limpo, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) return null;
    const inf = doc.getElementsByTagNameNS('*', 'infNFe')[0]; if (!inf) return null;
    const chave = (inf.getAttribute('Id') || '').replace(/^NFe/, '');
    // um registro por item (det) da nota: nome, quantidade, valor unitário e valor do produto
    const um = (no, tag) => { const e = no.getElementsByTagNameNS('*', tag)[0]; return e ? e.textContent.trim() : ''; };
    const num = (v) => (v === '' || isNaN(Number(v)) ? '' : Number(v));
    const itens = Array.from(inf.getElementsByTagNameNS('*', 'prod')).map((p) => ({ nome: um(p, 'xProd'), qtd: num(um(p, 'qCom')), unit: num(um(p, 'vUnCom')), total: num(um(p, 'vProd')) })).filter((i) => i.nome);
    const nomes = itens.map((i) => i.nome);
    return chave && nomes.length ? { chave, produto: Array.from(new Set(nomes)).join(' | '), itens } : null;
  }

  // banco do navegador (IndexedDB): chave da nota -> { produto, itens }
  let aberto = null;
  const banco = () => aberto || (aberto = new Promise((ok, no) => {
    const p = indexedDB.open('semmov', 1); p.onupgradeneeded = () => p.result.createObjectStore('notas');
    p.onsuccess = () => ok(p.result); p.onerror = () => { aberto = null; no(new Error('o navegador não deixou guardar as notas')); };
  }));
  const fim = (t) => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('falha ao guardar as notas')); });
  async function guardadas(chaves) {
    const t = (await banco()).transaction('notas'), loja = t.objectStore('notas'), m = new Map(), pronto = fim(t);
    for (const c of chaves) { const p = loja.get(c); p.onsuccess = () => { if (p.result) m.set(c, p.result); }; }
    await pronto; return m;
  }
  async function guardar(nota) { const t = (await banco()).transaction('notas', 'readwrite'); t.objectStore('notas').put({ produto: nota.produto, itens: nota.itens }, nota.chave); await fim(t); }

  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  /** consulta uma a uma, guardando na hora. Para quando o serviço impõe limite longo ou cai 10 vezes seguidas. */
  async function consultar(chaves, { token, sinal, aoAndar, pausa = 1100 } = {}) {
    const achadas = new Map(); let falhas = 0, parou = '';
    for (let i = 0; i < chaves.length && !(sinal && sinal.aborted); i++) {
      const chave = chaves[i]; if (aoAndar) aoAndar(i, chaves.length, achadas.size);
      try {
        const r = await fetch(API, { method: 'POST', headers: { authToken: token, 'Content-Type': 'application/json' }, credentials: 'omit', cache: 'no-store', body: JSON.stringify({ chave }), signal: sinal });
        if (r.status === 401) { parou = 'o token do JMS venceu no meio da leitura'; break; }
        if (r.status === 429) {
          const s = parseInt(r.headers.get('Retry-After') || '30', 10), cod = r.headers.get('X-Error-Code') || '';
          if (s > 90 || /cota/.test(cod)) { parou = 'limite diário do serviço de consulta'; break; }
          await espera((s + 1) * 1000); i--; continue;
        }
        const j = r.status === 200 ? await r.json() : null;
        const nota = j && j.xml_base64 ? lerXml(new TextDecoder().decode(Uint8Array.from(atob(j.xml_base64), (c) => c.charCodeAt(0)))) : null;
        if (nota) { achadas.set(chave, nota); await guardar({ ...nota, chave }); falhas = 0; }
        else if (r.status >= 500) falhas++; else falhas = 0;
      } catch (e) { if (sinal && sinal.aborted) break; falhas++; }
      if (falhas >= 10) { parou = 'serviço de consulta fora do ar ou sem conexão'; break; }
      await espera(pausa);
    }
    return { achadas, parou };
  }
  root.Notas = { dvOk, ehNFe, naJanela, lerXml, guardadas, guardar, consultar, limpa };
})(typeof globalThis !== 'undefined' ? globalThis : this);
