'use strict';
/* BARRA DE LEITURA DO JMS. Conta as consultas ao JMS que a tela faz. A porcentagem só aparece quando o total é conhecido
   (espelha a barra da própria tela). Sem total conhecido, mostra quantas consultas responderam: porcentagem inventada não aparece. */
(function () {
  if (window.JMSProg) return;
  const JMS = '/api/jms/';
  const CALMA = 1500, FICA = 4000, LENTA = 20000;
  const BARRAS = ['barra'];                                     // barra da própria tela (largura em %)
  let abertas = new Map(), feitas = 0, falhas = 0, inicio = 0, parouEm = 0, seq = 0;
  let informado = null, caixa = null, relogio = null, dispensado = false;

  const nf = (n) => Number(n || 0).toLocaleString('pt-BR');
  const tempo = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s'; };

  function montar() {
    if (caixa || !document.body) return caixa;
    const estilo = document.createElement('style');
    estilo.textContent = '.jmsp{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483000;width:min(460px,calc(100vw - 24px));box-sizing:border-box;background:#1d2733;color:#fff;border-radius:10px;padding:9px 12px 10px;font:12px/1.35 system-ui,Segoe UI,Roboto,sans-serif;box-shadow:0 6px 22px rgba(0,0,0,.28);pointer-events:none;text-align:left}'
      + '.jmsp[hidden]{display:none}.jmsp-l{display:flex;gap:10px;align-items:baseline;justify-content:space-between}.jmsp-t{font-weight:600;min-width:0}.jmsp-p{font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}'
      + '.jmsp-d{color:#b9c4d0;margin-top:1px;font-variant-numeric:tabular-nums}.jmsp-x{pointer-events:auto;background:none;border:0;color:#b9c4d0;font:inherit;cursor:pointer;padding:0 0 0 2px;margin:0;min-width:0;width:auto;height:auto;box-shadow:none}'
      + '.jmsp-b{height:6px;margin-top:7px;border-radius:3px;background:rgba(255,255,255,.16);overflow:hidden}.jmsp-b i{display:block;height:100%;width:0;border-radius:3px;background:#4c8dff;transition:width .25s}'
      + '.jmsp.solta .jmsp-b i{width:35%;animation:jmsp 1.3s ease-in-out infinite;transition:none}.jmsp.ok .jmsp-b i{background:#2e9d5b}.jmsp.falha .jmsp-b i{background:#e0a33a}'
      + '@keyframes jmsp{0%{margin-left:-35%}100%{margin-left:100%}}@media print{.jmsp{display:none}}';
    caixa = document.createElement('div');
    caixa.className = 'jmsp'; caixa.hidden = true; caixa.setAttribute('role', 'status');
    caixa.innerHTML = '<div class="jmsp-l"><span class="jmsp-t"></span><span><span class="jmsp-p"></span> <button type="button" class="jmsp-x" aria-label="Esconder a barra de leitura">✕</button></span></div><div class="jmsp-d"></div><div class="jmsp-b" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div>';
    caixa.querySelector('.jmsp-x').addEventListener('click', () => { dispensado = true; caixa.hidden = true; });
    document.head.appendChild(estilo); document.body.appendChild(caixa);
    return caixa;
  }

  /** barra própria do módulo em andamento (entre 0 e 100) */
  function daTela() {
    for (const id of BARRAS) {
      const el = document.getElementById(id); if (!el) continue;
      const w = String(el.style.width || ''); if (!w.endsWith('%')) continue;
      const v = parseFloat(w); if (v > 0 && v < 100) return v;
    }
    return null;
  }

  function desenhar() {
    // quem informou o total e parou de informar não prende a barra
    if (informado && !abertas.size && Date.now() - informado.em > 60000) { informado = null; talvezParar(); }
    const agora = Date.now(), lendo = abertas.size > 0 || !!informado || (parouEm && agora - parouEm < CALMA);
    if (!inicio) return parar();
    if (!montar()) return;
    let texto, detalhe, pct = null, classe = '';
    const contagem = () => [feitas ? nf(feitas) + (feitas === 1 ? ' consulta respondida' : ' consultas respondidas') : '', abertas.size ? nf(abertas.size) + ' aguardando' : '', falhas ? nf(falhas) + (falhas === 1 ? ' falhou' : ' falharam') : ''].filter(Boolean).join(' · ');
    if (lendo) {
      if (informado && informado.total > 0) { pct = Math.min(100, (100 * informado.feitas) / informado.total); texto = informado.texto || 'Lendo o JMS'; detalhe = [informado.emPorcento ? '' : nf(informado.feitas) + ' de ' + nf(informado.total), contagem()].filter(Boolean).join(' · '); }
      else { pct = daTela(); texto = (informado && informado.texto) || 'Lendo o JMS'; detalhe = contagem() || 'consultando'; }
      detalhe += ' · ' + tempo(agora - inicio);
      const maisAntiga = Math.min.apply(null, Array.from(abertas.values()).concat([agora]));
      if (agora - maisAntiga > LENTA) detalhe += ' · o JMS está demorando a responder';
    } else {
      if (agora - parouEm > CALMA + FICA) { inicio = 0; return parar(); }
      classe = falhas ? 'falha' : 'ok'; pct = 100;
      texto = falhas ? 'Leitura do JMS terminou com consultas que falharam' : 'Leitura do JMS concluída';
      detalhe = contagem() + ' · ' + tempo(parouEm - inicio);
    }
    if (falhas && lendo) classe = 'falha';
    caixa.className = 'jmsp ' + classe + (pct === null ? ' solta' : '');
    caixa.querySelector('.jmsp-t').textContent = texto;
    caixa.querySelector('.jmsp-d').textContent = detalhe;
    caixa.querySelector('.jmsp-p').textContent = pct === null ? '' : Math.floor(pct) + '%';
    const trilho = caixa.querySelector('.jmsp-b'), cheio = trilho.firstChild;
    cheio.style.width = pct === null ? '' : pct + '%';
    if (pct === null) trilho.removeAttribute('aria-valuenow'); else trilho.setAttribute('aria-valuenow', String(Math.floor(pct)));
    // consulta única e rápida não pisca a barra
    caixa.hidden = dispensado || (agora - inicio < 700 && !informado);
  }
  function parar() { if (relogio) { clearInterval(relogio); relogio = null; } if (caixa) caixa.hidden = true; }
  function ligar() {
    const agora = Date.now();
    if (!inicio || (parouEm && agora - parouEm >= CALMA)) { inicio = agora; feitas = 0; falhas = 0; dispensado = false; }
    parouEm = 0;
    if (!relogio) relogio = setInterval(desenhar, 300);
  }
  const talvezParar = () => { if (!abertas.size && !informado) parouEm = Date.now(); };
  function abrir() { ligar(); const id = ++seq; abertas.set(id, Date.now()); return id; }
  function fechar(id, falhou) { if (!abertas.delete(id)) return; if (falhou === true) falhas++; else if (falhou === false) feitas++; talvezParar(); }

  window.JMSProg = {
    /** o módulo informa o total conhecido: etapa(feitas, total, 'texto'); emPorcento esconde o "x de y" */
    etapa(feitasDaEtapa, total, texto, emPorcento) { ligar(); informado = { feitas: Math.max(0, Number(feitasDaEtapa) || 0), total: Math.max(0, Number(total) || 0), texto: texto || '', emPorcento: !!emPorcento, em: Date.now() }; desenhar(); },
    fim() { if (!informado) return; informado = null; talvezParar(); },
    estado: () => ({ abertas: abertas.size, feitas, falhas, informado: informado && Object.assign({}, informado) })
  };

  const abortou = (e) => !!e && (e.name === 'AbortError' || /abort|interrompid/i.test(String(e.message || e)));

  // consulta direta
  const original = window.fetch;
  if (typeof original === 'function') window.fetch = function (alvo, opcoes) {
    const url = typeof alvo === 'string' ? alvo : (alvo && (alvo.url || alvo.href)) || '';
    const p = original.apply(this, arguments);
    if (!String(url).includes(JMS)) return p;
    const id = abrir();
    p.then((r) => fechar(id, !r.ok), (e) => fechar(id, abortou(e) ? null : true));
    return p;
  };
})();
