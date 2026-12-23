'use strict';
/* Token do JMS colado à mão, guardado só neste navegador: { valor, em }. Vale para todas as páginas deste endereço. */
(function (root) {
  const CHAVE = 'kpi-recebimento.tokenJms';
  root.TokenJms = {
    /** tira aspas, espaços e o "authtoken:" que às vezes vêm junto na cópia */
    limpa: (s) => String(s || '').trim().replace(/^["']+|["']+$/g, '').replace(/^\s*authtoken\s*[:=]?\s*/i, '').replace(/^["']+|["']+$/g, '').trim(),
    ler() { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch (_) { return null; } },
    guardar(valor) { localStorage.setItem(CHAVE, JSON.stringify({ valor, em: Date.now() })); },
    apagar() { localStorage.removeItem(CHAVE); }
  };
})(window);
