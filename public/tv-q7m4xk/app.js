'use strict';
/* Tela da TV de Recebimento. Pergunta ao servidor a cada 10 s e redesenha a cada segundo cheio de 2 em 2: horas de espera, previsões e avisos andam sozinhos.
   Fonte parada aparece no alto com a hora da última leitura; o que depende dela fica apagado ou some, nunca passa por atual. */
(function () {
  const R = window.TV, H = window.CHEGADA, V = window.TVVOZ, C = window.TVC, M = window.TVMAPA, { $, esc, fmtN, span, ler, gravar } = C;
  const DE_NOVO = 10e3, QUADRO_MIN = 15e3, QUADRO_MAX = 90e3, SINAL_MAX = 60, PERTO = 5, LEMBRAR = 10 * 60e3, LEMBRAR_PDA = 30 * 60e3, VOLTA_HOJE = 3 * 60e3;
  const LIMITE = { planilha: 3 * 60e3, techis: 5 * 60e3, jms: 5 * 60e3, bipes: 5 * 60e3 }, NOME = { planilha: 'Planilha', techis: 'Techis', jms: 'JMS' };
  let est = null, semServidor = 0, ultimo = 0, app = '', l = [], hoje = '', dia = '', diaEm = 0, agora = '';
  const celular = () => innerWidth < 900;
  const por = (el, html) => { if (el.__h !== html) { el.innerHTML = html; el.__h = html; } };
  const curto = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 99500 ? 0 : 1).replace('.', ',') + 'k' : String(Math.round(n || 0)));
  const hm = (s) => (s ? s.slice(11, 16) : '—'), dm = (s) => s.slice(8, 10) + '/' + s.slice(5, 7), dmhm = (s) => (s ? (s.slice(0, 10) === agora.slice(0, 10) ? '' : dm(s) + ' ') + hm(s) : '—');
  const ha = (s) => span(R.entre(s, agora)), duracoes = (d) => d.replace(/\{(\d+)\}/g, (_, m) => span(Number(m)));
  // nome da viagem = a rota sem horário e sequência: "CHV-CGE-0000-1" -> "CHV-CGE"
  const nome = (v) => R.up(v.rota).split('-').map((p) => p.trim()).filter((p) => /[A-Z]/.test(p)).join('-') || v.origem || v.id;
  const placas = (v) => (v.placas.length ? `<span class="placas">${v.placas.map(esc).join(' · ')}</span>` : '');
  const horaMs = (ms) => R.agoraBR(ms).slice(11, 16);

  // ---------- fontes ----------
  const parada = (k) => { const f = est && est.fontes[k]; return !f || !f.em || C.agoraMs() - f.em > LIMITE[k]; };
  function situacaoDa(k) {
    const f = est.fontes[k], idade = C.agoraMs() - f.em;
    if (!f.em) return f.erro ? 'não lida' : 'lendo…';
    return idade > LIMITE[k] ? 'parada desde ' + horaMs(f.em) : idade < 90e3 ? 'agora' : 'há ' + span(idade / 6e4);
  }
  /** o token do JMS só entra colado à mão, por qualquer pessoa: sem nenhum que valha, os avisos trazem o botão que abre a janela */
  const lendoTechis = () => !!est && !est.fontes.techis.em && !est.fontes.techis.erro;   // primeira leitura depois de o servidor subir
  function fontes() {
    if (!est) return;
    const espera = (k) => !est.fontes[k].em && !est.fontes[k].erro;   // a primeira leitura ainda não acabou: não é falha
    por($('fontes'), Object.keys(NOME).map((k) => `<li class="${parada(k) && !espera(k) ? 'ruim' : ''}"><b>${NOME[k]}</b><small>${esc(situacaoDa(k))}</small></li>`).join(''));
    const f = est.fontes, m = [], erro = (k) => (f[k].erro ? ` (${f[k].erro})` : '');
    if (semServidor) m.push(`Sem resposta do servidor desde ${horaMs(semServidor)}: a tela mostra a última leitura.`);
    if (parada('planilha') && !espera('planilha')) m.push(f.planilha.em ? `Planilha parada desde ${horaMs(f.planilha.em)}${erro('planilha')}: os volumes são dessa hora.` : `Planilha não lida${erro('planilha')}.`);
    if (f.planilha.aviso) m.push(f.planilha.aviso[0].toUpperCase() + f.planilha.aviso.slice(1) + ': vale o JMS.');
    if (parada('techis') && !espera('techis')) m.push(f.techis.em ? `Techis parada desde ${horaMs(f.techis.em)}${erro('techis')}: posição e previsão dos caminhões são dessa hora.` : `Techis não lida${erro('techis')}: sem posição nem previsão dos caminhões.`);
    if (parada('jms') && !espera('jms')) m.push(`JMS parado${f.jms.em ? ' desde ' + horaMs(f.jms.em) : ''}${erro('jms')}.`);
    if (parada('bipes') && !espera('bipes') && (f.bipes.em || f.bipes.erro)) m.push(`Contagem de descarga parada${f.bipes.em ? ' desde ' + horaMs(f.bipes.em) : ''}${erro('bipes')}: o que falta vem da planilha.`);
    const el = $('msg'); el.hidden = !m.length; el.className = semServidor || (parada('planilha') && !espera('planilha')) ? 'erro' : ''; por(el, esc(m.join(' ')));
    $('kpis').classList.toggle('velho', parada('planilha'));
  }

  // ---------- encaixe ----------
  const PALCO = 2080, BAIXO = 1120;   // largura e altura do painel antes de caber na tela: números maiores deixam tudo menor
  function encaixar() {
    const p = $('palco'); if (celular()) { p.style.width = p.style.height = p.style.transform = ''; } else {
      const larg = innerWidth - (parseFloat(getComputedStyle(document.documentElement).paddingLeft) || 0), forma = larg / innerHeight;   // sem o menu lateral
      const W = Math.max(PALCO, Math.min(2500, Math.round(BAIXO * forma))), H = Math.round(Math.max(BAIXO, Math.min(1420, W / forma))), k = Math.min(larg / W, innerHeight / H);
      p.style.width = W + 'px'; p.style.height = H + 'px'; p.style.transform = `translate(${Math.max(0, (larg - W * k) / 2)}px,${Math.max(0, (innerHeight - H * k) / 2)}px) scale(${k})`;
    }
    if (mapa) { mapa.invalidateSize(); enquadrado = ''; }
  }
  /** a lista encolhe até caber (nunca abaixo de `menor`, para dar para ler de longe); o que ainda sobrar vira "+ N" */
  function caber(el, menor) {
    const w = el && el.querySelector('.cabe'); if (!w) return;
    w.style.zoom = ''; w.querySelectorAll('.sobra').forEach((x) => x.remove()); const itens = [...w.children]; itens.forEach((x) => { x.style.display = ''; });
    if (celular() || el.clientHeight < 3) return;
    // mede de verdade em cada tamanho: menor, o texto quebra menos linhas e cabe antes do que a conta diria
    const cabeu = () => { const c = w.lastElementChild; return !c || w.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 0.5; };
    for (let z = 1; !cabeu() && z > menor;) { z = Math.max(menor, z - 0.04); w.style.zoom = String(Math.round(z * 100) / 100); }
    if (cabeu()) return; const nota = document.createElement('div'); nota.className = 'sobra'; w.appendChild(nota);
    for (let n = 1; n < itens.length; n++) { itens[itens.length - n].style.display = 'none'; nota.textContent = `+ ${n} na lista`; if (cabeu()) return; }
  }

  // ---------- cartões ----------
  const kmDe = (v) => (v.km !== null && v.sinal !== null && v.sinal <= SINAL_MAX ? Math.round(v.km) : null);
  const vindo = () => R.aCaminho(l, hoje, 'DIA', hoje);
  function cartao(cls, titulo, num, sub, pe) { return `<div class="k ${cls}"><h3>${titulo}</h3><div class="n">${num}</div><p>${sub}</p><p class="f">${pe || '&nbsp;'}</p></div>`; }
  function kpis() {
    const lida = est.fontes.planilha.em > 0, n = (x) => (lida ? fmtN(x) : '—'), c = R.cartoes(l, dia, 'DIA', hoje, C.recebidos()), vem = vindo(), fila = R.fila(l, C.prioridades());
    const px = vem.find((v) => v.eta.h && !v.eta.vencida), antigo = fila.map((v) => v.chegou).filter(Boolean).sort()[0], doca = l.filter((v) => v.sit === 'descg').sort((a, b) => (b.ini || '').localeCompare(a.ini || '')), cabem = celular() ? 99 : 9, mostra = doca.length > cabem ? doca.slice(0, cabem - 1) : doca; $('kpis').classList.toggle('muitos', doca.length > 6);
    // na doca: o que já foi bipado, de quanto se espera; sem a contagem do JMS, só o previsto, dito como previsto
    const linha = (v) => { const d = v.ini || v.chegou, r = v.receb.f; return `<div class="rlin ${d && R.entre(d, agora) > R.RECEB_MAX_MIN ? 'tarde' : ''}"><strong>${esc(nome(v))}</strong><b>${r ? fmtN(v.receb.q) : v.prev ? fmtN(v.prev) : '—'}</b><small><span>${esc(v.id)}</span><span>${r ? (v.prev ? `de ${fmtN(v.prev)} · ${Math.floor(100 * v.receb.q / v.prev)}%` : 'sem previsto') : 'previstos'}</span></small></div>`; };
    const contando = est.fontes.jms.em && !est.fontes.cargas.em && !est.fontes.cargas.erro, ja = c.entrou, nc = c.naoChegou;
    const nota = contando ? 'contando a carga no JMS…' : `${ja ? `${ja === 1 ? 'recebido' : 'recebidos'} <b>${n(ja)}</b>${c.emDescarga ? ` · em descarga <b>${n(c.emDescarga)}</b>` : ''} · por vir <b>${n(c.porVir)}</b>` : ''}${nc ? ` · ${nc === 1 ? 'não chegou' : 'não chegaram'} <b class="nc">${n(nc)}</b>` : ''}${c.conferindo ? ` · conferindo <b>${n(c.conferindo)}</b>` : ''}${c.semQtd.length ? ` · ${Icone('alerta')} ${c.semQtd.length} sem quantidade` : ''}${est.fontes.cargas.erro && !est.fontes.cargas.em ? ' · pela planilha: a carga não foi lida no JMS' : ''}`.replace(/^ · /, '');
    const fonte = c.unico ? (c.fora ? `<button type="button" class="ver" data-fora><b>${n(c.fora)}</b> fora do previsto</button>` : 'todos do previsto') : (c.peloJms && c.pelaPlanilha ? `bipes do JMS em ${c.peloJms}, planilha em ${c.pelaPlanilha}` : c.peloJms ? 'só dos caminhões acompanhados, pelos bipes do JMS' : c.pelaPlanilha ? 'pela QTD RECEBIDA da planilha' : '');
    por($('kpis'), [
      cartao('vol', dia === hoje ? 'Previsão do dia' : 'Previsão de ' + dm(dia), n(c.previsto), `pacotes em <b>${n(c.doDia.length)}</b> ${c.doDia.length === 1 ? 'caminhão' : 'caminhões'}`, nota),
      `<div class="k receb"><h3>Recebendo · ${lida ? doca.length : '—'}</h3>${doca.length ? `<div class="rtab n${Math.min(doca.length, 7)}">${mostra.map(linha).join('')}${doca.length > mostra.length ? `<div class="rlin mais"><strong>+ ${doca.length - mostra.length} caminhões</strong></div>` : ''}</div>` : `<p style="white-space:normal">${c.finalizando.length ? `nenhum aberto · ${n(c.finalizando.length)} ${c.finalizando.length === 1 ? 'finalizado' : 'finalizados'} no PDA com bipe entrando` : 'nenhum caminhão deslacrado'}</p>`}</div>`,
      cartao('patio', 'Esperando no pátio', n(fila.reduce((s, v) => s + v.prev, 0)), `pacotes em <b>${n(fila.length)}</b> ${fila.length === 1 ? 'caminhão' : 'caminhões'}`, antigo ? `o primeiro espera há <b>${ha(antigo)}</b>` : ''),
      cartao('prox', 'Próximo a chegar', px ? hm(px.eta.h) : '—', px ? `<b>${esc(nome(px))}</b>` : 'sem previsão pela frente', px ? `${px.eta.h.slice(0, 10) === agora.slice(0, 10) ? '' : dm(px.eta.h) + ' · '}<b>${esc(px.id)}</b> · ${px.eta.min <= 1 ? 'agora' : 'em ' + span(px.eta.min)} (${esc(px.eta.f === 'distância' ? 'pela distância' : px.eta.f)})` : ''),
      cartao('desc', dia === hoje ? 'Recebido' : 'Recebido em ' + dm(dia), n(c.entrou), `<b>${n(c.feitos.length)}</b> ${c.feitos.length === 1 ? 'pronto' : 'prontos'} · <b>${c.previsto ? Math.floor(c.pct) + '%' : '—'}</b> do previsto`, `<span class="barra"><i style="width:${Math.min(100, c.pct)}%"></i></span>bipados ${dia === hoje ? 'hoje' : 'no dia'} <b>${n(c.recebido)}</b>${fonte ? ' · ' + fonte : ''}`),
      cartao('pend', 'Pendente de descarga', n(c.pendente), `pacotes em <b>${n(c.pendentes)}</b> ${c.pendentes === 1 ? 'caminhão' : 'caminhões'}`, `doca <b>${n(c.descg.length)}</b>${c.finalizando.length ? ` · finalizado com bipe entrando <b>${n(c.finalizando.length)}</b>` : ''} · pátio <b>${n(c.fila.length)}</b> · vindo <b>${n(c.vindo.length)}</b>${c.origem.length ? ` · na origem <b>${n(c.origem.length)}</b>` : ''}`),
    ].join(''));
    if (!celular()) for (const el of $('kpis').querySelectorAll('.n')) { el.style.fontSize = ''; if (el.scrollWidth > el.clientWidth + 1) el.style.fontSize = Math.floor(parseFloat(getComputedStyle(el).fontSize) * el.clientWidth / el.scrollWidth) + 'px'; }
  }

  // ---------- recebido fora do previsto: de quem é cada pacote ----------
  const nomeV = (r) => R.up(r).split('-').map((p) => p.trim()).filter((p) => /[A-Z]/.test(p)).join('-'), deOnde = (x) => (x.tipo === 'nada' ? 'sem registro' : x.base || nomeV(x.nome) || x.origem || x.id);
  const FORA = [['mais', 'Acima da carga bipada na origem', 'caminhões do dia que trouxeram mais do que a origem bipou'], ['semq', 'De caminhões sem a carga no JMS', 'sem a quantidade carregada não entram no previsto'], ['longe', 'De caminhões que ainda não chegaram', 'o carregamento diz que vêm neles, mas já foram bipados aqui'], ['outro', 'De viagens de outros dias', 'chegaram em outro dia e só foram bipados agora'], ['base', 'Sem bipe de carregamento na base de saída', 'o JMS mostra a última base, mas não em qual caminhão embarcaram'], ['nada', 'Sem nenhum registro antes do CGE', 'o primeiro bipe do pacote no JMS foi aqui']];
  function verFora() {
    const c = R.cartoes(l, dia, 'DIA', hoje, C.recebidos()), linha = (x) => `<tr><td><b>${esc(deOnde(x))}</b>${x.id ? `<small>${esc(x.id)}</small>` : ''}</td><td>${x.dia ? dm(x.dia) : ''}</td><td>${fmtN(x.q)}</td></tr>`;
    por($('foraLista'), `<p>De <b>${fmtN(c.recebido)}</b> recebidos em ${dm(dia)}, <b>${fmtN(c.fora)}</b> não estavam no previsto do dia.</p>` + FORA.map(([t, nome, diz]) => { const v = c.deFora.filter((x) => x.tipo === t), g = v.filter((x) => x.q >= 5), p = v.filter((x) => x.q < 5), tab = (y) => `<table><thead><tr><th>${t === 'base' ? 'Base' : 'Viagem'}</th><th>${t === 'base' ? '' : 'Dia'}</th><th>Pacotes</th></tr></thead><tbody>${y.map(linha).join('')}</tbody></table>`, muitos = g.length && p.length > 3; return v.length ? `<section><h4>${nome} · ${fmtN(v.reduce((s, x) => s + x.q, 0))}</h4><p>${diz}</p>${t === 'nada' ? '' : tab(muitos ? g : v) + (muitos ? `<details><summary>mais ${fmtN(p.length)} ${t === 'base' ? 'bases' : 'viagens'} com menos de 5 pacotes · ${fmtN(p.reduce((s, x) => s + x.q, 0))}</summary>${tab(p)}</details>` : '')}</section>` : ''; }).join(''));
  }
  $('kpis').addEventListener('click', (e) => { if (e.target.closest('[data-fora]')) { verFora(); $('foraPrev').showModal(); $('foraPrev').scrollTop = 0; } });

  // ---------- fila, a caminho e alertas ----------
  function patio() {
    const q = R.fila(l, C.prioridades()), pr = new Set(C.prioridades()), el = $('vivoCorpo'); $('vivoPag').textContent = q.length ? `${q.length} na fila` : '';
    const chegou = (v) => (v.chegou ? `${v.ate ? 'no pátio às' : 'chegou'} ${dmhm(v.chegou)} · ${v.fonte}${v.semCheckin ? ', sem check-in' : ''}` : 'sem hora de chegada');
    por(el, q.length ? '<div class="cabe">' + q.map((v, i) => `<div class="fila ${i ? '' : 'prox1'} ${v.chegou && R.entre(v.chegou, agora) > R.SLA_MIN ? 'atr' : ''}"><div class="fq"><p><i>${i ? i + 1 + 'º' : 'PRÓXIMO'}</i><b>${(v.prio || pr.has(v.id)) && !R.daCHV(v) ? Icone('prioridade') : ''}${esc(v.origem || v.id)}</b>${R.daCHV(v) ? '<s>PRIORIDADE</s>' : ''}<em>${v.chegou ? (v.ate ? '≥ ' : '') + ha(v.chegou) : ''}</em><u>${esc(v.id)}</u></p><small>${placas(v)}<b>${esc(R.carga(v))}</b></small></div>${H.selo(v.ponto, agora, true) || `<small><span>${esc(chegou(v))}</span></small>`}</div>`).join('') + '</div>' : `<p class="vazio">${lendoTechis() ? 'Lendo quem já chegou…' : 'Ninguém na fila.'}</p>`);
    caber(el, 0.6);
  }
  let abrirNoMapa = M.pedido(); const viagemNoMapa = M.viagemPedida();
  function aCaminho() {
    const v = vindo().sort((a, b) => (kmDe(a) === null ? 1e9 : kmDe(a)) - (kmDe(b) === null ? 1e9 : kmDe(b))), el = $('veicCorpo'); $('veicPag').textContent = v.length ? `${v.length} a caminho · ${fmtN(v.reduce((s, x) => s + x.prev, 0))} pacotes` : '';
    const dist = (x) => { const k = kmDe(x); return k !== null ? `<em>${x.kmAprox ? '≈ ' : ''}${fmtN(k)} km</em>` : `<em class="sem">${x.sinal === null ? (lendoTechis() ? 'lendo…' : 'sem posição') : 'sem sinal há ' + span(x.sinal)}</em>`; };
    const quando = (x) => (!x.eta.h ? '' : x.eta.vencida ? `era para ${dmhm(x.eta.h)}` : `chega ${dmhm(x.eta.h)}${/^plano/.test(x.eta.f) ? ' (plano)' : ''}`);
    por(el, v.length ? `<div class="cabe ${v.length > 5 ? 'col2' : ''}">` + v.map((x) => `<div class="lv ${x.atrasado ? 'atr' : ''}"><b>${esc(nome(x))}</b><strong>${x.prev ? `${fmtN(x.prev)} <i>pacotes</i>` : '<i>' + esc(R.carga(x)) + '</i>'}</strong>${dist(x)}<small><span>${esc(x.id)}</span><span>${quando(x)}</span>${placas(x)}</small>${H.pego(x.ponto) ? H.selo(x.ponto, agora, true) : ''}</div>`).join('') + '</div>' : '<p class="vazio">Nenhum caminhão a caminho.</p>');
    caber(el, 0.6); pinos(v); M.desenhar({ vem: v, fila: R.fila(l, C.prioridades()), doca: l.filter((x) => x.sit === 'descg'), agora, nome, kmDe, fundo: est.mapa, aviso: $('msg').hidden ? '' : ($('msg').firstChild || {}).textContent || '' });
    if (abrirNoMapa) { abrirNoMapa = false; M.abrir(); if (viagemNoMapa) M.escolher(viagemNoMapa); }
  }
  function alertas() {
    const todos = R.alertas(l, hoje, hoje, agora); let v = R.porVeiculo(todos); const el = $('alCorpo'), crit = v.filter((a) => a.sev === 1).length;
    por($('alResumo'), v.length ? `${crit ? `<b class="c1">${crit} urgente${crit === 1 ? '' : 's'}</b>` : ''}<b>${v.length}</b>` : '');
    por(el, v.length ? '<div class="cabe">' + v.map((a) => `<div class="al s${a.sev}">${Icone.de(a.ic)}<div><b>${esc(a.ti)}</b><small>${esc(duracoes(a.d))}</small></div></div>`).join('') + '</div>' : est.fontes.planilha.em ? `<p class="vazio ok">${Icone('certo')} Nenhum alerta agora.</p>` : '<p class="vazio">aguardando a planilha</p>');
    caber(el, 0.85); falarAlertas(todos);
  }

  // ---------- recebido por turno ----------
  function turnos() {
    const el = $('horas'), W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
    const L = [['DIA', W < 420 ? 'Dia' : 'Dia todo', ''], ...Dia.TURNOS.map(([k, a, z]) => [k, k, a + (W < 480 ? '–' : ' às ') + z])], v = L.map(([k]) => R.cartoes(l, dia, k, hoje, C.recebidos())), mx = Math.max(1, ...v.flatMap((x) => [x.previsto, x.entrou]));
    const topo = 52, pe = 50, alt = H - topo - pe, base = topo + alt, vao = 18, passo = (W - vao) / 4, g = passo * 0.86, w = g / 2 - 3, tam = Math.max(12, Math.min(26, w / 2.9));
    const t = (x, y, s, cls, anc, st) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" class="${cls}" text-anchor="${anc || 'middle'}"${st ? ` style="${st}"` : ''}>${s}</text>`, r = (x, y, a, b, cor) => `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${a.toFixed(1)}" height="${b.toFixed(1)}" rx="3" fill="${cor}"/>`;
    let s = r(4, 5, 12, 12, 'var(--previsto)') + t(22, 16, 'previsto', 'leg', 'start') + r(110, 5, 12, 12, 'var(--ok)') + t(128, 16, 'recebido', 'leg', 'start') + (W > 480 ? t(206, 16, '% = recebido do previsto', 'leg', 'start') : '');
    L.forEach(([, n, jan], i) => {
      const x = i * passo + (i ? vao : 0) + (passo - g) / 2, hp = alt * v[i].previsto / mx, hr = alt * v[i].entrou / mx, num = `font-size:${tam.toFixed(1)}px`;
      if (i === 1) s += `<line x1="${(passo + vao / 2).toFixed(1)}" x2="${(passo + vao / 2).toFixed(1)}" y1="${topo - 10}" y2="${H - 4}" stroke="#9AA1A9" stroke-width="2" stroke-dasharray="4 5"/>`;
      if (hp) s += r(x, base - hp, w, hp, 'var(--previsto)'); if (hr) s += r(x + w + 6, base - hr, w, hr, 'var(--ok)');
      s += t(x + w / 2, base - hp - 7, v[i].previsto ? curto(v[i].previsto) : '—', 'val', '', num) + t(x + w * 1.5 + 6, base - hr - 7, est.fontes.planilha.em ? curto(v[i].entrou) : '—', 'val', '', num);
      s += t(x + g / 2, H - 28, n + (v[i].previsto ? ` · ${Math.floor(v[i].pct)}%` : ''), 'eixo') + t(x + g / 2, H - 9, jan, 'eixo fraco');
    });
    por(el, `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Previsto e recebido por turno">${s}</svg>`);
  }

  // ---------- mapa ----------
  let mapa = null, camada = null, fundo = null, enquadrado = '', enquadreEm = 0, pinosDe = '';
  function abrirMapa() {
    if (mapa || !window.L) return;
    mapa = L.map('map', { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, zoomSnap: 0.25 }).setView([R.CGE.lat, R.CGE.lng], 6);
    camada = L.layerGroup().addTo(mapa);
  }
  function pinos(vem) {
    if (!mapa) return;
    if (est.mapa && !fundo) { fundo = L.tileLayer('../api/tv/mapa/ruas/{z}/{x}/{y}', { tileSize: 512, zoomOffset: -1, minZoom: 1, maxZoom: 18, attribution: '© Mapbox © OpenStreetMap' }).addTo(mapa); }
    const nota = est.mapa ? '' : 'mapa sem fundo: falta MAPBOX_TOKEN no servidor'; $('noMap').hidden = !nota; $('noMap').textContent = nota;
    const com = vem.filter((v) => v.pos), cge = [R.CGE.lat, R.CGE.lng], ids = com.map((v) => v.id).sort().join();
    if (ids !== enquadrado || C.agoraMs() - enquadreEm > 5 * 60e3) { enquadrado = ids; enquadreEm = C.agoraMs(); mapa.invalidateSize(); if (com.length) mapa.fitBounds(L.latLngBounds(com.map((v) => [v.pos.lat, v.pos.lng]).concat([cge])), { padding: [70, 50], maxZoom: 10, animate: false }); else mapa.setView(cge, 8, { animate: false }); }
    const naFila = l.filter((v) => v.naFila).length, doca = l.filter((v) => v.sit === 'descg').length + ' descarregando', chave = [naFila, doca, mapa.getZoom(), enquadreEm, com.map((v) => [v.id, v.pos.lat, v.pos.lng, kmDe(v), v.atrasado, v.eta.h].join()).join(';')].join('|'); if (chave === pinosDe) return; pinosDe = chave;
    camada.clearLayers(); const tam = mapa.getSize(), w = 158, h = 42, ocupa = [], cor = (v) => (kmDe(v) === null ? '#7A8594' : v.atrasado ? '#FF3B52' : '#F59E0B');
    const q0 = mapa.latLngToContainerPoint(cge); ocupa.push({ x: q0.x, y: q0.y, w: 130, h: 64 });
    L.marker(cge, { interactive: false, zIndexOffset: 2000, icon: L.divIcon({ className: 'pinwrap', iconSize: [150, 60], iconAnchor: [75, 24], html: `<div class="destpin">${Icone('patio')}<b>CGE</b><small>${naFila} no pátio · ${doca}</small></div>` }) }).addTo(camada);
    const bate = (a) => a.x - w / 2 < 2 || a.x + w / 2 > tam.x - 2 || a.y - h / 2 < 2 || a.y + h / 2 > tam.y - 14 || ocupa.some((o) => Math.abs(a.x - o.x) < (w + o.w) / 2 && Math.abs(a.y - o.y) < (h + o.h) / 2);
    const LUGAR = [[0, -36], [0, 36], [92, 0], [-92, 0], [84, -44], [-84, -44], [84, 44], [-84, 44], [0, -84], [0, 84], [165, -20], [-165, -20], [165, 48], [-165, 48], [0, -130], [0, 130], [235, 0], [-235, 0]];
    com.forEach((v, i) => {
      const p = [v.pos.lat, v.pos.lng], ponto = (r) => L.circleMarker(p, { radius: r, color: '#fff', weight: 2, fillColor: cor(v), fillOpacity: 1, interactive: false }).addTo(camada), q = mapa.latLngToContainerPoint(p);
      const d = i < PERTO && kmDe(v) !== null && LUGAR.find((o) => !bate({ x: q.x + o[0], y: q.y + o[1] })); if (!d) return ponto(6);   // sem lugar livre: só o ponto, para não cobrir outro
      ocupa.push({ x: q.x + d[0], y: q.y + d[1], w, h }); const alvo = mapa.containerPointToLatLng([q.x + d[0], q.y + d[1]]);
      L.polyline([p, alvo], { color: '#0B121B', weight: 2, opacity: 0.7, interactive: false }).addTo(camada); ponto(7);
      L.marker(alvo, { interactive: false, zIndexOffset: 3000 - i, icon: L.divIcon({ className: 'pinwrap', iconSize: [w, h], iconAnchor: [w / 2, h / 2], html: `<div class="tvpin ${v.atrasado ? 'atr' : ''}"><i>${i + 1}</i><div><b>${fmtN(kmDe(v))} km</b><small>${esc(v.origem || nome(v))} · ${v.eta.vencida ? 'atrasado' : dmhm(v.eta.h)}</small></div></div>` }) }).addTo(camada);
    });
  }

  // ---------- avisos em voz e quadro ----------
  const CHAMA = 'Atenção, operação.'; let vez = 0, lembrado = 0, feitos = null; const avisados = new Set();
  const quadroLivre = () => $('chamada').hidden, existe = (id) => l.find((v) => v.id === id);
  /** quadro em tela cheia: fica 15 s ou até a voz terminar (no máximo 90 s); fecha na hora quando o aviso deixa de valer. Não cobre o mapa enquanto alguém mexe nele. foco(v) = [nome, valor, detalhe] em destaque no lugar do motorista */
  function quadro(titulo, itens, rodape, falas, ativo, foco) {
    if (M.emUso()) return; const el = $('chamada'), eu = ++vez, fecha = () => { if (eu === vez) el.hidden = true; }, espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
    el.innerHTML = `<div class="ch-box"><div><img src="logo-jt.png" alt="J&amp;T Express"><h2>${esc(titulo)}</h2></div>${itens.map((v) => `<div class="ch-item"><div class="ch-nome">${((d) => `<small>${esc(d[0])}</small><b>${esc(d[1])}</b><span>${esc(d[2])}</span>`)(foco ? foco(v) : ['Motorista', v.motorista || 'não informado', v.transp || 'transportadora não informada'])}</div><div class="ch-placa"><small>Placa</small>${(v.placas.length ? v.placas : ['— — —']).map((p) => `<b>${esc(p)}</b>`).join('')}</div><div><small>Viagem</small><b>${esc(v.id)}</b><span>${esc(foco ? v.origem || '' : nome(v))}</span></div><div><small>Pacotes</small><b>${v.prev ? fmtN(v.prev) : '—'}</b></div></div>`).join('')}<p>${esc(rodape)}</p></div>`;
    el.hidden = false; const cx = el.firstElementChild; cx.style.zoom = ''; if (!celular()) cx.style.zoom = Math.min(1.6, el.clientWidth * 0.94 / 1500, el.clientHeight * 0.92 / cx.offsetHeight) || 1;
    Promise.race([Promise.all([espera(QUADRO_MIN), ...falas]), espera(QUADRO_MAX)]).then(fecha);
    if (ativo) { const t = setInterval(() => { if (eu !== vez || el.hidden) clearInterval(t); else if (!ativo()) { clearInterval(t); fecha(); } }, 500); }
  }
  /** chegou e a planilha não sabe. false = há outro quadro na tela, tenta depois */
  function avisarChegada(vs, ativo) {
    if (!quadroLivre()) return false; const ditos = vs.slice(0, 3), resto = vs.length - ditos.length; V.campainha();
    const fala = V.falar([CHAMA, ...ditos.flatMap((v) => ['Atualize a planilha. Veículo que chegou.', V.rota(v.rota || v.origem), 'Viagem', V.soletrar(v.id) + '.']), ...(resto ? [`E mais ${resto}.`] : [])], ativo);
    quadro('Atualizar a planilha', ditos, `Chegou e falta atualizar na planilha${resto ? ` · e mais ${resto}` : ''}`, [fala], ativo); return true;
  }
  function foraDaPlanilha() {
    const f = R.foraDaPlanilha(l), el = $('fora'); el.hidden = !f.length; if (!f.length) return;
    por(el, `<b>${Icone('lancar')} Lançar na planilha:</b> ${f.slice(0, 5).map((v) => `${esc(nome(v))} · ${esc(v.id)} · ${v.naFila ? '<b>já chegou</b>' : v.eta.h ? (v.eta.vencida ? 'era para ' : 'chega ') + dmhm(v.eta.h) : 'a caminho'}`).join(' &nbsp;|&nbsp; ')}${f.length > 5 ? ` e mais ${f.length - 5}` : ''}`);
    const chave = (v) => v.id + (v.naFila ? ' chegou' : '');   // avisado a caminho: avisa de novo quando chega
    if (!V.ligado() || !(f.some((v) => !avisados.has(chave(v))) || C.agoraMs() - lembrado > LEMBRAR)) return;
    const la = f.filter((v) => v.naFila), vem = f.filter((v) => !v.naFila), ainda = (vs) => () => vs.some((v) => { const x = existe(v.id); return x && x.fora; });
    if (la.length && !avisarChegada(la, ainda(la))) return;
    f.forEach((v) => avisados.add(chave(v))); lembrado = C.agoraMs(); if (!vem.length) return; V.campainha();
    V.falar([CHAMA, ...vem.slice(0, 5).flatMap((v) => ['Atualize a planilha. Veículo que está vindo para cá.', V.rota(v.rota || v.origem), 'Viagem', V.soletrar(v.id) + '.']), ...(vem.length > 5 ? [`E mais ${vem.length - 5} fora da planilha.`] : [])], ainda(vem));
  }
  /** chegou caminhão do CHV: campainha, quadro na tela e voz, uma vez por caminhão no dia. O alerta fica na lista enquanto ele espera */
  function prioridadeCHV() {
    if (!est.fontes.jms.em || (celular() && !V.ligado())) return; let f = ler('falados', {}); if (f.dia !== hoje) f = { dia: hoje, k: {} };
    const q = R.fila(l, C.prioridades()).filter((v) => R.daCHV(v) && !f.k['⭐' + v.id]); if (!q.length || !quadroLivre()) return; const vs = q.slice(0, 3), ativo = () => vs.some((v) => { const x = existe(v.id); return x && x.naFila; });
    V.campainha(); const fala = V.falar([CHAMA + ' Prioridade na descarga.', ...vs.flatMap((v) => ['Chegou veículo de', V.soletrar('CHV') + '.', ...(v.placas[0] ? ['Placa', V.soletrar(v.placas[0]) + '.'] : []), 'Viagem', V.soletrar(v.id) + '.']), 'Descarregar primeiro.'], ativo);
    quadro('Prioridade: chegou caminhão do CHV', vs, 'Origem CHV passa na frente da fila de descarga', [fala], ativo); for (const v of vs) f.k['⭐' + v.id] = 1; gravar('falados', f);
  }
  /** finalizado na planilha há 30 min ou mais e o JMS sem a finalização da operação: campainha, quadro e voz, de novo a cada 30 min enquanto o JMS não registrar. Quando ele registra, o aviso fecha sozinho */
  function finalizarPda() {
    if (!est.fontes.jms.em || (celular() && !V.ligado())) return; let f = ler('falados', {}); if (f.dia !== hoje) f = { dia: hoje, k: {} }; const falta = (v) => { const p = v && R.semPda(v, agora); return !!p && p.novo; }, rota = (v) => v.rota || v.origem || v.id;
    const q = l.filter((v) => falta(v) && !(C.agoraMs() - (f.k['📲' + v.id] || 0) < LEMBRAR_PDA)); if (!q.length || !quadroLivre()) return; const vs = q.slice(0, 3), resto = q.length - vs.length, ativo = () => vs.some((v) => falta(existe(v.id)));
    V.campainha(); const fala = V.falar([CHAMA, ...vs.flatMap((v) => ['O veículo da rota', V.rota(v.rota || v.origem), 'não foi finalizado no P D A.', 'Favor verificar.']), ...(resto ? [`E mais ${resto}.`] : [])], ativo);
    quadro('Atenção, operação: finalizar no PDA', vs, vs.length === 1 ? `O veículo "${rota(vs[0])}" não foi finalizado no PDA, favor verificar` : `Os veículos ${vs.map((v) => `"${rota(v)}"`).join(', ').replace(/, (?=[^,]*$)/, ' e ')} não foram finalizados no PDA, favor verificar${resto ? ` · e mais ${resto}` : ''}`, [fala], ativo, (v) => ['Veículo', rota(v), `finalizado na planilha há ${span(R.semPda(v, agora).min)}, sem a finalização da operação no JMS`]); for (const v of vs) f.k['📲' + v.id] = C.agoraMs(); gravar('falados', f);
  }
  /** veículo concluído na planilha: anuncia e chama o próximo da fila */
  function concluidos() {
    if (!est.fontes.planilha.em) return; const agoraF = l.filter((v) => v.sit === 'feito' && v.fim && R.entre(v.fim, agora) <= 180);
    if (!feitos) { feitos = new Set(l.filter((v) => v.sit === 'feito').map((v) => v.id)); return; }   // primeira leitura: só guarda
    for (const v of l) if (v.sit !== 'feito') feitos.delete(v.id);   // o status voltou: a próxima conclusão chama de novo
    const novos = agoraF.filter((v) => !feitos.has(v.id)); l.forEach((v) => { if (v.sit === 'feito') feitos.add(v.id); }); if (!novos.length || (celular() && !V.ligado())) return;
    V.campainha(); const pessoa = (v) => [...(v.motorista ? ['Motorista', v.motorista + '.'] : [])], placa = (v) => (v.placas[0] ? ['Placa', V.soletrar(v.placas[0]) + '.'] : []);
    const ditas = novos.slice(0, 3).map((v) => V.falar(['Veículo concluído.', V.rota(v.rota || v.origem), 'Viagem', V.soletrar(v.id) + '.', ...pessoa(v), ...placa(v), ...(v.receb.q ? [`${v.receb.q} pacotes recebidos.`] : [])]));
    if (novos.length > 3) ditas.push(V.falar([`E mais ${novos.length - 3} veículos concluídos.`]));
    const q = R.fila(l, C.prioridades()).slice(0, Math.min(3, novos.length)); if (!q.length) return;
    const falas = q.map((v) => V.falar([CHAMA + ' Chamar o próximo da fila.', ...pessoa(v), ...(v.transp ? ['Transportadora', v.transp + '.'] : []), ...placa(v), 'Viagem', V.soletrar(v.id) + '.', V.rota(v.rota || v.origem)]));
    quadro(q.length === 1 ? 'Operação: chamar o próximo da fila' : 'Operação: chamar os próximos da fila', q, `Concluído agora: ${novos.map((v) => v.origem || v.id).join(', ')}`, [...ditas, ...falas]);
  }
  /** cada alerta é falado uma vez no dia, mesmo se a tela recarregar; a fala para quando o alerta deixa de existir */
  const FRASE = { '📵': 'Veículo no pátio há mais de trinta minutos sem check-in.', '🚚': 'Veículo adiantado entrou na previsão de hoje.', '⛔': 'Veículo marcado com problema.', '⏳': 'Descarregando há mais de três horas.', '🏁': 'Esperando no pátio há mais de três horas.', '⏰': 'Chegou depois do combinado.' };
  function falarAlertas(todos) {
    if (!V.ligado() || !est.fontes.planilha.em) return; let f = ler('falados', {}); if (f.dia !== hoje) f = { dia: hoje, k: {} }; let mudou = false;
    for (const a of todos) {
      const k = a.ic + a.id; if (a.ic === '🔔' || a.ic === '⭐' || a.ic === '📲' || f.k[k]) continue;   // estes três têm o aviso deles
      const v = existe(a.id); if (!v) continue;
      if (a.ic === '≠') { if (!avisarChegada([v], () => { const x = existe(a.id); return !!x && x.sit === 'viaj'; })) continue; }
      else { if (a.ic === '📵') V.campainha(); if (!V.falar(['Atenção.', a.nome + '.', 'Viagem', V.soletrar(a.id) + '.', (a.ic !== '⛔' || v.sit === 'problema') && FRASE[a.ic] ? FRASE[a.ic] : duracoes(a.d) + '.'], () => R.alertas(l, hoje, hoje, agora).some((b) => b.ic === a.ic && b.id === a.id))) break; }
      f.k[k] = 1; mudou = true;
    }
    if (mudou) gravar('falados', f);
  }

  // ---------- ciclo ----------
  function desenhar() {
    if (!est || !window.Carga.aberta()) return; agora = C.agora(); const h = R.diaOp(agora); if (!dia || dia === hoje || (diaEm && Date.now() - diaEm > VOLTA_HOJE)) dia = h; hoje = h;
    let d = C.dados() || { planilha: [], jms: {}, techis: {}, foraIds: [] };
    if (parada('jms')) d = Object.assign({}, d, { jmsParado: true, jms: Object.fromEntries(Object.entries(d.jms).map(([k, v]) => [k, Object.assign({}, v, { prev: '', atraso: 0 })])) });   // previsão do JMS parado não serve
    l = R.juntar(d, agora);
    $('diaTxt').textContent = `${dia === hoje ? 'hoje' : 'dia'} ${dm(dia)}`; $('diaJan').textContent = `${Dia.frase(dia)} · ${dia === hoje ? 'agora ' + Dia.turno(Dia.agoraBR()) : 'T3, T1 e T2'}`; $('dia').classList.toggle('outro', dia !== hoje); $('dPrev').disabled = dia < hoje; $('dNext').disabled = dia > hoje;
    fontes(); prioridadeCHV(); finalizarPda(); concluidos(); foraDaPlanilha(); kpis(); patio(); aCaminho(); alertas(); turnos();
  }
  window.TokenJms.aoMudar(() => perguntar());   // colado pelo menu ou em outra aba
  let rodando = false;
  async function perguntar() {
    if (rodando) return; rodando = true;
    try {
      const r = await C.atualizar(); est = r; semServidor = 0; ultimo = C.agoraMs(); if (!app) app = r.app; else if (r.app !== app && quadroLivre() && !$('cfg').open && !window.Menu.aberto()) return location.reload();
      window.Menu.deixou(true); mostrar(true); desenhar();
    } catch (e) {
      if (e.status === 401) { pedirAcesso(''); return window.Menu.deixou(false); } if (e.status === 503) return pedirAcesso(e.message);
      if (!semServidor) semServidor = ultimo || Date.now(); if (est) desenhar(); else pedirAcesso(e.message, true);
    } finally { rodando = false; }
  }
  const mostrar = (tela) => { if ($('palco').hidden !== tela) return; $('palco').hidden = !tela; $('entrar').hidden = tela; if (tela) { encaixar(); abrirMapa(); } };
  function pedirAcesso(msg, espera) { est = null; mostrar(false); $('entrar').hidden = false; $('entrarMsg').className = msg ? 'erro' : ''; $('entrarMsg').textContent = msg ? msg[0].toUpperCase() + msg.slice(1) + (espera ? '. Tentando de novo…' : '.') : window.TokenJms.estado() === 'lendo' ? 'Abrindo…' : 'O sistema está sem token do JMS. Quando alguém colar um, em qualquer aparelho, a TV abre sozinha.'; }

  $('entrar').querySelector('button').onclick = () => window.Menu.abrirToken();
  const mudarDia = (n) => { dia = R.somaDia(dia, n); diaEm = Date.now(); desenhar(); }; $('dPrev').onclick = () => mudarDia(-1); $('dNext').onclick = () => mudarDia(1);
  for (const i of ['btnMapa', 'mapaAmplia', 'map']) $(i).onclick = () => M.abrir();
  $('btnTv').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen && document.documentElement.requestFullscreen());
  $('chamada').onclick = () => { $('chamada').hidden = true; vez++; };
  const somNoBotao = () => { const s = V.ligado(), b = $('btnSom'); b.innerHTML = Icone(s ? 'som' : 'mudo'); b.title = s ? 'Som ligado' : 'Toque na tela para ligar o som'; };
  document.addEventListener('click', async () => { if (V.ligado()) return; if (await V.ligar()) V.falar('Som ligado.'); somNoBotao(); });
  const abrirCfg = () => {
    por($('cfgFontes'), Object.keys(NOME).map((k) => `<li class="${parada(k) ? 'ruim' : ''}"><b>${NOME[k]}</b>: ${esc(situacaoDa(k))}${est.fontes[k].erro ? ' · ' + esc(est.fontes[k].erro) : ''}</li>`).join(''));
    $('cfg').showModal();
  };
  const abrirToken = () => { $('cfg').close(); window.Menu.abrirToken(); };   // a janela de colar é a do menu, a mesma em todas as páginas
  $('btnCfg').onclick = abrirCfg; $('cfgOk').onclick = abrirToken;
  $('cfgVoz').onclick = async () => { await V.ligar(); V.campainha(); V.falar(['Teste de voz da TV de recebimento.', 'Origem ' + V.soletrar('CHV') + '. Destino CGE.']); somNoBotao(); };
  // a TV não apaga; ao voltar para a aba, lê na hora
  let trava = null; const acesa = async () => { if (!navigator.wakeLock || document.hidden || (trava && !trava.released)) return; try { trava = await navigator.wakeLock.request('screen'); } catch (_) { /* sem permissão: segue */ } };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { acesa(); perguntar(); } });
  for (const [onde, e] of [[window, 'resize'], [document, 'fullscreenchange']]) onde.addEventListener(e, () => { encaixar(); if (est) desenhar(); });   // em tela cheia o menu some e o painel ocupa o lugar dele
  const hora = () => { $('clock').textContent = C.agora().slice(11, 19); }; hora();   // já na abertura: esperava o 1º segundo com --:--:--
  let seg = 0; setInterval(() => { hora(); if (++seg % 2 === 0 && est && !$('palco').hidden) desenhar(); if (seg % 3 === 0) somNoBotao(); }, 1000);
  setInterval(perguntar, DE_NOVO); acesa(); V.ligar(); perguntar();
})();
