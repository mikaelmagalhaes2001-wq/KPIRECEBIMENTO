'use strict';
/* TV de Recebimento: conversa com o servidor e formatação, comum à tela e às etiquetas. O servidor lê o JMS com o token do sistema, colado por qualquer pessoa em qualquer página. */
(function (root) {
  const R = root.TV, $ = (i) => document.getElementById(i), API = '../api/tv/';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = (n) => Number(n || 0).toLocaleString('pt-BR');
  const span = (min) => { const a = Math.max(0, Math.round(min)); return a >= 1440 ? `${Math.floor(a / 1440)}d ${Math.floor(a % 1440 / 60)}h` : a >= 60 ? `${Math.floor(a / 60)}h${String(a % 60).padStart(2, '0')}` : `${a}min`; };
  const ler = (k, pad) => { try { const v = JSON.parse(localStorage.getItem('tv.' + k)); return v == null ? pad : v; } catch (_) { return pad; } };
  const gravar = (k, v) => { try { localStorage.setItem('tv.' + k, JSON.stringify(v)); } catch (_) { /* sem espaço: só não guarda */ } };

  async function pedir(caminho, corpo) {
    let r, j = null;
    try { r = await fetch(API + caminho, Object.assign({ cache: 'no-store', signal: AbortSignal.timeout(45e3) }, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {})); } catch (_) { throw Object.assign(new Error('sem resposta do servidor da página'), { status: 0 }); }
    try { j = await r.json(); } catch (_) { /* sem corpo */ }
    if (!r.ok || !j) throw Object.assign(new Error((j && j.erro) || 'o servidor da página respondeu ' + r.status), { status: r.status });
    return j;
  }
  const SEGURA = 4 * 60e3; let pronta = false, presaEm = 0, ultimo = null; const Tela = root.Carga;
  let versao = '', dados = null, delta = 0, ordem = null, versaoOrdem = '', recebidos = null;
  /** hora de Brasília pelo relógio do servidor: relógio errado no computador da TV não muda conta nenhuma */
  const agora = () => R.agoraBR(Date.now() + delta);
  /** pergunta ao servidor; dados só vêm quando mudaram. rota 'ordem' traz também o que a Ordem de descarga usa.
      Só entram números de leitura completa: com caminhão novo ou servidor reiniciado, fica a última leitura inteira até a nova terminar (no máximo 4 min; depois a tela de carregamento volta) */
  async function atualizar(rota = 'estado', comRecebidos = rota === 'estado') {
    const onde = () => `${rota}?v=${versao}` + (comRecebidos ? '&r=1' : '') + (rota === 'ordem' ? '&o=' + versaoOrdem : ''); const t0 = Date.now(), r = await pedir(onde()).catch((e) => { if (Tela && e.status === 401) { pronta = false; Tela.cobrir('tv'); Tela.motivo('O sistema está sem token do JMS.', true); } else if (Tela && !Tela.aberta()) Tela.motivo(e.message[0].toUpperCase() + e.message.slice(1) + '. Tentando de novo.'); throw e; }); delta = r.agora - (t0 + Date.now()) / 2;
    acertarPrior(r.prior); const L = r.leitura || { passos: [], completa: true };
    if (pronta && !L.completa) { presaEm = presaEm || Date.now(); if (Date.now() - presaEm < SEGURA) return Object.assign({}, ultimo, { novo: false, relendo: true }); if (Tela) Tela.cobrir('tv'); }
    pronta = L.completa; presaEm = 0;
    if (r.recebidos) recebidos = r.recebidos.dias;
    if (r.dados) { dados = r.dados; versao = r.versao; primeiraVez(dados.techis); }
    if (r.ordem) { ordem = r.ordem; versaoOrdem = r.versaoOrdem; }
    if (Tela) { Tela.motivo(''); Tela.por('tv', L.passos, L.completa); }
    return (ultimo = { fontes: r.fontes, app: r.app, mapa: r.mapa, novo: !!r.dados || !!r.ordem, completa: L.completa });
  }
  /** prioridades marcadas nas etiquetas: valem em todas as telas. Vale a lista mais nova; o servidor esquece a dele ao reiniciar e recebe a deste aparelho de volta */
  const prior = () => { const p = ler('prior', null); return p && Array.isArray(p.l) ? p : { l: [], em: 0 }; };
  const enviarPrior = (p) => pedir('prioridades', p).catch(() => {});
  function acertarPrior(s) { const p = prior(); if (!s || s.em === p.em) return; if (s.em > p.em) gravar('prior', s); else enviarPrior(p); }
  function priorizar(l) { const p = { l, em: Date.now() + Math.round(delta) }; gravar('prior', p); return enviarPrior(p); }
  /** GPS no pátio: o servidor esquece a primeira hora vista quando reinicia; este aparelho lembra (vale 2 dias) */
  function primeiraVez(ts) {
    const g = ler('dentro', {}), lim = R.soma(agora(), -2 * 1440); let mudou = false;
    for (const [id, t] of Object.entries(ts)) if (t.dentro) { const h = g[id]; if (h && h.h > lim && h.h < t.dentro.h) t.dentro = h; else if (!h || h.h !== t.dentro.h) { g[id] = t.dentro; mudou = true; } }
    if (mudou) gravar('dentro', Object.fromEntries(Object.entries(g).filter(([, v]) => v.h > lim)));
  }
  root.TVC = { $, esc, fmtN, span, ler, gravar, pedir, atualizar, agora, dados: () => dados, recebidos: () => recebidos, ordem: () => ordem, prioridades: () => prior().l, priorizar, agoraMs: () => Date.now() + delta };
})(window);
