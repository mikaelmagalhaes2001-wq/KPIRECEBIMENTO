'use strict';
/* Token do JMS colado à mão, guardado só neste navegador: { valor, em }. Vale para todas as páginas deste endereço: colado, trocado, apagado ou recusado
   em uma, as outras abas ficam sabendo na hora. */
(function (root) {
  const CHAVE = 'kpi-recebimento.tokenJms', RUIM = 'kpi-recebimento.tokenRuim', trocas = [], estados = [];
  const chamar = (l) => l.forEach((f) => f());
  const T = root.TokenJms = {
    CHAVE,
    /** tira aspas, espaços e o "authtoken:" que às vezes vêm junto na cópia */
    limpa: (s) => String(s || '').trim().replace(/^["']+|["']+$/g, '').replace(/^\s*authtoken\s*[:=]?\s*/i, '').replace(/^["']+|["']+$/g, '').trim(),
    ler() { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch (_) { return null; } },
    guardar(valor) { localStorage.removeItem(RUIM); localStorage.setItem(CHAVE, JSON.stringify({ valor, em: Date.now() })); chamar(estados); },
    apagar() { localStorage.removeItem(CHAVE); localStorage.removeItem(RUIM); chamar(estados); },
    /** falta | vencido (o JMS recusou o que está guardado) | ok */
    estado() { const t = T.ler(); return !t ? 'falta' : localStorage.getItem(RUIM) === String(t.em) ? 'vencido' : 'ok'; },
    /** o JMS recusou ou aceitou este token: vale para o menu de todas as abas */
    recusado(valor) { const t = T.ler(); if (t && t.valor === valor && T.estado() === 'ok') { localStorage.setItem(RUIM, String(t.em)); chamar(estados); } },
    valeu(valor) { const t = T.ler(); if (t && t.valor === valor && T.estado() === 'vencido') { localStorage.removeItem(RUIM); chamar(estados); } },
    /** f() quando o token muda por fora da página: em outra aba ou pelo menu */
    aoMudar: (f) => trocas.push(f), trocou: () => chamar(trocas),
    /** f() quando muda o estado, aqui ou em outra aba */
    aoEstado: (f) => estados.push(f)
  };
  root.addEventListener('storage', (e) => { if (!e.key || e.key === CHAVE) { chamar(trocas); chamar(estados); } else if (e.key === RUIM) chamar(estados); });
})(window);
