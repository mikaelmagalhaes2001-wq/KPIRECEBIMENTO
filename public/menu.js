'use strict';
/* Menu lateral, o mesmo em todas as páginas. Mostra onde a pessoa está e a situação do token do JMS: colado aqui por uma pessoa, vale para todas as páginas e
   para todos os aparelhos. Só pede quando o sistema inteiro não tem nenhum que valha. Fica num shadow root: o CSS de cada página não mexe nele nem ele no dela. */
(function (root) {
  const T = root.TokenJms, TV = '/tv-q7m4xk/';
  // endereço, nome (sempre inteiro), ícone. Texto sozinho = título do grupo
  const ITENS = [
    ['/', 'Início', 'inicio'],
    'Recebimento',
    ['/kpi/', 'KPI Recebimento', 'kpi'],
    ['/curva-chegada/', 'Curva de chegada', 'curva'],
    [TV, 'TV de Recebimento', 'tv'],
    ['/gestao-recebimento/', 'Gestão do Recebimento', 'gestao'],
    [TV + '?mapa', 'Mapa de veículos', 'mapa'],
    [TV + 'etiquetas.html', 'Fila do pátio', 'fila'],
    ['/ordem-descarga/', 'Composição do recebimento', 'ordem'],
    ['/expedido-n5qnad/', 'Expedido e Não Chegou', 'expedido'],
    'Expedição',
    ['/expedicao/', 'Expedição ao vivo', 'expedicao'],
    ['/prazo-sc-sc/', 'Prazo SC-SC', 'scsc'],
    ['/prazo-sc-hub/', 'Prazo SC-HUB', 'schub'],
    ['/saida-de-veiculos/', 'Saída de veículos', 'saidas'],
    ['/plano-de-docas/', 'Plano de docas', 'docas'],
    ['/segmentos/', 'Segmentos', 'segmentos'],
    'Produção',
    ['/produtividade-um0sw3/', 'Produtividade', 'produtividade'],
    ['/piso/', 'Piso', 'piso'],
    ['/utilizacao-de-sacas/', 'Utilização de Sacas', 'sacas'],
    ['/triagem-errada/', 'Triagem errada', 'triagem'],
    'Qualidade',
    ['/extravios/', 'Extravios', 'extravios'],
    ['/avarias/', 'Avarias', 'avarias'],
    ['/sem-movimento/', 'Sem movimento', 'semmov'],
    ['/falta-de-bipe-recebimento/', 'Falta de bipe de recebimento', 'faltarec'],
    ['/falta-de-bipe-expedicao/', 'Falta de bipe na expedição', 'faltaexp'],
    'Matriz',
    ['/indicadores-matriz/', 'Indicadores Matriz', 'matriz'],
    ['/consulta-em-massa/', 'Consulta em massa', 'consulta']
  ], ic = root.Icone;
  const CSS = `*{box-sizing:border-box;margin:0;padding:0}[hidden]{display:none!important}:host{font:600 11px/1.2 'Segoe UI',system-ui,-apple-system,sans-serif;color:#fff}
button,input{font:inherit;color:inherit}button{cursor:pointer;border:0;background:none}svg{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.f{fill:currentColor;fill-opacity:.14}.a{stroke:#FF6B72}
:focus-visible{outline:2px solid #8AB4F8;outline-offset:-2px}
.barra{display:none}.caixa{height:100%}.gaveta{height:100%;display:flex;flex-direction:column;gap:3px;padding:8px 0 6px 5px}
.lista{position:relative;flex:1;min-height:0;display:flex;flex-direction:column;gap:3px;overflow-y:auto;scrollbar-width:none;overscroll-behavior:contain}.lista>*{flex:none}.gr{display:flex;flex-direction:column;gap:3px}.gr>*{flex:none}.t{position:relative;width:calc(100% - 5px);min-height:28px;padding:5px 12px 5px 0;border-radius:7px;background:#2A2F35;color:#CED4DA;font-size:9.6px;letter-spacing:-.1px;font-weight:600;text-align:center}.t:hover{background:#363C43;color:#fff}.t::after{content:"";position:absolute;right:4px;top:50%;width:4px;height:4px;margin-top:-3px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}.ab>.t{background:none;color:#ADB5BD}.ab>.t::after{margin-top:-1px;transform:rotate(-135deg)}.gr:not(.ab)>a{display:none}.mais{display:flex;align-items:center;justify-content:center;width:calc(100% - 5px);height:20px;margin-top:-23px;z-index:1;color:#fff;background:linear-gradient(#21252900,#212529 60%)}.mais[hidden]{visibility:hidden;display:flex!important}.mais svg{width:16px;height:16px;stroke-width:2.4}
.marca{padding:0 5px 8px 0;text-align:center;color:#ADB5BD}.marca b{display:inline-block;padding:4px 9px;border-radius:7px;background:#D0202E;font-size:13px;font-weight:700;letter-spacing:.4px;color:#fff}a i{display:contents}a span{overflow-wrap:break-word}
a,.tk{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:100%;min-height:48px;padding:5px 5px 5px 0;border-radius:10px 0 0 10px;color:#CED4DA;text-align:center;text-decoration:none}
a:hover,.tk:hover{background:#2C3238;color:#fff}a[aria-current]{background:#ECEEF1;color:#212529}a[aria-current] .a{stroke:#D0202E}a[aria-current]::before,a[aria-current]::after{content:"";position:absolute;right:0;width:10px;height:10px}a[aria-current]::before{top:-10px;background:radial-gradient(circle at 0 0,#0000 9.5px,#ECEEF1 10px)}a[aria-current]::after{bottom:-10px;background:radial-gradient(circle at 0 100%,#0000 9.5px,#ECEEF1 10px)}
.tk{margin-top:auto;border-radius:10px;width:calc(100% - 5px);padding-right:0}.tk small{display:block;font-size:10.5px;font-weight:600}.tk.ok small{color:#69DB7C}.tk.falta,.tk.vencido{background:#FFD43B;color:#212529}.tk.falta .a,.tk.vencido .a{stroke:#B3261E}.tk.falta:hover,.tk.vencido:hover{background:#FFE066;color:#212529}
.fundo,.cel{display:none}
@media (max-width:899px){
  .caixa{height:auto}.barra{height:var(--menu-topo);display:flex;align-items:center;gap:4px;padding:0 8px 0 2px;background:#212529}.barra b{flex:1;min-width:0;overflow:hidden;font-size:15px;text-overflow:ellipsis;white-space:nowrap}.barra svg{width:22px;height:22px}
  .barra button{display:flex;align-items:center;justify-content:center;min-width:44px;height:44px;border-radius:10px}.barra .av{height:36px;padding:0 12px;background:#FFD43B;color:#212529;font-size:13px}
  .gaveta{position:fixed;inset:0 auto 0 0;width:min(244px,76vw);height:auto;padding:10px 8px;background:#212529;visibility:hidden;transform:translateX(-100%);transition:transform .18s ease,visibility 0s .18s}
  .aberto .gaveta{visibility:visible;transform:none;transition:transform .18s ease}.aberto .fundo{display:block;position:fixed;inset:0;width:100%;background:#0009}
  .mais{display:none!important}.lista{gap:0}.gr{gap:0}.gr:not(.ab)>a{display:flex}.t,.ab>.t{width:100%;min-height:0;padding:12px 12px 4px;background:none;color:#ADB5BD;font-size:12px;text-align:left;pointer-events:none}.t::after{display:none}
  .cel{display:block}.marca{padding:2px 12px 8px;text-align:left;font-size:12px}.marca b{font-size:17px}
  a,.tk{flex-direction:row;justify-content:flex-start;gap:12px;width:100%;min-height:44px;padding:0 12px;border-radius:9px;font-size:14px;text-align:left}a[aria-current]::before,a[aria-current]::after{display:none}.tk small{font-size:12px}
}
@media (prefers-reduced-motion:reduce){.gaveta{transition:none!important}}
dialog{margin:auto;width:min(430px,calc(100vw - 20px));max-height:calc(100dvh - 20px);overflow:auto;padding:16px 18px;border:0;border-radius:12px;background:#fff;color:#212529;font-size:13px;font-weight:400;line-height:1.5}dialog::backdrop{background:#212529a0}
dialog{visibility:visible}dialog.entrada::backdrop{background:#212529}.entrada .fecha{display:none}
h3{margin-bottom:6px;font-size:16px}dialog p{margin-bottom:10px}code{padding:1px 5px;border-radius:5px;background:#F1F3F5;font-size:12px;overflow-wrap:anywhere;user-select:all}
label{display:block;margin-bottom:4px;font-weight:700}input{width:100%;height:40px;padding:0 12px;border:1px solid #ADB5BD;border-radius:9px;background:#fff;font-size:16px}
dialog p.pq{margin:8px 0 0;color:#5F656D;font-size:12px}.info{min-height:20px;margin:10px 0!important;font-weight:700}.info.ruim{color:#C4141C}.info.bom{color:#15803D}
.f{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}.f button{height:38px;padding:0 14px;border:1px solid #CED4DA;border-radius:9px;background:#fff;font-weight:600}.f .p{border-color:#D0202E;background:#D0202E;color:#fff}.f button:disabled{opacity:.5}`;
  const HTML = `<style>${CSS}</style><div class="caixa"><div class="barra"><button class="abre" aria-label="Abrir o menu" aria-expanded="false">${ic('menu')}</button><b></b><button class="av" hidden>Colar token</button></div><button class="fundo" aria-label="Fechar o menu" tabindex="-1"></button>
<nav class="gaveta" aria-label="Módulos"><div class="marca"><b>CGE</b></div><div class="lista">${ITENS.map((x, i) => { if (typeof x === 'string') return `${i > 1 ? '</div>' : ''}<div class="gr"><button class="t" aria-expanded="false">${x}</button>`; const [h, n, d] = x; return `<a href="${h}" title="${n}"><i>${ic(d)}</i><span>${n.replace('-', '\u2011')}</span></a>`; }).join('')}</div></div><button class="mais" tabindex="-1" aria-hidden="true" title="Ver o resto do menu">${ic('desce')}</button><button class="tk" title="Token do JMS">${ic('token')}<span>Token do JMS<small></small></span></button></nav></div>
<dialog><form><h3>Token do JMS</h3><p>1. No computador, abra o JMS já com o seu usuário e aperte F12.<br>2. Na aba <b>Console</b>, digite <code>copy(localStorage.YL_TOKEN)</code> e aperte Enter: o token vai para a área de transferência.<br>3. Cole aqui embaixo.</p><p class="cel">No celular não há F12: copie o token no computador, passe para este aparelho só por um meio seu e cole abaixo.</p>
<label for="v">Token</label><input id="v" type="password" autocomplete="off" spellcheck="false"><p class="pq">Basta uma pessoa colar o seu para todos verem tudo. Cada um tem um token diferente e o de uma pessoa não tira o da outra: o servidor guarda os que forem colados e, quando um vence, segue com o próximo. O sistema só consulta o JMS, nunca grava nada nele. O token entra no JMS com o seu usuário: não mande para ninguém.</p>
<p class="info" role="status"></p><div class="f"><button type="button" class="fecha">Fechar</button><button class="p">Testar e salvar</button></div></form></dialog>`;

  const host = document.createElement('menu-lateral'), s = host.attachShadow({ mode: 'open' }); s.innerHTML = HTML; document.documentElement.insertBefore(host, document.body);   // fora do <body>: a escala da página não mexe no menu
  const q = (x) => s.querySelector(x), caixa = q('.caixa'), dlg = q('dialog'), campo = q('#v');

  // ---------- onde estou ----------
  function marcar() {
    const mapa = /[?&]mapa\b/.test(location.search), aqui = location.pathname.replace(/index\.html$/, '') + (mapa ? '?mapa' : '');
    s.querySelectorAll('a').forEach((a) => { if (a.getAttribute('href') === aqui) { a.setAttribute('aria-current', 'page'); q('.barra b').textContent = a.title; } else a.removeAttribute('aria-current'); });
    if (location.pathname === TV) { const i = document.querySelector('link[rel=icon]'), n = '/icons/aba-' + (mapa ? 'mapa' : 'tv') + '.svg'; if (i && i.getAttribute('href') !== n) i.setAttribute('href', n); document.title = (mapa ? 'Mapa de veículos' : 'TV de Recebimento') + ' · CGE'; }   // a mesma página, com o ícone e o nome de cada módulo na aba
  }
  // a lista rola: guarda onde estava, mostra sempre o módulo aberto e avisa quando tem mais embaixo
  const lista = q('.lista'), sobra = () => { q('.mais').hidden = lista.scrollTop + lista.clientHeight >= lista.scrollHeight - 8; };
  function rolar(volta) { if (volta) try { lista.scrollTop = Number(sessionStorage.getItem('menu:rola')) || 0; } catch (_) { /* sem guarda */ } const a = q('a[aria-current]'); if (a) { const y = a.offsetTop, h = a.offsetHeight; if (y < lista.scrollTop + 20) lista.scrollTop = y - 30; else if (y + h > lista.scrollTop + lista.clientHeight - 24) lista.scrollTop = y + h - lista.clientHeight + 40; } sobra(); }
  lista.addEventListener('scroll', () => { sobra(); try { sessionStorage.setItem('menu:rola', String(Math.round(lista.scrollTop))); } catch (_) { /* sem guarda */ } }, { passive: true }); q('.mais').onclick = () => lista.scrollBy({ top: lista.clientHeight * .7, behavior: 'smooth' }); addEventListener('resize', sobra);
  // no computador os grupos abrem um por vez, para o menu caber na tela: ao entrar, o do módulo aberto. No celular ficam todos à vista
  const grupos = [...s.querySelectorAll('.gr')], abrirGrupo = (g) => grupos.forEach((x) => { const sim = x === g; x.classList.toggle('ab', sim); x.firstChild.setAttribute('aria-expanded', String(sim)); });
  grupos.forEach((g) => { g.firstChild.onclick = () => { abrirGrupo(g.classList.contains('ab') ? null : g); if (g.classList.contains('ab') && g.offsetTop + g.offsetHeight > lista.scrollTop + lista.clientHeight) lista.scrollTop = g.offsetTop; sobra(); }; });
  const gaveta = (abre) => { caixa.classList.toggle('aberto', abre); q('.abre').setAttribute('aria-expanded', String(abre)); (abre ? q('a[aria-current]') || q('a') : q('.abre')).focus(); };
  q('.abre').onclick = () => gaveta(true); q('.fundo').onclick = () => gaveta(false);
  s.addEventListener('keydown', (e) => { if (e.key === 'Escape' && caixa.classList.contains('aberto') && !dlg.open) { e.stopPropagation(); gaveta(false); } });
  // TV e mapa são a mesma página: troca sem recarregar, para não perder o som nem a leitura
  q('.gaveta').addEventListener('click', (e) => {
    const a = e.target.closest('a'), M = root.TVMAPA; if (!a || !M || !M.pronto() || e.ctrlKey || e.metaKey || e.shiftKey) return; const h = a.getAttribute('href'); if (h !== TV && h !== TV + '?mapa') return;
    e.preventDefault(); if (h === TV) M.fechar(); else M.abrir(); if (caixa.classList.contains('aberto')) gaveta(false);
  });

  // ---------- token do JMS ----------
  let entrando = false;
  const DIZ = { ok: 'ativo', falta: 'colar', vencido: 'venceu', lendo: 'conferindo' };
  function situacao() { const e = T.estado(), b = q('.tk'); b.className = 'tk ' + e; b.querySelector('small').textContent = e === 'ok' && T.quantos() > 1 ? T.quantos() + ' ativos' : DIZ[e]; q('.av').hidden = e === 'ok' || e === 'lendo'; q('.av').textContent = e === 'vencido' ? 'Token venceu' : 'Colar token'; }
  const info = (t, c) => { q('.info').textContent = t; q('.info').className = 'info ' + (c || ''); };
  function abrirToken(entrada) {
    const t = T.ler(), e = T.estado(); if (!dlg.open) campo.value = '';
    dlg.classList.toggle('entrada', !!entrada); q('h3').textContent = entrada ? 'O sistema precisa do token do JMS' : 'Token do JMS'; q('.f .p').textContent = entrada ? 'Testar e abrir para todos' : 'Testar e salvar';
    const n = T.quantos(); info(e === 'vencido' ? 'Todos os tokens que o sistema tinha venceram. Cole o seu.' : t ? (n > 1 ? `O sistema tem ${n} tokens que valem; o último foi colado em ` : 'O sistema já tem um token, colado em ') + new Date(t.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }) + '. Cole o seu também: quando um vencer, o sistema segue com o outro.' : '', e === 'vencido' ? 'ruim' : '');
    if (!dlg.open) dlg.showModal(); campo.focus();
  }
  q('.tk').onclick = q('.av').onclick = () => abrirToken(); q('.fecha').onclick = () => dlg.close();
  q('form').onsubmit = async (e) => {
    e.preventDefault(); const valor = T.limpa(campo.value), b = q('.f .p'); if (!valor) return info('Cole o token.', 'ruim'); b.disabled = true; info('Testando no JMS…');
    try { await T.guardar(valor); campo.value = ''; entrando = false; dlg.close(); } catch (x) { info('Não salvou: ' + x.message + '.', 'ruim'); } finally { b.disabled = false; }
  };

  // ---------- entrada: sem um token que o JMS aceite nenhuma página abre. Com um, colado por qualquer pessoa, todos passam direto ----------
  function entrada() { const e = T.estado(); if (entrando || e === 'ok' || e === 'lendo') return; entrando = true; abrirToken(true); }
  const entrou = () => { if (entrando) { entrando = false; dlg.close(); } };
  dlg.addEventListener('cancel', (e) => { if (entrando) e.preventDefault(); }); dlg.addEventListener('close', () => { if (entrando) dlg.showModal(); });   // Esc não fecha a entrada

  const naCarga = () => { const e = T.estado(); if (root.Carga && e !== 'lendo') root.Carga.motivo(e === 'ok' ? '' : e === 'vencido' ? 'Os tokens do JMS venceram. Cole um novo para continuar.' : 'O sistema está sem token do JMS.', e !== 'ok'); };
  T.aoEstado(() => { const h = lista.clientHeight; situacao(); if (lista.clientHeight !== h) rolar(); naCarga(); if (T.estado() === 'ok') entrou(); else entrada(); });
  root.addEventListener('menu:onde', marcar); marcar(); abrirGrupo((q('a[aria-current]') || q('.gr a')).closest('.gr') || grupos[0]); situacao(); rolar(true); naCarga(); entrada();
  /** a TV, a fila e a ordem avisam: o servidor respondeu com dados ou disse que o sistema está sem token */
  const deixou = (sim) => { if (sim) T.valeu(); else T.recusado(); };
  root.Menu = { abrirToken: () => abrirToken(), deixou, aberto: () => dlg.open };
})(window);
