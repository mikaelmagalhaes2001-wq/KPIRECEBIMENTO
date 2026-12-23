// Gravação no próprio navegador (IndexedDB), dividida entre a tela e o motor, com aviso de quem mudou o quê.
const Guarda = (() => {
  const canal = new BroadcastChannel('produtividade-cge');
  let banco;
  const abrir = () => banco || (banco = new Promise((ok, no) => {
    const r = indexedDB.open('produtividade-cge', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('v');
    r.onsuccess = () => ok(r.result); r.onerror = () => { banco = null; no(r.error); };
  }));
  const espera = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const faixa = (p) => IDBKeyRange.bound(p, p + '\uffff');
  const loja = async (modo) => (await abrir()).transaction('v', modo).objectStore('v');
  const fechar = (l) => new Promise((ok, no) => { const t = l.transaction; t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('gravação interrompida')); });
  return {
    ler: async (chave) => espera((await loja('readonly')).get(chave)),
    chaves: async (prefixo) => espera((await loja('readonly')).getAllKeys(faixa(prefixo))),
    varios: async (prefixo) => espera((await loja('readonly')).getAll(faixa(prefixo))),
    async gravar(o) { const l = await loja('readwrite'), fim = fechar(l); for (const k in o) l.put(o[k], k); await fim; canal.postMessage({ mudou: Object.keys(o) }); },
    async apagar(lista) { if (!lista.length) return; const l = await loja('readwrite'), fim = fechar(l); for (const k of lista) l.delete(k); await fim; },
    /** recado que não precisa ficar gravado (barra de progresso) */
    avisar: (o) => canal.postMessage(o),
    ouvir: (f) => canal.addEventListener('message', (e) => f(e.data))
  };
})();
