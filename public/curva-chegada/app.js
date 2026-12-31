'use strict';
/* Curva de chegada, a tela. As contas estão em regras.js e o gráfico em grafico.js; os dados vêm prontos do servidor (/api/curva): plano e pacotes do JMS, chegada da Techis.
   Uma leitura a cada 30 segundos. A viagem concluída há mais de 5 dias não muda: fica guardada neste aparelho, com a carga por base, e não é lida de novo.
   Período novo: a tela de carregamento cobre tudo até as viagens dele estarem lidas. A carga pacote a pacote é pesada e corre depois: a seção que precisa dela mostra o andamento no lugar dos números. */
(function () {
  const C = window.CURVA, T = window.TokenJms, Tela = window.Carga, ic = window.Icone, $ = (id) => document.getElementById(id), MIN = 60e3, CADA = 30e3, DIAS = 62, AUTO = 45, LOTE = 24;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), fmt = (n) => Math.round(n).toLocaleString('pt-BR'), pct = (x, casas = 1) => (x == null || !isFinite(x) ? '—' : (100 * x).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%'), plural = (n, um, varios) => `${fmt(n)} ${n === 1 ? um : varios}`;
  const agoraBR = (t = Date.now()) => new Date(t - 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' '), dm = (s) => s.slice(8, 10) + '/' + s.slice(5, 7), dma = (s) => dm(s) + '/' + s.slice(0, 4), hm = (s) => s.slice(11, 16), dh = (s) => (s ? dm(s) + ' ' + hm(s) : ''), por = (el, h) => { if (el.__h !== h) { el.innerHTML = h; el.__h = h; return true; } return false; }, periodo = (a, b) => (a === b ? dma(a) : `${dm(a)} a ${dma(b)}`);
  const hoje = () => C.dia(agoraBR()), inicio = () => C.somaDia(hoje(), -DIAS), limite = () => C.somaDia(hoje(), 3);
  const V = new Map(), Cg = new Map(), Ds = new Map(), sem = new Map(), lidos = []; let grupo = null, grupos = [], gruposEm = 0, lendoG = false, andouG = null, em = 0, erro = '', erroCg = '', perdidas = [], abertos = new Set(), autorizado = new Set(), fonteT = { em: 0, erro: '' }, agora = agoraBR(), X = [], Fora = [], div = C.divisor(Cg);
  const F = { res: { de: hoje(), ate: hoje(), conta: 'todas' }, dia: { de: C.somaDia(hoje(), -29), ate: hoje(), grupo: '' }, hora: { de: hoje(), ate: hoje(), grupo: '' }, ori: { de: '', ate: '' }, emb: { curva: 'plano', fluxo: '', grupo: '', base: '', ids: '' }, ids: { grupo: '', base: '' } }; let ontem = hoje();
  const doOri = () => (F.ori.de ? F.ori : F.hora);

  // ---------- o que este aparelho guarda ----------
  let banco = null; const abrir = () => banco || (banco = new Promise((ok, no) => { const r = indexedDB.open('curva-cge', 1); r.onupgradeneeded = () => r.result.createObjectStore('v'); r.onsuccess = () => ok(r.result); r.onerror = () => { banco = null; no(r.error); }; }));
  async function guardar(pares, fora = []) { try { const l = (await abrir()).transaction('v', 'readwrite').objectStore('v'); for (const [k, v] of pares) l.put(v, k); for (const k of fora) l.delete(k); } catch (_) { /* sem espaço ou navegação privada: lê de novo na próxima */ } }
  async function guardadas() {
    try {
      const l = (await abrir()).transaction('v').objectStore('v'), [k, v] = await Promise.all([l.getAllKeys(), l.getAll()].map((q) => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }))), velho = C.somaDia(inicio(), -15), fora = [];
      k.forEach((c, i) => { if (c.startsWith('v:')) { const x = v[i]; if ((x.plan || x.cheg || x.desl || '') < velho) fora.push(c); else V.set(x.id, x); } }); k.forEach((c, i) => { const m = c[0] === 'c' ? Cg : c[0] === 'd' ? Ds : null; if (m) { if (v[i].dia >= velho) m.set(c.slice(2), v[i]); else fora.push(c); } }); if (fora.length) guardar([], fora);   // carga de viagem que mudou desde então é relida pela assinatura
    } catch (_) { /* sem guardar, funciona igual: só lê tudo de novo */ }
  }

  // ---------- servidor ----------
  class SemToken extends Error {}
  async function pedir(url, corpo) {
    let r, j; try { r = await fetch(url, { method: corpo ? 'POST' : 'GET', body: corpo && JSON.stringify(corpo), cache: 'no-store', signal: AbortSignal.timeout(70e3), headers: { authToken: 'sistema', 'Content-Type': 'application/json' } }); j = await r.json(); } catch (_) { throw new Error('o servidor da página não respondeu'); }
    if (r.status === 401) { T.recusado(); throw new SemToken('o sistema está sem token do JMS'); } if (!r.ok) throw new Error(j.erro || 'o servidor da página respondeu ' + r.status); T.valeu('sistema'); return j;
  }
  const dormir = (t) => new Promise((ok) => setTimeout(ok, t));
  /** períodos que a tela mostra, juntando os que se encostam */
  function faixas() { const l = [[F.res.de, F.res.ate], [F.dia.de, F.dia.ate], [F.hora.de, F.hora.ate], [doOri().de, doOri().ate]].sort((a, b) => (a[0] < b[0] ? -1 : 1)), o = []; for (const [a, b] of l) { const u = o[o.length - 1]; if (u && a <= C.somaDia(u[1], 8)) { if (b > u[1]) u[1] = b; } else o.push([a, b]); } return o; }
  const coberta = ([a, b]) => lidos.some((x) => x.de <= a && x.ate >= b);
  const passos = (j) => [{ n: 'Lista de viagens do JMS', feito: j ? j.listas[0] : 0, de: j ? j.listas[1] : 1, erro: j && j.listas[0] < j.listas[1] ? j.erro : '' }, { n: 'Viagens: paradas, horários e bipes', feito: j ? j.lidas[0] : 0, de: j && j.lidas[1] ? j.lidas[1] : 1, erro: j && j.lidas[1] ? j.erro : '', nota: j && j.lidas[1] ? '' : 'na fila' }, { n: 'Chegada na Techis', feito: j && j.techis ? j.techis.feito : 0, de: j && j.techis ? j.techis.de : 1, erro: '', nota: j && j.techis ? '' : 'na fila' }];
  let vez = 0;
  async function lerViagens() {
    const minha = ++vez, ems = []; let falhou = [];
    for (const [de, ate] of faixas()) {
      const tenho = {}, serve = (g) => !!g && !!g.firme && Date.now() - (g.guardada || 0) < 6 * 60 * MIN; for (const v of V.values()) if (serve(v) && (v.plan || v.cheg) >= C.somaDia(de, -25) && (v.plan || v.cheg) <= C.somaDia(ate, 25)) tenho[v.id] = v.s; let j;
      for (;;) { j = await pedir('/api/curva', { de, ate, tenho, guarda: true }); if (minha !== vez) return false; if (!Tela.aberta()) Tela.por('jms', passos(j), false); if (j.pronta) break; await dormir(250); }
      for (const id of j.iguais) { const g = V.get(id); if (g) { g.fimP = j.fins[id] || ''; g.cg = (j.cgs || {})[id]; } } if (j.techis) fonteT = j.techis;
      const vieram = new Set([...j.iguais, ...j.v.map((v) => v.id)]), novas = []; for (const v of j.v) { const g = V.get(v.id); if (v.firme) { if (serve(g) && g.s === v.s) v.guardada = g.guardada; else { v.guardada = Date.now(); novas.push(['v:' + v.id, v]); } } V.set(v.id, v); }   // viagem antiga guardada no aparelho é pedida de novo depois de 6 h: o JMS pode ter mudado
      const sumiram = []; for (const v of V.values()) if (!v.nada && !vieram.has(v.id) && !j.sem.includes(v.id) && C.doPeriodo(C.ver(v, j.agora), de, ate)) { V.delete(v.id); sumiram.push('v:' + v.id); }   // cancelada ou mudou de dia
      if (novas.length || sumiram.length) guardar(novas, sumiram); ems.push(j.em); falhou = falhou.concat(j.sem); const i = lidos.findIndex((x) => x.de === de && x.ate === ate); if (i >= 0) lidos.splice(i, 1); lidos.push({ de, ate }); if (lidos.length > 6) lidos.shift();
    }
    em = Math.min(...ems); perdidas = [...new Set(falhou)]; return true;
  }
  /** em qual embarque vai cada base: a regra da Composição do recebimento, com o que o JMS diz agora. Enquanto não vem, nada que dependa dela aparece */
  async function lerGrupos() {
    if (lendoG || T.estado() !== 'ok' || Date.now() - gruposEm < 3 * MIN) return; lendoG = true;
    try { for (;;) { const j = await pedir('/api/tv/grupos'); if (j.pronta) { grupo = C.agrupador(window.ORDEM, j.ordem, agoraBR()); gruposEm = Date.now(); andouG = null; grupos = [...new Set(Object.keys((j.ordem.docas || {}).grupos || {}))].sort((a, b) => a.localeCompare(b, 'pt-BR')); desenhar(); lerCargas(); return; } andouG = j; if (!grupo) desenhar(); await dormir(j.erro ? 5e3 : 1500); } }
    catch (e) { if (!(e instanceof SemToken)) { andouG = Object.assign({ lidos: [0, 5] }, andouG, { erro: e.message }); if (!grupo) desenhar(); } } finally { lendoG = false; }
  }

  // ---------- carga e descarga pacote a pacote ----------
  const faltaC = (x) => x.q > 0 && !div.tem(x) && !(sem.get('c:' + x.id) > Date.now()), faltaD = (x) => x.dc > 0 && !Ds.has(x.id) && !(sem.get('d:' + x.id) > Date.now()), noP = (l, p) => l.filter((x) => C.toca(x, p.de, p.ate)), naOri = (l) => { const p = doOri(); return l.filter((x) => C.noPeriodo(x.ch, p.de, p.ate)); };
  /** o que cada seção precisa. pode = lê sozinha (poucas) ou alguém mandou */
  function precisa() {
    const s = { hora: ['c', noP(X, F.hora), faltaC], ori: ['d', naOri(X), faltaD], dia: ['c', noP(X, F.dia), faltaC] }, o = {}; for (const k in s) { const [tipo, l, f] = s[k], falta = l.filter(f), chave = k + F[k === 'ori' && !F.ori.de ? 'hora' : k].de + F[k === 'ori' && !F.ori.de ? 'hora' : k].ate; o[k] = { tipo, falta, total: l.filter((x) => (tipo === 'c' ? x.q > 0 : x.dc > 0)).length, chave, pode: falta.length <= AUTO || autorizado.has(chave) }; } return o;
  }
  /** carga que muda sem parar: a resposta já pode vir com outra conta, então cada viagem só é pedida de novo depois de 30 s (sem isto a página perguntava 33 vezes por segundo, 30/12/2026) */
  const pedidaEm = new Map(), descansou = (k) => !(Date.now() - pedidaEm.get(k) < 30e3); let lendoCg = false; const ritmo = { n: 0, t: 0 };
  async function lerCargas() {
    if (lendoCg || !Tela.aberta()) return; lendoCg = true;
    try {
      for (;;) {
        if (T.estado() !== 'ok') return; const p = precisa(), quer = new Map(), junta = (tipo, l) => { for (const x of l) if (quer.size < LOTE) quer.set(tipo + ':' + x.id, x); }; for (const k of ['hora', 'ori', 'dia']) if (p[k].pode) junta(p[k].tipo, p[k].falta.slice().sort((a, b) => (a.plan < b.plan ? 1 : -1)));
        if (!quer.size) { const muda = X.filter((x) => !x.firme && C.toca(x, F.hora.de, F.hora.ate)); for (const x of muda) { if (x.q && Cg.has(x.id) && Cg.get(x.id).k !== x.k && descansou('c:' + x.id)) quer.set('c:' + x.id, x); } for (const x of naOri(X)) if (!x.firme && x.dc && Ds.has(x.id) && Ds.get(x.id).k !== x.dc.toString(16) && descansou('d:' + x.id)) quer.set('d:' + x.id, x); if (!quer.size) return; }   // carga que mudou desde a última leitura
        const c = [], d = [], t0 = Date.now(); for (const [k, x] of [...quer].slice(0, LOTE)) pedidaEm.set(k, t0), (k[0] === 'c' ? c : d).push([x.id, k[0] === 'c' ? x.k : x.dc.toString(16)]);
        const j = await pedir('/api/curva/cargas', { c, d }), pares = [], n = Object.keys(j.c).length + Object.keys(j.d).length; ritmo.n += n; ritmo.t += Date.now() - t0; erroCg = '';
        for (const [m, o, l] of [[Cg, j.c, 'c:'], [Ds, j.d, 'd:']]) for (const id in o) { m.set(id, o[id]); if (m === Cg && !o[id].q) sem.set('c:' + id, Date.now() + 5 * MIN); const v = V.get(id); if (v && v.st === 4) pares.push([l + id, Object.assign({ dia: (v.plan || v.cheg || v.desl || '').slice(0, 10) }, o[id])]); } for (const k of j.sem) sem.set(k, Date.now() + 5 * MIN); if (pares.length) guardar(pares);
        desenhar(); if (!n) await dormir(1500);
      }
    } catch (e) { if (!(e instanceof SemToken)) { erroCg = e.message; desenhar(); } } finally { lendoCg = false; }
  }

  // ---------- peças ----------
  const LIMPO = '<span class="z">0</span>', cel = (n, c = '') => `<td class="${c}">${n ? fmt(n) : LIMPO}</td>`, kpi = (t, v, sub, c = '') => `<div class="gap"><span>${t}</span><b class="${c}">${v}</b>${sub}</div>`, sinal = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n)), tom = (n) => (n < 0 ? 'neg' : n > 0 ? 'bom' : '');
  const mix = (nomes, l, cls) => { const t = l.reduce((a, b) => a + b, 0); return t ? `<div><i>${l.map((n, i) => (n ? `<u class="${cls}${i}" style="flex:${n} 0 0"></u>` : '')).join('')}</i><span>${nomes.map((x, i) => `<em class="${cls}${i}">${x} <b>${pct(l[i] / t)}</b></em>`).join('')}</span></div>` : ''; };
  const NOMES = { planejado: ['Planejado', '--plan'], chegada: ['Chegada ao centro', '--cheg'], deslacrado: ['Deslacrado', '--mut'], recebido: ['Recebido', '--rec'] }, SUB = { planejado: 'viagens planejadas para o período', chegada: 'do planejado, já chegou ao centro', deslacrado: 'do planejado, já deslacrado', recebido: 'do planejado, já recebido' };
  /** andamento de uma seção que espera a carga pacote a pacote; ou o botão, quando são muitas viagens */
  function esperando(p, oque) {
    if (!grupo) { const [n, de] = (andouG || { lidos: [0, 5] }).lidos, e = andouG && andouG.erro; return `<div class="lendo" role="status"><b>${oque}</b><p>Vendo no JMS por qual embarque sai cada base: ${n} de ${de}.${e ? ' ' + esc(e[0].toUpperCase() + e.slice(1)) + ', tentando de novo.' : ''}</p><div class="tr"><i style="width:${100 * n / de}%"></i></div></div>`; }
    const feito = p.total - p.falta.length, seg = ritmo.n > 3 ? ritmo.t / ritmo.n / 1e3 : 4, min = Math.max(1, Math.round(p.falta.length * seg / 60));
    if (!p.pode) return `<div class="lendo"><b>${oque}</b><p>É preciso contar no JMS, pacote a pacote, a carga de ${plural(p.falta.length, 'viagem', 'viagens')} deste período: cerca de ${min} min com esta página aberta. Depois fica guardado neste aparelho.</p><button type="button" class="bt p" data-ler="${p.chave}">Ler agora</button></div>`;
    return `<div class="lendo" role="status"><b>${oque}</b><p>Lendo no JMS, pacote a pacote: ${fmt(feito)} de ${plural(p.total, 'viagem', 'viagens')}${p.falta.length > 12 ? `, cerca de ${min} min` : ''}.${erroCg ? ' ' + esc(erroCg[0].toUpperCase() + erroCg.slice(1)) + ', tentando de novo.' : ''}</p><div class="tr"><i style="width:${p.total ? 100 * feito / p.total : 0}%"></i></div></div>`;
  }
  const naoVeio = (l, q) => { const f = l.filter((x) => q(x) && (sem.get('c:' + x.id) > Date.now()) && !div.tem(x)); return f.length ? `<p class="aviso">O JMS não entregou a carga de ${plural(f.length, 'viagem', 'viagens')} (${f.map((x) => esc(x.id)).join(', ')}): faltam ${fmt(f.reduce((n, x) => n + x.q, 0))} pacotes nesta divisão. O sistema tenta de novo em alguns minutos.</p>` : ''; };

  // ---------- o dia inteiro: plano e pátio, duas contas que fecham, e cada viagem embaixo ----------
  const CONTA = [['Plano do dia', [['planejadas', '', 'Com chegada planejada para o dia'], ['ja', '=', 'Já chegaram'], ['venceu', '+', 'Passaram da hora'], ['noPrazo', '+', 'Ainda no prazo']]],
    ['Pátio no dia', [['estava', '', 'Já estavam no pátio'], ['chegou', '+', 'Chegaram no dia'], ['descarregou', '−', 'Descarregados no dia'], ['ficou', '=', 'No pátio agora']]]], durar = (m) => { const x = Math.abs(m); return x < 60 ? x + ' min' : x < 1440 ? Math.floor(x / 60) + 'h' + String(x % 60).padStart(2, '0') : Math.floor(x / 1440) + 'd ' + Math.floor((x % 1440) / 60) + 'h'; };
  const FONTE = { patio: 'controle de pátio', semHora: 'finalizada no controle de pátio, sem a hora', saida: 'saída do CGE', prazo: 'sem lançamento' }, ORDEM_S = ['Atrasada, não chegou', 'Atrasada, não saiu da origem', 'Descarregando', 'No pátio, lacrada', 'Sem fim da descarga', 'A caminho, deve atrasar', 'A caminho, no prazo', 'Ainda não saiu da origem', 'Descarregada'];
  /** a previsão do dia, a mesma de todos os módulos (conta.js), aberta pelo dia do plano: é o que liga o plano desta página ao número da TV */
  function previsao(f, pl) {
    const c = window.ContaDia && window.ContaDia.c; if (!c || f.de !== c.d || f.ate !== c.d) return ''; const q = c.q, v = (s, t, [n, x]) => `<div class="conta fixa"><span>${s ? `<i>${s}</i>` : ''}${t}</span><b>${fmt(x)}</b><small>${plural(n, 'viagem', 'viagens')}</small></div>`;
    const fora = C.aMais(pl).map(([n, x, porque]) => `<b>${plural(n, 'viagem', 'viagens')}</b>, ${fmt(x)} pacotes, ${porque}`);
    return `<h3 class="ct3">Previsão do dia, a mesma da TV</h3><div class="contas">${v('', 'Previsão do dia', [c.v, c.p])}${v('=', 'Do plano de hoje', q.p)}${v('+', 'Adiantadas, de dias seguintes', q.a)}${v('+', 'Atrasadas, de dias anteriores', q.t)}${q.s[0] ? v('+', 'Sem plano no JMS', q.s) : ''}</div>${fora.length ? `<p class="leg">O plano abaixo tem a mais: ${fora.join('; ')}.</p>` : ''}`;
  }
  function oDia() {
    Dia.por({ de: F.res.de, ate: F.res.ate }); const f = F.res, el = document.querySelector('[data-c=res]'), r = C.doDia(X, f.de, f.ate, agora), junta = (a, b) => ({ viagens: a.viagens.concat(b.viagens), ids: a.ids + b.ids, q: a.q + b.q }), futuro = f.de > C.dia(agora); r.ja = junta(r.noHorario, r.atrasadas);
    const passado = f.ate < C.dia(agora), bot = ([k, s, t]) => `<button type="button" class="conta${k === 'venceu' && r[k].ids ? ' mau' : ''}" data-conta="${k}" aria-pressed="${f.conta === k}"><span>${s ? `<i>${s}</i>` : ''}${k === 'ficou' && passado ? 'Ficaram no pátio' : t}</span><b>${fmt(r[k].q)}</b><small>${plural(r[k].ids, 'viagem', 'viagens')}${k === 'ja' && r.ja.ids ? ` · ${fmt(r.noHorario.ids)} no horário, ${fmt(r.atrasadas.ids)} atrasada${r.atrasadas.ids === 1 ? '' : 's'}` : ''}${k === 'noPrazo' ? C.vaoAtrasar(r) : ''}</small></button>`;
    const linha = (k, t, quando) => (r[k].ids ? `<button type="button" class="faixa${k === 'deAntes' ? ' mau' : ''}" data-conta="${k}" aria-pressed="${f.conta === k}"><b>${plural(r[k].ids, 'viagem', 'viagens')}</b> ${t} <b>${fmt(r[k].q)}</b> pacotes${quando || ''}</button>` : '');
    const l = r[f.conta].viagens.map((x) => ({ x, d: C.noDiaDe(x, f.de, f.ate, agora) })).sort((a, b) => ORDEM_S.indexOf(a.d.sit) - ORDEM_S.indexOf(b.d.sit) || (a.x.plan < b.x.plan ? -1 : 1)), q = l.reduce((n, y) => n + y.x.q, 0), dc = l.reduce((n, y) => n + y.x.dc, 0);
    const vem = (m) => (m === null ? '' : m > 3 ? `<b class="neg">deve atrasar ${durar(m)}</b>` : m < -3 ? 'deve adiantar ' + durar(m) : 'deve chegar no horário'), DE = { techis: 'Techis', jms: 'check-in do JMS', patio: 'controle de pátio', gps: 'GPS da Techis', deslacre: 'sem chegada: deslacre', bipe: 'sem chegada: 1º bipe' };
    const veio = (x) => (x.ch ? `${dh(x.ch)}<small class="obs">${DE[x.por] || ''}</small>` : x.cg && x.cg[1] === 'longe' ? `<small class="obs">fez check-in a ${fmt(x.cg[2])} km daqui</small>` : x.prev ? `<small class="obs">Techis prevê ${dh(x.prev)}</small>` : '');
    const dif = ({ x, d }) => (d.min === null ? vem(C.preve(x)) : x.ch ? (C.noHorarioDe(x) ? (d.min < -3 ? 'adiantou ' + durar(d.min) : 'no horário') : `<b class="neg">atrasou ${durar(d.min)}</b>`) : `<b class="neg">há ${durar(d.min)}</b>`);
    por(el, previsao(f, r.planejadas.viagens) + CONTA.map(([t, c]) => `<h3 class="ct3">${t}</h3><div class="contas">${c.map(bot).join('')}</div>`).join('') + `<div class="faixas">${linha('deAntes', 'de dias anteriores ainda não chegaram:')}${linha('velhas', 'das que chegaram no dia eram de dias anteriores:')}${linha('adiantadas', 'das que chegaram no dia vieram adiantadas, de dias seguintes:')}${linha('chegaramAntes', 'das planejadas para o dia já tinham chegado antes:')}${linha('semPlano', 'chegaram sem plano no JMS:')}</div>` + (C.deFora(Fora, f.de, f.ate) ? `<p class="leg">Fora da conta: ${esc(C.deFora(Fora, f.de, f.ate))}.</p>` : '')
      + (!l.length ? `<p class="nada">${futuro ? 'Nenhuma viagem planejada para este dia ainda.' : 'Nenhuma viagem nesta conta.'}</p>` : `<div class="q" tabindex="0"><table><thead><tr><th class="fx" scope="col">Viagem</th><th class="e" scope="col">Origem</th><th class="e" scope="col">Situação no dia</th><th class="e" scope="col">Plano</th><th class="e" scope="col">Chegada planejada</th><th class="e" scope="col">Chegada</th><th class="e" scope="col">Diferença</th><th class="e" scope="col">Check-in JMS</th><th class="e" scope="col">Deslacre</th><th class="e" scope="col">Fim da descarga</th><th scope="col">Pacotes</th><th scope="col">Bipados na descarga</th></tr></thead><tbody>${l.map(({ x, d }) => `<tr><th class="fx" scope="row">${esc(x.id)}</th><td class="e">${esc(x.o)}</td><td class="e"><span class="tag ${d.tom}">${d.sit}</span></td><td class="e">${d.plano}</td><td class="e">${dh(x.plan)}</td><td class="e">${veio(x)}</td><td class="e">${dif({ x, d })}</td><td class="e">${dh(x.cheg)}</td><td class="e">${dh(x.desl)}</td><td class="e">${dh(x.rec)}${FONTE[x.fonteFim] ? `<small class="obs">${FONTE[x.fonteFim]}</small>` : ''}</td>${cel(x.q)}${cel(x.dc)}</tr>`).join('')}<tr class="tt"><th class="fx" scope="row">${plural(l.length, 'viagem', 'viagens')}</th>${'<td></td>'.repeat(9)}<td>${fmt(q)}</td><td>${fmt(dc)}</td></tr></tbody></table></div>`));
  }

  // ---------- visão diária e hora a hora ----------
  function visao(k, eixo) {
    const f = F[k], el = document.querySelector(`[data-c=${k}]`), l = noP(X, f), p = precisa()[k], cheio = !p.falta.length && !!grupo, diaria = k === 'dia'; if (f.grupo && !cheio) { el.__s = ''; return por(el, esperando(p, `Separando o que é de ${esc(f.grupo)}`)); }
    const peso = C.pesoDe(div, grupo, { grupo: f.grupo }), c = C.curva(l, eixo, f.de, f.ate, peso), K = C.cartoes(l, diaria, f.de, f.ate, peso), g = K.gap, umDia = f.de === f.ate, passou = eixo === 'dia' ? c.rot.findIndex((d) => d >= C.dia(agora)) : umDia && f.de === C.dia(agora) ? C.coluna(agora) : umDia && f.de > C.dia(agora) ? -1 : 23, fim = eixo === 'dia' && passou < 0 ? c.rot.length - 1 : passou;
    const cartao = (i, n) => { const [nome, cor] = NOMES[i.k], fl = !f.grupo && cheio ? C.porFluxo(i.viagens, div, grupo, peso) : null; return `<div class="card" style="--c:var(${cor})"><h3>${n}. ${nome}<span>${plural(i.ids, 'viagem', 'viagens')}</span></h3><b>${fmt(i.q)}</b><p>${diaria ? 'pacotes no período' : SUB[i.k]}</p><div class="mix">${mix(C.TURNOS, i.turnos, 't')}${fl ? mix(C.FLUXOS, C.FLUXOS.map((x) => fl[x]), 'f') : ''}</div></div>`; };
    const razao = (x, t) => `<em>${pct(x)}</em><small>${t}</small>`, gaps = [
      !diaria && `<div class="gap"><span>Quantidade de IDs</span><dl>${K.itens.map((i) => `<dt>${NOMES[i.k][0]}</dt><dd>${fmt(i.ids)}</dd>`).join('')}</dl></div>`,
      kpi('GAP Planejamento', sinal(g.planejamento[0]), razao(g.planejamento[1], 'Chegada − Planejado'), tom(g.planejamento[0])), kpi('GAP Docagem', sinal(g.docagem[0]), razao(g.docagem[1], 'Deslacrado − Chegada'), tom(g.docagem[0])), kpi('GAP Recebimento', sinal(g.recebimento[0]), razao(g.recebimento[1], 'Recebido − Chegada'), tom(g.recebimento[0])),
      kpi('GAP Volume', sinal(g.volume), '<small>Recebido − Planejado</small>', tom(g.volume)), kpi('Aderência do plano', pct(g.aderencia), '<small>Recebido ÷ Planejado</small>'),
      !diaria && kpi('No horário planejado', `${fmt(K.noHorario)} de ${fmt(K.planejadas)}`, '<small>viagens que chegaram até a hora planejada, pela Techis</small>'), !diaria && kpi('Contado pelo deslacre', fmt(K.semChegada.q), `<small>pacotes de ${plural(K.semChegada.ids, 'viagem', 'viagens')} sem hora de chegada na Techis nem no JMS</small>`)].filter(Boolean).join('');
    const nota = f.grupo || cheio ? naoVeio(l, () => true) : !p.falta.length ? '' : `<p class="aviso">${p.pode ? `Lendo no JMS a carga das viagens para mostrar SC-SC e SC-DC: ${fmt(p.total - p.falta.length)} de ${fmt(p.total)}.` : `Para ver SC-SC e SC-DC deste período é preciso contar no JMS a carga de ${plural(p.falta.length, 'viagem', 'viagens')}. <button type="button" class="bt" data-ler="${p.chave}">Ler agora</button>`}</p>`;
    if (!el.querySelector('.gf')) { el.innerHTML = '<div class="a"></div><div class="gf"></div><div class="b"></div>'; el.__h = null; }
    por(el.querySelector('.a'), `<div class="cards">${K.itens.map((i, n) => cartao(i, n + 1)).join('')}</div><div class="gaps">${gaps}</div>${nota}`); por(el.querySelector('.b'), tabela(c, eixo, fim));
    const gf = el.querySelector('.gf'), marca = JSON.stringify([c, fim, gf.clientWidth]); if (gf.__m !== marca) { gf.__m = marca; window.graficoCurva(gf, { c, fim, dica: $('dica'), rot: (i) => (eixo === 'dia' ? dm(c.rot[i]) : String(c.rot[i]).padStart(2, '0') + 'h'), nome: (i) => (eixo === 'dia' ? new Date(c.rot[i] + 'T12:00:00Z').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : `Das ${String(c.rot[i]).padStart(2, '0')}:00 às ${String(c.rot[i]).padStart(2, '0')}:59`) }); }
  }
  function tabela(c, eixo, fim) {
    const L = [['planejado', 'Planejado', '--plan', 1], ['chegada', 'Chegada ao centro', '--cheg', 1], ['plano', 'Recebido do plano', '--rec', 1], ['anteriores', 'Recebido de dias anteriores', '--ant', 1], ['posteriores', 'Recebido antecipado', '--pos', 1], ['recebido', 'Recebido, ao todo', '--rec', 1]], linhas = L.map(([k, n, cor]) => {
      const v = c[k], a = C.acumulado(v), ja = (i) => k === 'planejado' || i <= fim, tt = k === 'recebido' ? ' tt' : ''; return `<tr class="g${tt}"><th class="fx" scope="row"><span class="k" style="--k:var(${cor})"></span>${n}</th><td><b>${fmt(a[a.length - 1] || 0)}</b></td>${v.map((n, i) => (ja(i) ? cel(n) : '<td></td>')).join('')}</tr><tr class="ac"><th class="fx" scope="row"><small>Acumulado</small></th><td></td>${a.map((n, i) => `<td>${ja(i) ? fmt(n) : ''}</td>`).join('')}</tr>`;
    }).join(''); return `<div class="q" tabindex="0"><table><thead><tr><th class="fx" scope="col">Pacotes</th><th scope="col">Total</th>${c.rot.map((r) => `<th scope="col">${eixo === 'dia' ? dm(r) : String(r).padStart(2, '0') + 'h'}</th>`).join('')}</tr></thead><tbody>${linhas}</tbody></table></div>`;
  }

  // ---------- origem ----------
  function origem() {
    const el = document.querySelector('[data-c=ori]'), p = doOri(), q = precisa().ori, { linhas, total } = C.origens(X, Ds, grupo || (() => ''), p.de, p.ate), v = (a, n) => (a.ler ? '<td class="z" title="viagem ainda não lida pacote a pacote">—</td>' : a.ids ? cel(n) : '<td></td>'), r = (a, n) => (a.ler ? '<td class="z">—</td>' : a.ids ? `<td>${pct(a.un ? n / a.un : null)}</td>` : '<td></td>'), g = (f, a, n) => (grupo || !a.ids ? f(a, n) : '<td class="z" title="vendo no JMS por qual embarque sai cada base">—</td>');
    const li = (a, c = '') => `<tr class="${c}"><th class="fx" scope="row">${c ? 'Total' : esc(a.o)}</th><td>${fmt(a.vp)}</td>${cel(a.pp)}<td>${fmt(a.vr)}</td>${cel(a.pr)}<td>${a.pp ? pct(a.pr / a.pp) : ''}</td>${cel(a.pd)}${v(a, a.sacas)}${v(a, a.ens)}${v(a, a.bat)}${g(r, a, a.ss)}${g(r, a, a.sd)}${g(v, a, a.ss)}${g(v, a, a.sd)}</tr>`;
    const nota = q.falta.length ? (q.pode ? `<p class="aviso">Lendo a digitalização de descarga no JMS para sacas, batido e fluxos: ${fmt(q.total - q.falta.length)} de ${plural(q.total, 'viagem', 'viagens')}.</p>` : `<p class="aviso">Para ver sacas, batido e fluxos deste período é preciso ler no JMS a descarga de ${plural(q.falta.length, 'viagem', 'viagens')}. <button type="button" class="bt" data-ler="${q.chave}">Ler agora</button></p>`) : '';
    por(el, linhas.length ? `${nota}<div class="q" tabindex="0"><table><thead><tr><th class="fx" scope="col">Origem</th>${['Viagens planejadas', 'Pacotes planejados', 'Viagens realizadas', 'Pacotes realizados', '% realizado', 'Realizado pelo deslacre', 'Sacas', 'Recebido em sacas', 'Batido', '% SC-SC', '% SC-DC', 'Volume SC-SC', 'Volume SC-DC'].map((t) => `<th class="quebra" scope="col">${t}</th>`).join('')}</tr></thead><tbody>${linhas.map((a) => li(a)).join('')}${li(total, 'tt')}</tbody></table></div>` : '<p class="nada">Nenhuma viagem neste período.</p>');
  }

  // ---------- embarque e base ----------
  const segDe = (b) => (window.SEGMENTO_DA_BASE || {})[String(b).replace(/\s+/g, ' ').trim()] || '', H24 = C.HORAS;
  function embarque() {
    const e = document.querySelector('[data-c=emb]'), b = document.querySelector('[data-c=base]'), p = precisa().hora, f = F.emb; if (p.falta.length || !grupo) { const h = esperando(p, 'Contando para onde vai cada pacote'); por(e, h); por(b, h); return; }
    const ids = f.ids.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean), r = C.embarques(noP(X, F.hora), div, grupo, F.hora.de, F.hora.ate, f.curva, f, ids.length ? ids : null), umHoje = F.hora.de === F.hora.ate && F.hora.de === C.dia(agora) && f.curva !== 'planejado', fim = umHoje ? C.coluna(agora) : 23, maior = Math.max(1, ...r.grupos.flatMap((g) => g.horas)), tomDe = (n) => (n ? 'q0 f' + Math.max(1, Math.min(5, Math.ceil(5 * Math.sqrt(n / maior)))) : ''), aviso = naoVeio(noP(X, F.hora), () => true);
    if (!r.grupos.length) { const t = `${aviso}<p class="nada">${f.curva === 'planejado' ? 'Nenhum pacote planejado' : 'Nenhum pacote chegou'} neste período com esses filtros.</p>`; por(e, t); por(b, t); return; }
    const T0 = r.total, horas = (o, cor) => { let n = 0; return o.horas.map((q, h) => { n += q; return h > fim ? '<td></td>' : `<td class="${cor ? tomDe(q) : ''}"${q ? ` title="${fmt(q)} das ${H24[h]}:00 às ${H24[h]}:59"` : ''}>${n ? fmt(n) : LIMPO}</td>`; }).join(''); }, carros = (o) => { let n = 0; return o.horas.map((q, h) => { n += q; return `<td>${h > fim ? '' : C.veiculo(n)}</td>`; }).join(''); }, valor = (o) => (f.curva === 'planejado' ? o.plan : o.real), rotR = f.curva === 'tudo' ? 'Total chegou' : 'Total realizado';
    const linha = (o, nome, fx, cl) => `<tr class="g ${cl}"><th class="fx" scope="row">${nome}</th><td class="e">${fx}</td>${cel(o.plan)}<td>${pct(T0.plan ? o.plan / T0.plan : null)}</td>${cel(o.real)}<td>${pct(T0.real ? o.real / T0.real : null)}</td>${horas(o, !cl)}</tr>`;
    por(e, `${aviso}<div class="q" tabindex="0"><table><thead><tr><th class="fx" scope="col">Embarque</th><th class="e" scope="col">Fluxo</th><th class="quebra" scope="col">Total planejado</th><th scope="col">Part.</th><th class="quebra" scope="col">${rotR}</th><th scope="col">Part.</th>${H24.map((h) => `<th scope="col">${String(h).padStart(2, '0')}h</th>`).join('')}</tr></thead><tbody>${linha(T0, 'Total', '', 'tt')}${r.fluxos.length > 1 ? r.fluxos.map((x) => linha(x, x.k, '', 'fl')).join('') : ''}${r.grupos.map((g) => linha(g, esc(g.k), g.fluxo === C.SEM ? '—' : g.fluxo, '') + `<tr class="ac"><th class="fx" scope="row"><small>Veículo</small></th><td></td><td>${C.veiculo(g.plan)}</td><td></td><td>${C.veiculo(g.real)}</td><td></td>${carros(g)}</tr>`).join('')}</tbody></table></div><p class="aviso" style="background:#F4F5F7">Cada hora mostra o acumulado até ela; o azul marca as horas em que chegou carga nova (mais escuro, mais pacotes).</p>`);
    const aberto = (g) => abertos.has(g.k) !== (g.k !== C.SEM || !!f.grupo || !!f.base), fora = (g) => g.bases.map((x) => `<tr><th class="fx" scope="row">${esc(x.k === '—' ? 'Sem base no JMS' : x.k)}</th><td class="e">${esc(segDe(x.k))}</td>${cel(valor(x))}${horas(x, true)}</tr>`).join('');
    por(b, `${aviso}<div class="q" tabindex="0"><table><thead><tr><th class="fx" scope="col">Embarque e base</th><th class="e quebra" scope="col">Segundo segmento</th><th scope="col">Total</th>${H24.map((h) => `<th scope="col">${String(h).padStart(2, '0')}h</th>`).join('')}</tr></thead><tbody>${r.grupos.map((g) => { const a = aberto(g); return `<tr class="g fl"><th class="fx" scope="row"><button type="button" class="gb" data-g="${esc(g.k)}" aria-expanded="${a}">${a ? '▾' : '▸'} ${esc(g.k)} <small>${plural(g.bases.length, 'base', 'bases')}</small></button></th><td></td>${cel(valor(g))}${horas(g, false)}</tr>${a ? fora(g) : ''}`; }).join('')}</tbody></table></div>`);
  }

  // ---------- viagens ----------
  const TAG = { Concluído: 'ok', 'Descarga finalizada': 'ok', Descarregando: 'des', 'Em trânsito': 'vai' }, TIPO = { D: 'Destino CGE', P: 'Parada no CGE', S: 'Secundária' };
  function viagens() {
    const el = document.querySelector('[data-c=ids]'), f = F.ids, p = precisa().hora; if ((f.grupo || f.base) && (p.falta.length || !grupo)) return por(el, esperando(p, 'Separando a carga de cada viagem'));
    const { linhas, total } = C.lista(X, F.hora.de, F.hora.ate, C.pesoDe(div, grupo, f)), l = f.grupo || f.base ? linhas.filter((y) => y.q) : linhas; if (!l.length) return por(el, '<p class="nada">Nenhuma viagem neste período.</p>');
    por(el, `${f.grupo || f.base ? naoVeio(noP(X, F.hora), () => true) : ''}<div class="q" tabindex="0"><table><thead><tr><th class="fx" scope="col">Viagem</th><th class="e" scope="col">Status</th><th scope="col">Pacotes</th><th scope="col">%</th><th class="e" scope="col">Transporte</th><th class="e" scope="col">Origem</th>${['Planejado', 'Chegada', 'Check-in JMS', 'Deslacre', 'Realizado', 'Saída do CGE'].map((t) => `<th scope="col">${t}</th>`).join('')}<th class="quebra" scope="col">Desvio (h)</th><th class="quebra" scope="col">Carregados na origem</th><th class="quebra" scope="col">Bipados na descarga</th><th class="e" scope="col">Situação</th></tr></thead><tbody>${l.map(({ x, q, pct: k, fora }) => `<tr><th class="fx" scope="row">${esc(x.id)}</th><td class="e"><span class="tag ${TAG[x.estado] || ''}">${x.estado}</span></td>${cel(q)}<td>${pct(k)}</td><td class="e">${TIPO[x.t]}</td><td class="e">${esc(x.o)}</td><td>${dh(x.plan)}</td><td>${dh(x.ch)}</td><td>${dh(x.cheg)}</td><td>${dh(x.desl)}</td><td>${dh(x.real)}</td><td>${dh(x.sai)}</td><td>${x.desvio === null ? '' : (x.desvio > 0 ? '+' : '') + x.desvio.toLocaleString('pt-BR', { minimumFractionDigits: 1 })}</td>${cel(x.car)}${cel(x.dc)}<td class="e st">${C.situacao(x, fora)}</td></tr>`).join('')}<tr class="tt"><th class="fx" scope="row">${plural(l.length, 'viagem', 'viagens')}</th><td></td><td>${fmt(total)}</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td>${cel(l.reduce((n, y) => n + y.x.car, 0))}${cel(l.reduce((n, y) => n + y.x.dc, 0))}<td></td></tr></tbody></table></div>`);
  }
  function porDia() {
    const l = C.porDia(X, F.hora.de, F.hora.ate), t = l.reduce((a, x) => { for (const k in x) if (k !== 'd') a[k] = (a[k] || 0) + x[k]; return a; }, {}), li = (x, n, c = '') => `<tr class="${c}"><th class="fx" scope="row">${n}</th><td>${fmt(x.vp)}</td>${cel(x.pp)}<td>${fmt(x.vr)}</td>${cel(x.pr)}<td>${pct(x.pp ? x.pr / x.pp : null)}</td><td>${fmt(x.vf)}</td>${cel(x.pf)}${cel(x.ant)}${cel(x.pos)}${cel(x.tot)}${cel(x.desl)}<td>${fmt(x.hora)}</td></tr>`;
    por(document.querySelector('[data-c=dias]'), `<div class="q" tabindex="0"><table><thead><tr><th class="fx" scope="col">Dia</th>${['Viagens planejadas', 'Pacotes planejados', 'Viagens realizadas dentro do planejado', 'Pacotes realizados dentro do planejado', '% realizado dentro do planejado', 'Viagens fora do planejado', 'Pacotes fora do planejado', 'Saldo de dias anteriores', 'Antecipação de plano', 'Pacotes realizados', 'Realizado pelo deslacre', 'Chegaram até o horário'].map((x) => `<th class="quebra" scope="col">${x}</th>`).join('')}</tr></thead><tbody>${l.map((x) => li(x, dm(x.d))).join('')}${l.length > 1 ? li(t, 'Total', 'tt') : ''}</tbody></table></div>`);
    const q = F.hora.de === F.hora.ate ? (F.hora.de === C.dia(agora) ? 'hoje' : 'o dia ' + dm(F.hora.de)) : 'o período de ' + periodo(F.hora.de, F.hora.ate);
    const r = C.doDia(X, F.hora.de, F.hora.ate, agora), ja = r.noHorario.q + r.atrasadas.q;   // chegou e já foi descarregado são contas diferentes: a frase dizia "chegaram" com o número da descarga
    por($('frase'), `Do planejado para ${q}, <b>${fmt(ja)}</b> de <b>${fmt(t.pp)}</b> pacotes chegaram${t.pp ? ` (${pct(ja / t.pp)})` : ''} e <b>${fmt(t.pr)}</b> já foram descarregados${t.pp ? ` (${pct(t.pr / t.pp)})` : ''}. ${t.pf ? `Descarregados também <b>${fmt(t.pf)}</b> planejados para outros dias. ` : ''}${t.desl ? `Dos descarregados, <b>${fmt(t.desl)}</b> são de viagens sem hora de chegada na Techis nem no JMS, contadas pelo deslacre.` : ''}`);
  }

  // ---------- filtros ----------
  const form = (k) => document.querySelector(`[data-f=${k}]`), opcoes = (s, l, v) => { const h = l.map(([a, t]) => `<option value="${esc(a)}">${esc(t)}</option>`).join(''); if (por(s, h) || s.value !== v) s.value = v; if (s.value !== v) s.value = ''; };
  /** os embarques da regra e mais os que apareceram na carga (linha direta, outros estados, sem grupo), cada um uma vez */
  const nomesG = () => { if (!grupo) return []; const v = new Set(); for (const x of X) for (const [b] of div.de(x)) v.add(grupo(b)); const mais = [...v].filter((g) => !grupos.includes(g)).sort((a, b) => a.localeCompare(b, 'pt-BR')); return grupos.concat(mais.filter((g) => g !== C.SEM), mais.includes(C.SEM) ? [C.SEM] : []); };
  function filtros() {
    const g = [['', 'Todos']].concat(nomesG().map((x) => [x, x])), sem1 = C.semanas(inicio(), hoje()).map(([a, b]) => [a + b, `${dm(a)} a ${dm(b)}`]), mes = C.meses(inicio(), hoje()).map(([a, b, m]) => [a + b, new Date(m + '-15T12:00:00Z').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })]), topo = (b) => (b > limite() ? limite() : b);
    for (const k of ['dia', 'hora', 'ori']) for (const i of form(k).querySelectorAll('input[type=date]')) { i.min = inicio(); i.max = limite(); if (document.activeElement !== i) i.value = i.name === 'dia' ? (F.ori.de && F.ori.de === F.ori.ate ? F.ori.de : '') : F[k][i.name]; }
    for (const k of ['dia', 'ori']) { const acha = (l) => (l.find(([v]) => v.slice(0, 10) === F[k].de && topo(v.slice(10)) === F[k].ate) || [''])[0], f = form(k); opcoes(f.semana, [['', 'Escolha']].concat(sem1), acha(sem1)); opcoes(f.mes, [['', 'Escolha']].concat(mes), acha(mes)); }
    for (const k of ['dia', 'hora', 'emb', 'ids']) opcoes(form(k).grupo, g, F[k].grupo); opcoes(form('emb').fluxo, [['', 'Todos']].concat(C.FLUXOS.map((x) => [x, x])), F.emb.fluxo); form('emb').curva.value = F.emb.curva;
    const bases = new Map(); for (const x of noP(X, F.hora)) for (const [b] of div.de(x)) if (grupo && !bases.has(b)) bases.set(b, grupo(b)); for (const k of ['emb', 'ids']) { const l = [...bases].filter(([, y]) => !F[k].grupo || y === F[k].grupo).map(([b]) => [b, b === '—' ? 'Sem base no JMS' : b]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')); if (F[k].base && !l.some((x) => x[0] === F[k].base) && l.length) F[k].base = ''; opcoes(form(k).base, [['', 'Todas']].concat(l), F[k].base); }
    { const f = form('res'), i = f.um; i.min = inicio(); i.max = limite(); if (document.activeElement !== i) i.value = F.res.de; f.antes.disabled = F.res.de <= inicio(); f.depois.disabled = F.res.de >= limite(); f.hojeRes.hidden = F.res.de === hoje(); document.querySelector('[data-p=res]').textContent = dma(F.res.de) + (F.res.de === hoje() ? ', até agora' : '') + ', ' + Dia.frase(F.res.de); }
    form('ori').segue.hidden = !F.ori.de; document.querySelectorAll('[data-p=hora]').forEach((e) => { e.textContent = periodo(F.hora.de, F.hora.ate); }); document.querySelector('[data-p=ori]').textContent = periodo(doOri().de, doOri().ate) + (F.ori.de ? '' : ', como na visão hora a hora');
  }
  /** mudou alguma data: o que não foi lido ainda cobre a tela até ler */
  function mudou(antes) {
    if (faixas().every(coberta)) { desenhar(); lerCargas(); return; } const volta = JSON.parse(antes);
    Tela.cobrir('jms'); Tela.por('jms', passos(null), false); Tela.voltar('Voltar ao período anterior', () => { for (const k in volta) Object.assign(F[k], volta[k]); vez++; Tela.por('jms', [], true); desenhar(); }); ciclo(true);
  }
  function mexeu(e) {
    const f = e.target.closest('form[data-f]'); if (!f) return; const k = f.dataset.f, n = e.target.name, v = e.target.value, antes = JSON.stringify(F), valido = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= inicio() && d <= limite();
    if (n === 'um') { if (!valido(v)) return; F.res.de = F.res.ate = v; }
    else if (n === 'de' || n === 'ate') { if (!valido(v)) return; F[k][n] = v; if (F[k].de > F[k].ate) F[k][n === 'de' ? 'ate' : 'de'] = v; }
    else if (n === 'dia') { if (v && !valido(v)) return; F.ori.de = F.ori.ate = v; }
    else if (n === 'semana' || n === 'mes') { if (!v) { if (k === 'ori') F.ori.de = F.ori.ate = ''; else return; } else { const b = v.slice(10); F[k].de = v.slice(0, 10); F[k].ate = b > limite() ? limite() : b; } }
    else { F[k][n] = v; if (n === 'grupo' && 'base' in F[k]) F[k].base = ''; desenhar(); if (n === 'grupo') lerCargas(); return; }
    mudou(antes);
  }
  document.addEventListener('change', (e) => { if (e.target.name !== 'ids') mexeu(e); }); form('emb').ids.addEventListener('input', mexeu); document.addEventListener('submit', (e) => e.preventDefault());
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const antes = JSON.stringify(F);
    if (b.dataset.ler) { autorizado.add(b.dataset.ler); desenhar(); lerCargas(); } else if (b.dataset.g) { const g = b.dataset.g; if (!abertos.delete(g)) abertos.add(g); embarque(); }
    else if (b.dataset.conta) { F.res.conta = F.res.conta === b.dataset.conta ? 'todas' : b.dataset.conta; oDia(); }
    else if (b.name === 'antes' || b.name === 'depois' || b.name === 'hojeRes') { const d = b.name === 'hojeRes' ? hoje() : C.somaDia(F.res.de, b.name === 'antes' ? -1 : 1); if (d < inicio() || d > limite()) return; F.res.de = F.res.ate = d; F.res.conta = 'todas'; mudou(antes); }
    else if (b.name === 'tudo') { F.dia.de = inicio(); F.dia.ate = hoje(); mudou(antes); } else if (b.name === 'hoje') { F.hora.de = F.hora.ate = hoje(); mudou(antes); } else if (b.name === 'segue') { F.ori.de = F.ori.ate = ''; mudou(antes); }
  });

  // ---------- desenho e ciclo ----------
  function desenhar() {
    if (!Tela.aberta()) return; agora = agoraBR(); const todas = [...V.values()].filter((v) => !v.nada).map((v) => C.ver(v, agora)); X = todas.filter((x) => !C.foraDaConta(x)); Fora = todas.filter((x) => C.foraDaConta(x)); div = C.divisor(Cg); filtros(); oDia(); visao('dia', 'dia'); visao('hora', 'hora'); origem(); embarque(); viagens(); porDia();
    const p = precisa(), falta = p.hora.falta.length + p.ori.falta.length, velha = Date.now() - em > 5 * MIN; $('lido').textContent = `Última atualização: ${dh(agoraBR(em)).replace(' ', ' às ')}. Lê de novo a cada 30 segundos.`;
    por($('fontes'), `<li class="${velha ? 'ruim' : ''}">Viagens do JMS ${velha ? 'paradas desde ' : ''}${hm(agoraBR(em))}</li><li class="${fonteT.erro ? 'ruim' : ''}">${fonteT.erro ? `Techis sem resposta${fonteT.em ? ' desde ' + hm(agoraBR(fonteT.em)) : ''}` : `Chegada na Techis ${fonteT.em ? hm(agoraBR(fonteT.em)) : 'lida'}`}</li><li class="${falta ? 'ler' : ''}">Carga por base ${falta ? (lendoCg ? 'lendo…' : 'falta ler') : 'lida'}</li>`);
    const t = [erro && `Não leu o JMS agora: ${erro}. Tentando de novo.`, perdidas.length && `O JMS não entregou ${plural(perdidas.length, 'viagem', 'viagens')} deste período (${perdidas.join(', ')}): elas estão fora da conta. O sistema tenta de novo em alguns minutos.`, fonteT.erro && `A Techis não respondeu (${fonteT.erro}): nas viagens que ela ainda não informou vale o check-in do JMS.`].filter(Boolean).join(' '); $('erro').hidden = !t; $('erro').textContent = t;
  }
  let rodando = false, ultimo = 0;
  async function ciclo(ja) {
    if (T.estado() !== 'ok') return;   // o menu já pede o token por cima da tela de carregamento
    if (hoje() !== ontem) { for (const k of ['res', 'dia', 'hora']) if (F[k].ate === ontem) { if (F[k].de === ontem) F[k].de = hoje(); F[k].ate = hoje(); } ontem = hoje(); }   // virou o dia com a página aberta
    if (rodando) { if (ja) vez++; else return; } if (!ja && (document.hidden || Date.now() - ultimo < (erro ? 15e3 : CADA))) return; rodando = true; ultimo = Date.now(); Tela.motivo('');
    try { lerGrupos(); if (await lerViagens()) { erro = ''; if (!Tela.aberta()) Tela.por('jms', passos(null).map((p) => Object.assign(p, { feito: 1, de: 1 })), true); rodando = false; desenhar(); lerCargas(); } } catch (e) { erro = e.message; if (!Tela.aberta() && !(e instanceof SemToken)) Tela.por('jms', passos(null).map((p, i) => (i ? p : Object.assign(p, { erro: e.message }))), false); desenhar(); } finally { rodando = false; }
  }
  const secoes = [...document.querySelectorAll('section[id]')], marcar = () => { const y = 90, s = secoes.filter((x) => x.getBoundingClientRect().top <= y).pop() || secoes[0]; document.querySelectorAll('.ir a').forEach((a) => (a.hash === '#' + s.id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'))); }; addEventListener('scroll', marcar, { passive: true }); marcar();
  let largura = 0; addEventListener('resize', () => { clearTimeout(largura); largura = setTimeout(desenhar, 200); });
  Tela.espera(['jms']); Tela.por('jms', passos(null), false); T.aoMudar(() => { ultimo = 0; ciclo(true); }); T.aoEstado(() => ciclo()); document.addEventListener('visibilitychange', () => { if (!document.hidden) ciclo(); });
  addEventListener('carga:aberta', () => setTimeout(desenhar)); guardadas().then(() => { ciclo(); setInterval(() => ciclo(), 5e3); setInterval(() => { if (!document.hidden) lerCargas(); }, 20e3); });
})();
