'use strict';
/* TELA DE CARREGAMENTO, a mesma em todas as páginas (pedido de 25/12/2026): enquanto o JMS está sendo lido ela cobre todo o conteúdo e mostra o andamento; só sai quando tudo foi lido,
   para ninguém ver número pela metade. O menu lateral fica por cima dela e continua funcionando. Depois de aberta, as atualizações correm por trás.
   Uso: Carga.espera(['tv', 'kpi'])            o que a página precisa ter antes de abrir (sem isso, um só: o primeiro que chegar)
        Carga.por('tv', passos, completa)      passos = [{ n: nome, feito, de, erro, nota }]
        Carga.cobrir('tv')                     vai ler outra coisa (outro período, servidor reiniciado): cobre de novo
        Carga.voltar('texto', f)               botão para desistir e voltar ao que estava aberto
        Carga.motivo('texto', comBotao)        por que está parada; '' limpa
   Fica num shadow root, fora do <body>: a escala e o CSS da página não mexem nela. */
(function (root) {
  const CSS = `*{box-sizing:border-box;margin:0;padding:0}[hidden]{display:none!important}:host{font:500 14px/1.45 'Segoe UI',system-ui,-apple-system,sans-serif;color:#212529}
.tela{position:absolute;inset:0;display:grid;place-items:center;padding:16px;overflow:auto;background:#ECEEF1}.cx{width:min(560px,100%);padding:22px 24px 20px;border-radius:14px;background:#fff;box-shadow:0 1px 3px #0002}
h2{display:flex;align-items:baseline;gap:10px;font-size:20px;line-height:1.25}h2 b{margin-left:auto;font-size:26px;font-variant-numeric:tabular-nums;color:#D0202E}p{margin-top:4px;color:#5F656D}
.tr{height:8px;margin:14px 0 12px;border-radius:9px;background:#E3E6EA;overflow:hidden}.tr i{display:block;height:100%;width:0;border-radius:9px;background:#D0202E;transition:width .5s ease}
ul{list-style:none}li{display:grid;grid-template-columns:9px minmax(0,1fr) auto;align-items:baseline;gap:2px 10px;padding:7px 0;border-top:1px solid #EEF0F2}li::before{content:"";width:9px;height:9px;border-radius:50%;background:#CED4DA}li b{font-weight:600}li span{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;color:#5F656D}li small{grid-column:2/-1;font-size:12.5px;color:#B3261E}
li.ok::before{background:#2F9E44}li.ok span{color:#2B8A3E}li.vai::before{background:#D0202E;animation:p 1.1s ease-in-out infinite alternate}@keyframes p{to{opacity:.25}}
.mot{margin-top:12px;padding:10px 12px;border-radius:9px;background:#FFF3BF;color:#5C3C00;font-weight:600}.mot button{display:block;margin-top:8px;height:38px;padding:0 14px;border:0;border-radius:9px;background:#D0202E;color:#fff;font:600 14px 'Segoe UI',system-ui,sans-serif;cursor:pointer}:focus-visible{outline:2px solid #1C5FBF;outline-offset:2px}
.vt{display:block;margin-top:14px;height:38px;padding:0 14px;border:1px solid #CED4DA;border-radius:9px;background:#fff;color:#212529;font:600 14px 'Segoe UI',system-ui,sans-serif;cursor:pointer}
.av{position:absolute;left:12px;right:12px;bottom:12px;display:flex;gap:12px;align-items:center;width:fit-content;max-width:calc(100% - 24px);padding:9px 10px 9px 14px;border-radius:10px;background:#5C3C00;color:#fff;font-size:13px;box-shadow:0 4px 18px #0004;pointer-events:auto}.av button{height:32px;padding:0 12px;border:0;border-radius:8px;background:#fff3;color:#fff;font:600 13px 'Segoe UI',system-ui,sans-serif;cursor:pointer}
@media (max-width:899px){.cx{padding:18px 16px}h2{font-size:18px}}@media (prefers-reduced-motion:reduce){.tr i{transition:none}li.vai::before{animation:none}}`;
  const host = document.createElement('tela-carga'), s = host.attachShadow({ mode: 'open' }), q = (x) => s.querySelector(x), fmt = (n) => Number(n || 0).toLocaleString('pt-BR'), html = document.documentElement;
  s.innerHTML = `<style>${CSS}</style><div class="tela" role="status" aria-live="off"><div class="cx"><h2>Cruzando dados<b>0%</b></h2><p>A tela abre quando a leitura estiver completa. <span class="t"></span></p><div class="tr" role="progressbar" aria-label="Leitura dos dados" aria-valuemin="0" aria-valuemax="100"><i></i></div><ul></ul><div class="mot" role="alert" hidden><span></span><button type="button" hidden>Colar o token do JMS</button></div><button type="button" class="vt" hidden></button></div></div><div class="av" role="status" hidden><span></span><button type="button">Entendi</button></div>`;
  html.insertBefore(host, document.body);
  const G = new Map(); let aberta = false, inicio = Date.now(), maior = 0, visto = '';
  const fracao = (p) => (p.de ? Math.min(1, p.feito / p.de) : 1), falta = (p) => p.feito < p.de, trava = () => { if (document.body) document.body.inert = !aberta; };
  function pintar() {
    host.className = aberta ? 'livre' : ''; trava(); q('.tela').hidden = aberta; if (aberta) return;
    const l = [...G.values()].flatMap((g) => g.l), n = l.length + [...G.values()].filter((g) => !g.l.length).length; maior = Math.max(maior, n ? Math.floor(100 * l.reduce((a, p) => a + fracao(p), 0) / n) : 0); const pct = Math.min(99, maior);
    q('h2 b').textContent = pct + '%'; q('.tr i').style.width = pct + '%'; q('.tr').setAttribute('aria-valuenow', pct);
    q('ul').replaceChildren(...l.map((p) => { const li = document.createElement('li'), b = document.createElement('b'), v = document.createElement('span'); li.className = !falta(p) ? 'ok' : p.feito || p.vai ? 'vai' : ''; b.textContent = p.n; v.textContent = !falta(p) ? (p.de > 1 ? fmt(p.de) + ' lidos' : 'lido') : p.nota || (p.de > 1 ? `${fmt(p.feito)} de ${fmt(p.de)}` : 'lendo'); li.append(b, v); if (falta(p) && p.erro) { const e = document.createElement('small'); e.textContent = p.erro; li.append(e); } return li; }));
  }
  function relogio() { if (aberta) return; const x = Math.round((Date.now() - inicio) / 1000); q('.t').textContent = x < 5 ? '' : 'Lendo há ' + (x < 60 ? x + ' s' : Math.floor(x / 60) + ' min ' + String(x % 60).padStart(2, '0') + ' s') + '.'; }
  /** abriu sem alguma fonte que só completa o JMS: diz qual e por quê. calado = só a página que usa a fonte diz (os horários ideais, na Composição) */
  function avisar() { const l = [...G.values()].flatMap((g) => g.l).filter((p) => falta(p) && p.erro && !p.calado), t = l.map((p) => `${p.n}: ${p.erro}`).join(' · '); if (t === visto) return; visto = t; q('.av').hidden = !t; q('.av span').textContent = t && 'Faltou ler: ' + t; }
  const espera = (ks) => { for (const k of ks) if (!G.has(k)) G.set(k, { l: [], ok: false }); pintar(); };
  function por(k, l, ok) { G.set(k, { l: l || [], ok: !!ok }); if (!aberta && [...G.values()].every((g) => g.ok)) { aberta = true; motivo(''); voltar(''); root.dispatchEvent(new Event('carga:aberta')); } pintar(); if (aberta) avisar(); }
  function cobrir(k) { const g = G.get(k); if (g) g.ok = false; else G.set(k, { l: [], ok: false }); if (aberta) { aberta = false; inicio = Date.now(); maior = 0; } pintar(); }
  function motivo(t, botao) { q('.mot').hidden = !t; q('.mot span').textContent = t || ''; q('.mot button').hidden = !botao; }
  /** desistir da leitura e voltar ao que estava aberto */
  function voltar(t, f) { const b = q('.vt'); b.hidden = !t; b.textContent = t || ''; b.onclick = f || null; }
  q('.mot button').onclick = () => root.Menu && root.Menu.abrirToken(); q('.av button').onclick = () => { q('.av').hidden = true; };
  document.addEventListener('DOMContentLoaded', trava); setInterval(relogio, 1000); pintar();
  root.Carga = { espera, por, cobrir, motivo, voltar, aberta: () => aberta };
})(window);
