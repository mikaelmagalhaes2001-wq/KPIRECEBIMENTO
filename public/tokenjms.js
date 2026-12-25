'use strict';
/* Token do JMS: um só para o sistema inteiro. Alguém cola, o servidor confere, guarda e usa para todos (servidor/cofre.js). Aqui fica só se ele existe e desde quando:
   o valor nunca vem para a página. As consultas vão com authToken "sistema" e o servidor põe o verdadeiro. Serve a todas as abas deste endereço. */
(function (root) {
  const CHAVE = 'kpi-recebimento.tokenJms', RUIM = 'kpi-recebimento.tokenRuim', SISTEMA = 'sistema', trocas = [], estados = [], RAPIDO = 8e3, LENTO = 5 * 60e3;
  const chamar = (l) => l.forEach((f) => f()), bruto = () => { try { return JSON.parse(localStorage.getItem(CHAVE)); } catch (_) { return null; } };
  let pronto = false, indo = null, relogio = null, falta = 'falta', quantos = 0;
  /** antigo = token que esta página guardava antes de ele ser do sistema: é entregue ao servidor uma vez, para somar aos dos outros, e sai daqui */
  const antigo = () => { const t = bruto(); return t && t.valor && t.valor !== SISTEMA ? t.valor : ''; };
  async function pedir(valor) {
    let r, j; try { r = await fetch('/api/token', Object.assign({ cache: 'no-store', signal: AbortSignal.timeout(70e3) }, valor ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: valor }) } : {})); j = await r.json(); } catch (_) { throw new Error('o servidor da página não respondeu'); }
    if (r.ok) return j; throw Object.assign(new Error(r.status === 401 ? 'o JMS recusou o token: está vencido ou foi copiado incompleto' : j.erro || 'o servidor da página respondeu ' + r.status), { status: r.status });
  }
  /** guarda o que o servidor disse e avisa quem precisa: trocas quando passa a haver token (ou um novo), estados quando a situação muda */
  function valer(j) {
    const antes = T.estado(), tinha = quantos, t = T.ler(), novo = j.estado === 'ok' && (!t || t.em !== j.em || antes !== 'ok'); pronto = true; falta = j.estado === 'vencido' ? 'vencido' : 'falta'; quantos = j.n || 0;
    if (j.estado === 'ok') { localStorage.removeItem(RUIM); if (!t || t.em !== j.em) localStorage.setItem(CHAVE, JSON.stringify({ valor: SISTEMA, em: j.em })); } else if (t) localStorage.setItem(RUIM, String(t.em));
    if (novo) chamar(trocas); if (novo || antes !== T.estado() || tinha !== quantos) chamar(estados);
  }
  /** pergunta ao servidor se o sistema tem token. Sem ele, pergunta de novo a cada poucos segundos: assim que alguém colar, todas as telas abrem sozinhas */
  function conferir() {
    if (!indo) indo = (async () => {
      let j = await pedir(); const v = antigo();
      if (v) { try { j = await pedir(v); } catch (e) { if (e.status !== 401) throw e; } localStorage.removeItem(CHAVE); localStorage.removeItem(RUIM); }
      valer(j);
    })().catch(() => { if (!pronto) chamar(estados); }).finally(() => { indo = null; clearTimeout(relogio); relogio = setTimeout(conferir, T.estado() === 'ok' ? LENTO : RAPIDO); });
    return indo;
  }
  const T = root.TokenJms = {
    CHAVE,
    /** tira aspas, espaços e o "authtoken:" que às vezes vêm junto na cópia */
    limpa: (s) => String(s || '').trim().replace(/^["']+|["']+$/g, '').replace(/^\s*authtoken\s*[:=]?\s*/i, '').replace(/^["']+|["']+$/g, '').trim(),
    /** { valor: 'sistema', em } ou null */
    ler() { const t = bruto(); return t && t.valor === SISTEMA ? t : null; },
    /** quantos tokens que valem o sistema tem: cada pessoa cola o seu, e um entra no lugar do outro quando vence */
    quantos: () => quantos,
    /** cola um token novo para todos; estoura com o motivo se o JMS não aceitar */
    async guardar(valor) { valer(await pedir(valor)); },
    /** ok | vencido (o JMS recusou o que havia) | falta | lendo (o servidor ainda não respondeu) */
    estado() { const t = T.ler(); return t && localStorage.getItem(RUIM) !== String(t.em) ? 'ok' : t && !pronto ? 'vencido' : pronto ? falta : 'lendo'; },
    /** uma consulta foi recusada: o servidor já tentou todos os que tinha */
    recusado() { const t = T.ler(); if (t && T.estado() === 'ok') { falta = 'vencido'; localStorage.setItem(RUIM, String(t.em)); chamar(estados); } conferir(); },
    valeu() { const t = T.ler(); if (t && T.estado() === 'vencido') { localStorage.removeItem(RUIM); chamar(estados); } },
    conferir,
    /** f() quando o sistema passa a ter token ou recebe um novo, colado aqui ou por qualquer pessoa */
    aoMudar: (f) => trocas.push(f),
    /** f() quando muda o estado, aqui ou em outra aba */
    aoEstado: (f) => estados.push(f)
  };
  root.addEventListener('storage', (e) => { if (!e.key || e.key === CHAVE) { if (T.ler()) chamar(trocas); chamar(estados); } else if (e.key === RUIM) chamar(estados); });
  root.document.addEventListener('visibilitychange', () => { if (!root.document.hidden) conferir(); }); conferir();
})(window);
