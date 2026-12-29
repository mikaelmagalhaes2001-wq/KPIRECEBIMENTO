'use strict';
/* PRODUTIVIDADE · CGE: a tela. Só desenha o que o motor.js leu e guardou; ele anda sozinho enquanto a página estiver aberta. Tudo vem do JMS:
     recebido, processado, expedido e piso: bipes do CGE e histórico de cada remessa parada (servidor/bipes.js)   ·   sorter, rejeito e chute block: números oficiais (servidor/sorter.js)
   Regra dos números: hora ainda não lida aparece como falta; rejeito que o JMS ainda não fechou aparece como —, nunca como zero. */
(() => {
const $ = (id) => document.getElementById(id), fmt = (n) => Math.round(Number(n) || 0).toLocaleString('pt-BR'), p2 = (n) => String(n).padStart(2, '0'), HORA = 3600e3;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b, casas = 1) => (b ? (100 * a / b).toFixed(casas).replace('.', ',') + '%' : '—'), plural = (n, um, varios) => `${fmt(n)} ${n === 1 ? um : varios}`;
const isoDia = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }, br = (iso) => iso.split('-').reverse().join('/'), dm = (iso) => br(iso).slice(0, 5);
const hm = (ms) => { const d = new Date(ms); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; }, dh = (ms) => { const d = new Date(ms); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${hm(ms)}`; }, h2 = (ms) => new Date(ms).getHours() + 'h';
const COR = { rec: '#1F5599', pro: '#F47230', exp: '#00B894', piso: '#5F6B7A', rej: '#F2A600', manual: '#6A4CE2', rejM: '#EE7FAC' }, VERSAO = 4, T = ['T3', 'T1', 'T2'];
let TURNOS = { t1: 6, t2: 13, t3: 22 }, aba = 'geral', selDia = '', selT = 'dia', seguindo = true, dia = null, ontem = null, snap = null, piso = null, hist = null, guardados = [], prog = null, falhou = '';

// ---------- dia operacional e turnos: o T3 começa na noite da véspera ----------
const somaDia = (dia, n) => { const d = new Date(dia + 'T12:00'); d.setDate(d.getDate() + n); return isoDia(d.getTime()); };
const hojeOp = () => { const d = new Date(); if (d.getHours() >= TURNOS.t3) d.setDate(d.getDate() + 1); return isoDia(d.getTime()); };
function janela(dia, t) {
  const em = (h, off = 0) => { const d = new Date(dia + 'T00:00'); d.setDate(d.getDate() + off); d.setHours(h); return d.getTime(); };
  return t === 't1' ? [em(TURNOS.t1), em(TURNOS.t2)] : t === 't2' ? [em(TURNOS.t2), em(TURNOS.t3)] : t === 't3' ? [em(TURNOS.t3, -1), em(TURNOS.t1)] : [em(TURNOS.t3, -1), em(TURNOS.t3)];
}
const turnoDe = (ms) => { const h = new Date(ms).getHours(); return h >= TURNOS.t1 && h < TURNOS.t2 ? 'T1' : h >= TURNOS.t2 && h < TURNOS.t3 ? 'T2' : 'T3'; };
const faixa = (t) => { const [a, b] = { T1: [TURNOS.t1, TURNOS.t2], T2: [TURNOS.t2, TURNOS.t3], T3: [TURNOS.t3, TURNOS.t1] }[t]; return `${p2(a)}h–${p2(b)}h`; };
const chave = () => `${TURNOS.t1}-${TURNOS.t2}-${TURNOS.t3}`;
/** o turno é só um filtro em cima do dia já lido */
function filtrar(d, t) {
  if (!d || t === 'dia') return d;
  const K = t.toUpperCase(), horas = d.horas.filter((h) => turnoDe(h) === K), soma = (f) => horas.reduce((x, h) => x + (f(h) || 0), 0);
  const bl = (b) => ({ ...b, viagens: b.viagens && b.viagens.filter((v) => turnoDe(v[3]) === K), total: soma((h) => b.horas[h].n), remessas: soma((h) => b.horas[h].rem), sacas: soma((h) => b.horas[h].sac), contas: b.contasT[K] });
  const p = d.prod, v = (c) => soma((h) => p.horas[h][c]), [ini, fim] = janela(d.dia, t);
  return { ...d, ini, fim, horas, rec: bl(d.rec), car: bl(d.car), piso: { ...bl(d.piso), porBase: d.piso.porBaseT && d.piso.porBaseT[K], tipo: d.piso.tipoT[K], sacas: d.piso.sacasT[K], processados: d.piso.procT[K] },
    prod: { ...p, sorterNormal: v('sorter'), rejSorter: v('rejSorter'), sorterTotal: v('sorter') + v('rejSorter'), bloqueio: v('blk'), manual: v('manual'), rejManual: v('rejManual'), total: v('total') }, manualDet: { dws: bl(d.manualDet.dws), rej: bl(d.manualDet.rej) } };
}
/** quanto falta ler do JMS nessas horas, em % (0 = tudo lido) */
function falta(s, horas) {
  const n = horas.reduce((x, h) => x + ((s.falta && s.falta[h]) || 0), 0), tot = horas.reduce((x, h) => x + 3 * Math.min(6, Math.ceil((Math.min(s.aoVivo ? s.at : Infinity, h + HORA) - h) / 600e3)), 0);
  return n ? Math.min(100, Math.max(1, Math.floor(100 * n / Math.max(1, tot)))) : 0;
}
const lendo = (h) => !!(snap && snap.falta && snap.falta[h]), correndo = (s, h) => !!s.aoVivo && s.at < h + HORA;
/** rejeito: oficial do JMS, planilha ou, na hora que ele ainda não fechou, o resultado de cada pacote lido agora. 'vivo' = o resultado desta hora ainda está sendo lido */
const temRej = (o) => o.f !== 'vivo';
const recH = (s, h) => (s.rec.horas[h] || {}).rem || 0;   // recebido = pacotes, como na TV; as etiquetas de saca ficam à parte
function rejeito(s) { let tot = 0, abn = 0, blk = 0, sem = 0; for (const h of s.horas) { const o = s.prod.horas[h]; if (!temRej(o)) { sem++; continue; } tot += o.sorter + o.rejSorter; abn += o.rejSorter; blk += o.blk || 0; } return { tot, abn, blk, sem }; }
/** o mesmo número ontem, nas mesmas horas inteiras. Só compara o que foi lido por completo nos dois dias */
function comparar(f) {
  if (!snap || !ontem || ontem.v !== VERSAO || snap.v !== VERSAO) return ''; const hs = snap.horas.filter((h) => !correndo(snap, h)), tem = new Set(ontem.horas);
  if (!hs.length || hs.some((h) => lendo(h) || !tem.has(h - 24 * HORA) || (ontem.falta && ontem.falta[h - 24 * HORA]))) return '';
  const a = hs.reduce((n, h) => n + f(snap, h), 0), b = hs.reduce((n, h) => n + f(ontem, h - 24 * HORA), 0); if (!b) return ''; const q = Math.round(100 * (a - b) / b);
  return `<small><b>${q > 0 ? '▲ ' : q < 0 ? '▼ ' : ''}${q ? Math.abs(q) + '%' : 'igual'}</b> ${q > 0 ? 'acima' : q < 0 ? 'abaixo' : ''} ${q ? 'do' : 'ao'} dia anterior${snap.aoVivo ? ' até ' + h2(hs[hs.length - 1] + HORA) : ''}</small>`;
}
const ritmo = (n, s) => { const f = falta(s, s.horas); if (f) return `até agora: falta ler ${f}%`; const h = Math.max(1 / 60, (Math.min(s.fim, s.aoVivo ? s.at : Infinity) - s.ini) / HORA); return fmt(n / h) + ' por hora'; };

// ---------- para onde vai: segmento, grupo de embarque e doca pela base ----------
const limpaBase = (b) => String(b).replace(/\s+/g, ' ').trim(), segDe = (b) => (globalThis.SEGMENTO_DA_BASE || {})[limpaBase(b)] || 'sem segmento', chaveBase = (b) => limpaBase(b).toUpperCase().replace(/\s*-\s*/g, '-');
/** base -> [grupo, doca]: a regra do servidor, a mesma da Composição do recebimento; docas.js é a cópia para quando ele não responde */
const gruposDe = (o) => new Map(Object.entries(o || {}).map(([b, x]) => [chaveBase(b), x])); let regra = gruposDe(globalThis.DOCA_DA_BASE), regraEm = 0;
const docaDe = (b) => regra.get(chaveBase(b)) || [!limpaBase(b) ? 'Destino não informado' : /-(?!MG$)[A-Z]{2}$/.test(chaveBase(b)) ? 'Outros estados' : 'Sem grupo de embarque', '—'];
async function lerGrupos(token) { if (Date.now() - regraEm < 6e5) return; regraEm = Date.now(); try { const n = gruposDe(await Jms.grupos(token)); if (n.size) { regra = n; desenhar(); PisoLista.mudou(); } } catch (_) { regraEm -= 54e4; } }
const nomeDoca = (d) => (d === '05,06,07,08' ? '5 a 8' : d.replace('-', ' e ').replace('A DEFINIR', 'a definir'));
function porGrupo(porBase) { const m = new Map(); for (const [b, n] of Object.entries(porBase || {})) { const [g, d] = docaDe(b), x = m.get(g) || { g, d, n: 0, bases: 0 }; x.n += n; x.bases++; m.set(g, x); } return [...m.values()].sort((a, b) => b.n - a.n); }

// ---------- peças ----------
const ic = (n) => window.Icone(n), card = (cls, titulo, corpo, sub = '', mais = '') => `<section class="card ${cls}"><h2>${titulo}${sub ? ` <small>${sub}</small>` : ''}${mais}</h2>${corpo}</section>`;
const ver = (a, t = 'ver tudo') => `<button type="button" class="bt" data-ir="${a}">${t}</button>`;
/** barras deitadas: l = [[nome, n, detalhe]] */
function deitadas(l, tot, cor, max) { const m = max || Math.max(1, ...l.map((x) => x[1])); return `<div class="bs">${l.map(([n, v, sub, c]) => `<span class="n" title="${esc(n)}${sub ? ' · ' + esc(sub) : ''}">${esc(n)}${sub ? ` <small>${esc(sub)}</small>` : ''}</span><span class="t"><i style="width:${(100 * v / m).toFixed(1)}%;--c:${c || cor}"></i></span><b>${fmt(v)}</b><em>${tot ? pct(v, tot, 0) : ''}</em>`).join('')}</div>`; }
/** cab = [título] (o primeiro é texto; '=' na frente = texto); célula: número, texto ou { h: html, p: parte de 0 a 1 para a barra, c: cor } */
function tabela(cab, linhas, total, alta) {
  const txt = cab.map((c, i) => !i || c[0] === '='), cel = (x, i) => (x && typeof x === 'object' ? `<td class="${x.p === undefined ? '' : 'bar'}${txt[i] ? ' tx' : ''}${x.cl ? ' ' + x.cl : ''}"${x.p === undefined ? '' : ` style="--p:${(100 * x.p).toFixed(1)}%${x.c ? ';--b:' + x.c : ''}"`}>${x.h}</td>` : `<td${txt[i] ? ' class="tx"' : ''}>${typeof x === 'number' ? fmt(x) : esc(x)}</td>`);
  return `<div class="q${alta ? ' alta' : ''}"><table><thead><tr>${cab.map((c, i) => `<th${txt[i] ? ' class="tx"' : ''}>${c[0] === '<' ? c : esc(c.replace(/^=/, ''))}</th>`).join('')}</tr></thead><tbody>${linhas.map((l) => `<tr${l.cl ? ` class="${l.cl}"` : ''}>${l.map(cel).join('')}</tr>`).join('')}${total ? `<tr class="tot">${total.map(cel).join('')}</tr>` : ''}</tbody></table></div>`;
}

// ---------- gráficos ----------
const GF = new Map(); let nGf = 0;
/** g = { tipo: 'linha' | 'barra', horas, series: [{ nome, cor, v(h) }], alt, pc (em %), dica(h) } */
function grafico(g) { const id = 'g' + ++nGf; GF.set(id, g); const l = g.series.length > 1 ? `<div class="leg">${g.series.map((s) => `<span><i class="${g.tipo === 'linha' ? 'l' : ''}" style="--c:${s.cor}"></i>${esc(s.nome)} <b>${fmt(g.horas.reduce((n, h) => n + (s.v(h) || 0), 0))}</b></span>`).join('')}</div>` : ''; return `${l}<div class="gf" id="${id}" style="--h:${g.alt || 230}px" role="img" aria-label="${esc(g.nome || g.series.map((s) => s.nome).join(', ') + ' por hora')}"></div>`; }
const passo = (mx) => { const b = 10 ** Math.floor(Math.log10(mx / 4 || 1)); return [1, 2, 2.5, 5, 10].map((k) => k * b).find((k) => mx / k <= 4.001) || 10 * b; };
function pintar(el, g) {
  const W = Math.max(240, el.clientWidth), H = g.alt || 230, pl = g.pc ? 38 : 50, pb = 22, pt = 16, hs = g.horas, n = Math.max(1, hs.length), bw = (W - pl - 6) / n, pilha = g.tipo === 'barra', val = (s, h) => s.v(h) || 0;
  const mx0 = Math.max(g.pc ? 1 : 4, ...hs.map((h) => (pilha ? g.series.reduce((x, s) => x + val(s, h), 0) : Math.max(...g.series.map((s) => val(s, h)))))), st = passo(mx0), mx = Math.ceil(mx0 / st - 1e-9) * st, y = (v) => pt + (H - pt - pb) * (1 - v / mx), cx = (i) => pl + i * bw + bw / 2; let o = '';
  hs.forEach((h, i) => { if (g.dias) return; if (lendo(h) || correndo(snap, h)) o += `<rect class="fx" x="${pl + i * bw}" y="${pt}" width="${bw}" height="${H - pt - pb}"/>`; });
  for (let v = 0; v <= mx + 1e-9; v += st) o += `<line class="${v ? 'gr' : 'ze'}" x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${pl - 7}" y="${y(v) + 4}" text-anchor="end">${g.pc ? String(v).replace('.', ',') + '%' : fmt(v)}</text>`;
  const cada = Math.ceil(n / Math.max(1, Math.floor((W - pl) / (g.dias ? 46 : 34)))); hs.forEach((h, i) => { if (i % cada === 0) o += `<text x="${cx(i)}" y="${H - 5}" text-anchor="middle">${g.dias ? dm(h) : h2(h)}</text>`; if (!g.dias && selT === 'dia' && (!i || turnoDe(h) !== turnoDe(hs[i - 1]))) o += `${i ? `<line class="gr" x1="${pl + i * bw}" x2="${pl + i * bw}" y1="4" y2="${H - pb}"/>` : ''}<text x="${pl + i * bw + 5}" y="11">${turnoDe(h)}</text>`; });
  if (pilha) { const lb = Math.min(28, bw * 0.72); hs.forEach((h, i) => { let base = 0; const vs = g.series.map((s) => [s, val(s, h)]).filter((x) => x[1] > 0); vs.forEach(([s, v], k) => { const y0 = y(base), y1 = y(base + v), a = Math.max(0.5, y0 - y1 - (k ? 2 : 0)), r = k === vs.length - 1 ? Math.min(4, a, lb / 2) : 0, x = cx(i) - lb / 2; base += v; o += `<path fill="${s.cor}" d="M${x} ${y1 + a}V${y1 + r}q0 ${-r} ${r} ${-r}h${lb - 2 * r}q${r} 0 ${r} ${r}V${y1 + a}z"/>`; }); }); }
  else for (const s of g.series) {
    // hora sem nenhuma leitura fica sem ponto: zero ali seria mentira
    const tem = hs.map((h, i) => [h, i]).filter(([h]) => g.dias || !lendo(h) || val(s, h)), p = tem.map(([h, i]) => [cx(i), y(val(s, h)), i]), ult = hs.length - 1, viva = !g.dias && p.length > 1 && p[p.length - 1][2] === ult && p[p.length - 2][2] === ult - 1 && correndo(snap, hs[ult]), cheia = viva ? p.slice(0, -1) : p, l = (a) => a.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
    const partes = []; for (const q of cheia) { const u = partes[partes.length - 1]; if (u && u[u.length - 1][2] === q[2] - 1) u.push(q); else partes.push([q]); }
    o += partes.map((a) => `<polyline fill="none" stroke="${s.cor}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${l(a)}"/>`).join('') + (viva ? `<polyline fill="none" stroke="${s.cor}" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round" points="${l(p.slice(-2))}"/>` : '') + p.filter((q) => n <= 24 || q[2] === n - 1).map((q) => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="3" fill="${s.cor}" stroke="#fff" stroke-width="1.5"/>`).join('');
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}">${o}<line class="mira" x1="0" x2="0" y1="${pt}" y2="${H - pb}"/></svg>`; el.__g = { W, pl, bw, n, cx };
}
const pintarTodos = () => { for (const [id, g] of GF) { const el = $(id); if (el && el.clientWidth) pintar(el, g); } };
/** a página é desenhada com escala: descobre quantos pixels da tela vale 1 px da dica */
const escala = (el) => { el.style.left = '0px'; const a = el.getBoundingClientRect().left; el.style.left = '100px'; return (el.getBoundingClientRect().left - a) / 100 || 1; };
function dica(e) {
  const d = $('dica'), el = e.target.closest && e.target.closest('.gf'); for (const m of document.querySelectorAll('.gf .mira.on')) m.classList.remove('on');
  if (!el || !el.__g) { d.hidden = true; return; } const g = GF.get(el.id), k = el.__g, r = el.firstChild.getBoundingClientRect(), i = Math.floor(((e.clientX - r.left) / r.width * k.W - k.pl) / k.bw); if (!g || i < 0 || i >= k.n) { d.hidden = true; return; }
  const h = g.horas[i], m = el.querySelector('.mira'); m.setAttribute('x1', k.cx(i)); m.setAttribute('x2', k.cx(i)); m.classList.add('on');
  const soma = g.tipo === 'barra' && g.series.length > 1 ? `<p>Total <b>${fmt(g.series.reduce((n, s) => n + (s.v(h) || 0), 0))}</b></p>` : '', aviso = g.dias ? '' : lendo(h) ? 'falta ler parte desta hora' : correndo(snap, h) ? 'hora em andamento, até ' + hm(snap.at) : '';
  d.innerHTML = `<b>${g.dias ? br(h) : `${dh(h).slice(0, 5)} · ${h2(h)} às ${h2(h + HORA)}`}</b>${g.dica ? g.dica(h) : g.series.map((s) => `<p><i style="--c:${s.cor}"></i>${esc(s.nome)} <b>${fmt(s.v(h))}</b></p>`).join('') + soma}${aviso ? `<span>${aviso}</span>` : ''}`;
  d.hidden = false; const z = escala(d), t = d.getBoundingClientRect(), x = e.clientX + 16 + t.width < innerWidth ? e.clientX + 16 : Math.max(6, e.clientX - 16 - t.width), y = Math.min(innerHeight - t.height - 6, Math.max(6, e.clientY - t.height / 2)); d.style.left = x / z + 'px'; d.style.top = y / z + 'px';
}

// ---------- números de cima ----------
const quadro = (a, icone, cor, nome, n, l) => `<button type="button" class="num" data-ir="${a}" aria-pressed="${aba === a}"><span>${cor ? `<i class="c" style="--c:${cor}"></i>` : ic(icone)}${nome}</span><b>${n}</b>${l.filter(Boolean).map((x) => (x[0] === '<' ? x : `<small>${x}</small>`)).join('')}</button>`;
function numeros(s) {
  const p = s.prod, rj = rejeito(s), vr = caminhoes(s.rec.viagens).length, vc = caminhoes(s.car.viagens).length, velhos = piso ? piso.antigas + piso.porDia.filter((d) => d.idade).reduce((n, d) => n + d.n, 0) : 0;
  return quadro('rec', '', COR.rec, 'Recebido', fmt(s.rec.remessas), [ritmo(s.rec.remessas, s), comparar(recH)]) + quadro('pro', '', COR.pro, 'Produção', fmt(p.total), [ritmo(p.total, s), comparar((d, h) => d.prod.horas[h].total)]) + quadro('exp', '', COR.exp, 'Expedido', fmt(s.car.total), [ritmo(s.car.total, s), comparar((d, h) => d.car.horas[h].n)])
    + quadro('piso', 'patio', '', 'Piso agora', pisoPronto() ? fmt(piso.total) : '—', !pisoPronto() ? [pisoFalta()] : piso ? [piso.faltamDias.length ? 'incompleto: falta ler ' + plural(piso.faltamDias.length, 'dia', 'dias') : `${fmt(piso.porTipo.saca || 0)} ensacado · ${fmt(soltoDe(piso.porTipo))} solto`, `${fmt(velhos)} de dias anteriores, às ${hm(piso.at)}`] : ['lendo os 3 últimos dias'])
    + quadro('pro', 'proibido', '', 'Rejeito do sorter', rj.tot ? pct(rj.abn, rj.tot) : '—', rj.tot ? [`${fmt(rj.abn)} de ${fmt(rj.tot)} triados`, `chute block: ${fmt(rj.blk)}${rj.sem ? ` · lendo mais ${rj.sem} h` : ''}`] : [rj.sem ? 'cruzando dados…' : 'o sorter não rodou neste período'])
    + quadro('rec', 'tv', '', 'Veículos', fmt(vr), [vr === 1 ? 'descarregado' : 'descarregados', plural(vc, 'carregado', 'carregados')]).replace('aria-pressed="true"', 'aria-pressed="false"');
}

// ---------- visão geral ----------
function porTurno() {
  const s = dia, p = s.prod, soma = (t, f) => s.horas.filter((h) => turnoDe(h) === t).reduce((n, h) => n + (f(h) || 0), 0), hs = (t) => s.horas.filter((h) => turnoDe(h) === t);
  const sit = (t) => { const [a, b] = janela(s.dia, t.toLowerCase()), f = falta(s, hs(t)); return a > Date.now() ? ['', 'não começou'] : f ? ['s2', `lendo ${100 - f}%`] : s.aoVivo && b > s.at ? ['vivo', 'ao vivo'] : ['ok', 'completo']; };
  const vivo = (t) => (t ? hs(t) : s.horas).some((h) => p.horas[h].f === 'vivo'), nada = (t) => t && !hs(t).length;
  const L = [['Recebido', (h) => recH(s, h), COR.rec, 'forte'], ['Produção', (h) => p.horas[h].total, COR.pro, 'forte'], ['Sorter', (h) => p.horas[h].sorter + p.horas[h].rejSorter, '', 'sub'], ['Rejeito do sorter', (h) => p.horas[h].rejSorter, '', 'sub'], ['Manual (DWS 1 a 8)', (h) => p.horas[h].manual, '', 'sub'], ['Rejeito manual', (h) => p.horas[h].rejManual, '', 'sub'], ['Expedido', (h) => s.car.horas[h].n, COR.exp, 'forte'], ['Piso no fim do dia', (h) => s.piso.horas[h].n, '', '']];
  const CL = { [COR.rec]: '#DCE8F7', [COR.pro]: '#FDE6DA', [COR.exp]: '#D5F3EC' };
  const linhas = L.map(([n, f, c, cl]) => { const v = T.map((t) => soma(t, f)), tot = v.reduce((a, b) => a + b, 0), rj = n === 'Rejeito do sorter', cel = (x, t) => (nada(t) ? '—' : rj && !x && vivo(t) ? { h: '<small>—</small>' } : x), l = [n, ...v.map((x, i) => (c && !nada(T[i]) ? { h: fmt(x), p: tot ? x / Math.max(...v) : 0, c: CL[c] } : cel(x, T[i]))), cel(tot)]; if (cl) l.cl = cl; return l; });
  const st = ['Situação', ...T.map((t) => { const [c, x] = sit(t); return { h: `<span class="tag ${c}">${x}</span>` }; }), '']; const cab = ['', ...T.map((t) => `<button type="button" data-turno="${t.toLowerCase()}" title="Ver só o ${t}">${t} <small>${faixa(t)}</small></button>`), 'Total'];
  return tabela(cab, [st, ...linhas]);
}
const tres = (l) => `<div class="tres">${l.map(([n, t, d]) => `<div><b>${n}</b><small>${t}${d ? '<br>' + d : ''}</small></div>`).join('')}</div>`;
function cardPiso(cls, grupos) {
  if (!pisoPronto()) return card(cls, 'Piso agora', `<p class="nota"><b>${pisoFalta()[0].toUpperCase() + pisoFalta().slice(1)}.</b> O número aparece quando terminar: primeiro são lidos os três últimos dias, depois cada remessa parada é conferida no JMS.</p>`);
  const g = porGrupo(piso.porBase), N = { 0: 'hoje', 1: 'ontem', 2: 'anteontem' }, falta = piso.total - piso.conferidas;
  return card(cls, 'Piso agora', tres(piso.porDia.map((d) => [fmt(d.n), 'processado ' + N[d.idade]])) + (piso.antigas ? `<p class="nota">Mais ${plural(piso.antigas, 'parada', 'paradas')} há mais tempo que isso.</p>` : '') + (g.length ? deitadas(g.slice(0, grupos).map((x) => [x.g, x.n, x.d === '—' ? '' : 'doca ' + nomeDoca(x.d)]), piso.total, COR.piso) : '<p class="nota">Nada parado no piso.</p>') + (falta && !piso.faltamDias.length ? `<p class="nota">${fmt(falta)} ainda em conferência: o número tende a cair.</p>` : ''), 'processado e ainda não expedido', aba === 'piso' ? '' : ver('piso', 'ver uma a uma'));
}
/** nome da viagem no JMS (o mesmo do Início e da TV), pelo ID. O bipe do sorter não traz a parada anterior, então sem ele a linha mostrava só o ID */
let nomes = {}; const nomeDe = (id) => (nomes[id] || [])[0] || '';
function cardVeiculos(cls, titulo, b, cor, a, n) {
  const l = (b.viagens || []).filter((v) => v[0]), v = l.slice().sort((x, y) => y[1] + y[2] - x[1] - x[2]).slice(0, n);
  return card(cls, titulo, v.length ? deitadas(v.map((x) => { const t = nomeDe(x[0]) || x[5]; return [t || x[0], x[1] + x[2], t ? x[0] : '']; }), b.total, cor) : '<p class="nota">Nenhum veículo com bipe neste período.</p>', plural(caminhoes(l).length, 'veículo', 'veículos'), l.length ? ver(a) : '');
}
const TIPOS = (p) => [['Sorter, aproveitado', p.sorterNormal, '', COR.pro], ['Manual (DWS 1 a 8)', p.manual, '', COR.manual], ['Rejeito do sorter', p.rejSorter, '', COR.rej], ['Rejeito manual', p.rejManual, '', COR.rejM]];
function cardTipos(cls, s) { const rj = rejeito(s), l = TIPOS(s.prod); if (rj.sem) { l[0][0] = 'Sorter'; if (!s.prod.rejSorter) l.splice(2, 1); } return card(cls, 'De onde vem a produção', deitadas(l, s.prod.total) + (rj.sem ? `<p class="nota">Em ${plural(rj.sem, 'hora', 'horas')} o rejeito ainda está sendo lido no JMS e aparece dentro do sorter.</p>` : ''), fmt(s.prod.total) + ' pacotes'); }
function cardRejeito(cls, s, alt) {
  const hs = s.horas.filter((h) => temRej(s.prod.horas[h])), v = (h) => { const o = s.prod.horas[h], t = o.sorter + o.rejSorter; return t ? 100 * o.rejSorter / t : 0; }; if (!hs.some((h) => s.prod.horas[h].sorter)) return card(cls, 'Rejeito do sorter por hora', `<p class="nota">${s.prod.sorterTotal ? 'Cruzando dados: o resultado de cada pacote está sendo lido no JMS.' : 'O sorter não rodou neste período.'}</p>`);
  return card(cls, 'Rejeito do sorter por hora', grafico({ tipo: 'barra', horas: s.horas, alt, pc: true, nome: 'Rejeito do sorter por hora, em %', series: [{ nome: 'Rejeito', cor: COR.rej, v }], dica: (h) => { const o = s.prod.horas[h]; return !temRej(o) ? '<p>Cruzando dados…</p>' : `<p><i style="--c:${COR.rej}"></i>Rejeito <b>${v(h).toFixed(1).replace('.', ',')}%</b></p><p>Pacotes rejeitados <b>${fmt(o.rejSorter)}</b></p><p>Chute block <b>${fmt(o.blk)}</b></p><p>Triados <b>${fmt(o.sorter + o.rejSorter)}</b></p>`; } }), '% dos pacotes triados');
}
const cardContas = (cls, s) => card(cls, 'Quem mais bipou', [['Descarga', s.rec.contas, COR.rec], ['Processamento manual', s.manualDet.dws.contas, COR.manual], ['Carregamento', s.car.contas, COR.exp]].map(([n, l, c]) => `<h3>${n}</h3>${l && l.length ? deitadas(l.slice(0, 3).map((x) => [x[0] || 'sem conta', x[1]]), 0, c) : '<p class="nota">Sem bipes.</p>'}`).join(''));
function horaAHora(s) {
  const p = s.prod, hs = s.horas, mx = (f) => Math.max(1, ...hs.map(f)), R = (h) => recH(s, h), P = (h) => p.horas[h].total, E = (h) => s.car.horas[h].n, a = mx(R), b = mx(P), c = mx(E), rj = rejeito(s);
  return tabela(['Hora', 'Recebido', 'Produção', 'Sorter', 'Rejeito', '% rej.', 'Chute block', 'Manual', 'Rej. manual', 'Expedido', 'Piso', '=Sorter pelo'], hs.map((h) => { const o = p.horas[h], t = o.sorter + o.rejSorter, r = temRej(o); return [{ h: `${dh(h).slice(0, 5)} <b>${h2(h)}</b> <small>${turnoDe(h)}</small>${lendo(h) ? ' <span class="tag s2">lendo</span>' : correndo(s, h) ? ' <span class="tag vivo">ao vivo</span>' : ''}` }, { h: fmt(R(h)), p: R(h) / a, c: '#DCE8F7' }, { h: fmt(P(h)), p: P(h) / b, c: '#FDE6DA' }, t, r ? o.rejSorter : '—', r ? pct(o.rejSorter, t) : '—', r ? o.blk || 0 : '—', o.manual, o.rejManual, { h: fmt(E(h)), p: E(h) / c, c: '#D5F3EC' }, s.piso.horas[h].n, { jms: 'JMS, oficial', planilha: 'planilha', agora: 'JMS, ao vivo', vivo: 'lendo…' }[o.f] || '—']; }),
    ['Total', s.rec.remessas, p.total, p.sorterTotal, rj.tot ? rj.abn : '—', pct(rj.abn, rj.tot), rj.tot ? rj.blk : '—', p.manual, p.rejManual, s.car.total, s.piso.total, '']);
}
function geral(s) {
  const p = s.prod;
  return card('s7', 'Recebido, produzido e expedido por hora', grafico({ tipo: 'linha', horas: s.horas, alt: 296, series: [{ nome: 'Recebido', cor: COR.rec, v: (h) => recH(s, h) }, { nome: 'Produção', cor: COR.pro, v: (h) => p.horas[h].total }, { nome: 'Expedido', cor: COR.exp, v: (h) => s.car.horas[h].n }] }))
    + card('s5', 'Por turno', porTurno(), selT === 'dia' ? '' : 'o dia inteiro') + cardTipos('s4', s) + cardRejeito('s4', s, 200) + cardPiso('s4', 5)
    + cardVeiculos('s4', 'Veículos recebidos', s.rec, COR.rec, 'rec', 8) + cardVeiculos('s4', 'Veículos carregados', s.car, COR.exp, 'exp', 8) + cardContas('s4', s)
    + card('s12', 'Hora a hora', horaAHora(s), 'tudo junto, da primeira à última hora');
}

// ---------- uma aba por etapa ----------
function veiculos(cls, titulo, b, parada) {
  if (!b.viagens) return card(cls, titulo, '<p class="nota">Este dia foi guardado antes de existir o ID do veículo. Ele é relido enquanto estiver na tela.</p>');
  const com = b.viagens.filter((v) => v[0]), sem = b.viagens.find((v) => !v[0]), mx = Math.max(1, ...com.map((v) => v[1] + v[2]));
  return card(cls, titulo, tabela(['ID do veículo', ...(b === snap.rec ? ['=Viagem'] : []), '=' + parada, 'Total', 'Remessas', 'Sacas', '1º bipe', 'Último bipe'], com.map((v) => [v[0], ...(b === snap.rec ? [nomeDe(v[0]) || '—'] : []), v[5] || (b === snap.rec && (nomes[v[0]] || [])[1]) || '—', { h: fmt(v[1] + v[2]), p: (v[1] + v[2]) / mx }, v[1], v[2], dh(v[3]), dh(v[4])]), null, true) + (com.length > caminhoes(com).length ? `<p class="nota">${plural(caminhoes(com).length, 'veículo teve', 'veículos tiveram')} ${MIN_CAMINHAO} bipes ou mais. ${com.length - caminhoes(com).length === 1 ? 'A outra viagem teve' : 'As outras ' + fmt(com.length - caminhoes(com).length) + ' viagens tiveram'} só pacotes soltos, quase sempre de caminhões de dias anteriores.</p>` : '') + (sem ? `<p class="nota">Sem ID de veículo no bipe: ${plural(sem[1], 'remessa', 'remessas')} e ${plural(sem[2], 'saca', 'sacas')}.</p>` : ''), plural(caminhoes(com).length, 'veículo', 'veículos'));
}
const contas = (b, cor) => ((b.contas || []).length ? deitadas(b.contas.map((x) => [x[0] || 'sem conta', x[1]]), b.total, cor) : '<p class="nota">Sem bipes neste período.</p>');
const horas = (s, b) => tabela(['Hora', 'Total', 'Remessas', 'Sacas'], s.horas.map((h) => { const o = b.horas[h] || {}, m = Math.max(1, ...s.horas.map((x) => (b.horas[x] || {}).n || 0)); return [{ h: `${dh(h).slice(0, 5)} <b>${h2(h)}</b> <small>${turnoDe(h)}</small>${lendo(h) ? ' <span class="tag s2">lendo</span>' : ''}` }, { h: fmt(o.n), p: (o.n || 0) / m }, o.rem || 0, o.sac || 0]; }), ['Total', b.total, b.remessas, b.sacas], true);
function etapa(s, b, nome, cor, titulo, parada, nota, extra = '') {
  return card('s8', nome + ' por hora', grafico({ tipo: 'barra', horas: s.horas, alt: 250, series: [{ nome: 'Remessas', cor, v: (h) => (b.horas[h] || {}).rem }, { nome: 'Sacas', cor: COR.rej, v: (h) => (b.horas[h] || {}).sac }] })) + card('s4', 'Por conta', contas(b, cor), 'as 12 maiores') + veiculos('s8', titulo, b, parada) + card('s4', 'Hora a hora', horas(s, b)) + extra + `<p class="nota s12">${nota}</p>`;
}
function conferencia() {
  const c = dia && dia.rec.conf; if (!c || !c.sorter) return ''; const l = (n, x) => [n, x.T3, x.T1, x.T2, x.T3 + x.T1 + x.T2], sac = { T1: 0, T2: 0, T3: 0 }; for (const h of dia.horas) sac[turnoDe(h)] += (dia.rec.horas[h] || {}).sac || 0;
  const forte = Object.assign(l('Recebido, em pacotes', { T1: dia.rec.turnos.T1 - sac.T1, T2: dia.rec.turnos.T2 - sac.T2, T3: dia.rec.turnos.T3 - sac.T3 }), { cl: 'forte' });
  return card('s12', 'De onde vem o recebido', tabela(['Pela conta do 1º bipe', 'T3', 'T1', 'T2', 'Total'], [l('Sorter (EQUIPAMENTO CGE)', c.sorter), l('Coletor (pessoas)', c.coletor), l('Balança', c.bal), l('Destes, etiquetas de saca', sac), forte, l('Recebido sem ID de veículo no bipe', c.semVeic), l('Fora da conta: já estava no CGE antes deste dia', c.repetidas), l('Bipes de descarga no JMS, com repetição', c.bipes)]), 'o dia inteiro');
}
function producao(s) {
  const p = s.prod;
  return card('s8', 'Produção por hora', grafico({ tipo: 'barra', horas: s.horas, alt: 262, series: [{ nome: 'Sorter', cor: COR.pro, v: (h) => p.horas[h].sorter }, { nome: 'Manual', cor: COR.manual, v: (h) => p.horas[h].manual }, { nome: 'Rejeito do sorter', cor: COR.rej, v: (h) => p.horas[h].rejSorter }, { nome: 'Rejeito manual', cor: COR.rejM, v: (h) => p.horas[h].rejManual }] })) + cardTipos('s4', s)
    + cardRejeito('s4', s, 215) + card('s4', 'Contas do manual', contas(s.manualDet.dws, COR.manual), 'balanças 01 a 08') + card('s4', 'Contas do rejeito manual', contas(s.manualDet.rej, COR.rejM))
    + card('s12', 'Hora a hora', horaAHora(s)) + '<p class="nota s12">Produção = sorter (o rejeito dele já está dentro) + processamento manual (BALANÇA CGE 01 a 08, os DWS 1 a 8) + rejeito manual (balanças 23, 24, 25, 31, 32, 33 e Laiane). Nos manuais cada remessa conta uma vez, no 1º bipe.</p>';
}
function tabelaBases(porBase, tot, ens, lotes, nLotes) { const l = Object.entries(porBase || {}).sort((a, b) => b[1] - a[1]), mx = Math.max(1, ...l.map((x) => x[1])); const e = (b) => (ens ? [ens[b] || 0, n0(porBase[b] - (ens[b] || 0)), lotes[b] || 0] : []), n0 = (n) => n || 0, tE = ens ? Object.values(ens).reduce((a, n) => a + n, 0) : 0; return tabela(['Base de destino', '=Segmento', '=Grupo de embarque', '=Doca', ...(ens ? ['Ensacado', 'Solto', 'Sacas'] : []), 'Pacotes', '%'], l.map(([b, n]) => { const [g, d] = docaDe(b); return [b || 'destino não informado', segDe(b), g, nomeDoca(d), ...e(b), { h: fmt(n), p: n / mx }, pct(n, tot)]; }), ['Total', plural(l.length, 'base', 'bases'), '', '', ...(ens ? [tE, tot - tE, nLotes] : []), tot, '100%'], true); }
const FEITO = (t) => [['Ensacado, em lote BR', t.saca], ['Sorter, ainda sem saca', t.sor], ['Manual (DWS 1 a 8)', t.dws], ['Rejeito manual', t.rej]].map(([n, v]) => [n, v || 0]);
/** o piso de agora: o resumo, com um botão para cada lista */
const lotesPorBase = () => { const o = {}; for (const bs of piso.lotes || []) for (const b of bs) o[b] = (o[b] || 0) + 1; return o; };
const soltoDe = (t) => (t.sor || 0) + (t.dws || 0) + (t.rej || 0);
/** ensacado = está num lote BR…; solto = processado e fora de qualquer lote. As duas partes somam o piso, no total e em cada grupo */
function cardLote() {
  if (!pisoPronto() || !piso.porBaseE) return ''; const t = piso.porTipo, e = t.saca || 0, s = soltoDe(t), m = new Map();
  for (const [b, n] of Object.entries(piso.porBase)) { const [g, d] = docaDe(b), x = m.get(g) || { g, d, n: 0, e: 0, s: 0 }; x.n += n; x.e += piso.porBaseE[b] || 0; m.set(g, x); }
  for (const bs of piso.lotes) for (const g of new Set(bs.map((b) => docaDe(b)[0]))) m.get(g).s++;   // saca com bases de dois grupos conta uma vez em cada um
  const l = [...m.values()].sort((a, b) => b.n - a.n), a = Math.max(1, ...l.map((x) => x.e)), c = Math.max(1, ...l.map((x) => x.n - x.e)), bloco = (k, n, nome, sub) => `<button type="button" class="lote ${k}" data-lote="${k === 'saca' ? k : 'solto'}"><span>${nome}</span><b>${fmt(n)}</b><em>${pct(n, piso.total)}</em><small>${sub}</small></button>`;
  return card('s12', 'Ensacado e solto', `<div class="lotes">${bloco('saca', e, 'Ensacado, em lote BR', `${plural(piso.sacas, 'saca', 'sacas')}${piso.sacas ? `, ${fmt(e / piso.sacas)} remessas em cada, em média` : ''}`)}${bloco('livre', s, 'Solto, fora de lote', `${fmt(t.dws || 0)} do manual (DWS 1 a 8), ${fmt(t.rej || 0)} de rejeito manual e ${fmt(t.sor || 0)} do sorter`)}</div><div class="faixa2" role="img" aria-label="${pct(e, piso.total)} ensacado e ${pct(s, piso.total)} solto"><i class="saca" style="flex:${e}"></i><i class="livre" style="flex:${s}"></i></div>`
    + tabela(['Grupo de embarque', '=Doca', 'Ensacado', 'Solto', 'Sacas', 'Total', '% solto'], l.map((x) => [x.g, nomeDoca(x.d), { h: fmt(x.e), p: x.e / a, c: '#DCE8F7' }, { h: fmt(x.n - x.e), p: (x.n - x.e) / c, c: '#FDE6DA' }, x.s, x.n, pct(x.n - x.e, x.n)]), ['Total', '', e, s, piso.sacas, piso.total, pct(s, piso.total)]), 'toque num dos dois para ver uma a uma');
}
function pisoResumo() {
  if (!pisoPronto()) return cardPiso('s12', 10); const linha = (v, n, t) => `<button type="button" class="atalho" data-lista="${v}"><b>${fmt(n)}</b><span>${t}</span></button>`, conf = piso.total ? Math.floor(100 * piso.conferidas / piso.total) : 100;
  return cardLote() + cardPiso('s4', 6) + card('s4', 'Do que é o piso', deitadas(FEITO(piso.porTipo), piso.total, COR.piso) + `<p class="nota">${plural(piso.sacas, 'saca', 'sacas')} diferentes. ${conf < 100 ? `Conferido até agora: ${conf}%.` : 'Tudo conferido no JMS.'}</p>`) + card('s4', 'Olhe também', linha('piso', piso.problema, 'do piso com problema registrado no JMS') + linha('fora', piso.semBipe, 'saíram daqui sem bipe de carregamento') + linha('des', piso.semProc, 'chegaram e ainda não foram processadas'));
}
function pisoDoDia(s) {
  let o = pisoPronto() ? card('s12', 'Piso agora por base', tabelaBases(piso.porBase, piso.total, piso.porBaseE, lotesPorBase(), piso.sacas)) : ''; if (!s) return o; const p = s.piso, t = p.tipo || {}, g = porGrupo(p.porBase);
  return o + card('s8', 'Piso do dia escolhido, pela hora em que foi processado', grafico({ tipo: 'barra', horas: s.horas, alt: 215, series: [{ nome: 'Piso', cor: COR.piso, v: (h) => (p.horas[h] || {}).n }] }), `${fmt(p.total)} de ${fmt(p.processados)} processados`) + card('s4', 'Do que é o piso do dia', deitadas(FEITO(t), p.total, COR.piso) + `<h3>${plural(p.sacas, 'saca', 'sacas')}, por grupo de embarque</h3>` + deitadas(g.slice(0, 6).map((x) => [x.g, x.n, x.d === '—' ? '' : 'doca ' + nomeDoca(x.d)]), p.total, COR.piso))
    + card('s12', 'Piso do dia por base', tabelaBases(p.porBase, p.total)) + '<p class="nota s12">Piso = remessa processada (no sorter, em saca, nos DWS 1 a 8 ou no rejeito manual) sem bipe de carregamento depois disso, nem dela nem da saca em que está. O piso do dia é a foto do fim daquele dia; o piso agora junta os dias e tira o que saiu até este momento.</p>';
}
function abaHist() {
  const l = guardados.filter((d) => d.v === VERSAO && d.turnosKey === chave()).sort((a, b) => (a.dia < b.dia ? 1 : -1)), cresc = l.slice().reverse(), por = Object.fromEntries(l.map((d) => [d.dia, d])), mx = (f) => Math.max(1, ...l.map(f)), a = mx((d) => d.rec.remessas), b = mx((d) => d.prod.total), c = mx((d) => d.car.total);
  return (l.length > 2 ? card('s12', 'Os dias lado a lado', grafico({ tipo: 'linha', dias: true, horas: cresc.map((d) => d.dia), alt: 240, series: [{ nome: 'Recebido', cor: COR.rec, v: (d) => por[d].rec.remessas }, { nome: 'Produção', cor: COR.pro, v: (d) => por[d].prod.total }, { nome: 'Expedido', cor: COR.exp, v: (d) => por[d].car.total }] })) : '')
    + card('s12', 'Dia a dia', l.length ? tabela(['Dia', 'Recebido', 'Produção', 'Sorter', '% rejeito', 'Manual', 'Rej. manual', 'Expedido', 'Piso no fim', 'Veículos', '=Situação'], l.map((d) => { const r = rejeito(d), ok = d.completo ? ['ok', 'fechado'] : d.aoVivo ? ['vivo', 'em andamento'] : ['s2', d.jms.faltam ? 'falta ler' : 'fechando']; return [{ h: `<button type="button" class="bt" data-dia="${d.dia}" style="min-height:26px;padding:0 9px">${br(d.dia)}</button>` }, { h: fmt(d.rec.remessas), p: d.rec.remessas / a, c: '#DCE8F7' }, { h: fmt(d.prod.total), p: d.prod.total / b, c: '#FDE6DA' }, d.prod.sorterTotal, r.tot ? pct(r.abn, r.tot) : '—', d.prod.manual, d.prod.rejManual, { h: fmt(d.car.total), p: d.car.total / c, c: '#D5F3EC' }, d.piso.total, caminhoes(d.rec.viagens).length, { h: `<span class="tag ${ok[0]}">${ok[1]}</span>` }]; })) : '<p class="nota">Nenhum dia guardado ainda.</p>', hist && hist.total ? `${hist.prontos} de ${hist.total} dias fechados neste aparelho` : '')
    + card('s12', 'Guardar e levar', `<label class="liga"><input type="checkbox" id="cfgHist"> Ler e guardar também os últimos 30 dias</label><p class="nota">A primeira carga demora e só anda com esta página aberta. Desligado, são lidos o dia escolhido, hoje e os 2 dias anteriores.</p><div class="campos"><button class="bt" id="baixarCsv">${ic('planilha')}Baixar CSV</button><button class="bt" id="baixarJson">Baixar JSON</button><button class="bt" id="importar">Importar histórico</button><input type="file" id="arqImp" accept=".json,application/json" hidden></div><p class="info" id="msgH" role="status"></p>`);
}
function abaCfg() {
  const sel = (id) => `<select id="${id}">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${TURNOS[id] === h ? ' selected' : ''}>${p2(h)}:00</option>`).join('')}</select>`, [ini, fim] = janela(selDia, 'dia');
  return card('s6', 'Horário dos turnos', `<div class="campos"><label>T3 começa (véspera)${sel('t3')}</label><label>T1 começa${sel('t1')}</label><label>T2 começa${sel('t2')}</label><button class="bt" id="salvarT">Salvar turnos</button></div><p class="info" id="msgT" role="status"></p><p class="nota">Cada turno termina quando o próximo começa. Mudar o início do T3 muda o dia operacional: os dias são lidos de novo.</p>`)
    + card('s6', 'Planilha do sorter', `<p class="nota">Não precisa mais: os números do sorter vêm do JMS. Se quiser o rejeito de hoje antes de o JMS fechar, exporte do sorter a <b>Sort Trace Data</b> e importe aqui. Para o dia ${br(selDia)}, o período é de ${dh(ini)} até ${dh(fim - 60e3)}. Ela é lida neste navegador e não vai para a internet.</p><div class="campos"><button class="bt" id="sorEscolher">${ic('planilha')}Escolher planilha</button><input type="file" id="sorArq" accept=".xlsx" multiple hidden></div><p class="info" id="sorInfo" role="status"></p>`)
    + card('s6', 'Idioma', `<label class="liga"><input type="checkbox" id="cfgZh"${ZH_LIGADO() ? ' checked' : ''}> Mostrar os títulos também em chinês (中文)</label>`);
}

// ---------- desenho ----------
const por = (el, h) => { if (el.__h !== h) { el.innerHTML = h; el.__h = h; } };
function vazio() {
  const e = TokenJms.estado(); if (e === 'lendo') return 'Conferindo o token do sistema…'; if (e !== 'ok') return 'O sistema está sem token do JMS. Basta uma pessoa colar para abrir para todos.<br><button type="button" class="bt" data-tk>Colar o token do JMS</button>';
  if (janela(selDia, selT)[0] >= Date.now()) return selT === 'dia' ? 'Este dia ainda não começou.' : `O ${selT.toUpperCase()} deste dia ainda não começou.`; return dia ? 'Este turno ainda não tem números.' : 'Lendo este dia no JMS. Os números aparecem assim que os primeiros bipes chegam.';
}
function desenhar() {
  const pode = TokenJms.estado() === 'ok', s = pode ? snap : null, el = $('corpo'); for (const b of $('abas').children) b.setAttribute('aria-selected', String(b.dataset.a === aba));
  por($('selT'), [['dia', 'Dia completo', ''], ...T.map((t) => [t.toLowerCase(), t, faixa(t)])].map(([k, n, f]) => `<button type="button" data-t="${k}" aria-pressed="${selT === k}">${n}${f ? ` <small>${f}</small>` : ''}</button>`).join(''));
  $('dia').value = selDia; $('hoje').disabled = selDia === hojeOp(); $('depois').disabled = selDia >= hojeOp(); Dia.por({ de: selDia, ate: selDia }); $('periodo').textContent = selDia && selT !== 'dia' ? `Mostrando só o ${selT.toUpperCase()}: ${janela(selDia, selT).map(dh).join(' até ')}` : ''; $('excel').disabled = !s || !dia;
  $('numeros').innerHTML = s ? numeros(s) : ''; avisos(s); GF.clear(); $('dica').hidden = true;
  if (aba === 'cfg' || aba === 'hist') { if (el.__aba === aba && el.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return; el.innerHTML = aba === 'cfg' ? abaCfg() : pode ? abaHist() : `<div class="nada">${vazio()}</div>`; el.__aba = aba; ligar(); }
  else if (aba === 'piso' && pode && (s || piso)) abaPiso(el, s);
  else { const topo = el.__aba === aba && [...el.querySelectorAll('.q')].map((q) => [q.scrollTop, q.scrollLeft]); el.innerHTML = s ? { geral, rec: (x) => etapa(x, x.rec, 'Recebido', COR.rec, 'Veículos recebidos', 'Parada anterior', 'Remessas e sacas com bipe de descarga no CGE, contadas uma vez, na hora do 1º bipe, por qualquer conta: sorter, coletor ou balança. O que já estava no CGE antes deste dia (descarga no dia anterior, na lista do próprio caminhão ou no histórico do pacote) não conta de novo: é a mesma conta da TV de Recebimento.', conferencia()), pro: producao, exp: (x) => etapa(x, x.car, 'Expedido', COR.exp, 'Veículos carregados', 'Próxima parada', 'Remessas e sacas com bipe de carregamento no CGE, contadas uma vez, no 1º bipe.') }[aba](s) : `<div class="nada">${vazio()}</div>`; el.__aba = aba; if (topo) el.querySelectorAll('.q').forEach((q, i) => { if (topo[i]) [q.scrollTop, q.scrollLeft] = topo[i]; }); }
  pintarTodos(); if (ZH_LIGADO()) traduzir(document.body); situacao();
}
/** a lista do piso que o servidor deixa pronta; com horário de turno próprio, a deste aparelho */
const prontas = async () => { const t = TokenJms.ler(); if (chave() !== '6-13-22' || !t) return null; try { return await Jms.piso(t.valor); } catch (_) { return undefined; } };
/** a lista remessa por remessa fica no lugar entre um desenho e outro: quem está digitando na busca não perde o que escreveu */
function abaPiso(el, s) {
  if (el.__aba !== 'piso') { el.innerHTML = '<div class="solto"></div><div class="solto"></div>'; el.firstChild.after(PisoLista.montar({ Guarda, prontas, docaDe, nomeDoca, segDe, entregar, hoje: hojeOp, erro: (t) => { falhou = t; avisos(snap); falhou = ''; } })); el.__aba = 'piso'; }
  const [a, b] = el.querySelectorAll(':scope>.solto'); por(a, pisoResumo()); const q = [...b.querySelectorAll('.q')].map((x) => x.scrollTop); b.innerHTML = pisoDoDia(s); b.querySelectorAll('.q').forEach((x, i) => { x.scrollTop = q[i] || 0; });
}
/** o que a pessoa precisa saber para confiar no número */
function avisos(s) {
  const l = [], p = s && s.prod; if (s) {
    if (s.v !== VERSAO) l.push('<b>Dia lido com a conta antiga:</b> ele está sendo relido.');
    if (p.sorterFontes && p.sorterFontes.vivo && s.horas.some((h) => p.horas[h].f === 'vivo')) l.push('<b>Lendo o resultado do sorter:</b> o rejeito das horas marcadas com “lendo” aparece em instantes.');
    if (s.v === VERSAO && s.rec.semAqui && !s.rec.semAnterior && !s.jms.faltam) l.push(s.aoVivo ? 'O recebido ainda pode cair um pouco: falta conferir os pacotes que já estavam no CGE e passaram de novo.' : 'Este dia foi lido sem conferir os pacotes que já estavam no CGE e passaram de novo: o recebido pode estar cerca de 1% acima.');
    if (s.jms.inexatos) l.push(`<b>${plural(s.jms.inexatos, 'bloco de 10 minutos', 'blocos de 10 minutos')}</b> ${s.jms.inexatos === 1 ? 'que o JMS não entregou inteiro: será relido' : 'que o JMS não entregou inteiros: serão relidos'}.`);
    if (s.v === VERSAO && s.rec.semAnterior && !s.jms.faltam) l.push('O recebido ainda pode cair um pouco: falta conferir os pacotes que já estavam no CGE, para não contar de novo.');
    if (!s.jms.faltam && s.aoVivo && !s.rec.total && !p.total && !s.car.total) l.push('<b>Nenhum bipe neste período até agora.</b> Use ‹ para ver o dia anterior.');
  }
  $('aviso').hidden = !l.length; por($('aviso'), l.join(' ')); const e = falhou || (s && s.jms.erro && !/token/i.test(s.jms.erro) ? 'O JMS falhou na última leitura: ' + s.jms.erro + '. Tento de novo sozinho.' : ''); $('erro').hidden = !e; $('erro').textContent = e;
}
/** a tela só abre com o dia escolhido lido inteiro: os três tipos de bipe e o recebido do dia anterior, que evita contar a mesma remessa duas vezes */
let abertoDia = '', esperaAnt = 0, srvEm = 0;   // srvEm = quando chegou a última conta pronta do servidor
const cedo = () => janela(selDia, 'dia')[0] >= Date.now();   // o dia ainda não começou: não há o que ler
function carga() {
  if (abertoDia === selDia) return; const d = dia && dia.dia === selDia ? dia : null, lido = !!d && d.v === VERSAO && !d.jms.faltam && (!d.aoVivo || Date.now() - d.at < 10 * 60e3 || Date.now() - srvEm < 3 * 60e3), ant = lido && d.rec.semAnterior; if (!ant) esperaAnt = 0; else if (!esperaAnt) esperaAnt = Date.now();
  const n = d && d.v === VERSAO ? d.jms.blocos || 1 : 1, erro = d && d.jms.erro && !/token/i.test(d.jms.erro) ? d.jms.erro : '', pronto = cedo() || (lido && (!ant || Date.now() - esperaAnt > 6 * 60e3)), P = prog && prog.fase && prog.total ? `${fmt(prog.feito)} de ${fmt(prog.total)}` : 'lendo', S = !lido && prog && /^O servidor/.test(prog.fase) && prog.total ? prog : null;   // o servidor reiniciou e ainda lê o dia: o andamento é o dele
  if (!pronto && Carga.aberta()) { const de = abertoDia; Carga.cobrir('prod'); if (de) Carga.voltar('Voltar para ' + br(de), () => { selDia = de; selT = 'dia'; aplicar().then(() => Carga.por('prod', [], true)); }); }   // já estava lido: abre na hora
  Carga.por('prod', [{ n: `Bipes de ${br(selDia)} no JMS: descarga, produção e carregamento`, feito: S ? Math.min(S.feito, S.total - 1) : cedo() ? n : d && d.v === VERSAO ? n - d.jms.faltam - (lido ? 0 : 1) : 0, de: S ? S.total : n, erro }, { n: 'Pacotes que já estavam no CGE, para não contar duas vezes', feito: cedo() || (lido && !ant) ? 1 : 0, de: 1, nota: ant ? P : 'na fila' }], pronto); if (pronto) abertoDia = selDia;
}
/** o piso só aparece quando os três dias foram lidos e quase todas as remessas paradas foram conferidas no histórico do JMS */
const pisoPronto = () => !!piso && !piso.faltamDias.length && (!piso.total || piso.conferidas / piso.total >= 0.95);
const pisoFalta = () => (!piso || piso.faltamDias.length ? 'cruzando dados: lendo os três últimos dias' : `cruzando dados: ${fmt(piso.conferidas)} de ${fmt(piso.total)} conferidas no JMS`);
/** fontes e andamento: muda a cada segundo sem redesenhar o resto */
function situacao() {
  carga();
  const e = TokenJms.estado(), s = e === 'ok' ? dia : null, li = (n, t, c = '') => `<li class="${c}"><span><b>${n}</b> ${t}</span></li>`, F = s && s.prod.sorterFontes;
  por($('fontes'), (e === 'ok' ? li('JMS', !s ? 'lendo…' : s.completo ? 'dia fechado' : s.jms.faltam ? 'lendo…' : hm(s.at) + ':' + p2(new Date(s.at).getSeconds()), s && !s.jms.faltam ? '' : 'ler') : li('JMS', e === 'lendo' ? 'lendo…' : e === 'falta' ? 'sem token' : 'token venceu', e === 'lendo' ? 'ler' : 'ruim')) + (F ? li('Sorter', F.vivo ? 'lendo…' : F.agora ? (F.jms ? 'oficial e ao vivo' : 'ao vivo') : F.jms ? 'oficial do JMS' : F.planilha ? 'pela planilha' : 'sem peças', F.vivo ? 'ler' : F.agora ? 'vivo' : '') : '') + (e === 'ok' && piso ? li('Piso', piso.faltamDias.length ? 'lendo…' : hm(piso.at), piso.faltamDias.length ? 'ler' : '') : ''));
  const p = prog, b = $('progresso'), on = e === 'ok' && !!(p && p.fase); b.hidden = !on; if (!on) return; const q = p.total ? Math.floor(100 * p.feito / p.total) : 0; b.className = p.total ? '' : 'sem'; b.querySelector('i').style.width = p.total ? q + '%' : '';
  const ms = p.lidos > 4 ? (Date.now() - p.comeco) / p.lidos * (p.total - p.feito) : 0; b.querySelector('span').textContent = p.fase + (p.total ? ` · ${q}%` : '…') + (ms > 9e4 ? ` · uns ${Math.ceil(ms / 6e4)} min` : ms ? ' · menos de 2 min' : '');
}

// ---------- chinês, para quem quiser ----------
const ZH = { 'Grupo de embarque': '装车组', 'Doca': '月台', 'ID do veículo': '任务单号', 'Parada anterior': '上一站', 'Próxima parada': '下一站', '1º bipe': '首次扫描', 'Último bipe': '末次扫描', 'Segmento': '段码', 'Base de destino': '目的网点', 'Configuração': '设置', 'Produtividade': '生产力', 'Recebimento': '收货', 'Expedição': '发货', 'Piso': '地面库存', 'Remessas': '运单', 'Sacas': '包', 'Hora': '小时', 'Total': '总计', 'Dia': '日期', 'Visão geral': '总览', 'Histórico': '历史', 'Recebido': '已收货', 'Produção': '生产', 'Expedido': '已发货', 'Piso agora': '当前地面库存', 'Rejeito do sorter': '分拣机退件', 'Veículos': '车辆', 'Por turno': '按班次', 'De onde vem a produção': '产量构成', 'Rejeito do sorter por hora': '每小时分拣机退件', 'Veículos recebidos': '到达车辆', 'Veículos carregados': '装车车辆', 'Quem mais bipou': '扫描最多的账号', 'Hora a hora': '按小时', 'Recebido, produzido e expedido por hora': '每小时 收货×生产×发货', 'Sorter': '分拣机', 'Manual': '人工', 'Manual (DWS 1 a 8)': '人工处理(DWS 1–8)', 'Rejeito': '退件', '% rej.': '退件率', 'Chute block': '格口堵塞', 'Rej. manual': '人工退件', 'Rejeito manual': '人工退件', 'Descarga': '卸车', 'Processamento manual': '人工处理', 'Carregamento': '装车', 'Sorter, aproveitado': '分拣机(不含退件)', 'Dia a dia': '每日', '% rejeito': '退件率', 'Piso no fim': '期末库存', 'Piso no fim do dia': '期末库存', 'Dia completo': '全天', 'Situação': '状态', 'Produção por hora': '每小时产量', 'Recebido por hora': '每小时收货', 'Expedido por hora': '每小时发货', 'Por conta': '按账号', 'Piso agora por base': '按网点的当前库存', 'Piso do dia por base': '按网点的当日库存', 'Horário dos turnos': '班次时间', 'Planilha do sorter': '分拣机表格', 'Idioma': '语言', 'Pacotes': '包裹' };
const ZH_LIGADO = () => { try { return localStorage.getItem('produtividade.zh') === '1'; } catch (_) { return false; } };
function traduzir(raiz) { raiz.querySelectorAll('h1,h2,h3,th,.num>span,.abas button,.turnos button,.leg span,.bs .n,td:first-child').forEach((e) => { if (e.querySelector('.zh')) return; const n = [...e.childNodes].find((x) => x.nodeType === 3 && ZH[x.textContent.trim()]); if (!n) return; const z = document.createElement('span'); z.className = 'zh'; z.textContent = ' ' + ZH[n.textContent.trim()]; n.after(z); }); }

// ---------- dados ----------
async function carregarDia() {
  const [d, o, n] = await Promise.all([Guarda.ler('dia:' + selDia), Guarda.ler('dia:' + somaDia(selDia, -1)), Guarda.ler('nomes:' + selDia)]); nomes = n || {}; dia = d && d.turnosKey === chave() ? d : null; ontem = o && o.turnosKey === chave() ? o : null; snap = filtrar(dia, selT); if (snap && !snap.horas.length) snap = null;
  if (aba === 'hist') guardados = await Guarda.varios('dia:'); desenhar();
}
async function aplicar() { seguindo = selDia === hojeOp(); await Guarda.gravar({ cfgJanela: { dia: selDia, sel: selT } }); await carregarDia(); pingar(); }
function irPara(a) { aba = a; if (a === 'hist') Guarda.varios('dia:').then((l) => { guardados = l; desenhar(); }); desenhar(); }

// ---------- motor (motor.js, num Web Worker) ----------
const motor = new Worker('motor.js'), espera = new Map(); let nPedido = 0;
const pedir = (t, dados) => new Promise((ok, no) => { const id = ++nPedido; espera.set(id, [ok, no]); motor.postMessage({ t, id, ...dados }); }), pingar = () => motor.postMessage({ t: 'tick' });
const comToken = () => { const t = TokenJms.ler(); if (TokenJms.estado() === 'ok' && t) { motor.postMessage({ t: 'token', valor: t.valor }); lerGrupos(t.valor); } desenhar(); };
motor.onmessage = ({ data: m }) => { if (m.t === 'recusado') { TokenJms.recusado(); return desenhar(); } const p = espera.get(m.id); if (!p) return; espera.delete(m.id); if (m.erro) p[1](new Error(m.erro)); else p[0](m.r); };
motor.onerror = () => { falhou = 'A leitura parou nesta página. Recarregue (F5).'; desenhar(); };

// ---------- configuração e histórico ----------
function ligar() {
  const info = (id, t, ruim) => { const e = $(id); if (e) { e.textContent = t; e.className = 'info' + (ruim ? ' ruim' : ''); } };
  if (aba === 'cfg') {
    $('salvarT').onclick = async () => { const n = { t1: +$('t1').value, t2: +$('t2').value, t3: +$('t3').value }; if (!(n.t1 < n.t2 && n.t2 < n.t3)) return info('msgT', 'Os inícios precisam estar em ordem: T1, T2 e depois T3.', true); TURNOS = n; await Guarda.gravar({ cfgTurnos: n }); await aplicar(); info('msgT', 'Turnos salvos.'); };
    $('cfgZh').onchange = (e) => { try { localStorage.setItem('produtividade.zh', e.target.checked ? '1' : '0'); } catch (_) { /* sem memória */ } document.querySelectorAll('.zh').forEach((x) => x.remove()); document.activeElement.blur(); for (const i of ['selT']) $(i).__h = ''; desenhar(); };
    $('sorEscolher').onclick = () => $('sorArq').click();
    $('sorArq').onchange = async (e) => {
      const arquivos = [...e.target.files]; e.target.value = ''; if (!arquivos.length) return; $('sorEscolher').disabled = true; info('sorInfo', 'Lendo…');
      try { const { dias, erros } = await pedir('sorter', { arquivos }); info('sorInfo', [...dias.map((d) => `${br(d.dia)}: peças de ${dh(d.de)} até ${dh(d.ate)}. Total ${fmt(d.tot)}, com ${fmt(d.abn)} de rejeito.`), ...erros.map((x) => 'Não entrou: ' + x + '.')].join('\n'), !dias.length); } catch (x) { info('sorInfo', 'Não importou: ' + x.message + '.', true); } finally { if ($('sorEscolher')) $('sorEscolher').disabled = false; }
    };
  } else if ($('cfgHist')) {
    Guarda.ler('cfgHist').then((v) => { if ($('cfgHist')) $('cfgHist').checked = !!v; });
    $('cfgHist').onchange = async (e) => { await Guarda.gravar({ cfgHist: e.target.checked }); info('msgH', e.target.checked ? 'Ligado. A leitura começa depois do dia escolhido e do dia de hoje.' : 'Desligado. O que já foi lido continua guardado.'); pingar(); };
    const baixar = async (tipo, mime) => { const r = await pedir('csv'); if (!r.dias) return info('msgH', 'Ainda não há nenhum dia guardado.'); entregar(new Blob([r[tipo]], { type: mime }), 'historico-produtividade.' + tipo); info('msgH', plural(r.dias, 'dia', 'dias') + ' no arquivo.'); };
    $('baixarCsv').onclick = () => baixar('csv', 'text/csv;charset=utf-8'); $('baixarJson').onclick = () => baixar('json', 'application/json'); $('importar').onclick = () => $('arqImp').click();
    $('arqImp').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; info('msgH', 'Lendo o arquivo…'); try { const r = await pedir('importar', { texto: await f.text() }); info('msgH', `${plural(r.dias, 'dia importado', 'dias importados')}.${r.outroTurno ? ` ${fmt(r.outroTurno)} ficaram de fora: foram lidos com outro horário de turno.` : ''}`); } catch (x) { info('msgH', 'Não importou: ' + x.message + '.', true); } };
  }
}
function entregar(blob, nome) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }

// ---------- cliques ----------
$('dia').onchange = (e) => { if (!e.target.value) return; selDia = e.target.value > hojeOp() ? hojeOp() : e.target.value; aplicar(); }; $('dia').onclick = (e) => { try { e.target.showPicker(); } catch (_) { /* sem calendário */ } };
$('antes').onclick = () => { selDia = somaDia(selDia, -1); aplicar(); }; $('depois').onclick = () => { if (selDia < hojeOp()) { selDia = somaDia(selDia, 1); aplicar(); } }; $('hoje').onclick = () => { selDia = hojeOp(); selT = 'dia'; aplicar(); };
document.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return; if (b.dataset.lista || b.dataset.lote) { PisoLista.abrir(b.dataset.lista || 'piso', '', b.dataset.lote || ''); document.querySelector('.lp').scrollIntoView({ block: 'start', behavior: 'smooth' }); } else if ('tk' in b.dataset) window.Menu.abrirToken(); else if (b.dataset.a) irPara(b.dataset.a); else if (b.dataset.ir) { irPara(aba === b.dataset.ir && b.closest('#numeros') ? 'geral' : b.dataset.ir); $('abas').scrollIntoView({ block: 'nearest' }); }
  else if (b.dataset.t || b.dataset.turno) { const t = b.dataset.t || b.dataset.turno; selT = selT === t && b.dataset.turno ? 'dia' : t; aplicar(); } else if (b.dataset.dia) { selDia = b.dataset.dia; selT = 'dia'; aba = 'geral'; aplicar(); }
});
$('excel').onclick = async () => { const bt = $('excel'); bt.disabled = true; try { await window.comExcel(); const wb = ExcelDia({ d: dia, piso, nomes, nome: 'Produtividade · MG CGE · dia operacional ' + br(dia.dia), grupo: (b) => { const [g, d] = docaDe(b); return [segDe(b), g, nomeDoca(d)]; }, hora: hm, turnoDe, faixa }); entregar(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `produtividade-${dia.dia}.xlsx`); } catch (x) { falhou = 'A planilha não saiu: ' + x.message + '.'; avisos(snap); falhou = ''; } finally { bt.disabled = !dia; } };
document.addEventListener('pointermove', dica); document.addEventListener('pointerdown', dica); addEventListener('scroll', () => { $('dica').hidden = true; }, { passive: true });
let larg = innerWidth, medir = 0; addEventListener('resize', () => { if (innerWidth === larg) return; larg = innerWidth; clearTimeout(medir); medir = setTimeout(pintarTodos, 150); });

// ---------- ciclo ----------
const valePiso = (p) => (p && p.v === PEND ? p : null);
let troca = 0; const logo = () => { clearTimeout(troca); troca = setTimeout(carregarDia, 120); };   // várias gravações seguidas viram um desenho só
Guarda.ouvir((m) => {
  if (m.prog) { prog = m.prog; situacao(); } const k = m.mudou || []; if (k.includes('dia:' + selDia) || k.includes('dia:' + somaDia(selDia, -1)) || k.includes('nomes:' + selDia) || (aba === 'hist' && k.some((x) => x.startsWith('dia:')))) logo();
  if (k.includes('srv')) srvEm = Date.now(); if (k.includes('hist')) Guarda.ler('hist').then((h) => { hist = h; if (aba === 'hist') desenhar(); }); if (k.includes('pisoAgora')) Guarda.ler('pisoAgora').then((p) => { piso = valePiso(p); desenhar(); }); if (aba === 'piso' && k.some((x) => x.startsWith('pend:') || x === 'pisoAgora')) PisoLista.mudou();
});
setInterval(() => { situacao(); const t = TokenJms.estado() === 'ok' && TokenJms.ler(); if (t) lerGrupos(t.valor); if (seguindo && selDia !== hojeOp()) { selDia = hojeOp(); selT = 'dia'; aplicar(); } }, 1000);   // às 22h a tela passa sozinha para o dia novo
TokenJms.aoMudar(comToken); TokenJms.aoEstado(desenhar);
(async () => {
  TURNOS = (await Guarda.ler('cfgTurnos')) || TURNOS; selDia = hojeOp(); [hist, piso] = await Promise.all([Guarda.ler('hist'), Guarda.ler('pisoAgora')]); piso = valePiso(piso); await aplicar(); comToken(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})().catch((e) => { falhou = 'Este navegador não deixou a página guardar os dados (janela anônima?): ' + e.message; desenhar(); });
})();
