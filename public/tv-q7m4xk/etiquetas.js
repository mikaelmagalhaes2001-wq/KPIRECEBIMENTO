'use strict';
/* Fila do pátio: a mesma da TV, com prioridade e etiquetas A4 (QR da viagem e do WhatsApp do motorista). A prioridade marcada aqui vale em todas as telas.
   Embaixo de cada caminhão, o que planilha, JMS e Techis dizem diferente (R.cruzar). Cada viagem é impressa como nova uma vez só; o telefone digitado e o que já foi impresso ficam neste aparelho. */
(function () {
  const R = window.TV, H = window.CHEGADA, C = window.TVC, { $, esc, fmtN, ler, gravar } = C, LEMBRA = 5;
  let fila = [], agora = '', est = null, pedidas = '', ultimo = 0;
  const quando = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : '');
  /** listas deste aparelho: { id: { v, em } }, esquecidas depois de 5 dias */
  const lembrar = (k) => { const m = ler(k, {}), lim = Date.now() - LEMBRA * 864e5; return Object.fromEntries(Object.entries(m).filter(([, x]) => x && x.em > lim)); };
  let impressas = lembrar('impressas'), fones = lembrar('fones');
  const foneDe = (v) => R.zap((fones[v.id] || {}).v) || R.zap(v.fone), marcada = (v) => C.prioridades().map(R.up).includes(v.id), pri = (v) => v.prio || marcada(v) || R.daCHV(v), nova = (v) => !!v.chegou && !impressas[v.id];
  const temCheckin = (v) => !v.semCheckin && (v.checkin || /JMS|planilha/.test(v.fonte)), rotulo = (v) => (H.pego(v.ponto) ? 'Check-in antes de chegar' : !v.chegou ? 'Sem check-in' : temCheckin(v) ? 'Com check-in' : 'Chegou, sem check-in');
  const hora = (v) => (v.chegou ? `${v.ate ? 'no pátio às' : 'chegou'} ${quando(v.chegou)} (${v.fonte})` : v.plan ? 'combinado ' + quando(v.plan) : '');

  function qr(texto, cls) { const m = window.QR1.matriz(texto); if (!m) return ''; let d = ''; m.forEach((l, r) => l.forEach((v, c) => { if (v) d += `M${c} ${r}h1v1h-1z`; })); return `<svg class="${cls}" viewBox="-2 -2 ${m.length + 4} ${m.length + 4}" shape-rendering="crispEdges" aria-hidden="true"><path d="${d}"/></svg>`; }
  function folha(v, n, total) {
    const z = foneDe(v), campo = (r, x, cls) => `<div class="${cls || ''}"><u>${r}</u><b>${esc(x) || '&nbsp;'}</b></div>`;
    return `<div class="folha"><div class="et"><div class="topo"><span>FILA DO PÁTIO · MG CGE</span><small>${quando(agora)} · ${n} de ${total}</small></div><div class="pos">${n}º</div><div class="org">${esc(v.origem || '—')}<small>ORIGEM</small></div>
      <div class="selo ${pri(v) ? 'p' : temCheckin(v) ? 'c' : 's'}">${pri(v) ? 'PRIORIDADE' : rotulo(v).toUpperCase()}<small>${esc(hora(v))}</small></div>
      <div class="campos">${campo('MOTORISTA', v.motorista)}${campo('PLACAS', v.placas.join('  ·  '), 'placas')}${campo('ROTA · TRANSPORTADORA', [v.rota, v.transp].filter(Boolean).join('  ·  '), 'rota')}${campo('PACOTES PARA O CGE', v.prevF ? fmtN(v.prev) : '')}${campo('TELEFONE', R.foneBonito(z))}</div>
      ${z ? qr('HTTPS://WA.ME/' + z, 'qrzap') + '<div class="zap">WhatsApp do motorista</div>' : ''}${qr(v.id, 'qr')}<div class="id">${esc(v.id)}</div></div></div>`;
  }
  function quadro() {
    const np = fila.filter(marcada).length, td = (r, x, cls) => `<td data-r="${r}" class="${cls || ''}">${/cel|acoes/.test(cls || '') ? x : `<span>${x || '—'}</span>`}</td>`;
    return `<table><thead><tr>${['Ordem', 'Situação', 'Viagem', 'Origem', 'Motorista', 'Transportadora', 'Placas', 'Pacotes', 'Check-in e chegada', 'Contato', 'Fila'].map((t) => `<th>${t}</th>`).join('')}</tr></thead><tbody>` + fila.map((v, i) => {
      const p = marcada(v), z = foneDe(v);
      return `<tr data-id="${esc(v.id)}" class="${pri(v) ? 'pri' : ''}">${td('Ordem', i + 1 + 'º', 'n')}${td('Situação', `${pri(v) ? '<span class="tag p">Prioridade</span> ' : ''}${pri(v) && !H.pego(v.ponto) ? '' : `<span class="tag ${H.pego(v.ponto) ? 'x' : temCheckin(v) ? 'c' : 's'}">${rotulo(v)}</span>`}${v.fora ? ' <b>falta na planilha</b>' : ''}`)}${td('Viagem', `${esc(v.id)}<br><small>${esc(v.rota)}</small>`)}${td('Origem', esc(v.origem))}${td('Motorista', esc(v.motorista))}${td('Transportadora', esc([v.transp, v.veiculo].filter(Boolean).join(' · ')))}${td('Placas', v.placas.map(esc).join(' · '), 'n')}${td('Pacotes', v.prevF ? fmtN(v.prev) : '', 'n')}${td('Check-in e chegada', H.selo(v.ponto, agora) || esc(hora(v)).replace(/ \(([^)]*)\)$/, '<br><small>$1</small>'), 'h')}
        ${td('Contato', `<input inputmode="tel" aria-label="Telefone do motorista" placeholder="telefone com DDD" value="${esc((fones[v.id] || {}).v || R.foneBonito(v.fone))}">${z ? ` <a class="wa" href="https://wa.me/${z}" target="_blank" rel="noopener noreferrer">${Icone('conversa')}WhatsApp</a>` : ''}`, 'cel')}
        ${td('Fila', `${v.prio ? '<small>prioridade da planilha</small>' : `${R.daCHV(v) && !p ? '<small>prioridade: origem CHV</small>' : ''}<button data-a="prio">${p ? 'Tirar prioridade' : Icone('prioridade') + 'Priorizar'}</button>${p && np > 1 ? `<button data-a="sobe" aria-label="Subir na fila">${Icone('sobe')}</button><button data-a="desce" aria-label="Descer na fila">${Icone('desce')}</button>` : ''}`}<button data-a="uma">${Icone('imprimir')}Imprimir</button>`, 'acoes')}</tr>${fontes(v)}`;
    }).join('') + '</tbody></table>';
  }
  const lendo = () => [['JMS', 'jms'], ['Techis', 'techis']].filter(([, k]) => est && !est.fontes[k].em && !est.fontes[k].erro).map((x) => x[0]);
  /** o que as fontes dizem deste caminhão: o que não bate, qual vale e o que fazer */
  function fontes(v) {
    const l = R.cruzar(v, agora), c = R.conhecem(v), espera = lendo().filter((f) => !c.includes(f)); if (!l.length) return `<tr class="cf ok"><td colspan="11"><span>${espera.length ? Icone('atualizar') + 'Lendo ' + espera.join(' e ') + ' para conferir…' : Icone('confere') + (c.length > 1 ? c.slice(0, -1).join(', ') + ' e ' + c[c.length - 1] + ' batem' : 'Só ' + ({ planilha: 'a planilha', JMS: 'o JMS', Techis: 'a Techis' }[c[0]] || 'a planilha') + ' tem esta viagem: não há com o que conferir')}</span></td></tr>`;
    return `<tr class="cf"><td colspan="11"><ul>${l.map((x) => `<li class="s${x.sev}"><b>${esc(x.tipo)}</b><span>${x.vs.map((y) => `${esc(y[0])} <b>${esc(y[1])}</b>`).join(' · ')}</span><span>Vale ${esc(x.vale)}: ${esc(x.causa)}.</span><span><b>${esc(x.acao)}</b></span></li>`).join('')}</ul></td></tr>`;
  }
  const por = (el, h) => { if (el.__h !== h) { el.innerHTML = h; el.__h = h; } };
  function desenhar() {
    if (!est || !window.Carga.aberta()) return; agora = C.agora(); fila = R.fila(R.juntar(C.dados(), agora), C.prioridades()); const q = fila.filter(nova).length, em = est.fontes.planilha.em, faltam = C.prioridades().filter((i) => !fila.some((v) => v.id === R.up(i)));
    $('vazio').hidden = !!fila.length || !em; $('tit').hidden = !fila.length; $('novas').lastElementChild.textContent = `Imprimir novas (${q})`; $('novas').disabled = !q; $('todas').disabled = !fila.length;
    const F = est.fontes, lida = (f) => (f.em ? (f.erro ? 'parado desde ' : '') + R.agoraBR(f.em).slice(11, 16) : f.erro ? 'não lido' : 'lendo…'), dif = fila.filter((v) => R.cruzar(v, agora).length).length; $('info').textContent = `${fila.length} na fila${dif ? ` · ${dif} com diferença entre as fontes` : ''} · JMS ${lida(F.jms)} · Techis ${lida(F.techis)} · planilha lida às ${em ? R.agoraBR(em).slice(11, 16) : '—'}${faltam.length ? ` · prioridade esperando o caminhão chegar: ${faltam.join(', ')}` : ''}`;
    const digitando = document.activeElement && document.activeElement.closest('#quadro input'); if (!digitando) por($('quadro'), fila.length ? quadro() : '');   // não apaga o que está sendo digitado
    por($('folhas'), fila.map((v, i) => `<section class="item ${nova(v) ? 'nova' : ''}" data-id="${esc(v.id)}">${folha(v, i + 1, fila.length)}</section>`).join(''));
    const chegaram = fila.filter(nova).map((v) => v.id).join(); if ($('auto').checked && chegaram && chegaram !== pedidas) { pedidas = chegaram; setTimeout(() => imprimir(fila.filter(nova)), 300); }
  }
  function imprimir(alvos) {
    if (!alvos.length) return; const ids = new Set(alvos.map((v) => v.id)); document.querySelectorAll('.item').forEach((e) => e.classList.toggle('sai', ids.has(e.dataset.id)));
    addEventListener('afterprint', () => { alvos.forEach((v) => { impressas[v.id] = { v: 1, em: Date.now() }; }); gravar('impressas', impressas); $('folhas').__h = ''; desenhar(); }, { once: true }); print();
  }
  function mover(id, n) { const l = fila.filter(marcada).map((v) => v.id), i = l.indexOf(id), j = i + n; if (i < 0 || j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; C.priorizar(l.concat(C.prioridades().map(R.up).filter((x) => !l.includes(x)))); }
  const alternar = (id) => { const l = C.prioridades().map(R.up); C.priorizar(l.includes(id) ? l.filter((x) => x !== id) : l.concat(id)); };

  $('quadro').addEventListener('change', (e) => { const r = e.target.closest('tr'); if (!r) return; const x = e.target.value.trim(); if (x) fones[r.dataset.id] = { v: x, em: Date.now() }; else delete fones[r.dataset.id]; gravar('fones', fones); e.target.blur(); desenhar(); });
  $('quadro').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const id = b.closest('tr').dataset.id, a = b.dataset.a; if (a === 'uma') return imprimir(fila.filter((v) => v.id === id)); if (a === 'prio') alternar(id); else mover(id, a === 'sobe' ? -1 : 1); desenhar(); });
  $('fPrio').onsubmit = (e) => { e.preventDefault(); const v = R.up($('idPrio').value); if (!v) return; if (!/^[A-Z0-9]{8,24}$/.test(v)) return erro('Este ID não parece de uma viagem: ' + v); erro(''); if (!C.prioridades().map(R.up).includes(v)) alternar(v); $('idPrio').value = ''; desenhar(); };
  $('novas').onclick = () => imprimir(fila.filter(nova)); $('todas').onclick = () => imprimir(fila);
  $('auto').checked = !!ler('auto', false); $('auto').onchange = () => { gravar('auto', $('auto').checked); pedidas = ''; desenhar(); };
  addEventListener('storage', (e) => { if (/^tv\./.test(e.key || '')) { impressas = lembrar('impressas'); fones = lembrar('fones'); desenhar(); } });
  function erro(m, falta) { const el = $('erro'); el.hidden = !m; el.textContent = m; if (falta) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Colar o token do JMS'; b.onclick = () => window.Menu.abrirToken(); el.append(' ', b); } }
  async function perguntar() {
    try { est = await C.atualizar('ordem'); ultimo = Date.now(); window.Menu.deixou(true); const f = est.fontes.planilha; erro(f.erro ? `Planilha não lida (${f.erro})${f.em ? `: a fila é das ${R.agoraBR(f.em).slice(11, 16)}` : ''}.` : ''); }
    catch (e) { if (e.status === 401) { est = null; erro('O sistema está sem token do JMS. Cole um para abrir para todos.', true); $('quadro').replaceChildren(); window.Menu.deixou(false); return; } erro(`${e.message[0].toUpperCase() + e.message.slice(1)}${ultimo ? `: a fila é das ${R.agoraBR(ultimo).slice(11, 16)}` : ''}.`); }
    desenhar();
  }
  let relogio = null;
  async function ciclo() { clearTimeout(relogio); await perguntar(); relogio = setTimeout(ciclo, lendo().length ? 3e3 : 10e3); }   // o servidor acabou de subir: pergunta mais vezes até as três fontes chegarem
  window.TokenJms.aoMudar(ciclo); ciclo();
})();
