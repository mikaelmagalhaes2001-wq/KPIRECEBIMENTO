'use strict';
/* PÁGINA PRINCIPAL. Um quadro por módulo, com as mesmas contas de cada um (os mesmos arquivos de regra), então o número daqui é o número de lá:
     TV, mapa, fila e composição do recebimento: servidor (/api/tv/ordem), com o token do JMS que o sistema guarda
     Curva de chegada: viagens planejadas para hoje, do servidor (/api/curva)
     KPI: viagens que chegaram hoje, guardadas em memoria.js junto com a página KPI
     TV e Produtividade mostram o mesmo "recebidos do dia": a contagem única do servidor (servidor/recebidos.js). Quem está na doca, no pátio e a caminho sai de uma conta só (agoraNoCge) para todos os quadros
     Produtividade e piso: contados no servidor (/api/pronto/prod), iguais em qualquer aparelho, também no celular
     Expedido e Não Chegou: veículos deslacrados no dia operacional, guardados em navegador.js junto com a página dele
   O que uma página lê do JMS a outra aproveita. Esta só lê quando nenhuma leu há pouco, e uma aba por vez. Somente leitura.
   NENHUM NÚMERO aparece antes de tudo ter sido lido e cruzado (pedido de 25/12/2026): até lá fica a tela de carregamento (carga.js), com o andamento de cada módulo. */
