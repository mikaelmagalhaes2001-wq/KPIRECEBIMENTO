'use strict';
/* Viagens já lidas do JMS, guardadas neste navegador (IndexedDB) para os meses não serem lidos de novo a cada visita.
   Chaves: 'v:<ID>' = viagem (null = não é do recebimento) e 'meses' = { 'AAAA-MM': { em, falhas } }. */
(function (root) {
  let banco = null;
  const abrir = () => banco || (banco = new Promise((ok, no) => {
    const r = indexedDB.open('kpi-recebimento', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('v'); r.onsuccess = () => ok(r.result); r.onerror = () => { banco = null; no(r.error); };
  }));
  const usar = async (modo, f) => { const t = (await abrir()).transaction('v', modo), r = f(t.objectStore('v')); return new Promise((ok, no) => { t.oncomplete = () => ok(r); t.onerror = t.onabort = () => no(t.error || new Error('este navegador não deixou guardar')); }); };
  root.Memoria = {
    async tudo() { const [k, v] = await usar('readonly', (l) => [l.getAllKeys(), l.getAll()]); return k.result.map((x, i) => [x, v.result[i]]); },
    gravar: (pares) => usar('readwrite', (l) => { for (const [k, v] of pares) l.put(v, k); }),
    limpar: () => usar('readwrite', (l) => { l.clear(); }),
    apagar: (chaves) => usar('readwrite', (l) => { for (const k of chaves) l.delete(k); })
  };
})(window);
