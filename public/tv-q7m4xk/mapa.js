'use strict';
/* Mapa de veículos em tela cheia. À direita, a lista do mais perto ao mais longe, com rota, ID, placas, motorista e o botão do WhatsApp; no mapa, ruas, trânsito, satélite ou
   escuro, anéis de distância e rastros. Tocando num caminhão aparecem o caminho que falta pela estrada, o provável desde a origem, as paradas e a cidade onde ele está.
   Abre pelo botão Mapa, tocando no mapa da TV ou pelo endereço com ?mapa. */
(function (root) {
  const R = root.TV, C = root.TVC, { $, esc, fmtN, span, ler, gravar } = C, CGE = [R.CGE.lat, R.CGE.lng], ANEIS = [100, 250, 500], RELER = 5 * 60e3, EM_USO = 2 * 60e3;
  let mapa = null, camadas = null, fundo = null, estilo = '', sel = '', chave = '', d = null, linhas = '', cam = null, pedido = '', rastros = {}, rastrosEm = 0, fundoEm = 0, mexeu = false, toque = 0, vistos = '';
  const liga = Object.assign({ aneis: true, rastros: false, fundo: 'ruas' }, ler('mapa', {})), aberto = () => !$('mapao').hidden, L = () => root.L;
  const selo = (v) => root.CHEGADA.selo(v.ponto, d.agora), dmhm = (s) => (s ? (s.slice(0, 10) === d.agora.slice(0, 10) ? '' : s.slice(8, 10) + '/' + s.slice(5, 7) + ' ') + s.slice(11, 16) : '—');
  const cor = (v) => (v.fora ? 'fora' : d.kmDe(v) === null ? 'velho' : v.atrasado ? 'atr' : 'ok'), achar = (id) => d.vem.find((v) => v.id === id);
  const dist = (v) => { const k = d.kmDe(v); return k !== null ? (v.kmAprox ? '≈ ' : '') + fmtN(k) + ' km' : v.sinal === null ? 'sem posição' : 'sem sinal há ' + span(v.sinal); };
  const chega = (v) => (!v.eta.h ? 'sem previsão' : v.eta.vencida ? 'era para ' + dmhm(v.eta.h) : 'chega ' + dmhm(v.eta.h) + (/^plano/.test(v.eta.f) ? ' (plano)' : ''));
  /** linha compacta do Mapbox -> [[lat, lng]] */
  function abrirLinha(s) { const out = []; let i = 0, a = 0, o = 0; const n = () => { let r = 0, k = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << k; k += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { a += n(); o += n(); out.push([a / 1e5, o / 1e5]); } return out; }

  // ---------- lista ----------
  /** motorista e contato. O telefone vem do JMS; sem ele a tela diz por quê */
  function contato(v) {
    const z = R.zap(v.fone), falta = v.fone === '*' ? 'o JMS mostra o telefone com asteriscos' : !v.naJms ? 'viagem não achada no JMS' : v.fone ? 'telefone incompleto no JMS' : 'sem telefone no JMS';
    return `<div class="cont"><span><b>${esc(v.motorista || 'motorista não informado')}</b>${z ? `<a href="tel:+${z}">${esc(R.foneBonito(v.fone))}</a>` : `<small>${falta}</small>`}</span>${z ? `<a class="zap" href="https://wa.me/${z}" target="_blank" rel="noopener noreferrer" aria-label="Abrir o WhatsApp de ${esc(v.motorista || 'motorista')}">${Icone('conversa')}WhatsApp</a>` : ''}</div>`;
  }
  const placas = (v) => (v.placas.length ? `<span class="placas">${v.placas.map(esc).join(' · ')}</span>` : 'sem placa');
  function detalhe(v) {
    const l = (r, x) => (x ? `<dt>${r}</dt><dd>${x}</dd>` : ''), vel = v.pos && v.sinal <= 60 && v.pos.vel !== null ? (v.pos.vel > 5 ? Math.round(v.pos.vel) + ' km/h' : 'parado') : '', c = cam && cam.id === v.id ? cam : null, resta = c && c.resta;
    return `<dl class="det">${l('Onde está', esc((c && c.lugar) || v.lugar))}${l('Último sinal', v.pos ? `${dmhm(v.pos.em)}, há ${span(v.sinal)}${vel ? ' · ' + vel : ''}` : 'sem posição na Techis')}${l('Pela estrada', resta ? `${fmtN(resta.km)} km · ${span(resta.min)} de carro com o trânsito de agora` : c && c.erro ? esc(c.erro) : v.pos && !c && d.fundo ? 'calculando…' : '')}${l('Previsão', esc(chega(v)) + (v.eta.f ? ` · ${esc(v.eta.f)}` : ''))}${l('Combinado', dmhm(v.plan))}${l('Saiu da origem', v.saiu ? dmhm(v.saiu) : '')}${l('Origem', esc(v.origem))}${l('Pacotes', v.prevF ? `${fmtN(v.prev)} para o CGE${v.prevF === 'JMS' ? ', pela carga do JMS' : ', pela planilha'}` : 'sem quantidade')}${l('Transportadora', esc(v.transp))}${l('Veículo', esc(v.veiculo))}</dl>`;
  }
  function lista() {
    const uma = (v, i) => `<li class="cam ${v.id === sel ? 'sel' : ''}" data-li="${esc(v.id)}"><button data-id="${esc(v.id)}" aria-expanded="${v.id === sel}"><i class="${cor(v)}">${i + 1}</i><b>${esc(d.nome(v))}</b><em>${esc(dist(v))}</em><small>${esc(v.id)} · ${placas(v)}</small><small>${esc(chega(v))}${v.lugar ? ' · ' + esc(v.lugar) : ''}${v.fora ? ' · <strong>falta lançar na planilha</strong>' : ''}</small></button>${root.CHEGADA.pego(v.ponto) || v.id === sel ? selo(v) : ''}${v.id === sel ? detalhe(v) : ''}${contato(v)}</li>`;
    const base = (v) => `<li class="cam base"><div><b>${esc(d.nome(v))}</b><em>${v.sit === 'descg' && v.receb.f ? `${fmtN(v.receb.q)} de ${v.prev ? fmtN(v.prev) : '?'}` : v.prev ? fmtN(v.prev) + ' pacotes' : 'sem quantidade'}</em><small>${esc(v.id)} · ${placas(v)}</small>${v.parado ? `<small>parou ${dmhm(v.parado)}: falta finalizar no JMS</small>` : v.ini && v.sit === 'descg' ? `<small>deslacre ${dmhm(v.ini)}</small>` : ''}${selo(v) || (v.chegou ? `<small>chegou ${dmhm(v.chegou)}</small>` : '')}</div>${contato(v)}</li>`;
    const grupo = (t, l, f) => (l.length ? `<h3>${t} · ${l.length}</h3><ol>${l.map(f).join('')}</ol>` : ''), h = grupo('A caminho, do mais perto ao mais longe', d.vem, uma) + grupo('No pátio', d.fila, base) + grupo('Descarregando', d.doca, base) || '<p class="vazio">Nenhum veículo agora.</p>';
    if (h !== linhas) { linhas = h; const el = $('mapaoLista'), cx = el.parentElement, y = cx.scrollTop, foco = el.contains(document.activeElement) && document.activeElement.dataset.id; el.innerHTML = h; cx.scrollTop = y; if (foco) { const b = el.querySelector(`[data-id="${CSS.escape(foco)}"]`); if (b) b.focus({ preventScroll: true }); } }
  }

  // ---------- mapa ----------
  function criar() {
    mapa = L().map('mapaoMapa', { zoomSnap: 0.25, minZoom: 3, maxZoom: 18 }).setView(CGE, 6); mapa.attributionControl.setPrefix(false); mapa.on('zoomend', pinos); for (const e of ['pointerdown', 'wheel']) mapa.getContainer().addEventListener(e, () => { mexeu = true; }, { passive: true });
    camadas = Object.fromEntries(['aneis', 'rastros', 'foco', 'pinos'].map((k) => [k, L().layerGroup().addTo(mapa)]));
    L().circle(CGE, { radius: R.RAIO_KM * 1000, color: '#B5121B', weight: 2, fillOpacity: 0.12, interactive: false }).addTo(camadas.aneis);
    for (const km of ANEIS) { L().circle(CGE, { radius: km * 1000, color: '#5F656D', weight: 1.5, dashArray: '4 6', fill: false, interactive: false }).addTo(camadas.aneis); L().marker([CGE[0] + km / 111.2, CGE[1]], { interactive: false, icon: L().divIcon({ className: 'pinwrap', iconSize: [60, 18], iconAnchor: [30, 9], html: `<div class="anel">${km} km</div>` }) }).addTo(camadas.aneis); }
  }
  function vestir() {
    if (d.fundo && estilo !== liga.fundo) { if (fundo) fundo.remove(); estilo = liga.fundo; fundoEm = Date.now(); fundo = L().tileLayer('../api/tv/mapa/{e}/{z}/{x}/{y}', { e: estilo, tileSize: 512, zoomOffset: -1, minZoom: 3, maxZoom: 18, attribution: '© Mapbox © OpenStreetMap' + (estilo === 'satelite' ? ' © Maxar' : '') }).addTo(mapa); }
    else if (fundo && estilo === 'transito' && Date.now() - fundoEm > RELER) { fundoEm = Date.now(); fundo.redraw(); }
    for (const k of ['aneis', 'rastros']) if (liga[k] !== mapa.hasLayer(camadas[k])) { if (liga[k]) camadas[k].addTo(mapa); else camadas[k].remove(); }
    document.querySelectorAll('.mbotoes [data-fundo]').forEach((b) => { b.hidden = !d.fundo; b.setAttribute('aria-pressed', b.dataset.fundo === liga.fundo); }); document.querySelectorAll('.mbotoes [data-liga]').forEach((b) => b.setAttribute('aria-pressed', !!liga[b.dataset.liga]));
    $('mapao').classList.toggle('noite', d.fundo && (liga.fundo === 'escuro' || liga.fundo === 'satelite'));
  }
  /** cada caminhão leva o número da lista; a etiqueta com a distância só entra onde não cobre outra */
  function pinos() {
    if (!d || !mapa) return; camadas.pinos.clearLayers(); const ocupa = [], q0 = mapa.latLngToContainerPoint(CGE); ocupa.push([q0.x - 75, q0.y - 26, q0.x + 75, q0.y + 34]);
    L().marker(CGE, { interactive: false, zIndexOffset: -500, icon: L().divIcon({ className: 'pinwrap', iconSize: [150, 60], iconAnchor: [75, 24], html: `<div class="destpin">${Icone('patio')}<b>CGE</b><small>${d.fila.length} no pátio · ${R.emDoca(d.doca)}</small></div>` }) }).addTo(camadas.pinos);
    const com = d.vem.map((v, i) => ({ v, n: i + 1 })).filter((x) => x.v.pos); for (const x of com) { x.q = mapa.latLngToContainerPoint([x.v.pos.lat, x.v.pos.lng]); ocupa.push([x.q.x - 14, x.q.y - 14, x.q.x + 14, x.q.y + 14]); }
    for (const { v, n, q } of com.sort((a, b) => (b.v.id === sel) - (a.v.id === sel) || a.n - b.n)) {
      const w = 150, esq = q.x + 15 + w > mapa.getSize().x, r = esq ? [q.x - 15 - w, q.y - 14, q.x - 15, q.y + 14] : [q.x + 15, q.y - 14, q.x + 15 + w, q.y + 14], livre = v.id === sel || !ocupa.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]); if (livre) ocupa.push(r);
      L().marker([v.pos.lat, v.pos.lng], { title: `${d.nome(v)} · ${dist(v)}`, zIndexOffset: v.id === sel ? 3000 : 1000 - n, icon: L().divIcon({ className: 'pinwrap', iconSize: [28, 28], iconAnchor: [14, 14], html: `<div class="pino ${cor(v)} ${v.id === sel ? 'sel' : ''} ${esq ? 'esq' : ''}"><i>${n}</i>${livre ? `<span>${esc(v.origem || d.nome(v))} · ${esc(d.kmDe(v) === null ? 'sem sinal' : dist(v))}</span>` : ''}</div>` }) })
        .bindTooltip(`<b>${esc(d.nome(v))}</b><br>${esc(v.id)}<br>${esc(dist(v))} · ${esc(chega(v))}${v.lugar ? '<br>' + esc(v.lugar) : ''}`, { direction: 'top', offset: [0, -14] }).on('click', () => escolher(v.id)).addTo(camadas.pinos);
    }
  }
  function desenharRastros() {
    camadas.rastros.clearLayers(); if (!liga.rastros) return;
    for (const v of d.vem) if (v.pos) { const p = [v.pos.lat, v.pos.lng], r = rastros[v.id] || []; if (r.length > 1) L().polyline(r.concat([p]), { color: '#6D3FC4', weight: 3, opacity: 0.8, interactive: false }).addTo(camadas.rastros); L().polyline([p, CGE], { color: '#5F656D', weight: 1.5, opacity: 0.7, dashArray: '4 6', interactive: false }).addTo(camadas.rastros); }
  }
  async function lerRastros() { if (!liga.rastros || Date.now() - rastrosEm < 60e3) return; rastrosEm = Date.now(); try { rastros = await C.pedir('rastros'); desenharRastros(); } catch (_) { /* tenta de novo no próximo minuto */ } }
  function enquadrar() { const p = d.vem.filter((v) => v.pos).map((v) => [v.pos.lat, v.pos.lng]); if (p.length) mapa.fitBounds(L().latLngBounds(p.concat([CGE])), { padding: [60, 60], maxZoom: 11, animate: false }); else mapa.setView(CGE, 9, { animate: false }); }

  // ---------- caminhão escolhido ----------
  function foco(v, enquadra) {
    camadas.foco.clearLayers(); const c = cam && cam.id === v.id ? cam : null; $('mapaoLinhas').hidden = !v.pos; if (!v.pos) return; const p = [v.pos.lat, v.pos.lng], pts = [p, CGE];
    const traco = (l, casca, op, enq) => { if (l.length < 2) return; L().polyline(l, { color: '#fff', weight: op.weight + 4, opacity: casca, interactive: false }).addTo(camadas.foco); L().polyline(l, Object.assign({ interactive: false, lineCap: 'round' }, op)).addTo(camadas.foco); if (enq) l.forEach((x) => pts.push(x)); };   // o enquadramento é o do trecho que falta
    if (c && c.feito) traco(abrirLinha(c.feito.linha), 0.5, { color: '#5F656D', weight: 4, opacity: 0.85 });
    if (c && c.rastro) traco(c.rastro.map((x) => [x.lat, x.lng]).concat([p]), 0.6, { color: '#6D3FC4', weight: 4 });
    if (c && c.resta) traco(abrirLinha(c.resta.linha), 0.8, { color: '#1D4ED8', weight: 5 }, true); else traco([p, CGE], 0.6, { color: '#1D4ED8', weight: 3, dashArray: '3 9' });
    ((c && c.paradas) || []).forEach((s, i) => { L().marker([s.lat, s.lng], { icon: L().divIcon({ className: 'pinwrap', iconSize: [24, 24], iconAnchor: [12, 12], html: `<div class="parada ${s.feita ? 'feita' : s.frente ? 'frente' : ''}">${i ? i : 'O'}</div>` }) }).bindTooltip(`<b>${esc(s.n)}</b>${i ? '' : ' · origem'}${s.plano ? '<br>combinado ' + dmhm(s.plano) : ''}<br>${s.feita ? 'passou ' + dmhm(s.feita) : s.frente ? 'ainda vai passar' : 'sem baixa na Techis'}`, { direction: 'top', offset: [0, -10] }).addTo(camadas.foco); });
    if (enquadra) mapa.fitBounds(L().latLngBounds(pts), { padding: [50, 50], maxZoom: 12, animate: false });
  }
  /** pede o caminho pela estrada; de novo quando chega posição nova ou depois de 5 min */
  async function buscarCaminho(v, enquadra) {
    const k = v.id + v.pos.em + Math.floor(Date.now() / RELER); if (pedido === k || !d.fundo) return; pedido = k; let r; try { r = await C.pedir('caminho?id=' + encodeURIComponent(v.id)); if (!r.resta) r.erro = 'o Mapbox não respondeu'; } catch (e) { r = { id: v.id, erro: e.message }; }
    if (sel !== v.id) return; if (r.erro && cam && cam.id === v.id && cam.resta) return; cam = r; const a = achar(v.id); if (!a || !aberto()) return; foco(a, enquadra); lista();
  }
  function escolher(id, daLista) {
    const v = achar(id); if (!v) return; if (daLista && sel === id) return soltar(); sel = id; pedido = ''; if (!cam || cam.id !== id) cam = null; lista(); pinos(); foco(v, true); if (v.pos) buscarCaminho(v, true);
    const li = document.querySelector(`[data-li="${CSS.escape(id)}"]`); if (li) li.scrollIntoView({ block: 'nearest' });
  }
  function soltar() { sel = ''; cam = null; pedido = ''; $('mapaoLinhas').hidden = true; if (camadas) camadas.foco.clearLayers(); lista(); pinos(); }

  /** x = { vem, fila, doca, agora, nome(v), kmDe(v), fundo: há mapa de fundo?, aviso } */
  function desenhar(x) {
    d = x; if (!aberto() || !L()) return; if (!mapa) criar(); vestir();
    $('mapaoAviso').textContent = [x.aviso, x.fundo ? '' : 'Mapa sem fundo e sem caminho pela estrada: falta MAPBOX_TOKEN no servidor.'].filter(Boolean).join(' '); if (sel && !achar(sel)) soltar(); lista();
    const ids = x.vem.filter((v) => v.pos).map((v) => v.id).sort().join(); if (ids !== vistos && !mexeu && !sel) { vistos = ids; mapa.invalidateSize(); enquadrar(); }   // até alguém mexer, o mapa mostra todos
    const k = JSON.stringify([x.fila.length, x.doca.length, x.vem.map((v) => [v.id, v.pos, x.kmDe(v), v.atrasado, v.fora])]); if (k !== chave) { chave = k; pinos(); desenharRastros(); if (sel) foco(achar(sel), false); }
    lerRastros(); if (sel) { const v = achar(sel); if (v.pos) buscarCaminho(v, false); }
  }
  const endereco = (m) => { history.replaceState(null, '', location.pathname + (m ? '?mapa' : '')); dispatchEvent(new Event('menu:onde')); };
  function abrir() { if (aberto() || !d) return; $('mapao').hidden = false; mexeu = false; vistos = '-'; chave = linhas = ''; endereco(true); desenhar(d); $('mapaoFecha').focus(); }
  function fechar() { if (camadas) soltar(); $('mapao').hidden = true; endereco(false); }
  $('mapaoFecha').onclick = fechar; $('mapaoTodos').onclick = () => { soltar(); mexeu = false; enquadrar(); };
  for (const e of ['pointerdown', 'keydown', 'wheel']) $('mapao').addEventListener(e, () => { toque = Date.now(); }, { passive: true });
  $('mapaoLista').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) escolher(b.dataset.id, true); };
  document.querySelector('.mbotoes').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.fundo) liga.fundo = b.dataset.fundo; else liga[b.dataset.liga] = !liga[b.dataset.liga]; gravar('mapa', liga); vestir(); rastrosEm = 0; desenharRastros(); lerRastros(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && aberto() && $('chamada').hidden && !$('cfg').open) { if (sel) { soltar(); enquadrar(); } else fechar(); } }); addEventListener('resize', () => { if (mapa && aberto()) mapa.invalidateSize(); });
  root.TVMAPA = { abrir, fechar, aberto, emUso: () => aberto() && Date.now() - toque < EM_USO, desenhar, pronto: () => !!d, pedido: () => /[?&]mapa\b/.test(location.search), viagemPedida: () => new URLSearchParams(location.search).get('mapa') || '', escolher: (id) => escolher(id, false) };
})(window);
