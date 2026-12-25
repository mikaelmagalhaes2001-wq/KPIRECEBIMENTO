'use strict';
/* Menu lateral, o mesmo em todas as páginas. Mostra onde a pessoa está e a situação do token do JMS, que é colado uma vez aqui e vale para tudo: as outras abas
   e, se este aparelho já entrou na TV, a TV de Recebimento. Fica num shadow root: o CSS de cada página não mexe nele nem ele no dela. */
(function (root) {
  const T = root.TokenJms, TV = '/tv-q7m4xk/';
  // endereço, nome, nome curto (menu do computador), ícone
  const ITENS = [
    ['/', 'Início', 'Início', 'inicio'],
    ['/kpi/', 'KPI Recebimento', 'KPI', 'kpi'],
    ['/expedido-n5qnad/', 'Expedido e Não Chegou', 'Expedido', 'expedido'],
    [TV, 'TV de Recebimento', 'TV', 'tv'],
    [TV + '?mapa', 'Mapa de veículos', 'Mapa', 'mapa'],
    [TV + 'etiquetas.html', 'Fila do pátio', 'Fila', 'fila']
  ], ic = root.Icone;
  const CSS = `*{box-sizing:border-box;margin:0;padding:0}[hidden]{display:none!important}:host{font:600 11px/1.2 'Segoe UI',system-ui,-apple-system,sans-serif;color:#fff}
button,input{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none}svg{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.f{fill:currentColor;fill-opacity:.14}.a{stroke:#FF6B72}
:focus-visible{outline:2px solid #8AB4F8;outline-offset:-2px}
.barra{display:none}.gaveta{height:100%;display:flex;flex-direction:column;gap:3px;padding:8px 0 6px 5px;overflow-y:auto;scrollbar-width:none}
.marca{padding:0 5px 8px 0;text-align:center;color:#ADB5BD}.marca b{display:inline-block;padding:4px 9px;border-radius:7px;background:#D0202E;font-size:13px;font-weight:700;letter-spacing:.4px;color:#fff}.marca span,.n{display:none}
a,.tk{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:100%;min-height:48px;padding:5px 5px 5px 0;border-radius:10px 0 0 10px;color:#CED4DA;text-align:center;text-decoration:none}
a:hover,.tk:hover{background:#2C3238;color:#fff}a[aria-current]{background:#ECEEF1;color:#212529}a[aria-current] .a{stroke:#D0202E}a[aria-current]::before,a[aria-current]::after{content:"";position:absolute;right:0;width:10px;height:10px}a[aria-current]::before{top:-10px;background:radial-gradient(circle at 0 0,#0000 9.5px,#ECEEF1 10px)}a[aria-current]::after{bottom:-10px;background:radial-gradient(circle at 0 100%,#0000 9.5px,#ECEEF1 10px)}
.tk{margin-top:auto;border-radius:10px;width:calc(100% - 5px);padding-right:0}.tk small{display:block;font-size:10.5px;font-weight:600}.tk.ok small{color:#69DB7C}.tk.falta,.tk.vencido{background:#FFD43B;color:#212529}.tk.falta .a,.tk.vencido .a{stroke:#B3261E}.tk.falta:hover,.tk.vencido:hover{background:#FFE066;color:#212529}
.fundo,.cel{display:none}
@media (max-width:899px){
  .barra{height:var(--menu-topo);display:flex;align-items:center;gap:4px;padding:0 8px 0 2px;background:#212529}.barra b{flex:1;min-width:0;overflow:hidden;font-size:15px;text-overflow:ellipsis;white-space:nowrap}.barra svg{width:22px;height:22px}
  .barra button{display:flex;align-items:center;justify-content:center;min-width:44px;height:44px;border-radius:10px}.barra .av{height:36px;padding:0 12px;background:#FFD43B;color:#212529;font-size:13px}
  .gaveta{position:fixed;inset:0 auto 0 0;width:min(244px,76vw);height:auto;padding:10px 8px;background:#212529;visibility:hidden;transform:translateX(-100%);transition:transform .18s ease,visibility 0s .18s}
  .aberto .gaveta{visibility:visible;transform:none;transition:transform .18s ease}.aberto .fundo{display:block;position:fixed;inset:0;width:100%;background:#0009}
  .cel,.marca span{display:block}.n{display:inline}.c{display:none}.marca{padding:2px 12px 8px;text-align:left;font-size:12px}.marca b{font-size:17px}
  a,.tk{flex-direction:row;justify-content:flex-start;gap:12px;width:100%;min-height:44px;padding:0 12px;border-radius:9px;font-size:14px;text-align:left}a[aria-current]::before,a[aria-current]::after{display:none}.tk small{font-size:12px}
}
@media (prefers-reduced-motion:reduce){.gaveta{transition:none!important}}
dialog{margin:auto;width:min(430px,calc(100vw - 20px));max-height:calc(100dvh - 20px);overflow:auto;padding:16px 18px;border:0;border-radius:12px;background:#fff;color:#212529;font-size:13px;font-weight:400;line-height:1.5}dialog::backdrop{background:#212529a0}
dialog{visibility:visible}dialog.entrada::backdrop{background:#212529}.entrada .apaga,.entrada .fecha{display:none}
h3{margin-bottom:6px;font-size:16px}dialog p{margin-bottom:10px}code{padding:1px 5px;border-radius:5px;background:#F1F3F5;font-size:12px;overflow-wrap:anywhere;user-select:all}
label{display:block;margin-bottom:4px;font-weight:700}input{width:100%;height:40px;padding:0 12px;border:1px solid #ADB5BD;border-radius:9px;background:#fff;font-size:16px}
dialog p.pq{margin:8px 0 0;color:#5F656D;font-size:12px}.info{min-height:20px;margin:10px 0!important;font-weight:700}.info.ruim{color:#C4141C}.info.bom{color:#15803D}
.f{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}.f button{height:38px;padding:0 14px;border:1px solid #CED4DA;border-radius:9px;background:#fff;font-weight:600}.f .p{border-color:#D0202E;background:#D0202E;color:#fff}.f button:disabled{opacity:.5}`;
  const HTML = `<style>${CSS}</style><div class="caixa"><div class="barra"><button class="abre" aria-label="Abrir o menu" aria-expanded="false">${ic('menu')}</button><b></b><button class="av" hidden>Colar token</button></div><button class="fundo" aria-label="Fechar o menu" tabindex="-1"></button>
<nav class="gaveta" aria-label="Módulos"><div class="marca"><b>CGE</b><span>Recebimento</span></div>${ITENS.map(([h, n, c, d]) => `<a href="${h}" title="${n}" aria-label="${n}">${ic(d)}<span class="n">${n}</span><span class="c">${c}</span></a>`).join('')}<button class="tk" title="Token do JMS">${ic('token')}<span>Token<span class="n"> do JMS</span><small></small></span></button></nav></div>
<dialog><form><h3>Token do JMS</h3><p>1. No computador, abra o JMS já com o seu usuário e aperte F12.<br>2. Na aba <b>Console</b>, digite <code>copy(localStorage.YL_TOKEN)</code> e aperte Enter: o token vai para a área de transferência.<br>3. Cole aqui embaixo.</p><p class="cel">No celular não há F12: copie o token no computador, passe para este aparelho só por um meio seu e cole abaixo.</p>
<label for="v">Token</label><input id="v" type="password" autocomplete="off" spellcheck="false"><p class="pq">Colado uma vez, vale para todos os módulos deste navegador. Fica também na memória do servidor, que lê o JMS para a TV, o mapa e a fila. Quem tem o token entra com o seu acesso: não mande para ninguém.</p>
<p class="info" role="status"></p><div class="f"><button type="button" class="apaga">Apagar token</button><button type="button" class="fecha">Fechar</button><button class="p">Testar e salvar</button></div></form></dialog>`;

  const host = document.createElement('menu-lateral'), s = host.attachShadow({ mode: 'open' }); s.innerHTML = HTML; document.documentElement.insertBefore(host, document.body);   // fora do <body>: a escala da página não mexe no menu
  const q = (x) => s.querySelector(x), caixa = q('.caixa'), dlg = q('dialog'), campo = q('#v');

  // ---------- onde estou ----------
  function marcar() {
    const mapa = /[?&]mapa\b/.test(location.search), aqui = location.pathname.replace(/index\.html$/, '') + (mapa ? '?mapa' : '');
    s.querySelectorAll('a').forEach((a) => { if (a.getAttribute('href') === aqui) { a.setAttribute('aria-current', 'page'); q('.barra b').textContent = a.title; } else a.removeAttribute('aria-current'); });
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
  const naTv = location.pathname.startsWith(TV); let entrando = false, peloServidor = false;
  const pode = () => T.estado() === 'ok' || peloServidor;
  const DIZ = { ok: 'ativo', falta: 'colar', vencido: 'venceu' };
  function situacao() { const e = pode() ? 'ok' : T.estado(), b = q('.tk'); b.className = 'tk ' + e; b.querySelector('small').textContent = DIZ[e]; q('.av').hidden = e === 'ok'; q('.av').textContent = e === 'vencido' ? 'Token venceu' : 'Colar token'; }
  const info = (t, c) => { q('.info').textContent = t; q('.info').className = 'info ' + (c || ''); };
  function abrirToken(entrada) {
    const t = T.ler(), e = T.estado(); if (!dlg.open) campo.value = ''; q('.apaga').hidden = !t;
    dlg.classList.toggle('entrada', !!entrada); q('h3').textContent = entrada ? 'Para começar, cole o token do JMS' : 'Token do JMS'; q('.f .p').textContent = entrada ? 'Testar e entrar' : 'Testar e salvar';
    info(e === 'vencido' ? 'O JMS recusou o token guardado: ele venceu. Cole o novo.' : t ? 'Token colado em ' + new Date(t.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) + '. Cole outro para trocar.' : '', e === 'vencido' ? 'ruim' : '');
    if (!dlg.open) dlg.showModal(); campo.focus();
  }
  /** só guarda depois de o JMS aceitar */
  async function testar(valor) {
    const d = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), par = { current: 1, size: 1, searchType: 'manage', pointNetworkCode: '53102', startDateTime: d + ' 00:00:00', endDateTime: d + ' 23:59:59' }; let r, j;
    try { r = await fetch('/api/jms/tmsShipment/page?' + new URLSearchParams(par), { headers: { authToken: valor }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(60e3) }); j = await r.json(); } catch (_) { throw new Error('o servidor da página não respondeu'); }
    if (j.code === 1) return; throw new Error(j.erro || (r.status === 401 || j.code === 401 || /token|login|expir|登录/i.test(String(j.msg || '')) ? 'o JMS recusou o token: está vencido ou foi copiado incompleto' : 'o JMS respondeu: ' + String(j.msg || r.status).slice(0, 120)));
  }
  /** a TV, o mapa e a fila leem o JMS pelo servidor: o token novo vai junto e libera este aparelho neles */
  function mandarTv() { const t = T.ler(); if (t && T.estado() === 'ok') fetch('/api/tv/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t.valor }) }).then((r) => { if (r.status === 401) T.recusado(t.valor); }, () => {}); }
  q('.tk').onclick = q('.av').onclick = () => abrirToken(); q('.fecha').onclick = () => dlg.close();
  q('.apaga').onclick = () => { fetch('/api/tv/sair', { method: 'POST', body: '{}' }).catch(() => {}); peloServidor = false; T.apagar(); if (root.Memoria) root.Memoria.limpar().catch(() => {}); dlg.close(); T.trocou(); };   // sem o token, as viagens guardadas também saem deste navegador
  q('form').onsubmit = async (e) => {
    e.preventDefault(); const valor = T.limpa(campo.value), b = q('.f .p'); if (!valor) return info('Cole o token.', 'ruim'); b.disabled = true; info('Testando no JMS…');
    try { await testar(valor); T.guardar(valor); campo.value = ''; dlg.close(); T.trocou(); } catch (x) { info('Não salvou: ' + x.message + '.', 'ruim'); } finally { b.disabled = false; }
  };

  // ---------- entrada: o token do JMS é a senha. Sem um que o JMS aceite nenhuma página abre; quem já tem passa direto ----------
  /** a TV, o mapa e a fila leem pelo servidor: aparelho já liberado por um token segue enquanto o servidor tiver um que vale, mesmo colado em outro */
  async function servidorDeixa() {
    if (!naTv) return false; try { return (await fetch('/api/tv/jms', { cache: 'no-store', signal: AbortSignal.timeout(8e3) })).ok; } catch (_) { return false; }
  }
  async function entrada() { if (entrando || pode()) return; peloServidor = await servidorDeixa(); situacao(); if (entrando || pode()) return; entrando = true; abrirToken(true); }
  const entrou = () => { if (entrando) { entrando = false; dlg.close(); } };
  dlg.addEventListener('cancel', (e) => { if (entrando) e.preventDefault(); }); dlg.addEventListener('close', () => { if (entrando) dlg.showModal(); });   // Esc não fecha a entrada

  let ultimo = (T.ler() || {}).em; T.aoEstado(() => {
    if (T.estado() === 'ok') entrou(); else entrada();
    situacao(); const em = (T.ler() || {}).em; if (em && em !== ultimo && !document.hidden) mandarTv(); ultimo = em; });
  root.addEventListener('menu:onde', marcar); marcar(); situacao(); if (T.estado() === 'ok') mandarTv(); entrada();
  /** a TV e a fila avisam: o servidor deixou ou deixou de deixar (o token venceu) */
  const deixou = (sim) => { if (peloServidor !== sim) { peloServidor = sim; situacao(); } if (sim) entrou(); else entrada(); };
  root.Menu = { abrirToken: () => abrirToken(), mandarTv, deixou, aberto: () => dlg.open };
})(window);