(function () {
  if (/^#(evolucao|carta|fechamento|checkin)$/.test(location.hash)) return location.replace('/kpi/' + location.hash);   // endereço antigo das visões do KPI
  const A = window.ANREC, E = window.ENC, R = window.TV, C = window.TVC, O = window.ORDEM, H = window.CHEGADA, CV = window.CURVA, Tela = window.Carga, T = window.TokenJms, X = window.Expurgo, Mem = window.Memoria, G = window.Guarda, { $, esc, fmtN, span } = C;
  const MIN = 60e3, HOJE_EM = 'kpi-recebimento.hojeEm', DEPOIS = { kpi: 30e3, exp: 30e3, plan: 30e3, tv: 10e3, curva: 30e3 };
  const S = { curva: { l: null, dia: '', em: 0, erro: '', lidas: [0, 0], listou: false }, tv: { est: null, erro: '', status: -1, em: 0 }, plan: { mapa: null, sem: false, em: 0, erro: '' }, kpi: { v: new Map(), t: new Map(), em: 0, erro: '', lidas: [0, 0], tch: [0, 0], techis: { em: 0, erro: '' } }, exp: { v: new Map(), sabe: new Map(), falta: 0, ids: [], enc: {}, prazo: {}, em: 0, lendoEm: 0, erro: '' } };
  const hojeKpi = () => A.diaOp(A.agoraBR()), hojeExp = hojeKpi, dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7), hm = (ms) => A.agoraBR(ms).slice(11, 16), dur = (m) => (m == null ? '—' : span(m)), pc = (p) => (p == null ? '—' : Math.round(p * 100) + '%');
  const plural = (n, um, varios) => `${fmtN(n)} ${n === 1 ? um : varios}`, por = (el, h) => { if (el.__h !== h) { el.innerHTML = h; el.__h = h; } };

  // ---------- servidor ----------
  class SemSessao extends Error {}
  const temToken = () => T.estado() === 'ok';
  async function pedir(url, corpo) {
    const tk = (T.ler() || {}).valor; if (!tk) throw new SemSessao('falta o token do JMS'); let ultimo = '';
    for (let t = 0; t < 3; t++) {
      if (t) await new Promise((ok) => setTimeout(ok, 2000 * t)); let r, j;
      try { r = await fetch(url, { method: corpo ? 'POST' : 'GET', body: corpo ? JSON.stringify(corpo) : undefined, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(120e3), headers: { authToken: tk, 'Content-Type': 'application/json' } }); j = (await r.json()) || {}; } catch (_) { ultimo = 'o servidor da página não respondeu'; continue; }
      if (r.status === 401 || r.status === 403 || j.code === 401 || (j.code !== undefined && j.code !== 1 && /token|login|expir|登录/i.test(String(j.msg || '')))) { T.recusado(); throw new SemSessao('o token do JMS venceu'); }
      if (j.erro) { ultimo = j.erro; continue; } T.valeu(tk); return j;
    }
    throw new Error(ultimo);
  }
  async function jms(caminho, q, corpo) { const j = await pedir('/api/jms/' + caminho + (q ? '?' + new URLSearchParams(q) : ''), corpo); if (j.code !== 1) throw new Error('o JMS respondeu: ' + String(j.msg || 'sem mensagem').slice(0, 120)); return j.data || {}; }
  const jmsKpi = (c, q) => jms(c, q), jmsExp = (c, rota, { q, corpo } = {}) => jms(c, q, corpo);
  /** uma aba por vez */
  const sozinho = (nome, f) => (navigator.locks ? navigator.locks.request('inicio-' + nome, { ifAvailable: true }, (l) => (l ? f() : null)) : f());
  /** lê a fila com n pedidos ao mesmo tempo; devolve quantos falharam */
  async function emFila(fila, n, um) { let falhas = 0; await Promise.all(Array.from({ length: n }, async () => { while (fila.length) { const x = fila.shift(); try { await um(x); } catch (e) { if (e instanceof SemSessao) { fila.length = 0; throw e; } falhas++; } } })); return falhas; }

  // ---------- planilha (deslacre, check-in, término e lista de desconsiderados) ----------
  async function lerPlanilha() {
    try { const j = await pedir('/api/planilha'); if (j.expurgo !== undefined) X.daPlanilha(j.expurgo); S.plan = { mapa: j.configurada ? A.horarios(j.linhas) : null, sem: !j.configurada, em: Date.now(), erro: '' }; } catch (e) { S.plan.erro = e.message; S.plan.em = S.plan.em || 1; if (e instanceof SemSessao) throw e; }
  }

  // ---------- KPI: mesmas viagens guardadas e mesma regra da página KPI ----------
  async function guardadasKpi() {
    const m = new Map(await Mem.tudo()), de = A.somaDia(hojeKpi(), -A.ANTES - 2); if (m.get('versao') !== A.VERSAO) { await Mem.limpar(); await Mem.gravar([['versao', A.VERSAO]]); return; }   // guardadas com regra antiga: lê de novo
    S.kpi.v = new Map([...m].filter(([k, v]) => k.startsWith('v:') && (!v || !v.dia || v.dia >= de)).map(([k, v]) => [k.slice(2), v])); S.kpi.t = new Map([...m].filter(([k, x]) => k.startsWith('t:') && x && x.chegadas && S.kpi.v.has(k.slice(2))).map(([k, x]) => [k.slice(2), x])); S.kpi.em = Number(localStorage.getItem(HOJE_EM)) || 0; S.kpi.marca = m.get('srv');
  }
  async function lerKpi() {
    const K = S.kpi, h = hojeKpi(); const s = await window.Prontos.kpiLeve(K);   // o servidor já leu para todos; sem ele, este aparelho lê
    if (s && s.espera) { K.listou = s.j.listou; K.lidas = s.j.lidas; K.so = true; desenhar(); return; } K.so = false;
    if (s) { K.listou = true; K.lidas = [1, 1]; K.erro = s.j.faltas ? plural(s.j.faltas, 'viagem não lida', 'viagens não lidas') + '; tento de novo' : ''; K.em = s.j.em; K.techis = s.j.techis; desenhar(); return; }
    if (!K.guardou) { K.guardou = true; await guardadasKpi().catch(() => {}); } K.lendo = 'lendo a lista de viagens…'; desenhar();
    try {
      const lista = await A.listar(jmsKpi, h, h), tem = new Set(lista.map((r) => r.shipmentNo)), a = A.somaDia(h, 1 - A.ANTES), b = A.somaDia(h, A.DEPOIS - 1);
      const sumiram = [...K.v].filter(([id, v]) => v && v.partida && v.partida.slice(0, 10) >= a && v.partida.slice(0, 10) <= b && !tem.has(id)).map(([id]) => id); if (sumiram.length) { sumiram.forEach((id) => K.v.delete(id)); await Mem.apagar(sumiram.map((id) => 'v:' + id)); }   // cancelada no JMS
      const fila = lista.filter((r) => { const v = K.v.get(r.shipmentNo); return v === undefined || (v && !(v.dia && (v.dia < h || (A.completa(v) && v.em > Date.now() - 6 * 60 * MIN)))); }), total = fila.length; let n = 0; K.listou = true; K.lidas = [0, total];
      const falhas = await emFila(fila, 5, async (r) => { const v = await A.ler(jmsKpi, r); if (v) v.em = Date.now(); K.v.set(r.shipmentNo, v); await Mem.gravar([['v:' + r.shipmentNo, v]]); K.lendo = `lendo as viagens: ${++n} de ${total}`; K.lidas[0] = n; if (n % 10 === 0) desenhar(); });
      await lerTechisKpi(); K.faltam = falhas;
      K.erro = falhas ? plural(falhas, 'viagem não lida', 'viagens não lidas') + '; tento de novo' : ''; K.em = Date.now(); localStorage.setItem(HOJE_EM, String(K.em));
    } catch (e) { K.erro = e.message; K.tentou = Date.now(); } finally { K.lendo = ''; desenhar(); }
  }
  /** a chegada que vale é a da Techis: pergunta por quem chegou de ontem para cá e por quem saiu e o JMS ainda não dá como chegado */
  async function lerTechisKpi() {
    const K = S.kpi, ontem = A.somaDia(hojeKpi(), -1), alvo = [...K.v.values()].filter((v) => v && (v.dia ? v.dia >= ontem : (v.saida || v.lacre) && (v.saida || v.lacre).slice(0, 10) >= A.somaDia(ontem, 1 - A.ANTES))), vencida = (v) => { const x = K.t.get(v.id); return !x || Date.now() - x.em > (x.fim && x.chegadas.length ? 6 * 60 * MIN : MIN); };
    const ids = alvo.filter(vencida).map((v) => v.id); K.tch = [0, ids.length]; K.lendo = 'lendo a chegada na Techis…'; desenhar();
    try { for (let i = 0; i < ids.length; i += 20) { const j = await pedir('/api/techis?ids=' + ids.slice(i, i + 20).join(',')); if (!j.configurada) throw new Error('Techis desligada no servidor'); const l = Object.entries(j.viagens).map(([id, x]) => [id, { chegadas: x.chegadas, fim: x.fim, achou: x.achou, pos: x.pos, em: Date.now() }]); for (const [id, x] of l) K.t.set(id, x); await Mem.gravar(l.map(([id, x]) => ['t:' + id, x])); K.tch[0] = Math.min(ids.length, i + 20); desenhar(); } K.techis = { em: Date.now(), erro: '' }; }
    catch (e) { if (e instanceof SemSessao) throw e; K.techis.erro = e.message; }
  }
  function resumoKpi() {
    const h = hojeKpi(), l = []; for (const v0 of S.kpi.v.values()) { if (!v0) continue; const v = A.valer(v0, S.plan.mapa, S.kpi.t.get(v0.id)); if (v.dia === h && !X.tem(v.id)) l.push(v); }
    return { l, n: l.length, s: A.resumo(l, 's'), c: A.resumo(l, 'c'), p: A.resumo(l, 'p'), d: A.resumo(l, 'd') };
  }

  // ---------- Expedido e Não Chegou: mesmos veículos guardados e mesma regra da página dele ----------
  function comPlanilha(t) { E.daPlanilha(t, S.plan.mapa && S.plan.mapa.get(t.id.toUpperCase())); t.enc = S.exp.enc[t.id] || 0; return E.comPlanilha(t); }
  async function guardadosExp() {
    const g = await G.tudo(), D = S.exp; D.v = new Map(Object.entries(g).filter(([k, t]) => k.startsWith('v:') && t.v === E.VERSAO).map(([k, t]) => [k.slice(2), t])); D.sabe = new Map(Object.entries(g).filter(([k]) => k.startsWith('c:') && D.v.has(k.slice(2))).map(([k, c]) => [k.slice(2), c]));
    Object.assign(D, { ids: g.ids || [], enc: g.enc || {}, prazo: g.regra === E.VERSAO ? g.prazo || {} : {}, em: Math.max(g.lidoEm || 0, (g.srv || {}).em || 0), lendoEm: g.lendoEm || 0, marca: g.srv });
  }
  /** pacote desconsiderado só neste aparelho muda a conta: aí precisa das listas inteiras */
  const soMeus = () => [...X.todos().values()].some((x) => x.fonte === 'aparelho' && x.tipo === 'pacote');
  async function lerExp() {
    const D = S.exp, cal = E.agoraBR().slice(0, 10), h = hojeExp(), plano = S.plan.pedido; let s = soMeus() ? null : await window.Prontos.leve(); if (s && s.v) { D.v = s.v; D.sabe = new Map(); D.leve = true; }
    if (!s) { if (D.leve || !D.guardou) { D.leve = false; D.guardou = true; await guardadosExp().catch(() => {}); } s = await window.Prontos.exp(D); }
    if (s && s.espera) { D.listou = s.j.listou; D.lidas = s.j.lidas; [D.falta, D.totRem] = s.j.confere; D.so = true; desenhar(); return; } D.so = false;
    if (s) { D.lanc = s.j.lanc; D.listou = true; D.lidas = [1, 1]; D.falta = 0; D.procura = s.j.confere[0]; D.ids = s.j.ids; D.erro = s.j.faltas ? plural(s.j.faltas, 'veículo não lido', 'veículos não lidos') + '; tento de novo' : ''; D.em = s.j.em; D.conferiu = Date.now(); desenhar(); return; }
    D.lendo = 'lendo a lista de veículos…'; desenhar();
    try {
      await G.gravar({ lendoEm: Date.now() }); await plano; const lista = await E.listar(jmsExp, E.somaDia(cal, -6), cal); for (const v of lista) v.deslPlan = E.deslDaPlanilha(S.plan.mapa && S.plan.mapa.get(v.id.toUpperCase()));
      const peso = new Map(lista.map((v) => [v.id, E.prioridade(v, h, h, h)])), fila = lista.filter((v) => { const p = peso.get(v.id), t = D.v.get(v.id); return p !== null && p < 3 && E.precisaReler(t && comPlanilha(t), v); }).sort((a, b) => peso.get(a.id) - peso.get(b.id)), total = fila.length; let n = 0; D.ids = lista.map((v) => v.id); D.listou = true; D.lidas = [0, total];
      const falhas = await emFila(fila, 3, async (v) => {
        const t = await E.ler(jmsExp, v, D.v.get(v.id)); D.v.set(v.id, t); for (const x of E.linhas([comPlanilha(t)])) if (x.sit.fase === 'vencido' && !D.prazo[x.chave]) D.prazo[x.chave] = { em: t.lidoEm, itens: x.g.itens };   // o que faltava quando o prazo venceu
        await G.gravar({ ['v:' + v.id]: t }); D.lendo = `lendo os veículos: ${++n} de ${total}`; D.lidas[0] = n; if (n % 5 === 0) desenhar();
      });
      D.erro = falhas ? plural(falhas, 'veículo não lido', 'veículos não lidos') + '; tento de novo' : ''; D.em = Date.now(); await G.gravar({ regra: E.VERSAO, ids: D.ids, prazo: D.prazo, lidoEm: D.em });
    } catch (e) { D.erro = e.message; D.tentou = Date.now(); G.gravar({ lendoEm: 0 }).catch(() => {}); } finally { D.lendo = ''; desenhar(); }
    if (!D.erro) await conferirExp(h);
  }
  /** o que falta nos veículos fechados de hoje, procurado remessa a remessa no JMS, como na página dele */
  async function conferirExp(h) {
    const D = S.exp, viagens = lidasExp().map((t) => E.recorte(t, h, h, h)).filter(Boolean); let pintou = Date.now();
    try { await E.conferir({ viagens, sabe: D.sabe, vale: temToken, gravar: (id, c) => G.gravar({ ['c:' + id]: c }), pedir: async (base, l) => (await pedir('/api/chegou', { base, l })).r, avancou: (n) => { D.falta = n; D.totRem = Math.max(D.totRem || 0, n); if (Date.now() - pintou > 1500 || !n) { pintou = Date.now(); desenhar(); } } }); } catch (_) { /* sem token: o quadro já avisa */ } D.falta = 0; D.conferiu = Date.now(); desenhar();
  }
  const lidasExp = () => S.exp.ids.map((id) => S.exp.v.get(id)).filter(Boolean).map(comPlanilha), veiculosExp = () => lidasExp().map((t) => E.semExpurgo(E.comConferencia(t, S.exp.sabe.get(t.id)), X.tem)).filter(Boolean);
  function resumoExp() {
    const h = hojeExp(), todos = veiculosExp(), l = todos.map((t) => E.recorte(t, h, h, h)).filter(Boolean), linhas = E.linhas(todos).filter((x) => x.dir === 'chega' && x.pend);
    const chega = l.map((t) => ({ id: t.id, s: E.somar([t], 'chega') })).filter((y) => y.s.viagens); return { ids: new Set(chega.map((y) => y.id.toUpperCase())), descendo: chega.filter((y) => y.s.aberto), chega: E.somar(l, 'chega'), sai: E.somar(l, 'sai'), alerta: linhas.filter((x) => x.sit.fase === 'alerta'), vencido: linhas.filter((x) => x.sit.fase === 'vencido' && x.sit.min <= 360) };
  }

  // ---------- Produtividade e piso: o servidor já entrega a conta pronta (servidor/producao.js), uns 15 KB ----------
  const prod = { d: null, piso: null, em: 0, lidas: [0, 1] };
  async function lerProd() {
    prod.em = Date.now(); const x = await window.Prontos.pegar('prod', 4, prod.marca); if (!x) { prod.erro = 'o servidor não respondeu; tento de novo'; prod.marca = null; return desenhar(); } prod.erro = ''; if (x.espera) { prod.lidas = x.j.lidas; prod.so = true; return desenhar(); }
    const { j } = x; prod.so = false; prod.lidas = [1, 1]; prod.marca = x.marca; if (j.m['dia:' + j.hoje]) prod.d = j.m['dia:' + j.hoje]; else if (prod.d && prod.d.dia !== j.hoje) prod.d = null; if (j.m.piso) prod.piso = j.m.piso; desenhar();
  }

  // ---------- Curva de chegada: as viagens de hoje, com a regra da página dela ----------
  async function lerCurva() {
    const K = S.curva, h = hojeKpi(); if (K.lendo) return; K.lendo = 'lendo as viagens de hoje…';
    try {
      for (;;) { const j = await pedir('/api/curva', { de: h, ate: h, tenho: {} }); if (j.listas[0] === j.listas[1]) { K.listou = true; K.lidas = j.lidas; } if (j.pronta) { const todas = j.v.map((v) => CV.ver(v, j.agora)); K.l = todas.filter((x) => !CV.foraDaConta(x)); K.fora = CV.deFora(todas, h, h); K.dia = h; K.em = j.em; K.erro = j.sem.length ? plural(j.sem.length, 'viagem não lida', 'viagens não lidas') + ', tentando de novo' : ''; break; } K.erro = j.erro || ''; desenhar(); await new Promise((ok) => setTimeout(ok, 300)); }
    } catch (e) { K.erro = e.message; } finally { K.lendo = ''; K.tentou = Date.now(); desenhar(); }
  }
  /** o dia em duas contas que fecham, as mesmas da página: o plano de hoje e o pátio. As de dias anteriores que ainda não chegaram aparecem uma a uma */
  function quadroCurva(l, agora) {
    const el = corpo('curva'), K = S.curva, h = K.dia; if (!temToken()) return por(el, semToken()); if (!K.l) return por(el, nada(K.erro ? 'Não leu: ' + esc(K.erro) : 'cruzando dados…'));
    const r = CV.doDia(K.l, h, h, agora), chegaram = { q: r.noHorario.q + r.atrasadas.q, ids: r.noHorario.ids + r.atrasadas.ids }, um = (g, s, t, c, mais = '') => num(fmtN(g.q), (s ? `<i>${s}</i> ` : '') + t, plural(g.ids, 'viagem', 'viagens') + mais, c), conta = (t, l) => `<div class="cta"><h3>${t}</h3><div class="ns q">${l.join('')}</div></div>`;
    const aberto = r.ficou.viagens.filter((x) => CV.noDiaDe(x, h, h, agora).sit === 'Sem fim da descarga'), soma = (l, k) => l.reduce((n, x) => n + x[k], 0), eta = new Map((l || []).map((v) => [v.id, v.eta && v.eta.h && !v.eta.vencida ? v.eta.h : ''])), tarde = r.deAntes.viagens.slice().sort((x, y) => (x.plan < y.plan ? -1 : 1));
    por(el, conta('Plano de hoje', [um(r.planejadas, '', 'planejados'), um(chegaram, '=', 'já chegaram'), um(r.venceu, '+', 'passaram da hora', r.venceu.ids ? 'ruim' : ''), um(r.noPrazo, '+', 'ainda no prazo', '', CV.vaoAtrasar(r))])
      + conta('Pátio hoje', [um(r.estava, '', 'já estavam aqui'), um(r.chegou, '+', 'chegaram hoje'), um(r.descarregou, '−', 'descarregados'), um(r.ficou, '=', 'no pátio agora')])
      + (tarde.length ? `<div class="vv um"><div class="vs at"><h3>Atrasadas de dias anteriores, que ainda não chegaram <b>${fmtN(tarde.length)}</b> <small>${fmtN(r.deAntes.q)} pacotes</small></h3><ul>${tarde.map((x) => `<li><b>${esc(x.o)}</b><b>${x.q ? fmtN(x.q) : 'nada para o CGE'}</b><small>${esc(x.id)}</small><small>era ${dm(x.plan)} ${x.plan.slice(11, 16)}</small><small></small><small>${eta.get(x.id) ? `Techis prevê ${dm(eta.get(x.id))} ${eta.get(x.id).slice(11, 16)}` : 'Techis sem previsão'}</small></li>`).join('')}</ul></div></div>` : '')
      + (aberto.length ? `<p class="lin"><span><b>${plural(aberto.length, 'viagem', 'viagens')}</b> no pátio ${aberto.length === 1 ? 'está' : 'estão'} sem o fim da descarga, no JMS e no controle de pátio: ${fmtN(soma(aberto, 'dc'))} de ${fmtN(soma(aberto, 'q'))} pacotes já bipados.</span></p>` : '')
      + (K.fora ? `<p class="lin"><span>Fora da conta: ${esc(K.fora)}.</span></p>` : '')
      + pe({ em: K.em, erro: K.erro }, `pacotes das viagens de ${dm(h)}, ${Dia.frase(h)}, com a carga inteira de cada uma; o recebido pacote a pacote está na TV`));
  }

  // ---------- TV ----------
  async function lerTv() {
    const V = S.tv; V.em = Date.now();
    try { V.est = await C.atualizar('ordem', true); V.erro = ''; V.status = 200; }
    catch (e) { V.status = e.status; V.erro = e.message; if (e.status === 401 || e.status === 403 || e.status === 503) V.est = null; }
  }

  // ---------- tela de carregamento: o que cada módulo ainda precisa ler ----------
  let semProd = false; const VELHO = 10 * MIN, prodLido = () => !!prod.d && !prod.d.jms.faltam && !prod.d.rec.semAnterior, comProd = () => !semProd;
  const pisoPronto = () => !!prod.piso && !prod.piso.faltamDias.length && (!prod.piso.total || prod.piso.conferidas / prod.piso.total >= 0.95);
  function carga() {
    if (Tela.aberta() || !temToken()) return; const K = S.kpi, D = S.exp, novo = (em) => em > 1 && Date.now() - em < VELHO, passo = (n, feito, de, erro, nota) => ({ n, feito, de, erro: feito < de ? erro || '' : '', nota });
    const kOk = novo(K.em) && !K.lendo && !K.erro && (novo(K.techis.em) || !!K.techis.erro) && (novo(S.plan.em) || !!S.plan.erro), dOk = novo(D.em) && !D.lendo && !D.erro && !D.falta && novo(D.conferiu || 0), pl = S.plan.em > 1 && !S.plan.erro ? 1 : 0;
    Tela.por('kpi', [passo('KPI: viagens que chegam ao CGE, no JMS', kOk ? 1 : K.lidas[0], kOk ? 1 : Math.max(1, K.lidas[1]), K.erro, K.listou ? '' : 'lendo a lista'), passo('KPI: chegada na Techis', kOk && !K.techis.erro ? 1 : K.tch[0], kOk ? 1 : Math.max(1, K.tch[1]), K.techis.erro, K.tch[1] ? '' : 'na fila'), passo('Horários do controle de pátio', pl, 1, S.plan.erro)], kOk);
    Tela.por('exp', [passo('Expedido: remessas de cada veículo no JMS', dOk || D.falta ? 1 : (D.lidas || [0])[0], dOk || D.falta ? 1 : Math.max(1, (D.lidas || [0, 1])[1]), D.erro, D.listou ? '' : 'lendo a lista'), passo('Expedido: remessas que faltam, procuradas no JMS', dOk ? 1 : D.totRem ? D.totRem - D.falta : 0, dOk ? 1 : D.totRem || 1, '', D.totRem ? '' : 'na fila')], dOk);
    const cOk = !!S.curva.l && S.curva.dia === hojeKpi() && novo(S.curva.em); Tela.por('curva', [passo('Curva de chegada: viagens de hoje no JMS', cOk ? 1 : S.curva.lidas[0], cOk ? 1 : Math.max(1, S.curva.lidas[1]), S.curva.erro, S.curva.listou ? '' : 'lendo a lista')], cOk);
    if (comProd()) { const d = prod.d, ok = prodLido() && novo(prod.d.at), [f, n] = prod.lidas; Tela.por('prod', [passo('Produtividade: bipes do dia no JMS', d ? n : Math.min(f, n - 1), n, prod.erro), passo('Produtividade: pacotes que já estavam no CGE, para não contar duas vezes', ok ? 1 : 0, 1, '', d && !d.jms.faltam ? 'lendo' : 'na fila')], ok); if (kOk && dOk && cOk && !ok) Tela.voltar('Abrir sem a Produtividade', () => { semProd = true; Tela.por('prod', [], true); desenhar(); }); }
    else Tela.por('prod', [], true);
  }

  // ---------- desenho ----------
  const num = (v, t, mais, c) => `<div class="${c || ''}"><b>${v}</b><span>${t}</span>${mais ? `<small>${mais}</small>` : ''}</div>`, nada = (t) => `<p class="nada">${t}</p>`, corpo = (m) => document.querySelector(`[data-m=${m}] .c`);
  const pe = (o, dia) => `<p class="pe">${dia}${o.lendo ? ' · ' + o.lendo : o.em > 1 ? ` · lido às <b>${hm(o.em)}</b>` : ''}${o.erro ? ` · <span class="ruim">${esc(o.erro)}</span>` : ''}</p>`;
  const semToken = () => (T.estado() === 'lendo' ? nada('lendo…') : nada(T.estado() === 'vencido' ? 'O token do JMS venceu. Quando alguém colar o novo, os números voltam.' : 'O sistema está sem token do JMS.') + '<button type="button" class="bt" data-tk>Colar o token do JMS</button>');
  /** o KPI de cada caminhão que está no pátio, na doca ou a caminho: a viagem lida no JMS (lacre, saída, planejado) com a posição de agora. O que ainda corre só conta quando já não tem volta: planejado que passou sem chegar, descarga acima de 3 h */
  function kpiAgora(x, agora) {
    const viagem = (v) => { const v0 = S.kpi.v.get(v.id); return v0 ? A.valer(v0, S.plan.mapa, S.kpi.t.get(v.id)) : null; }, um = (v, onde) => {
      const k = viagem(v), chegou = v.chegou || '', ini = v.ini || '', plano = (k && k.plano) || v.planJ || '', c = chegou ? A.chegada({ plano, chegada: chegou }) : plano && plano < agora ? { min: R.entre(plano, agora), sit: 'fora' } : { min: null, sit: 'sem' }, d = ini && R.entre(ini, agora) > A.MAX_DESCARGA ? { min: R.entre(ini, agora), sit: 'fora' } : { min: null, sit: 'sem' };
      return { id: v.id, v, onde, s: k ? A.saida(k) : { min: null, sit: 'sem' }, c, p: onde === 'doca' && chegou && ini ? A.patio({ chegada: chegou, deslacre: ini }) : { min: null, sit: 'sem' }, d, espera: onde === 'patio' && chegou ? R.entre(chegou, agora) : null };
    };
    return [...x.doca.map((v) => um(v, 'doca')), ...x.patio.map((v) => um(v, 'patio')), ...x.vem.concat(x.depois).map((v) => um(v, 'vem'))].filter((k) => !X.tem(k.id));
  }
  const nomeV = (v) => R.up(v.rota).split('-').map((p) => p.trim()).filter((p) => /[A-Z]/.test(p)).join('-') || v.origem || v.id, horaV = (h, agora) => (h.slice(0, 10) === agora.slice(0, 10) ? '' : dm(h) + ' ') + h.slice(11, 16);
  /** pacote recebido que não estava no previsto: de qual viagem é ou, sem bipe de carregamento, de qual base saiu (regras.js, deForaDe) */
  const deFora = (x) => [{ rota: x.nome, origem: x.base || x.origem || (x.tipo === 'nada' ? 'Sem registro antes do CGE' : ''), id: x.id || (x.base ? 'sem bipe de carregamento' : 'o primeiro bipe foi aqui') }, `<b>${fmtN(x.q)}</b>${x.tipo === 'mais' ? ' acima da carga' : x.dia ? ` · viagem de ${dm(x.dia)}` : ''}`];
  /** lista de caminhões: nome da viagem, ID e a medida de cada um */
  const lista = (t, l, mais, n = l.length) => (l.length ? `<div class="vs"><h3>${t} <b>${fmtN(n)}</b>${mais ? ` <small>${mais}</small>` : ''}</h3><ul>${l.map(([v, medida, c, barra]) => `<li class="${c || ''}"><span><b>${esc(nomeV(v))}</b><small>${esc(v.id)}</small></span><em>${medida}</em>${barra === undefined ? '' : `<i><i style="width:${Math.min(100, barra)}%"></i></i>`}</li>`).join('')}</ul></div>` : '');
  function quadroKpi(tv, x, agora) {
    const el = corpo('kpi'), K = S.kpi; if (!temToken()) return por(el, semToken()); if (!K.em && !resumoKpi().n) return por(el, nada(K.lendo || (K.erro ? 'Não leu: ' + esc(K.erro) : 'cruzando dados…')));
    const r = resumoKpi(), vivos = x ? kpiAgora(x, agora) : [], ids = new Set(vivos.map((k) => k.id)), todos = r.l.filter((v) => !ids.has(v.id)).concat(vivos), m = (c) => A.resumo(todos, c), p = (y, t, sem) => num(pc(y.pct), t, y.base ? `${fmtN(y.ok)} de ${fmtN(y.base)}` : sem), esperando = vivos.filter((k) => k.espera !== null), P = m('p'), mins = (P.media || 0) * P.medidos + esperando.reduce((n, k) => n + k.espera, 0), nP = P.medidos + esperando.length;
    const D = vivos.filter((k) => k.onde === 'doca'), pat = vivos.filter((k) => k.onde === 'patio'), vem = vivos.filter((k) => k.onde === 'vem'), tarde = (k) => k.d.sit === 'fora', prontos = r.l.filter((v) => !ids.has(v.id)).length;
    const vai = (k) => { const e = k.v.eta; return !e.h ? 'sem previsão' : k.v.atrasado ? `${e.vencida ? 'era para' : 'chega'} <b>${horaV(e.h, agora)}</b>${k.v.planJ && e.h > k.v.planJ ? ` · ${span(R.entre(k.v.planJ, e.vencida ? agora : e.h))} de atraso` : ''}` : `chega <b>${horaV(e.h, agora)}</b>`; };
    por(el, `<div class="ns q">${p(m('s'), 'Saída da origem', 'sem medida ainda')}${p(m('c'), 'Chegada no CGE', 'sem medida ainda')}${num(nP ? dur(mins / nP) : '—', 'Espera no pátio', nP ? `média de ${fmtN(nP)}${esperando.length ? `, ${fmtN(esperando.length)} ainda esperando` : ''}` : 'sem medida ainda')}${p(m('d'), 'Descarga até 3 h', 'nenhuma terminou')}</div>`
      + `<div class="vv">${lista('No pátio', pat.map((k) => [k.v, k.espera === null ? 'sem hora de chegada' : `espera há <b>${span(k.espera)}</b>`, k.espera > R.SLA_MIN ? 'mau' : '']))}${lista('Descarregando', D.map((k) => [k.v, k.v.ini ? `há <b>${span(R.entre(k.v.ini, agora))}</b>` : 'sem deslacre', tarde(k) ? 'mau' : '']), D.some(tarde) ? 'em vermelho, mais de 3 h' : '')}${lista('A caminho', vem.map((k) => [k.v, `${esc(R.carga(k.v))} · ${vai(k)}`, k.v.atrasado ? 'mau' : '']))}</div>`
      + recado(r, tv) + soNaTv(tv, todos) + pe(K, `${plural(todos.length, 'viagem', 'viagens')}: ${fmtN(pat.length)} no pátio, ${fmtN(D.length)} descarregando, ${fmtN(vem.length)} a caminho${prontos ? ` e ${plural(prontos, 'que chegou hoje e já terminou', 'que chegaram hoje e já terminaram')}` : ''}`));
  }
  /** veículo do dia que não é chegada do dia: o KPI mede quem chegou das 22h em diante; a TV conta também quem chegou antes e foi descarregado hoje */
  function soNaTv(tv, todos) {
    const h = hojeKpi(), tem = new Set(todos.map((v) => v.id)), l = (tv || []).filter((v) => !tem.has(v.id) && R.conta(v) && R.pertence(v, h, 'DIA', h)); if (!l.length) return '';
    const cedo = l.filter((v) => v.chegou && R.diaOp(v.chegou) < h), resto = l.filter((v) => !cedo.includes(v)), n = (x) => esc(x.map((v) => `${nomeV(v)} ${v.id}`).join(', '));
    return `<p class="lin"><span>A TV conta mais <b>${fmtN(l.length)}</b> do dia, fora desta medida: ${[cedo.length ? `${n(cedo)}, que ${cedo.length === 1 ? 'chegou' : 'chegaram'} antes das 22:00` : '', resto.length ? `${n(resto)}, sem hora de chegada no JMS e na Techis` : ''].filter(Boolean).join('; ')}.</span></p>`;
  }
  /** o que explica a conta do KPI: por onde se soube a chegada, check-in antes de chegar e quem está no pátio sem prova da hora */
  function recado(r, tv) {
    const cedo = r.l.filter((v) => H.pego(v.ponto)), tec = r.l.filter((v) => v.chegTechis).length, tem = new Set(r.l.map((v) => v.id)), so = (tv || []).filter((v) => v.naFila && v.semCheckin && !tem.has(v.id) && E.diaOp(v.chegou || '') === hojeKpi());
    return `<p class="lin"><span>${r.n ? `Chegada pela Techis em <b>${fmtN(tec)}</b> e pelo check-in do JMS em <b>${fmtN(r.n - tec)}</b>.` : ''}${so.length ? ` Mais <b>${fmtN(so.length)}</b> no pátio só pelo GPS (${esc(so.map((v) => v.origem || v.id).join(', '))}), sem check-in: ${so.length === 1 ? 'entra' : 'entram'} quando houver a hora.` : ''}</span>${cedo.length ? ` <b class="mau">${plural(cedo.length, 'check-in feito', 'check-ins feitos')} antes de chegar</b>` : ''}</p>`;
  }
  /** a página dele relê cada veículo de 2 em 2 minutos; a contagem de descarga da TV é ao vivo e do mesmo caminhão: o que ela já viu entrar sai do "em descarga" aqui também */
  function vivoExp(r, l) { const c = Object.assign({}, r.chega); for (const { id, s } of r.descendo) { const v = l && l.find((y) => y.id === id.toUpperCase()), a = v ? Math.max(0, Math.min(s.aberto, v.receb.q - s.recebido)) : 0; c.recebido += a; c.aberto -= a; } return c; }
  /** os lançamentos "expedida mas não chegou" do dia operacional já foram todos lidos? (servidor/lancados.js) */
  const lancLidos = (D) => !D.lanc || !D.lanc[2] || (!!D.lanc[1] && D.lanc[1] <= E.somaDia(hojeExp(), -1) + ' 22:00:00');
  function quadroExp(r, l, x) {
    const el = corpo('exp'), D = S.exp; if (!temToken()) return por(el, semToken()); if (!D.em && !D.v.size) return por(el, nada(D.lendo || (D.erro ? 'Não leu: ' + esc(D.erro) : 'lendo…')));
    const fimPda = r.descendo.filter(({ id }) => (l || []).some((v) => v.id === id.toUpperCase() && R.acabou(v))).length;   // a TV já não conta como descarregando quem tem o fim da operação
    const c = vivoExp(r, l), antes = (x ? x.doca : []).filter((v) => !r.ids.has(v.id)), resta = antes.reduce((n, v) => n + Math.max(0, v.prev - v.receb.q), 0), h = l && R.diaOp(R.agoraBR()), daTv = (l || []).filter((v) => !r.ids.has(v.id) && v.exp && R.acabou(v) && R.conta(v) && R.pertence(v, h, 'DIA', h)), nTv = daTv.reduce((n, v) => n + R.partesDe(v).naoChegou, 0);   // a TV conta no dia do fim da descarga; aqui é no do deslacre
    por(el, `<div class="ns">${num(fmtN(c.falta), 'não chegaram', (D.falta || D.procura) && c.semVer ? `procurando ${fmtN(c.semVer)} no JMS` : plural(c.comFalta, 'veículo', 'veículos'), c.falta ? 'ruim' : '')}${num(fmtN(c.recebido), 'recebidas', 'de ' + fmtN(c.carregado))}${num(fmtN(c.aberto), 'em descarga', fimPda ? `${fmtN(c.emDescarga - fimPda)} descarregando e ${fmtN(fimPda)} ${fimPda === 1 ? 'finalizado' : 'finalizados'}, em conferência` : plural(c.emDescarga, 'veículo', 'veículos'))}</div><p class="lin">${r.alerta.length || r.vencido.length ? `<b>${plural(r.alerta.length, 'veículo em pré-alerta', 'veículos em pré-alerta')}</b> <span>· ${fmtN(r.vencido.length)} com as 5 h vencidas na última hora</span>` : '<span>Nenhum veículo perto das 5 h.</span>'}</p>`
      + (c.falta && lancLidos(D) ? `<p class="lin"><span>Lançado no JMS:</span> <b>${fmtN(c.registro)}</b> <span>de ${fmtN(c.falta)} ·</span> ${c.lancar ? `<b class="mau">${plural(c.lancar, 'falta lançar', 'faltam lançar')}</b>` : '<span>nada por lançar</span>'}</p>` : '')
      + `<p class="lin"><span>Conta ${c.viagens === 1 ? 'o veículo deslacrado' : `os <b>${fmtN(c.viagens)}</b> veículos deslacrados`} desde as 22:00 de ${dm(E.somaDia(hojeExp(), -1))}.${antes.length ? ` Na doca há mais <b>${fmtN(antes.length)}</b>, de antes das 22:00 (${esc(antes.map((v) => nomeV(v)).join(', '))}), com ${fmtN(resta)} pacotes por bipar.` : ''}${nTv ? ` Deslacrados antes das 22:00 e terminados depois, que a TV conta hoje: <b>${fmtN(nTv)}</b> não ${nTv === 1 ? 'chegou' : 'chegaram'}, em ${plural(daTv.length, 'veículo', 'veículos')}.` : ''}</span></p>` + pe(D, `remessas de ${dm(hojeExp())}, ${Dia.frase(hojeExp())}`));
  }
  function quadroProd(l, x, hoje) {
    const el = corpo('prod'), d = prod.d, p = d && d.prod, ps = prod.piso; if (!temToken()) return por(el, semToken()); const vale = l && (!d || d.dia === hoje), c = vale && R.cartoes(l, hoje, 'DIA', hoje, C.recebidos()), naDoca = c ? num(fmtN(x.doca.length), x.doca.length === 1 ? 'caminhão recebendo' : 'caminhões recebendo') : '';   // o mesmo número da TV
    if (!prodLido()) return por(el, (c && c.unico ? `<div class="ns">${num(fmtN(c.recebido), 'recebidos hoje')}${naDoca}</div>` : '') + nada(prod.erro ? 'Não leu: ' + esc(prod.erro) : `Cruzando dados: ${fmtN(prod.lidas[0])} de ${fmtN(prod.lidas[1])} leituras do dia…`));
    const h = Math.max(1 / 60, ((d.aoVivo ? d.at : d.fim) - d.ini) / 3600e3), r = (n) => (d.jms.faltam ? 'até agora' : fmtN(Math.round(n / h)) + ' por hora'), com = d.horas.map((y) => p.horas[y]).filter((o) => o.f !== 'vivo'), tri = com.reduce((n, o) => n + o.sorter + o.rejSorter, 0), rej = com.reduce((n, o) => n + o.rejSorter, 0), cg = (d.car.viagens || []).filter((y) => y[0] && y[1] + y[2] >= 50).length;
    const rec = c && c.unico ? c.recebido : d.rec.remessas, conf = pisoPronto() && ps.total ? Math.floor(100 * ps.conferidas / ps.total) : 100;
    por(el, `<div class="ns">${num(fmtN(rec), 'recebidos hoje', r(rec))}${num(fmtN(p.total), 'produzidos', r(p.total))}${num(fmtN(d.car.total), 'expedidos', cg ? `em ${plural(cg, 'veículo', 'veículos')}` : r(d.car.total))}${num(pisoPronto() ? fmtN(ps.total) : '—', 'no piso agora', pisoPronto() ? (conf < 100 ? conf + '% conferido no JMS' : ps.porBaseE ? `${fmtN(ps.porTipo.saca)} ensacado, ${fmtN(ps.total - ps.porTipo.saca)} solto` : '') : 'cruzando dados…')}${num(tri ? (100 * rej / tri).toFixed(1).replace('.', ',') + '%' : '—', 'rejeito do sorter', tri ? `${fmtN(rej)} de ${fmtN(tri)} triados` : p.sorterTotal ? 'cruzando dados…' : 'o sorter não rodou')}${naDoca}</div>` + pe({ em: d.at, erro: d.jms.erro && !/token/i.test(d.jms.erro) ? d.jms.erro : '', lendo: d.jms.faltam ? `faltam ${fmtN(d.jms.faltam)} de ${fmtN(d.jms.blocos)} leituras` : '' }, `dia operacional ${dm(d.dia)}, das 22h às 22h, pelos bipes do JMS. Produzido = cada passada no sorter e no manual`));
  }
  function quadrosTv(l, x, agora, hoje) {
    const V = S.tv, tv = corpo('tv'), mapa = corpo('mapa'), fila = corpo('fila'), ordem = corpo('ordem');
    if (!l) {
      const falta = V.status === 401 && !temToken(), diz = V.erro ? esc(V.erro[0].toUpperCase() + V.erro.slice(1)) + '.' : 'lendo…'; for (const y of [mapa, fila, ordem]) por(y, nada(falta && T.estado() !== 'lendo' ? 'Aparece depois do token do JMS.' : falta ? 'lendo…' : diz));
      return por(tv, falta ? semToken() : nada(diz));
    }
    const F = V.est.fontes, espT = !F.techis.em && !F.techis.erro, lida = F.planilha.em > 0, n = (v) => (lida ? fmtN(v) : '—'), c = R.cartoes(l, hoje, 'DIA', hoje, C.recebidos()), { doca, patio: f, vem, depois } = x, px = vem.find((v) => v.eta.h && !v.eta.vencida), antigo = f.map((v) => v.chegou).filter(Boolean).sort()[0];
    // a conta do previsto fecha na tela: já tinha entrado + entrou hoje + chegou por outro bipe + expedido e não chegou + pendente
    const semQ = c.semCarga.length, cont = [['antes', c.antes, 'já tinham entrado antes'], ['hoje', c.noPrevisto, 'recebidos hoje'], ['outro', c.outroBipe, 'chegaram por outro bipe'], ['nao', c.naoChegou, c.naoChegou === 1 ? 'expedido e não chegou' : 'expedidos e não chegaram'], ['conf', c.conferindo, 'em conferência no JMS'], ['falta', c.pendente, 'pendentes']].filter(([k, q]) => q || k === 'falta' || k === 'hoje'), naDoca = (v) => { const r = v.receb.q; return [v, v.prev ? `<b>${fmtN(r)}</b> ${r === 1 ? 'recebido' : 'recebidos'} de ${fmtN(v.prev)}` : `<b>${fmtN(r)}</b> ${r === 1 ? 'recebido' : 'recebidos'}, sem previsto no JMS`, '', v.prev ? 100 * r / v.prev : 0]; }, pronto = (v) => { const [q, m, , p] = naDoca(v), y = R.partesDe(v); return [q, m + (y.conferindo ? ', conferindo no JMS' : y.naoChegou ? ` · <b class="ruim">${fmtN(y.naoChegou)}</b> ${y.naoChegou === 1 ? 'não chegou' : 'não chegaram'}` : ''), '', p]; }, vindo = [...c.fila, ...c.vindo.slice().sort((a, b) => (a.eta.vencida ? '8' : a.eta.h || '9').localeCompare(b.eta.vencida ? '8' : b.eta.h || '9')), ...c.origem], quando = (v) => (v.naFila ? 'no pátio' : !R.saiu(v) ? 'ainda na origem' : v.eta.vencida ? 'atrasado, sem previsão nova' : v.eta.h ? 'chega ' + (v.eta.h.slice(0, 10) === agora.slice(0, 10) ? 'às ' + v.eta.h.slice(11, 16) : dm(v.eta.h) + ' às ' + v.eta.h.slice(11, 16)) : 'sem previsão'), porVir = vindo.reduce((s, v) => s + Math.max(0, v.prev - v.receb.q), 0);
    por(tv, `<div class="ns g">${num(n(c.previsto), 'previstos', 'em ' + plural(c.doDia.length, 'caminhão', 'caminhões') + (semQ ? `, ${fmtN(semQ)} sem pacote para o CGE no JMS` : ''))}${num(n(c.recebido), 'recebidos hoje', c.fora ? `${fmtN(c.noPrevisto)} do previsto + ${fmtN(c.fora)} de fora dele` : '', 'ok')}${num(n(c.pendente), 'pendentes', `em ${plural(c.pendentes, 'caminhão', 'caminhões')}`)}</div>
      ${quemSao(c)}<div class="ct"><p>${n(c.previsto)} previstos =${cont.map(([k, q, t], i) => `${i ? ' +' : ''} <span class="${k}"><b>${fmtN(q)}</b> ${t}</span>`).join('')}</p><div class="pr" role="img" aria-label="${Math.floor(c.pct)}% do previsto já entrou">${cont.map(([k, q]) => `<i class="${k}" style="width:${c.previsto ? 100 * q / c.previsto : 0}%"></i>`).join('')}</div></div>
      <div class="vv um">${lista('Descarregando agora', doca.map(naDoca), c.pendente - porVir > 0 ? `faltam ${fmtN(c.pendente - porVir)} pacotes` : '')}${doca.length ? '' : '<p class="nada">Nenhum caminhão descarregando.</p>'}${lista('Ainda por descarregar', vindo.map((v) => [v, `<b>${fmtN(v.prev)}</b> pacotes · ${quando(v)}`]), `${fmtN(porVir)} pacotes`)}${lista('Já descarregados', c.feitos.map(pronto), c.naoChegou ? `${fmtN(c.naoChegou)} ${c.naoChegou === 1 ? 'expedido e não chegou' : 'expedidos e não chegaram'}` : '')}${lista('Recebidos fora do previsto', c.deFora.slice(0, 6).map(deFora), c.deFora.length > 6 ? `as maiores de ${fmtN(c.deFora.length)}; a lista inteira está na TV` : '', c.fora)}</div>` + pe({ em: F.recebidos && F.recebidos.em ? F.recebidos.em : F.bipes.em, erro: F.planilha.erro }, `pacotes de ${dm(hoje)}, das 22h às 22h, cada um uma vez, pela digitalização de descarga do JMS`));
    const atras = vem.concat(depois).filter((v) => v.atrasado).length, semPos = vem.concat(depois).filter((v) => v.sinal === null || v.sinal > R.SINAL_VELHO_MIN).length;
    por(mapa, `<div class="ns">${num(n(vem.length), 'a caminho', depois.length ? `mais ${fmtN(depois.length)} com carga de outro dia` : 'com carga do dia')}${num(n(atras), atras === 1 ? 'atrasado' : 'atrasados', '', atras ? 'ruim' : '')}${num(espT ? '—' : n(semPos), 'sem sinal recente')}</div><p class="lin">${px ? `<b>${horaV(px.eta.h, agora)}</b> <span>próximo: ${esc(nomeV(px))} · ${esc(px.id)} · ${esc(px.eta.f === 'distância' ? 'pela distância' : px.eta.f)}</span>` : `<span>${espT ? 'Lendo a posição dos caminhões…' : 'Sem previsão pela frente.'}</span>`}</p>` + pe({ em: F.techis.em, erro: F.techis.erro, lendo: espT ? 'lendo…' : '' }, 'posição da Techis'));
    por(fila, `<div class="ns">${num(n(f.length), f.length === 1 ? 'caminhão esperando' : 'caminhões esperando')}${num(n(f.reduce((s, v) => s + v.prev, 0)), 'pacotes')}${num(antigo ? span(R.entre(antigo, agora)) : '—', 'maior espera', '', antigo && R.entre(antigo, agora) > R.SLA_MIN ? 'ruim' : '')}</div><p class="lin">${f.length ? `<b>${esc(nomeV(f[0]))}</b> <span>é o próximo, pela ordem de chegada · ${esc(f[0].id)}${f[0].placas.length ? ' · ' + esc(f[0].placas.join(' · ')) : ''}</span>` : `<span>${espT ? 'Lendo quem já chegou…' : 'Ninguém esperando: todo caminhão que chegou já foi deslacrado.' + (px ? ` O próximo é <b>${esc(nomeV(px))}</b>, previsto para ${horaV(px.eta.h, agora)}.` : '')}</span>`}${f.some((v) => H.pego(v.ponto)) ? ` <b class="mau">${plural(f.filter((v) => H.pego(v.ponto)).length, 'check-in feito', 'check-ins feitos')} antes de chegar</b>` : ''}</p>` + pe({ em: F.jms.em, erro: '' }, 'JMS, Techis e controle de pátio'));
    const Q = C.ordem() || {}, o = O.calcular(R.juntar(C.dados(), agora, null, true), Q, agora, C.ler('ordem', {}), C.prioridades()), t = o.patio[0], lendo = !F.cargas.em && !F.cargas.erro, erro = F.saidas.erro || F.linhas.erro || F.cargas.erro, pac = o.todos.reduce((s, y) => s + O.pacotes(y), 0), partes = [[o.feito.length, 'já descarregado', 'já descarregados'], [o.doca.length, 'descarregando', 'descarregando'], [o.patio.length, 'no pátio', 'no pátio'], [o.caminho.length, 'a caminho', 'a caminho'], [o.previsto.length, 'ainda na origem', 'ainda na origem']].filter(([q]) => q).map(([q, um, varios]) => `${fmtN(q)} ${q === 1 ? um : varios}`);
    por(ordem, `<div class="ns">${num(n(o.todos.length), o.todos.length === 1 ? 'veículo do dia' : 'veículos do dia', o.conta.adiantado ? plural(o.conta.adiantado, 'adiantado', 'adiantados') : o.conta.atrasado ? o.conta.atrasado + ' de dia anterior' : '')}${num(n(o.patio.length), 'no pátio, para descarregar')}${num(n(pac), 'pacotes', o.todos.some((y) => y.lida) ? 'pela carga do JMS' : 'pela planilha')}</div><p class="lin"><span>${partes.join(' + ')}.</span></p><p class="lin">${t ? `<b>${esc(nomeV(t.v))}</b> <span>é o primeiro a descarregar, pelo horário ideal da carga · ${esc(t.v.id)}${t.prazo ? ' · tem carga para sair até ' + horaV(t.prazo.t, agora) : ''}</span>` : '<span>Ninguém esperando no pátio.</span>'}</p>` + pe({ em: F.cargas.em || F.jms.em, erro, lendo: lendo ? 'lendo a carga dos caminhões…' : '' }, 'carga e saídas pelo JMS'));
  }
  /** os caminhões do dia, um a um no lugar certo: a mesma conta na TV, na Gestão, na Composição e aqui. Quem o plano punha hoje e foi descarregado antes das 22h é do dia anterior, mas está no plano da Curva: por isso aparece */
  function quemSao(c) {
    const t = c.tipos, p = [t.plano && plural(t.plano, 'planejado', 'planejados') + ' para hoje', t.adiantado && plural(t.adiantado, 'adiantado', 'adiantados') + ' de outro dia', t.atrasado && plural(t.atrasado, 'atrasado', 'atrasados') + ' de dia anterior', t.aqui && t.aqui + ' sem plano'].filter(Boolean), a = c.antesDoDia;
    return `<p class="lin"><span><b>${plural(c.doDia.length, 'caminhão', 'caminhões')}</b> = ${p.join(' + ') || 'nenhum'}.${a.length ? ` ${a.length === 1 ? 'Mais 1 do plano de hoje já tinha sido descarregado' : `Mais ${a.length} do plano de hoje já tinham sido descarregados`} antes das 22h: ${a.slice(0, 4).map((v) => esc(nomeV(v)) + ' ' + esc(v.id)).join(', ')}${a.length > 4 ? '…' : ''}.` : ''}</span></p>`;
  }
  let todosAl = false; const estreita = matchMedia('(max-width:899px)');
  function quadroAtencao(l, agora, hoje, r) {
    const out = [], duracoes = (d) => d.replace(/\{(\d+)\}/g, (_, m) => span(Number(m)));
    if (r) for (const x of [...r.alerta, ...r.vencido]) out.push({ sev: 1, ic: x.sit.fase === 'alerta' ? '⏰' : '📦', id: x.t.id, ti: `${x.origem} · ${x.t.id}`, d: `${plural(x.pend, 'remessa', 'remessas')} sem descarga: ${x.sit.fase === 'alerta' ? `faltam ${span(Math.max(1, E.PRAZO_MIN - x.sit.min))} para as 5 h` : 'passou das 5 h'}`, h: '/expedido-n5qnad/?busca=' + encodeURIComponent(x.t.id) });
    if (l) for (const a of R.porVeiculo(R.alertas(l, hoje, hoje, agora))) { const v = l.find((x) => x.id === a.id), j = out.find((x) => x.id === a.id), h = v && v.pos ? '/tv-q7m4xk/?mapa=' + encodeURIComponent(a.id) : '/tv-q7m4xk/'; if (j) j.d += ' · ' + duracoes(a.d); else out.push({ sev: a.sev, ic: a.ic, id: a.id, ti: a.ti, d: duracoes(a.d), h }); }
    out.sort((a, b) => a.sev - b.sev); const u = out.filter((x) => x.sev === 1).length; $('atN').hidden = !out.length; $('atN').textContent = out.length; $('atN').title = u ? plural(u, 'urgente', 'urgentes') : '';
    const pode = l || r, max = todosAl ? out.length : estreita.matches ? 3 : Math.max(3, Math.floor((document.querySelector('#atencao .c').clientWidth + 10) / 340)); por(document.querySelector('#atencao .c'), out.length ? `<ul class="al">${out.slice(0, max).map((a) => `<li class="s${a.sev}"><a href="${a.h}">${Icone.de(a.ic)}<span><b>${esc(a.ti)}</b><small>${esc(a.d)}</small></span></a></li>`).join('')}</ul>${out.length > max ? `<button type="button" class="bt" data-al>Mostrar os ${out.length}</button>` : ''}` : nada(pode ? 'Nada pedindo atenção agora.' : 'Aparece quando o JMS ou a TV estiverem ligados.'));
  }
  function desenhar() {
    carga(); if (temToken() && !Tela.aberta()) return;   // nenhum número antes de tudo lido
    const V = S.tv, agora = C.agora(), hoje = R.diaOp(agora), l = V.est && C.dados() ? R.juntar(C.dados(), agora) : null, r = temToken() && S.exp.v.size ? resumoExp() : null, F = V.est && V.est.fontes;
    const x = l && R.agoraNoCge(l, hoje, C.prioridades()); quadrosTv(l, x, agora, hoje); quadroKpi(l, x, agora); quadroCurva(l, agora); quadroExp(r, l, x); quadroProd(l, x, hoje); quadroAtencao(l, agora, hoje, r); quadrosQual(); const e = T.estado(), li = (n, t, c) => `<li class="${c || ''}"><span><b>${n}</b> ${t}</span></li>`;
    const pl = F ? F.planilha : { em: S.plan.em > 1 ? S.plan.em : 0, erro: S.plan.erro }, fonte = (n, f, max) => (f.em && Date.now() - f.em < max ? li(n, hm(f.em) + (f.aviso ? ', ' + esc(f.aviso.replace('a planilha está ', '')) : ''), f.aviso ? 'ruim' : '') : f.erro ? li(n, f.em ? 'parada desde ' + hm(f.em) : 'não lida', 'ruim') : f.em ? li(n, 'parada desde ' + hm(f.em), 'ruim') : li(n, e !== 'ok' && !F ? 'espera o token' : 'lendo…', 'ler'));
    const lidoJms = Math.max(S.kpi.em, S.exp.em, F ? F.jms.em : 0); por($('fontes'), (e === 'ok' ? li('JMS', lidoJms ? hm(lidoJms) : 'lendo…', lidoJms ? '' : 'ler') : e === 'lendo' ? li('JMS', 'lendo…', 'ler') : li('JMS', e === 'falta' ? 'sem token' : 'token venceu', 'ruim')) + (S.plan.sem && !F ? li('Planilha', 'desligada', 'ruim') : fonte('Planilha', pl, 5 * MIN)) + (F ? fonte('Techis', F.techis, 5 * MIN) : ''));
    $('quando').textContent = new Date(Date.now() - 3 * 3600e3).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + ', ' + agora.slice(11, 16);
    const av = $('aviso'); av.hidden = e === 'ok' || e === 'lendo'; if (!av.hidden) por(av, `<span>${e === 'falta' ? 'O sistema está sem token do JMS. Basta uma pessoa colar: ele abre tudo para todos.' : 'O token do JMS venceu. Basta uma pessoa colar o novo: ele abre tudo para todos.'}</span><button type="button" class="bt" data-tk>Colar o token do JMS</button>`);
  }

  // ---------- módulos de indicadores: os números de cima de cada módulo, os mesmos da página dele ----------
  const QUAL = [...document.querySelectorAll('.m.mod')].map((e) => e.dataset.m), qual = {}, valor = (c) => { const d = (v, k) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: k, maximumFractionDigits: k }); return typeof c.v !== 'number' ? esc(c.v ?? '—') : c.u === 'r' ? 'R$ ' + d(c.v, 2) : c.u === 'p' ? d(100 * c.v, 1) + '%' : d(c.v, 0); };
  async function lerQual() {
    const l = QUAL.filter((n) => { const g = qual[n] || (qual[n] = { em: 0 }); return Date.now() - g.em >= (g.d && g.d.pronta ? 30e3 : 10e3); }); if (!l.length) return; for (const n of l) qual[n].em = Date.now();
    try { const r = await fetch('/api/resumos?de=' + l.join(), { headers: { authToken: 'sistema' }, cache: 'no-store' }), o = await r.json(); if (!r.ok) throw new Error(o.erro || 'erro ' + r.status); for (const n of l) { const g = qual[n], j = o[n] || {}; if (j.pronta || !(g.d && g.d.pronta)) g.d = j; g.erro = j.erro || ''; } } catch (e) { for (const n of l) qual[n].erro = e.message; }
    quadrosQual();
  }
  function quadrosQual() {
    for (const n of QUAL) { const g = qual[n] || {}, d = g.d; por(corpo(n), !temToken() ? semToken() : d && d.pronta ? `<div class="ns">${d.cards.slice(0, 4).map((c) => num(valor(c), esc(c.t), esc(c.s || ''), c.tom === 'mau' ? 'ruim' : '')).join('')}</div>${pe({ em: Date.parse(d.lidoEm.replace(' ', 'T') + '-03:00'), erro: '' }, esc(d.frase))}` : nada(g.erro ? 'Não leu: ' + esc(g.erro) : `Cruzando dados${d && d.de > 1 ? `: ${d.feito} de ${d.de} ${d.passos ? 'etapas' : 'dias'}` : ''}…`)); }
  }

  // ---------- ciclo ----------
  let rodando = false, forcar = false;
  const descansou = (o) => !o.tentou || Date.now() - o.tentou > MIN;
  async function ler() {
    if (!temToken()) return; if (!S.guardado) { S.guardado = true; await G.uma('enc').then((e) => { S.exp.enc = e || {}; }).catch(() => {}); }
    desenhar(); S.plan.pedido = forcar || Date.now() - S.plan.em > DEPOIS.plan ? lerPlanilha().then(desenhar) : null;   // junto com o resto: só a leitura feita por este aparelho espera por ela
    // página recém-aberta (sem a Techis ou sem a conferência nesta memória): lê já, mesmo que outra tenha lido há menos de 2 minutos
    await Promise.all([S.plan.pedido,
      (forcar || S.kpi.so || ((Date.now() - S.kpi.em > DEPOIS.kpi || !S.kpi.techis.em) && descansou(S.kpi))) && sozinho('kpi', lerKpi),
      (forcar || S.exp.so || ((!S.exp.conferiu || (Date.now() - S.exp.em > DEPOIS.exp && Date.now() - S.exp.lendoEm > 2 * MIN)) && descansou(S.exp))) && sozinho('exp', lerExp)
    ]);
  }
  const primeira = () => !!S.tv.est && Object.values(S.tv.est.fontes).some((f) => !f.em && !f.erro && f.lendo);   // o servidor acabou de subir: pergunta mais vezes até a primeira leitura chegar
  async function ciclo() {
    if (document.hidden && !forcar) return;
    if (forcar || Date.now() - S.tv.em > (S.tv.status === 200 ? (primeira() ? 3e3 : DEPOIS.tv) : S.tv.status === -1 ? 0 : MIN)) lerTv().then(desenhar);
    if (temToken() && (forcar || S.curva.dia !== hojeKpi() || Date.now() - (S.curva.tentou || 0) > DEPOIS.curva) && !(S.curva.erro && !forcar && Date.now() - (S.curva.tentou || 0) < 15e3)) lerCurva();
    if (temToken() && (forcar || Date.now() - prod.em > (prod.so ? 4e3 : 30e3))) lerProd(); if (temToken()) lerQual(); if (rodando) return; rodando = true; $('atualizar').disabled = true; try { await ler(); } catch (_) { /* o quadro e o menu já dizem que falta o token */ } finally { rodando = forcar = false; $('atualizar').disabled = false; desenhar(); }
  }
  $('atualizar').onclick = () => { forcar = true; ciclo(); };
  document.addEventListener('click', (e) => { if (e.target.closest('[data-tk]')) window.Menu.abrirToken(); if (e.target.closest('[data-al]')) { todosAl = true; desenhar(); } });
  T.aoMudar(async () => { S.curva.tentou = 0; S.curva.erro = ''; S.plan.em = S.kpi.tentou = S.exp.tentou = S.tv.em = 0; if (S.tv.status !== 200) S.tv.status = -1; S.kpi.erro = S.exp.erro = ''; if (!T.ler()) { S.kpi.v.clear(); S.kpi.em = 0; S.kpi.guardou = S.guardado = false; } desenhar(); ciclo(); }); T.aoEstado(desenhar);
  X.aoMudar(desenhar);
  // outra aba terminou de ler: aproveita na hora
  addEventListener('storage', (e) => { if (e.key === HOJE_EM && S.kpi.guardou && !S.kpi.lendo) guardadasKpi().then(desenhar, () => {}); if (/^tv\.prior$/.test(e.key || '')) desenhar(); });
  G.ouvir((c) => { if ('lendoEm' in c) S.exp.lendoEm = c.lendoEm; if (c.enc) { S.exp.enc = c.enc; desenhar(); } if (c.lidoEm && !S.exp.lendo && !S.exp.leve) guardadosExp().then(desenhar, () => {}); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ciclo(); });
  Tela.espera(['tv', 'kpi', 'curva', 'exp', 'prod']); addEventListener('carga:aberta', () => setTimeout(desenhar));
  (async () => {
    desenhar(); ciclo(); setInterval(ciclo, 5e3);
  })();
})();
