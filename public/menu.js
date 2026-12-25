'use strict';
/* Menu lateral, o mesmo em todas as páginas. Mostra onde a pessoa está e a situação do token do JMS, que é colado uma vez aqui e vale para tudo: as outras abas
   e, se este aparelho já entrou na TV, a TV de Recebimento. Fica num shadow root: o CSS de cada página não mexe nele nem ele no dela. */
(function (root) {
  const T = root.TokenJms, TV = '/tv-q7m4xk/';
  const ic = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const ITENS = [
    ['/', 'Início', 'M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-6h4v6'],
    ['/kpi/', 'KPI Recebimento', 'M4 20h16M7 20v-7M12 20V5M17 20v-10'],
    ['/expedido-n5qnad/', 'Expedido e Não Chegou', 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9'],
    [TV, 'TV de Recebimento', 'M4 5h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM8 21h8'],
    [TV + '?mapa', 'Mapa de veículos', 'M12 21s-7-6.200-7-11.500a7 7 0 0114 0C19 14.800 12 21 12 21zM12 12a2.500 2.500 0 100-5 2.500 2.500 0 000 5z'],
    [TV + 'etiquetas.html', 'Fila do pátio', 'M3 7h11v9H3zM14 10h4l3 3v3h-7zM7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z']
  ];
  const CSS = `*{box-sizing:border-box;margin:0;padding:0}[hidden]{display:none!important}:host{font:600 12px/1.25 'Segoe UI',system-ui,-apple-system,sans-serif;color:#fff}
button,input{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none}svg{width:24px;height:24px;flex:none;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
:focus-visible{outline:3px solid #8AB4F8;outline-offset:-3px}
.barra{display:none}.gaveta{height:100%;display:flex;flex-direction:column;gap:4px;padding:8px 6px;overflow-y:auto;scrollbar-width:none}
.marca{padding:6px 0 10px;text-align:center;font-size:12px;color:#CED4DA}.marca b{display:block;font-size:17px;font-weight:800;color:#fff}
a,.tk{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;width:100%;min-height:66px;padding:8px 2px;border-radius:12px;color:#DEE2E6;text-align:center;text-decoration:none}
a:hover,.tk:hover{background:#343A40;color:#fff}a[aria-current]{background:#E60012;color:#fff}
.tk{margin-top:auto}.tk small{display:block;font-size:12px;font-weight:700}.tk.ok small{color:#69DB7C}.tk.falta,.tk.vencido{background:#FFD400;color:#212529}.tk.falta:hover,.tk.vencido:hover{background:#FFE359;color:#212529}
.fundo,.cel{display:none}
@media (max-width:899px){
  .barra{height:var(--menu-topo);display:flex;align-items:center;gap:6px;padding:0 8px 0 4px;background:#212529}.barra b{flex:1;min-width:0;overflow:hidden;font-size:16px;text-overflow:ellipsis;white-space:nowrap}
  .barra button{display:flex;align-items:center;justify-content:center;min-width:44px;height:44px;border-radius:10px}.barra .av{padding:0 14px;background:#FFD400;color:#212529;font-size:14px;font-weight:700}
  .gaveta{position:fixed;inset:0 auto 0 0;width:min(300px,84vw);height:auto;gap:4px;padding:12px 10px;background:#212529;visibility:hidden;transform:translateX(-100%);transition:transform .18s ease,visibility 0s .18s}
  .aberto .gaveta{visibility:visible;transform:none;transition:transform .18s ease}.aberto .fundo{display:block;position:fixed;inset:0;width:100%;background:#0009}
  .cel{display:block}.marca{padding:4px 12px 10px;text-align:left;font-size:13px}.marca b{font-size:20px}
  a,.tk{flex-direction:row;justify-content:flex-start;gap:14px;min-height:50px;padding:0 14px;font-size:16px;text-align:left}.tk small{font-size:13px}
}
@media (prefers-reduced-motion:reduce){.gaveta{transition:none!important}}
dialog{margin:auto;width:min(480px,calc(100vw - 20px));max-height:calc(100dvh - 20px);overflow:auto;padding:20px 22px;border:0;border-radius:14px;background:#fff;color:#212529;font-size:14px;font-weight:400;line-height:1.5}dialog::backdrop{background:#212529a0}
dialog{visibility:visible}dialog.entrada::backdrop{background:#212529}.entrada .apaga{display:none}
h3{margin-bottom:8px;font-size:18px}dialog p{margin-bottom:10px}code{padding:1px 5px;border-radius:5px;background:#F1F3F5;font-size:13px;overflow-wrap:anywhere;user-select:all}
label{display:block;margin-bottom:4px;font-weight:700}input{width:100%;height:44px;padding:0 12px;border:1px solid #ADB5BD;border-radius:9px;background:#fff;font-size:16px}
dialog p.pq{margin:8px 0 0;color:#5F656D;font-size:12.5px}.info{min-height:21px;margin:10px 0!important;font-weight:700}.info.ruim{color:#C4141C}.info.bom{color:#15803D}
.f{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}.f button{height:42px;padding:0 16px;border:1px solid #CED4DA;border-radius:9px;background:#fff;font-weight:600}.f .p{border-color:#E60012;background:#E60012;color:#fff}.f button:disabled{opacity:.5}`;
  const HTML = `<style>${CSS}</style><div class="caixa"><div class="barra"><button class="abre" aria-label="Abrir o menu" aria-expanded="false">${ic('M4 7h16M4 12h16M4 17h16')}</button><b></b><button class="av" hidden>Colar token</button></div><button class="fundo" aria-label="Fechar o menu" tabindex="-1"></button>
<nav class="gaveta" aria-label="Módulos"><div class="marca"><b>CGE</b>Recebimento</div>${ITENS.map(([h, n, d]) => `<a href="${h}">${ic(d)}<span>${n}</span></a>`).join('')}<button class="tk">${ic('M7.500 20a4.500 4.500 0 100-9 4.500 4.500 0 000 9zM10.700 12.300L20 3M16 7l3.500 3.500M13 10l2.500 2.500')}<span>Token JMS<small></small></span></button></nav></div>
<dialog><form><h3>Token do JMS</h3><p>1. No computador, abra o JMS já com o seu usuário e aperte F12.<br>2. Na aba <b>Console</b>, digite <code>copy(localStorage.YL_TOKEN)</code> e aperte Enter: o token vai para a área de transferência.<br>3. Cole aqui embaixo.</p><p class="cel">No celular não há F12: copie o token no computador, passe para este aparelho só por um meio seu e cole abaixo.</p>
<label for="v">Token</label><input id="v" type="password" autocomplete="off" spellcheck="false"><p class="pq">Colado uma vez, vale para todos os módulos deste navegador. Se este aparelho usa a TV de Recebimento, vai também para a memória do servidor, para as TVs. Quem tem o token entra com o seu acesso: não mande para ninguém.</p>
<p class="info" role="status"></p><div class="f"><button type="button" class="apaga">Apagar token</button><button type="button" class="fecha">Fechar</button><button class="p">Testar e salvar</button></div></form></dialog>`;

  const host = document.createElement('menu-lateral'), s = host.attachShadow({ mode: 'open' }); s.innerHTML = HTML; document.body.prepend(host);
  const q = (x) => s.querySelector(x), caixa = q('.caixa'), dlg = q('dialog'), campo = q('#v');

  // ---------- onde estou ----------
  function marcar() {
    const mapa = /[?&]mapa\b/.test(location.search), aqui = location.pathname.replace(/index\.html$/, '') + (mapa ? '?mapa' : '');
    s.querySelectorAll('a').forEach((a) => { if (a.getAttribute('href') === aqui) { a.setAttribute('aria-current', 'page'); q('.barra b').textContent = a.textContent; } else a.removeAttribute('aria-current'); });
  }
  const gaveta = (abre) => { caixa.classList.toggle('aberto', abre); q('.abre').setAttribute('aria-expanded', String(abre)); (abre ? q('a[aria-current]') || q('a') : q('.abre')).focus(); };
  q('.abre').onclick = () => gaveta(true); q('.fundo').onclick = () => gaveta(false);
  s.addEventListener('keydown', (e) => { if (e.key === 'Escape' && caixa.classList.contains('aberto') && !dlg.open) { e.stopPropagation(); gaveta(false); } });
  // TV e mapa são a mesma página: troca sem recarregar, para não perder o som nem a leitura
  q('.gaveta').addEventListener('click', (e) => {
    const a = e.target.closest('a'), M = root.TVMAPA; if (!a || !M || !M.pronto() || e.ctrlKey || e.metaKey || e.shiftKey) return; const h = a.getAttribute('href'); if (h !== TV && h !== TV + '?mapa') return;
    e.preventDefault(); if (h === TV) M.fechar(); else M.abrir(); if (caixa.classList.contains('aberto')) gaveta(false);
  });

  // ---------- token do JMS ----------
  const DIZ = { ok: 'ativo', falta: 'colar', vencido: 'venceu' };
  function situacao() { const e = T.estado(), b = q('.tk'); b.className = 'tk ' + e; b.querySelector('small').textContent = DIZ[e]; q('.av').hidden = e === 'ok'; q('.av').textContent = e === 'vencido' ? 'Token venceu' : 'Colar token'; }
  const info = (t, c) => { q('.info').textContent = t; q('.info').className = 'info ' + (c || ''); };
  function abrirToken(entrada) {
    const t = T.ler(), e = T.estado(); campo.value = ''; q('.apaga').hidden = !t;
    dlg.classList.toggle('entrada', !!entrada); q('h3').textContent = entrada ? 'Para começar, cole o token do JMS' : 'Token do JMS'; q('.fecha').textContent = entrada ? 'Entrar sem o token' : 'Fechar'; q('.f .p').textContent = entrada ? 'Testar e entrar' : 'Testar e salvar';
    info(e === 'vencido' ? 'O JMS recusou o token guardado: ele venceu. Cole o novo.' : t ? 'Token colado em ' + new Date(t.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) + '. Cole outro para trocar.' : '', e === 'vencido' ? 'ruim' : '');
    if (!dlg.open) dlg.showModal(); campo.focus();
  }
  /** só guarda depois de o JMS aceitar */
  async function testar(valor) {
    const d = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), par = { current: 1, size: 1, searchType: 'manage', pointNetworkCode: '53102', startDateTime: d + ' 00:00:00', endDateTime: d + ' 23:59:59' }; let r, j;
    try { r = await fetch('/api/jms/tmsShipment/page?' + new URLSearchParams(par), { headers: { authToken: valor }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(60e3) }); j = await r.json(); } catch (_) { throw new Error('o servidor da página não respondeu'); }
    if (j.code === 1) return; throw new Error(j.erro || (r.status === 401 || j.code === 401 || /token|login|expir|登录/i.test(String(j.msg || '')) ? 'o JMS recusou o token: está vencido ou foi copiado incompleto' : 'o JMS respondeu: ' + String(j.msg || r.status).slice(0, 120)));
  }
  /** a TV lê o JMS pelo servidor: se este aparelho já entrou nela, o token novo vai junto */
  function mandarTv() { const t = T.ler(); try { if (t && T.estado() === 'ok' && localStorage.getItem('tv.entrou')) fetch('/api/tv/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t.valor }) }).catch(() => {}); } catch (_) { /* sem armazenamento */ } }
  q('.tk').onclick = q('.av').onclick = () => abrirToken(); q('.fecha').onclick = () => dlg.close();
  q('.apaga').onclick = () => { T.apagar(); if (root.Memoria) root.Memoria.limpar().catch(() => {}); dlg.close(); T.trocou(); };   // sem o token, as viagens guardadas também saem deste navegador
  q('form').onsubmit = async (e) => {
    e.preventDefault(); const valor = T.limpa(campo.value), b = q('.f .p'); if (!valor) return info('Cole o token.', 'ruim'); b.disabled = true; info('Testando no JMS…');
    try { await testar(valor); T.guardar(valor); campo.value = ''; dlg.close(); T.trocou(); } catch (x) { info('Não salvou: ' + x.message + '.', 'ruim'); } finally { b.disabled = false; }
  };

  // ---------- entrada: sem token, ele é a primeira coisa de qualquer página; quem já tem passa direto ----------
  const PULOU = 'token.depois', naTv = location.pathname.startsWith(TV), comChave = location.hash.length > 1, abriu = Date.now(); let entrando = false, sozinha = 0;
  const pulou = (v) => { try { if (v === undefined) return !!sessionStorage.getItem(PULOU); if (v) sessionStorage.setItem(PULOU, '1'); else sessionStorage.removeItem(PULOU); } catch (_) { /* sem armazenamento */ } return false; };
  /** a TV, o mapa e a fila leem o JMS pelo servidor: se ele já tem o token, colado em outro aparelho, a tela também passa direto. Com a chave no endereço, espera ela ser aceita */
  async function servidorTem() {
    for (let i = 0; naTv && i < (comChave ? 6 : 1); i++) {
      if (i) await new Promise((ok) => setTimeout(ok, 500));
      try { const r = await fetch('/api/tv/jms', { cache: 'no-store', signal: AbortSignal.timeout(8e3) }); if (r.ok) return (await r.json()).token === 'ok'; } catch (_) { return false; }
    }
    return false;
  }
  const falta = () => !entrando && !dlg.open && !pulou() && T.estado() !== 'ok';
  /** TV que ligou sozinha, sem ninguém para colar: depois de 2 min parada mostra o painel com o que tem */
  const contar = () => { clearTimeout(sozinha); if (entrando && naTv) sozinha = setTimeout(() => dlg.close(), 120e3); };
  async function entrada() { if (!falta() || await servidorTem() || !falta()) return; entrando = true; abrirToken(true); contar(); }
  campo.addEventListener('input', contar);
  dlg.addEventListener('close', () => { if (entrando && T.estado() !== 'ok') pulou(true); entrando = false; clearTimeout(sozinha); });   // quem escolheu entrar sem o token não é perguntado de novo nesta aba

  let ultimo = (T.ler() || {}).em; T.aoEstado(() => {
    const e = T.estado(); if (e === 'ok') { pulou(false); if (entrando) dlg.close(); } else if (e === 'vencido' && Date.now() - abriu < 60e3) entrada();   // o guardado venceu: a primeira leitura da página descobre
    situacao(); const em = (T.ler() || {}).em; if (em && em !== ultimo && !document.hidden) mandarTv(); ultimo = em; });
  root.addEventListener('menu:onde', marcar); marcar(); situacao(); entrada();
  /** antes de a TV recarregar sozinha: não cobre o painel com o pedido do token */
  const semPedir = () => { if (T.estado() !== 'ok') pulou(true); };
  root.Menu = { abrirToken: () => abrirToken(), mandarTv, semPedir, aberto: () => dlg.open };
})(window);
