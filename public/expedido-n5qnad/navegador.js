'use strict';
/* O que a extensão pedia ao Chrome, feito com o que uma página tem: gravação (IndexedDB, valendo entre as abas), voz e notificação. */
(function (root) {
  // ---------- gravação ----------
  const canal = new BroadcastChannel('expedido-cge'), ouvintes = [];
  let banco = null;
  const abrir = () => banco || (banco = new Promise((ok, no) => {
    const r = indexedDB.open('expedido-cge', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('v');
    r.onsuccess = () => ok(r.result); r.onerror = () => { banco = null; no(r.error); };
  }));
  const usar = async (modo, f) => { const t = (await abrir()).transaction('v', modo), r = f(t.objectStore('v')); return new Promise((ok, no) => { t.oncomplete = () => ok(r); t.onerror = t.onabort = () => no(t.error || new Error('este navegador não deixou guardar os dados')); }); };
  const contar = (o) => ouvintes.forEach((f) => f(o));
  canal.onmessage = (e) => contar(e.data);
  root.Guarda = {
    /** tudo o que está guardado: { chave: valor } */
    async tudo() { const [k, v] = await usar('readonly', (l) => [l.getAllKeys(), l.getAll()]); return Object.fromEntries(k.result.map((x, i) => [x, v.result[i]])); },
    /** só uma chave */
    async uma(k) { return (await usar('readonly', (l) => l.get(k))).result; },
    async gravar(o) {
      await usar('readwrite', (l) => { for (const k in o) l.put(o[k], k); });
      const leves = Object.fromEntries(Object.entries(o).filter(([k]) => !/^[vc]:/.test(k))); if (Object.keys(leves).length) { canal.postMessage(leves); contar(leves); }   // as viagens lidas são grandes e cada aba lê as suas
    },
    apagar: (lista) => usar('readwrite', (l) => { for (const k of lista) l.delete(k); }),
    /** f({ chave: valor }) quando esta aba ou outra grava */
    ouvir: (f) => ouvintes.push(f)
  };

  // ---------- voz ----------
  const fala = root.speechSynthesis; let atual = null;   // guardada: sem isso o Chrome pode descartar a frase no meio, sem avisar que acabou
  root.Voz = {
    /** fala e espera terminar */
    falar: (frase) => new Promise((ok) => {
      if (!fala || !root.SpeechSynthesisUtterance) return ok();
      const u = atual = new SpeechSynthesisUtterance(frase), voz = fala.getVoices().find((v) => /^pt[-_]BR$/i.test(v.lang));
      u.lang = 'pt-BR'; u.rate = 0.95; if (voz) u.voice = voz;
      u.onend = u.onerror = () => { if (atual === u) atual = null; ok(); };
      fala.speak(u);
    }),
    parar() { if (fala) fala.cancel(); }
  };
  if (fala) fala.getVoices();   // a primeira chamada só manda carregar a lista

  // ---------- notificação ----------
  const abertas = new Map(), pode = () => 'Notification' in root && Notification.permission === 'granted';
  root.Aviso = {
    /** o navegador só deixa perguntar depois de um clique */
    pedir() { if ('Notification' in root && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); },
    mostrar(id, titulo, texto) {
      root.Aviso.fechar(id); if (!pode()) return;
      try { const n = new Notification(titulo, { body: texto, tag: id, icon: '/icons/icon128.png', requireInteraction: true }); n.onclick = () => { root.focus(); n.close(); }; abertas.set(id, n); } catch (_) { /* celular: a página não pode criar; o quadro na tela continua */ }
    },
    fechar(id) { const n = abertas.get(id); if (n) { abertas.delete(id); n.close(); } }
  };
})(window);
