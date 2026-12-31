'use strict';
/* Expedido e Não Chegou (tela). Regra em core.js. É a tela da extensão; mudou só o que uma página não tem: o token vem de tokenjms.js (vale para as páginas
   deste endereço), o que falta só conta como "não chegou" quando o veículo fecha (core.js), a leitura passa pelo servidor da página e gravação, voz e notificação ficam em navegador.js. Somente leitura no JMS. */
(function () {
  const E = window.ENC, $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (n) => (n == null ? '—' : Number(n).toLocaleString('pt-BR'));
  const hora = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16) : '—');
  const dur = (m) => (m == null ? '—' : Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0'));
  const hoje = () => E.diaOp(E.agoraBR());   // dia da operação: vira às 22:00
  const dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const ROTULO = { vencido: 'Tempo esgotado', alerta: 'Pré-alerta 4h30', prazo: 'Em descarga', concluido: 'Concluído com falta', transito: 'Sem deslacre', enc: 'ENC marcado', ok: 'Recebido completo' };
  const rotulo = (k, dir) => (dir === 'sai' && k === 'vencido' ? 'Passou de 5 h' : ROTULO[k]);   // na saída não há prazo a cumprir: as 5 h só fecham a conta
  const ORDEM = { alerta: 0, vencido: 1, concluido: 2, prazo: 3, enc: 4, transito: 5, ok: 6 };
  const cartoes = matchMedia('(max-width:900px)');   // celular e tablet: cada veículo é um cartão
  const CICLO = 30e3, PARALELO = 3;
  const S = { aba: 'chega', cache: new Map(), ids: [], lendo: false, vez: 0, prog: 0, msg: '', erro: '', lidoEm: 0, avisados: {}, enc: {}, tocando: [], fimAlerta: 0, prazo: {}, vendo: null, voz: true, forcar: 0, listou: false, novos: new Set(), plan: {}, planErro: '', mostra: 30, sabe: new Map(), conferindo: 0, lanc: null, abertos: new Set(), acha: { q: '', ids: [] } };

  // ---------- JMS (somente consulta) ----------
  class SemSessao extends Error {}
  const salvo = async () => TokenJms.ler();
  async function api(caminho, rota, { q, corpo } = {}, teste) {
    const tk = teste || ((await salvo()) || {}).valor;
    if (!tk) throw new SemSessao('falta o token do JMS');
    let ultimo = '';
    for (let t = 0; t < 3; t++) {
      if (t) await new Promise((r) => setTimeout(r, 2000 * t));
      try {
        const init = { method: corpo ? 'POST' : 'GET', credentials: 'omit', signal: AbortSignal.timeout(120000), headers: { authToken: tk, 'Content-Type': 'application/json' } };   // a rota e a origem que o JMS exige são postas pelo servidor
        if (corpo) init.body = JSON.stringify(corpo);
        const r = await fetch('/api/jms/' + caminho + (q ? '?' + new URLSearchParams(q) : ''), init);
        const j = await r.json();
        if (r.status === 401 || r.status === 403 || j.code === 401 || (j.code !== 1 && /token|login|expir|登录/i.test(String(j.msg || '')))) { if (!teste) TokenJms.recusado(); throw new SemSessao('o JMS recusou o token: está vencido ou foi copiado incompleto'); }
        if (j.erro) { ultimo = j.erro; continue; }
        if (j.code !== 1) { ultimo = 'o JMS respondeu: ' + String(j.msg || '').slice(0, 120) + ' (código ' + j.code + ')'; continue; }
        if (!teste) TokenJms.valeu(); return j.data || {};
      } catch (e) {
        if (e instanceof SemSessao) throw e;
        ultimo = /failed to fetch|JSON/i.test(String(e)) ? 'o servidor da página não respondeu: confira a internet' : String((e && e.message) || e);
      }
    }
    throw new Error(ultimo);
  }

  // ---------- leitura ----------
  /** a viagem com o que a planilha do Feishu completa: deslacre e término da descarga, cada um só quando o JMS não tem */
  const completar = (t) => E.comPlanilha(E.daPlanilha(t, S.plan[t.id]));
  const lidas = () => S.ids.map((id) => (S.leve && !S.abertos.has(id) && S.leve.get(id)) || S.cache.get(id)).filter(Boolean).map((t) => { t.enc = S.enc[t.id] || 0; return completar(t); });
  const todas = () => lidas().map((t) => E.semExpurgo(E.comConferencia(t, S.sabe.get(t.id)), Expurgo.tem)).filter(Boolean);   // tudo o que foi lido, menos o desconsiderado: é o que alimenta o alerta
  // mesma regra em todas as telas (E.recorte); muda só o período: abas = De/Até, Painel = o dia de "Até", TV = hoje
  const corta = (de, ate) => todas().map((t) => E.recorte(t, de, ate, hoje())).filter(Boolean);
  const diaTela = () => (S.aba === 'tv' ? hoje() : $('ate').value);
  const viagens = () => (S.aba === 'painel' || S.aba === 'tv' ? corta(diaTela(), diaTela()) : corta($('de').value, $('ate').value));
  /* O PLANEJADO É O DA TV (pedido de 31/12/2026: "tem que bater o planejado com a TV, com os atrasados e adiantados; a quantidade recebida também"). O dia de hoje tem, além dos deslacrados, quem está no pátio, a caminho e na origem: a lista e a conta vêm do servidor, prontas (S.dia, tv.js: diaInteiro).
     Só o "expedido e não chegou" é desta tela, e é daqui que a TV o tira */
  const temHoje = () => !!S.dia && S.dia.c.d === hoje() && (S.aba === 'tv' || (diaTela() >= hoje() && (S.aba === 'painel' ? diaTela() : $('de').value) <= hoje())), soHoje = () => temHoje() && (S.aba === 'painel' || S.aba === 'tv' || $('de').value === hoje());
  /** quem é do dia e ainda não foi deslacrado: [{ id, o: origem, rota, plan, prev, falta, onde, tipo, turno, h, placa }] */
  const porVir = () => (temHoje() ? S.dia.vs.filter((v) => v[6] !== 'feito' && v[6] !== 'descg').map(([id, o, rota, plan, prev, falta, onde, tipo, turno, h, placa]) => ({ id, o, rota, plan, prev, falta, onde, tipo, turno, h, placa })) : []);
  /** a soma de um sentido, com tudo o que é do período: planejado = recebido + aberto (em descarga) + vir + falta (menos semVer, ainda em conferência) + semVer. Só hoje: são os números da conta do dia, os mesmos de todos os módulos */
  function soma(dir) {
    const s = E.somar(viagens(), dir); s.vir = 0; s.nVir = 0; s.planejado = s.carregado; s.nao = s.falta - s.semVer; s.veiculos = s.viagens; if (dir !== 'chega') return s;
    for (const v of porVir()) { s.vir += v.falta; s.nVir++; s.veiculos++; s.planejado += v.prev; s.recebido += v.prev - v.falta; }
    if (soHoje()) { const c = S.dia.c; Object.assign(s, { planejado: c.p, veiculos: c.v, recebido: c.e, aberto: c.x, vir: c.f, nao: c.n, semVer: c.c, bipado: c.r }); } return s;
  }
  const TIPO = { a: 'Adiantado', t: 'Atrasado', s: 'Sem plano' }, ONDE = { patio: 'No pátio', vem: 'A caminho', origem: 'Na origem' };
  /** adiantado ou atrasado em relação ao dia do plano, para quem é do dia de hoje */
  const doPlano = (tipo, plan) => (TIPO[tipo] ? `<small class="tp ${tipo}">${TIPO[tipo]}${plan ? ' · plano ' + dm(E.diaOp(plan)) : ''}</small>` : ''), planoDe = (id) => { const v = temHoje() && S.dia.vs.find((x) => x[0] === id.toUpperCase()); return v ? doPlano(v[7], v[3]) : ''; };
  let datasMexidas = false;   // sem escolha do usuário, as datas acompanham o dia atual
  const diaAtual = () => { if (!datasMexidas) $('de').value = $('ate').value = hoje(); };
  const botaoToken = async () => { $('token').hidden = !!(await salvo()) && !$('token').classList.contains('falta'); };
  /** uma vez só: a primeira tela não espera por isto, mas a leitura completa e a desta página sim */
  let guardado = null; const comGuardado = () => guardado || (guardado = carregar().catch(() => {}));
  async function carregar() {
    const g = await Guarda.tudo();
    const velhas = [], corte = E.somaDia(hoje(), -35);
    for (const k in g) if (k.startsWith('v:')) { if (g[k].v === E.VERSAO && String(g[k].saida).slice(0, 10) >= corte) S.cache.set(k.slice(2), g[k]); else velhas.push(k); }
    for (const k in g) if (k.startsWith('c:')) { if (S.cache.has(k.slice(2))) S.sabe.set(k.slice(2), g[k]); else velhas.push(k); }
    if (velhas.length) Guarda.apagar(velhas);   // regra antiga ou mais de 35 dias
    S.avisados = Object.fromEntries(Object.entries(g.avisados || {}).filter((x) => x[1] > Date.now() - 7 * 864e5)); S.enc = Object.fromEntries(Object.entries(g.enc || {}).filter((x) => x[1] > Date.now() - 35 * 864e5)); S.voz = g.voz !== false; S.prazo = g.regra === E.VERSAO ? g.prazo || {} : {}; if (!S.leve) S.ids = g.ids || []; S.marca = g.srv; S.plan = g.plan || {}; if (g.fins) Guarda.apagar(['fins']);
    if (g.regra !== E.VERSAO) Guarda.gravar({ regra: E.VERSAO, prazo: {} });
  }
  /** guarda o que faltava na primeira leitura depois do prazo: quem sumir da lista depois disso "chegou depois do prazo" */
  function marcarPrazo(t) {
    for (const x of E.linhas([completar(t)])) if (x.sit.fase === 'vencido' && !S.prazo[x.chave]) S.prazo[x.chave] = { em: t.lidoEm, itens: x.g.itens };
  }
  /** DESLACRE e TÉRMINO DESCARGA da planilha do Feishu, para o veículo que não os tem no JMS. Com falha, segue o que já tinha lido e avisa */
  const pedirPlanilha = async (tk) => { const r = await fetch('/api/planilha', { credentials: 'omit', signal: AbortSignal.timeout(120000), headers: { authToken: tk } }); return [r, await r.json()]; };
  async function lerPlanilha() {
    const tk = ((await salvo()) || {}).valor; if (!tk) return;
    try {
      const p = S.planVem || pedirPlanilha(tk); S.planVem = null; const [r, j] = await p;   // na abertura ela já foi pedida junto com os veículos
      if (r.status === 401) return;   // token recusado: a leitura do JMS já avisa
      if (j.erro || !j.linhas) throw new Error(j.erro || 'o servidor da página respondeu ' + r.status);
      if (j.expurgo !== undefined) Expurgo.daPlanilha(j.expurgo);
      const m = j.configurada ? ANREC.horarios(j.linhas) : new Map(), plan = {};
      for (const id of S.ids) { const x = m.get(id.toUpperCase()); if (x) plan[id] = x; }
      S.plan = plan; S.planErro = ''; Guarda.gravar({ plan });
    } catch (e) { S.planErro = 'planilha do Feishu não lida: deslacre e conclusão da descarga só pelo JMS'; }
    desenhar();
  }
  /** o que ficou sem bipe na viagem e o veículo já fechou: cada remessa é procurada no histórico do JMS. Primeiro o período da tela, depois hoje */
  let conferencia = false;
  async function conferir() {
    if (conferencia || !(await salvo())) return; conferencia = true; const kTela = chaveTela(), inteira = !S.novos.size && S.leu === kTela; S.totRem = 0; const tela = () => $('de').value + $('ate').value + TokenJms.estado(), era = tela(), h = hoje(), do1 = (de, ate) => lidas().map((t) => E.recorte(t, de, ate, h)).filter(Boolean); let pintou = Date.now();
    try {
      for (const viagens of [do1($('de').value, $('ate').value), do1(h, h)]) await E.conferir({ viagens, sabe: S.sabe, vale: () => era === tela(), gravar: (id, c) => Guarda.gravar({ ['c:' + id]: c }), pedir: async (base, l) => {
        const r = await fetch('/api/chegou', { method: 'POST', credentials: 'omit', signal: AbortSignal.timeout(120000), headers: { authToken: ((await salvo()) || {}).valor, 'Content-Type': 'application/json' }, body: JSON.stringify({ base, l }) }), j = await r.json();
        if (r.status === 401) throw Object.assign(new SemSessao('o JMS recusou o token'), { semSessao: true }); if (!r.ok) throw new Error(j.erro); return j.r;
      }, avancou: (n) => { S.conferindo = n; S.totRem = Math.max(S.totRem || 0, n); if (Date.now() - pintou > 1500 || !n) { pintou = Date.now(); avisar(); desenhar(); } } });
    } catch (_) { /* sem token: a leitura das viagens já avisa */ } finally { conferencia = false; S.conferindo = 0; if (inteira && kTela === chaveTela()) S.conferiu = kTela; else if (!S.lendo && !S.novos.size && S.aberta !== chaveTela()) setTimeout(conferir, 300); avisar(); desenhar(); if (era !== tela()) conferir(); }
  }
  // ---------- tela de carregamento: só abre com a lista, os veículos do período e as remessas que faltam conferidas ----------
  const chaveTela = () => $('de').value + '|' + $('ate').value;
  function carga() {
    const k = chaveTela(); if (S.aberta === k) return; const lista = S.leu === k, tot = lista ? S.totVeic : 1, faz = lista ? tot - S.novos.size : 0, n = S.totRem || 0, conf = S.conferiu === k && !conferencia;
    const pronto = lista && !S.novos.size && conf && !S.erro, erro = S.erro && !$('token').classList.contains('falta') ? S.erro : '';
    if (!pronto && window.Carga.aberta()) { const [a, b] = (S.aberta || k).split('|'); window.Carga.cobrir('exp'); if (S.aberta) window.Carga.voltar('Voltar para ' + (a === b ? a.split('-').reverse().join('/') : a.split('-').reverse().slice(0, 2).join('/') + ' a ' + b.split('-').reverse().slice(0, 2).join('/')), () => { $('de').value = a; $('ate').value = b; window.Carga.por('exp', [], true); desenhar(); ler(true); }); }   // já estava lido: abre na hora e confere por trás
    window.Carga.por('exp', [{ n: 'Lista de veículos no JMS', feito: lista ? 1 : 0, de: 1, erro: erro }, { n: 'Remessas de cada veículo no JMS', feito: faz, de: Math.max(1, tot), nota: lista ? '' : 'na fila', erro: S.falhou ? nf(S.falhou) + ' não lidos: tentando de novo' : '' }, { n: 'Remessas que faltam, procuradas uma a uma no JMS', feito: conf ? 1 : n ? n - S.conferindo : 0, de: conf ? 1 : n || 1, nota: n ? '' : 'na fila' }], pronto);
    if (pronto) S.aberta = k;
  }
  /** hoje vem pronto do servidor, que lê para todos a cada 30 segundos (as remessas que faltam já procuradas). Outro período, ou sem o servidor, é lido por esta página */
  async function doServidor() {
    if (soTotais()) {   // os totais de cada veículo já contados, em poucos KB. As listas são 4 MB, e cada veículo relido mandava a dele de novo: agora só vem a de quem alguém abre (30/12/2026)
      const x = await (ehHoje() ? window.Prontos.leve() : window.Prontos.leve($('de').value, $('ate').value)); if (x && x.espera) { S.semLeve = 0; return primeiraLeitura(x.j); }
      if (!x && (S.semLeve = (S.semLeve || 0) + 1) < 6) { S.msg = 'o servidor não respondeu; tento de novo'; return 'espera'; }   // as listas inteiras são 4 MB: só se ele não responder mesmo
      S.semLeve = 0;
      if (x && x.v) { const era = S.leve || new Map(); S.leve = x.v; doDia(x.j); await Promise.all([...S.abertos].filter((id) => JSON.stringify(era.get(id)) !== JSON.stringify(x.v.get(id))).map((id) => abrirLista(id).catch(() => {}))); if (S.vendo && $('ver').open) ver(S.vendo); await procurar(true); return 'leve'; }
    }
    await comGuardado(); const o = { v: S.cache, sabe: S.sabe, prazo: S.prazo, marca: S.marca }, x = await window.Prontos.exp(o); if (!x) { S.leve = null; return ''; } S.marca = o.marca; if (x.espera) return primeiraLeitura(x.j); S.leve = null;
    if (S.vendo && $('ver').open) setTimeout(() => ver(S.vendo));
    S.ids = x.j.ids; S.falhou = x.j.faltas; S.lidoEm = x.j.em; S.lanc = x.j.lanc; if ($('de').value !== hoje() || $('ate').value !== hoje()) return ''; doDia(x.j); return 'ok';
  }
  /** o servidor ainda está na primeira leitura: mostra o andamento dele */
  function primeiraLeitura({ listou, lidas: [f, n], confere: [falta, tot] }) { S.listou = listou; S.leu = listou ? chaveTela() : ''; S.totVeic = n; S.novos = new Set(Array(n - f).keys()); S.totRem = tot; S.conferindo = falta; return 'espera'; }
  /** a tela de hoje vive dos totais, sem as listas. Os pacotes que este aparelho desconsiderou, o servidor desconta; se forem demais para uma pergunta, vêm as listas inteiras */
  const codigo = () => { const q = $('busca').value.trim().toUpperCase(); return /^(BR)?\d{7,20}$/.test(q) ? q : ''; }, ehHoje = () => $('de').value === hoje() && $('ate').value === hoje();
  /** o servidor lê para todos até 16 dias seguidos, dos últimos 35 */
  const soTotais = () => window.Prontos.meus().length <= 200 && $('ate').value <= hoje() && E.somaDia($('de').value, 16) > $('ate').value && $('de').value >= E.somaDia(hoje(), -35);
  const aberto = () => String(S.vendo || '').split('|')[0];
  /** as remessas de um veículo, do servidor; ele passa a ser mostrado por elas */
  async function abrirLista(id) { if (S.leve && S.leve.has(id)) { if (!(await window.Prontos.exp1({ v: S.cache, sabe: S.sabe, prazo: S.prazo }, id))) throw new Error('a lista deste veículo ainda não chegou; tente de novo em instantes'); S.abertos.add(id); } }
  /** de volta aos totais: fica aberta só a lista que está na tela, ou a que tem a remessa procurada */
  const fecharListas = () => { const fica = new Set([$('ver').open ? aberto() : '', ...(S.acha.q && S.acha.q === codigo() ? S.acha.ids : [])]); for (const id of S.abertos) if (!fica.has(id)) S.abertos.delete(id); };
  /** remessa ou lote no campo de busca: o servidor diz em que veículos está, e só a lista deles vem */
  async function procurar(deNovo) {
    const q = codigo(); if (!S.leve || !q) { if (S.acha.q) { S.acha = { q: '', ids: [] }; fecharListas(); } return; } if (!deNovo && S.acha.q === q) return;
    const l = await (ehHoje() ? window.Prontos.acha(q) : window.Prontos.acha(q, $('de').value, $('ate').value)); if (!l || q !== codigo()) return; const ids = l.slice(0, 12); await Promise.all(ids.filter((id) => !S.abertos.has(id)).map((id) => abrirLista(id).catch(() => {}))); if (q !== codigo()) return; S.acha = { q, ids }; fecharListas(); if (S.aba !== 'painel' && S.aba !== 'tv') lista();
  }
  /** as listas de todos os que têm falta, para a planilha: três por vez */
  async function abrirListas() { const fila = [...new Set(['chega', 'sai'].flatMap((d) => veiculos(d)).filter((v) => v.t.leve && v.c.falta).map((v) => v.t.id))]; await Promise.all([1, 2, 3].map(async () => { while (fila.length) await abrirLista(fila.shift()); })); }
  /** o dia de hoje está inteiro, como o servidor o leu */
  function doDia(j) {
    S.dia = j.dia || null;
    S.ids = j.ids; S.falhou = j.faltas; S.lidoEm = j.em; S.lanc = j.lanc; if (!conferencia) S.conferindo = j.confere[0]; const k = chaveTela(); S.listou = true; S.novos = new Set(); S.totVeic = 0; S.leu = S.conferiu = k; S.erro = ''; S.msg = j.faltas ? j.faltas + (j.faltas === 1 ? ' veículo não lido; tento de novo' : ' veículos não lidos; tento de novo') : '';
  }
  async function ler(tudo) {
    if (TokenJms.estado() === 'lendo') await TokenJms.conferir();   // primeira vez neste aparelho: o servidor diz se o sistema já tem token
    if (S.lendo && !tudo) return;
    diaAtual();
    const vez = ++S.vez, vale = () => vez === S.vez;
    if (!tudo && await salvo()) {
      S.lendo = true; if (S.aberta !== chaveTela()) { S.prog = 0.03; S.msg = 'lendo a lista de viagens…'; desenhar(); } if (!S.pediuPlan) { S.pediuPlan = true; S.planVem = pedirPlanilha((await salvo()).valor); S.planVem.catch(() => {}); } const r = await doServidor(); if (!vale()) return;
      if (r) { S.lendo = false; S.prog = 0; if (r === 'ok' || r === 'leve') { await lerPlanilha(); if (!vale()) return; avisar(); } desenhar(); if (r === 'espera') S.planVem = null; if (r === 'espera') setTimeout(() => { if (vale()) ler(); }, 3e3); return; }
    }
    // lê 6 dias antes do período (há viagem que leva quase 4 dias até o deslacre) e sempre os últimos dias, para o alerta não parar
    await comGuardado(); if (!vale()) return; const cal = E.agoraBR().slice(0, 10), ateCal = $('ate').value;
    let faixas = [[E.somaDia($('de').value, -7), ateCal < cal ? ateCal : cal], [E.somaDia(cal, -6), cal]].sort();
    if (faixas[1][0] <= E.somaDia(faixas[0][1], 1)) faixas = [[faixas[0][0], faixas[0][1] > faixas[1][1] ? faixas[0][1] : faixas[1][1]]];
    const kTela = chaveTela(); if (S.aberta !== kTela) { S.conferiu = ''; S.totRem = 0; }
    S.lendo = true; S.erro = ''; S.prog = 0.03; S.msg = 'lendo a lista de viagens…'; desenhar();
    if (tudo) S.forcar = Date.now();
    if (await salvo()) Guarda.gravar({ lendoEm: Date.now() }).catch(() => {});   // a página principal não lê junto
    let falhas = 0, resta = 0;
    try {
      const achadas = new Map();
      for (const [a, b] of faixas) for (const v of await E.listar(api, a, b)) achadas.set(v.id, v);
      const lista = [...achadas.values()]; if (!vale()) return;
      S.ids = lista.map((v) => v.id); lerPlanilha();
      for (const v of lista) v.deslPlan = E.deslDaPlanilha(S.plan[v.id]);
      const ordem = new Map(lista.map((v) => [v.id, E.prioridade(v, $('de').value, $('ate').value, hoje())]));
      const fila = lista.filter((v) => { if (ordem.get(v.id) === null) return false; const t = S.cache.get(v.id); return E.precisaReler(t && completar(t), v) || E.msBR(t.lidoEm) < S.forcar - 1000; });
      const limite = Date.now() + 100e3;   // lê em fatias: a cada 100 s volta à lista de viagens, com o prazo correndo na frente
      const total = fila.length; let feitas = 0, inteiro = false;
      S.novos = new Set(fila.filter((v) => ordem.get(v.id) < 3 && !S.cache.has(v.id)).map((v) => v.id)); S.listou = true; if (S.leu !== kTela) { S.leu = kTela; S.totVeic = S.novos.size; } desenhar();   // enquanto não zera, a tela avisa que o número é parcial
      // primeiro o que corre o prazo e o que foi deslacrado no período; depois as viagens mais novas
      const peso = (v) => { const t = S.cache.get(v.id); return t && E.linhas([completar(t)]).some((x) => x.sit.fase === 'prazo' || x.sit.fase === 'alerta') ? 0 : ordem.get(v.id); };
      fila.sort((a, b) => peso(a) - peso(b) || String(b.r.actualDepartureTime || b.r.plannedDepartureTime).localeCompare(String(a.r.actualDepartureTime || a.r.plannedDepartureTime)));
      await Promise.all(Array.from({ length: PARALELO }, async () => {
        while (fila.length && vale() && Date.now() < limite) {
          const v = fila.shift();
          try {
            const t = await E.ler(api, v, S.cache.get(v.id)); S.cache.set(v.id, t); S.novos.delete(v.id); marcarPrazo(t);
            await Guarda.gravar({ ['v:' + v.id]: t });
          } catch (e) { if (e instanceof SemSessao) throw e; falhas++; }
          feitas++; if (!vale()) return;
          S.prog = 0.1 + 0.9 * feitas / total; S.msg = 'lendo os veículos: ' + nf(feitas) + ' de ' + nf(total);
          if (feitas % 4 === 0 || !S.novos.size !== inteiro) { inteiro = !S.novos.size; avisar(); desenhar(); } else andamento();
        }
      }));
      if (!vale()) return;
      resta = feitas > falhas ? fila.length : 0; S.falhou = falhas; if (falhas && S.novos.size && !resta && (S.voltas = (S.voltas || 0) + 1) < 3) resta = falhas; else if (!resta) { S.voltas = 0; if (falhas) S.novos.clear(); }   // três tentativas; depois abre dizendo quantos faltaram
      S.lidoEm = Date.now(); S.msg = resta ? 'faltam ' + nf(resta) + ' veículos do período' : falhas ? falhas + (falhas === 1 ? ' veículo não lido; tento de novo' : ' veículos não lidos; tento de novo') : '';
      await Guarda.gravar({ ids: S.ids, prazo: S.prazo, lidoEm: Date.now() });
      avisar();
    } catch (e) { if (!vale()) return; S.vez++; S.erro = String((e && e.message) || e); S.msg = ''; S.lidoEm = Date.now(); Guarda.gravar({ lendoEm: 0 }).catch(() => {}); if (e instanceof SemSessao) $('token').classList.add('falta'); botaoToken(); }
    S.lendo = false; S.prog = 0; desenhar(); if (!S.erro) conferir();
    if (resta) setTimeout(() => ler(), 500);
  }

  // ---------- avisos 4h30 e 5h (só no que chega no CGE) ----------
  const soletra = (s) => String(s).split('').join(' ');
  const fraseDe = (x, k) => (k === 'alerta' ? 'Atenção. Faltam ' + Math.max(1, E.PRAZO_MIN - x.sit.min) + ' minutos para vencer o prazo. ' : 'Prazo vencido. Expedido e não chegou. ') +
    'Rota ' + (x.t.nome || x.origem + ' para C G E').replace(/[-_>→]+/g, ' ') + '. I D ' + soletra(x.t.id) + '. ' + x.pend + ' remessas sem descarga.';
  function botaoVoz() { $('voz').innerHTML = S.voz ? Icone('som') + 'Som da TV ligado' : Icone('mudo') + 'Som da TV desligado'; }
  // sirene gerada no próprio navegador (sem arquivo de áudio)
  let audio = null;
  function sirene(vencido) {
    try {
      audio = audio || new AudioContext(); if (audio.state === 'suspended') audio.resume();
      const notas = vencido ? [960, 640, 960, 640, 960, 640] : [880, 880, 880], passo = vencido ? 0.28 : 0.35;
      notas.forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * passo;
        o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + passo * 0.8);
        o.connect(g).connect(audio.destination); o.start(t); o.stop(t + passo);
      });
    } catch (e) { /* sem áudio: a voz e a notificação continuam */ }
  }
  const DURA = 30e3;          // cada alerta: 30 s de sirene e voz, depois some sozinho (pré-alerta uma vez, tempo esgotado uma vez)
  const DURA_VENCIDO = 360;   // ao abrir a tela, só avisa o esgotado de até 1 h atrás
  /** chegadas que pedem ação agora: pré-alerta e tempo esgotado há pouco */
  const emAlerta = () => E.linhas(todas()).filter((x) => x.dir === 'chega' && x.pend && (x.sit.fase === 'alerta' || (x.sit.fase === 'vencido' && x.sit.min <= DURA_VENCIDO)))
    .sort((a, b) => (a.sit.fase === b.sit.fase ? (a.sit.fase === 'alerta' ? b.sit.min - a.sit.min : a.sit.min - b.sit.min) : a.sit.fase === 'alerta' ? -1 : 1));
  const idAlerta = (x) => x.chave + '|' + x.sit.fase;
  const comSom = () => S.voz && S.aba === 'tv';   // o som sai só do Painel de TV; no gerencial o alerta é só visual
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  /** os que estão no quadro agora */
  const noAr = () => (Date.now() < S.fimAlerta ? emAlerta().filter((x) => S.tocando.includes(idAlerta(x))) : []);
  const vistos = {};   // o aviso espera o veículo ser conferido no JMS, para não falar um número que ainda vai baixar. No máximo 3 min: sem resposta, avisa com o que tem
  const conferido = (x) => !E.contar(x.g).semVer || Date.now() - (vistos[idAlerta(x)] = vistos[idAlerta(x)] || Date.now()) > 180e3;
  function avisar() {
    const agora = Date.now(), novos = emAlerta().filter((x) => !S.avisados[idAlerta(x)] && conferido(x));
    if (!novos.length) return;
    S.tocando = noAr().concat(novos).map(idAlerta);
    S.fimAlerta = agora + Math.max(DURA, 10e3 * S.tocando.length);   // muitos de uma vez: tempo para falar todos
    for (const x of novos) {
      const id = idAlerta(x), k = x.sit.fase; S.avisados[id] = agora;
      Aviso.mostrar(id, (k === 'alerta' ? 'PRÉ-ALERTA 4h30 · ' : 'TEMPO ESGOTADO · ') + (x.t.placa || x.t.id),
        nf(x.pend) + ' remessas sem descarga. ' + x.origem + ' → CGE. ID ' + x.t.id + '. Deslacre ' + hora(x.g.deslacre) + '.');
    }
    Guarda.gravar({ avisados: S.avisados });
    quadroAlertas(); soar();
  }
  let soando = false;
  /** sirene, voz do primeiro, sirene, voz do segundo… até acabar o tempo */
  async function soar() {
    if (soando) return;
    soando = true;
    let vez = 0, fala = 12e3;
    for (let l; (l = noAr()).length;) {
      if (comSom()) sirene(l.some((x) => x.sit.fase === 'vencido'));
      await espera(1900);
      l = noAr();
      if (!comSom() || !l.length || (vez && S.fimAlerta - Date.now() < fala)) continue;   // não começa uma frase que seria cortada no meio
      const x = l[vez++ % l.length], t0 = Date.now();
      await Promise.race([Voz.falar(fraseDe(x, x.sit.fase)), espera(Math.max(0, S.fimAlerta - t0))]);
      fala = Date.now() - t0 + 500;
    }
    soando = false; encerrar(S.tocando);
  }
  /** para o som e tira do quadro e da área de notificações */
  function encerrar(ids) {
    ids = ids.slice(); S.tocando = S.tocando.filter((id) => !ids.includes(id));
    for (const id of ids) Aviso.fechar(id);
    if (comSom()) Voz.parar();   // a voz é uma só no Chrome: o gerencial não pode calar a TV aberta em outra aba
    quadroAlertas();
  }
  /** quadro no topo (na TV, por cima da tela), com o cronômetro de cada um; só existe enquanto o alerta toca */
  function quadroAlertas() {
    const l = noAr();
    $('alertas').className = l.length ? 'soando' : '';
    $('alertas').innerHTML = !l.length ? '' : `<div class="alT"><b>${Icone('alerta')} ${nf(l.length)} ${l.length === 1 ? 'veículo pede' : 'veículos pedem'} ação no recebimento</b><button type="button" data-ciente="*">${l.length > 1 ? 'Ciente de todos' : 'Ciente'}</button></div>` +
      l.slice(0, 6).map((x) => `<div class="al ${x.sit.fase}"><span class="alF">${x.sit.fase === 'alerta' ? 'PRÉ-ALERTA' : 'TEMPO ESGOTADO'}</span><span class="alC" data-fim="${fimDoPrazo(x)}"></span>
        <span class="alI"><b>${esc(x.t.placa || '—')}</b> · ${esc(x.origem)} → CGE · ID ${esc(x.t.id)} · <b>${nf(x.pend)}</b> remessas</span>${l.length > 1 ? `<button type="button" data-ciente="${esc(idAlerta(x))}">Ciente</button>` : '<span></span>'}</div>`).join('') +
      (l.length > 6 ? `<div>e mais ${nf(l.length - 6)} na lista</div>` : '');
    document.title = (l.length ? '(' + l.length + ') ' : '') + 'Expedido e Não Chegou · CGE';
    tique();
  }

  // ---------- tela ----------
  /** um item por veículo (viagem × sentido); os destinos da mesma viagem ficam em `g` */
  function veiculos(dir) {
    const m = new Map();
    for (const x of E.linhas(viagens())) {
      if (x.dir !== dir) continue;
      const k = x.t.id + '|' + dir;
      if (!m.has(k)) m.set(k, { k, t: x.t, p: x.p, dir, c: E.conta(x.t, x.p), ls: [] });
      m.get(k).ls.push(x);
    }
    const l = [...m.values()];
    for (const v of l) {
      const pior = v.ls.slice().sort((a, b) => ORDEM[a.sit.chave] - ORDEM[b.sit.chave])[0];
      v.sit = !v.c.desl ? { chave: 'transito', min: null } : v.c.pend ? pior.sit : { chave: 'ok', min: pior.sit.min };
      v.destinos = v.ls.map((x) => x.destino);
    }
    return l;
  }
  const porUrgencia = (a, b) => ORDEM[a.sit.chave] - ORDEM[b.sit.chave] || (['alerta', 'prazo'].includes(a.sit.chave) ? b.sit.min - a.sit.min : 0) || b.c.pend - a.c.pend || (b.p.carregado || 0) - (a.p.carregado || 0);
  function filtradas(dir) {
    const b = $('busca').value.trim().toUpperCase(), f = $('fsit').value;
    return veiculos(dir)
      .filter((v) => !f || (f === 'falta' ? v.c.falta > 0 : f === 'lancar' ? v.c.lancar > 0 : f === 'lchegou' ? v.c.chegouLanc > 0 : v.sit.chave === f))
      .filter((v) => !b || [v.t.placa, v.t.id, v.p.origem, v.destinos.join(' '), v.t.nome].join(' ').toUpperCase().includes(b) || (b.length > 6 && v.ls.some((x) => x.g.itens.some((i) => i[0].includes(b) || i[1].includes(b)))))
      .sort(porUrgencia);
  }
  /** lançada, mas chegou: só no recebimento, onde os lançamentos são lidos ao vivo */
  const CAB = (dir) => ['Situação', 'Veículo', 'Rota', 'Deslacre', 'Planejado', 'Recebido', 'Em descarga', 'Expedido e não chegou', 'Lançado no JMS', 'Falta lançar', ...(dir === 'chega' ? ['Lançado, mas chegou'] : []), '% recebido', ''];
  const cabeca = (dir) => `<thead><tr>${CAB(dir).map((c) => `<th>${c}</th>`).join('')}</tr></thead>`;
  /** S.lanc = [lido em, lido desde, blocos que faltam, lançamento mais novo ainda sem veículo], do servidor. O número só aparece com tudo lido desde o deslacre: antes disso, reticências */
  const lancLido = (c, dir) => dir !== 'chega' || !S.lanc || !S.lanc[2] || (!!S.lanc[1] && S.lanc[1] <= c.deslacre), comDono = (c, dir) => lancLido(c, dir) && !(S.lanc && S.lanc[3] > c.deslacre);
  /** falta lançar: vermelho; tudo lançado: verde; nada a lançar: sem cor */
  const corLancar = (x) => (x.lancar ? ' lcr' : x.falta ? ' lcr ok' : ' lcr0');
  /** ENC marcado: marcação feita à mão, aqui na tela (não grava no JMS); para o cronômetro e o alerta. O que foi mesmo lançado no JMS é a coluna Lançado */
  const atrasoEnc = (t, d) => Math.floor((t.enc - E.msBR(d)) / 60000) - E.PRAZO_MIN;
  const quandoEnc = (t, c) => hora(E.agoraBR(t.enc)) + (atrasoEnc(t, c.deslacre) <= 0 ? ' · no prazo' : ' · ' + dur(atrasoEnc(t, c.deslacre)) + ' depois do prazo');
  /** hora da planilha quando ela e o JMS não batem (mais de 15 min): vale o JMS, e a tela mostra os dois */
  const difere = (jms, plan, doFeishu) => (jms && plan && !doFeishu && Math.abs(E.msBR(jms) - E.msBR(plan)) > 15 * 6e4 ? `<small class="dif" title="JMS e planilha não batem: vale o do JMS">planilha ${hora(plan)}</small>` : '');
  /** a mesma linha de veículo em todas as listas */
  function linhaVeic(v) {
    const { t, p, c, sit } = v, resta = E.PRAZO_MIN - sit.min, relogio5 = ['prazo', 'alerta', 'vencido'].includes(sit.chave) || !!sit.fase, varios = v.ls.filter((x) => x.pend).length > 1;
    const quase = v.dir === 'chega' && c.falta > 0.9 * p.carregado, lido = lancLido(c, v.dir), dono = comDono(c, v.dir), q = (ok, n) => (!c.desl ? '—' : ok ? nf(n) : '…');
    return `<tr class="${sit.chave}"><td class="cSit"><span class="tag ${sit.chave}">${rotulo(sit.chave, v.dir)}</span>${relogio5 ? `<small>${resta > 0 ? (sit.fim || sit.feito ? 'prazo de 5 h acaba em ' : 'faltam ') + dur(resta) : (sit.fim || sit.feito ? 'passou das 5 h ' : '') + 'há ' + dur(-resta)}</small>` : sit.chave === 'enc' ? `<small>${quandoEnc(t, c)}</small>` : ''}${sit.fim ? `<small>fim da descarga ${hora(sit.fim)}${sit.planilha ? ' · Feishu' : ''}</small>${v.dir === 'chega' ? difere(sit.fim, t.fimPlan, sit.planilha) : ''}` : sit.feito ? '<small title="O JMS não tem o término da operação. Na planilha a viagem está FINALIZADO, sem a hora do término">finalizado na planilha, sem hora</small>' : ''}</td>
      <td class="cVei"><b class="pl">${esc(t.placa || '—')}</b><small>${esc(t.id)}</small></td><td class="cRot">${esc(p.origem)} → <b>${esc(v.destinos.join(', '))}</b><small>${esc(t.nome)}</small>${v.dir === 'chega' ? planoDe(t.id) : ''}</td>
      <td class="cDes" data-l="Deslacre">${c.semDesl ? '—<small title="Sem deslacre no JMS e na planilha. A viagem conta porque está finalizada na planilha">sem deslacre · finalizada no Feishu</small>' : c.desl ? hora(c.deslacre) + `<small>${E.turno(c.deslacre)}${c.deslPlanilha ? ' · Feishu' : ''}</small>${v.dir === 'chega' ? difere(c.deslacre, t.deslPlan, c.deslPlanilha) : ''}` : '—'}</td><td class="q" data-l="Planejado">${nf(p.carregado)}</td>
      <td class="q rec" data-l="Recebido">${c.desl ? nf(c.recebido) + (c.achadas ? `<small>${nf(c.achadas)} sem bipe na viagem</small>` : '') : '—'}${!c.desl && p.carregado > c.sem ? `<small>${nf(p.carregado - c.sem)} já bipadas, falta o deslacre</small>` : ''}</td>
      <td class="q abe" data-l="Em descarga">${c.desl ? nf(c.aberto) : '—'}</td><td class="q nao" data-l="Não chegou">${c.desl ? nf(c.falta - c.semVer) : '—'}${quase ? '<small>quase nada bipado na descarga</small>' : ''}${c.desl && c.semVer ? `<small>mais ${nf(c.semVer)} conferindo no JMS</small>` : c.desl && c.achadas ? `<small>JMS mostra ${nf(c.pend + c.achadas)}</small>` : ''}${varios ? `<small>${v.ls.filter((x) => x.pend).map((x) => esc(x.destino) + ' ' + nf(x.pend)).join(' · ')}</small>` : ''}</td>
      <td class="q lan" data-l="Lançado">${q(lido, c.registro)}${c.desl && lido ? (c.lancAberto ? `<small>${nf(c.lancAberto)} já ${c.lancAberto === 1 ? 'lançada' : 'lançadas'}, em descarga</small>` : '') + (c.ult ? `<small>último ${hora(c.ult)}</small>` : '') : ''}</td>
      <td class="q${corLancar(c)}" data-l="Falta lançar">${q(lido, c.lancar)}${lido && c.falta && !c.lancar ? '<small>tudo lançado</small>' : lido && c.foraLancar ? `<small title="Ainda não lançadas, com bipe em outra base depois do carregamento">${nf(c.foraLancar)} em outra base</small>` : ''}</td>${v.dir === 'chega' ? `<td class="q lch${c.chegouLanc ? ' tem' : ''}" data-l="Lançado, mas chegou" title="Lançadas no JMS como “expedida mas não chegou” e bipadas no CGE, antes ou depois do lançamento">${q(dono, c.chegouLanc)}</td>` : ''}
      <td class="cMed">${c.desl ? medidor(c.recebido, c.carregado) : '—'}</td>
      <td class="cBot">${v.ls.some((x) => x.pend) || c.chegouLanc ? `<button type="button" data-ver="${esc(v.k)}">Ver</button><button type="button" data-xl="${esc(v.k)}">Excel</button>` : ''}${v.dir === 'chega' && c.desl && c.pend ? `<button type="button" class="enc${t.enc ? ' on' : ''}" data-enc="${esc(t.id)}">${t.enc ? 'Desfazer ENC' : 'Marcar ENC'}</button>` : ''}</td></tr>`;
  }
  // janela de período: abre em hoje; atalhos ou De/Até
  const janela = (p) => (p === 'hoje' ? [hoje(), hoje()] : p === 'ontem' ? [E.somaDia(hoje(), -1), E.somaDia(hoje(), -1)] : [E.somaDia(hoje(), 1 - Number(p)), hoje()]);
  function periodo() {
    $('periodo').hidden = S.aba === 'tv'; $('campoDe').hidden = S.aba === 'painel'; $('rotAte').textContent = S.aba === 'painel' ? 'Dia' : 'Até';
    for (const b of document.querySelectorAll('#atalhos [data-p]')) {
      const [de, ate] = janela(b.dataset.p), um = b.dataset.p === 'hoje' || b.dataset.p === 'ontem';
      b.hidden = S.aba === 'painel' && !um;
      b.classList.toggle('on', $('ate').value === ate && (S.aba === 'painel' || $('de').value === de));
    }
  }
  function andamento() {
    carga();
    $('vivo').className = 'vivo' + (S.lendo ? ' ler' : S.erro ? ' par' : '');
    $('vivo').textContent = S.lendo ? 'LENDO O JMS…' : S.erro ? 'SEM LEITURA' : 'AO VIVO';
    $('prog').style.width = Math.round(S.prog * 100) + '%';
    $('erro').textContent = S.erro;
    const fora = Expurgo.todos().size; $('exp').textContent = 'Desconsiderar' + (fora ? ' (' + nf(fora) + ')' : '');
    $('status').textContent = [S.msg, S.planErro, fora && nf(fora) + (fora === 1 ? ' item desconsiderado' : ' itens desconsiderados'), !S.lendo && S.lidoEm && !S.erro && 'Lido às ' + E.agoraBR(S.lidoEm).slice(11, 16) + ' · atualiza sozinho a cada ' + window.ritmoDaLeitura()].filter(Boolean).join(' · ');
  }
  function cards(dir) {
    const l = veiculos(dir), f = $('fsit').value, n = (k) => l.filter((v) => v.sit.chave === k).length;
    const c = (k, t) => `<button type="button" class="chip ${k}${f === k ? ' on' : ''}" data-f="${k}"><i></i>${t} <b>${nf(n(k))}</b></button>`;
    const rec = dir === 'chega';
    $('cards').innerHTML = c('vencido', rotulo('vencido', dir)) + (rec ? c('alerta', 'Pré-alerta') : '') + c('concluido', 'Concluído com falta') + c('prazo', 'Em descarga') + (rec ? c('enc', 'ENC marcado') : '') + c('ok', 'Recebido completo') + c('transito', 'Sem deslacre') + `<button type="button" class="chip lancar${f === 'lancar' ? ' on' : ''}" data-f="lancar"><i></i>Falta lançar <b>${l.some((v) => v.c.falta && !lancLido(v.c, dir)) ? '…' : nf(l.filter((v) => v.c.lancar > 0).length)}</b></button>`;
  }
  function opcoes() {   // pré-alerta e ENC só existem no que chega no CGE
    for (const o of $('fsit').options) if (['alerta', 'enc', 'lchegou'].includes(o.value)) { o.hidden = o.disabled = S.aba === 'sai'; if (o.disabled && o.selected) $('fsit').value = ''; }
  }
  function lista() {
    opcoes();
    geral(S.aba);
    const l = filtradas(S.aba), cols = CAB(S.aba).length;
    cards(S.aba);
    const max = cartoes.matches ? S.mostra : 400;
    $('tabV').innerHTML = cabeca(S.aba) + '<tbody id="corpo">' + (l.slice(0, max).map(linhaVeic).join('') || `<tr><td colspan="${cols}">${S.lendo ? 'Lendo…' : S.erro ? esc(S.erro) : S.leve && codigo() && S.acha.q !== codigo() ? 'Procurando nas remessas de cada veículo…' : 'Nenhum veículo nesta seleção.'}</td></tr>`) +
      (l.length > max ? `<tr><td colspan="${cols}">${cartoes.matches ? `<button type="button" data-mais>Mostrar mais ${nf(Math.min(30, l.length - max))} de ${nf(l.length)}</button>` : `Mostrando 400 de ${nf(l.length)}. Use a busca; o Excel leva todos.`}</td></tr>` : '') + '</tbody>';
  }
  const SOMAS = ['carregado', 'recebido', 'aberto', 'vir', 'falta', 'semVer', 'registro', 'lancar'], vazio = (k) => Object.assign({ k, viagens: 0, lendo: false }, Object.fromEntries(SOMAS.map((x) => [x, 0])));
  /** agrupa os deslacrados e, com deVir, quem é do dia e ainda vem */
  function agrupar(dir, chaveDe, deVir) {
    const m = new Map(); if (deVir) for (const v of porVir()) { const k = deVir(v), g = m.get(k) || m.set(k, vazio(k)).get(k); g.viagens++; g.carregado += v.prev; g.recebido += v.prev - v.falta; g.vir += v.falta; }
    for (const t of viagens()) for (const p of t.pernas) {
      if (p.dir !== dir) continue; const c = E.conta(t, p); if (!c.desl) continue;
      for (const [k, n] of chaveDe(t, p, c)) {
        const g = m.get(k) || m.set(k, vazio(k)).get(k);
        g.viagens++; if (c.falta && !lancLido(c, dir)) g.lendo = true; for (const x of SOMAS) g[x] += n[x] || 0;
      }
    }
    return [...m.values()];
  }
  const pc1 = (a, b) => (b ? (Math.floor((1000 * a) / b) / 10).toLocaleString('pt-BR') + '%' : '—');
  const medidor = (a, b) => (b ? `<span class="med"><span class="barra"><i style="width:${Math.max(0, Math.min(100, (100 * a) / b))}%"></i></span>${pc1(a, b)}</span>` : '—');
  /** tabela gerencial, com a linha de total */
  const tabela = (titulo, col, l, comCarga) => {
    const comVir = l.some((g) => g.vir), t = vazio(); for (const g of l) { t.lendo = t.lendo || g.lendo; for (const x of ['viagens', ...SOMAS]) t[x] += g[x]; }
    const linha = (g, k) => g.espera && !g.viagens ? `<tr><td>${k}</td><td colspan="9" class="esp">${g.espera}</td></tr>` : `<tr><td>${k}</td><td class="n" data-l="Veículos">${nf(g.viagens)}</td>${comCarga ? `<td class="n" data-l="Planejado">${nf(g.carregado)}</td><td class="n" data-l="Recebido">${nf(g.recebido)}</td>` : ''}<td class="n" data-l="Em descarga">${nf(g.aberto)}</td>${comVir ? `<td class="n" data-l="Ainda por vir">${nf(g.vir)}</td>` : ''}<td class="n" data-l="Não chegou"><b>${nf(g.falta - g.semVer)}</b></td><td class="n" data-l="Lançado">${g.lendo ? '…' : nf(g.registro)}</td><td class="n${corLancar(g)}" data-l="Falta lançar"><b>${g.lendo ? '…' : nf(g.lancar)}</b></td><td data-l="${comCarga ? '% recebido' : '% do total'}">${comCarga ? medidor(g.recebido, g.carregado) : pc1(g.falta, t.falta)}</td></tr>`;
    return `<div><h2>${titulo}</h2><div class="tbl"><table class="soma${comCarga ? '' : ' s4'}"><thead><tr><th>${col}</th><th>Veículos</th>${comCarga ? '<th>Planejado</th><th>Recebido</th>' : ''}<th>Em descarga</th>${comVir ? '<th>Ainda por vir</th>' : ''}<th>Expedido e não chegou</th><th>Lançado no JMS</th><th>Falta lançar</th><th>${comCarga ? '% recebido' : '% do total'}</th></tr></thead><tbody>${l.map((g) => linha(g, esc(g.k))).join('') || '<tr><td colspan="10">Nada no período.</td></tr>'}</tbody>${l.length > 1 && comCarga ? `<tfoot>${linha(t, 'Total')}</tfoot>` : ''}</table></div></div>`;
  };
  const porDia = (dir) => agrupar(dir, (t, p, c) => [[E.diaDe(t, p, hoje(), c), c]], dir === 'chega' && (() => hoje())).sort((x, y) => y.k.localeCompare(x.k)).map((g) => Object.assign(g, { k: dm(g.k) }));
  /** os três turnos sempre na tela. No que chega, o mesmo turno da TV: quem terminou, no do fim da descarga; os outros, no da chegada. No que sai, o do deslacre no destino */
  const porTurno = (dir) => { const l = agrupar(dir, (t, p, c) => [[E.turnoDe(t, p, c), c]], dir === 'chega' && ((v) => v.turno)); return E.TURNOS.map(([k, h]) => Object.assign(l.find((g) => g.k === k) || vazio(), { k: k + ' · ' + h, espera: naoComecou(k) })); };
  /** olhando só o dia de hoje: turno que ainda vai abrir (o dia abre às 22:00 da véspera com o T3, depois vêm o T1 e o T2) */
  const naoComecou = (k) => { const h = hoje(), um = S.aba === 'tv' || (diaTela() === h && (S.aba === 'painel' || $('de').value === h)); const ordem = (t) => E.TURNOS.findIndex((x) => x[0] === t); return um && ordem(k) > ordem(E.turno(E.agoraBR())) ? 'começa às ' + E.TURNOS[ordem(k)][1].slice(0, 5) : ''; };
  const ord = (l) => l.sort((x, y) => y.falta - x.falta || y.aberto - x.aberto);
  const porOrigem = () => ord(agrupar('chega', (t, p, c) => [[p.origem, c]], (v) => v.o));
  const porDestino = () => ord(agrupar('sai', (t, p) => p.grupos.filter((g) => g.deslacre).map((g) => { const n = g.itens.length, r = E.contar(g).registro; return [g.destino, E.situacao(t, p, g).fechado ? { falta: n, registro: r, lancar: n - r } : { aberto: n }]; }))).filter((g) => g.falta || g.aberto);
  const veic = (n) => nf(n) + (n === 1 ? ' veículo' : ' veículos');
  /** de que hora a que hora é o que está na tela: o dia abre às 22:00 da véspera e, se ainda não acabou, vai até a última leitura */
  function consultado(dir) {
    const a = diaTela(), de = S.aba === 'painel' || S.aba === 'tv' || !$('de').value ? a : $('de').value; if (!a) return ''; const vivo = a >= hoje(), fim = vivo ? E.agoraBR(S.lidoEm || Date.now()) : Dia.fim(a), h = (x) => `${dm(x.slice(0, 10))} às ${x.slice(11, 16)}`;
    return `<p class="janela"><b>De ${h(Dia.inicio(de))} a ${h(fim)}</b><span>${vivo ? 'até a última leitura · ' : ''}${dir === 'chega' ? 'descarregado conta no dia em que terminou; aberto, conta hoje' : 'pela hora do deslacre no destino'}</span></p>`;
  }
  /** o MESMO quadro em todas as telas, em remessas e em veículos deslacrados no período: Planejado = Recebido + Em descarga (falta bipe,
      mas o veículo ainda não fechou) + Expedido e não chegou */
  function trio(s, dir) {
    const q = (cls, t, d, v, n) => `<div class="qd ${cls}"><h3>${t}</h3><p>${d}</p><b>${nf(v)}</b><span>remessas</span><div>${n}</div></div>`, st = (n) => `<strong>${nf(n)}</strong>`;
    const fim = s.finJms + s.finPlan, sem = s.viagens - fim - s.emDescarga, chega = dir === 'chega', de = [s.finJms && `${nf(s.finJms)} no JMS`, s.finPlan && `${nf(s.finPlan)} só no Feishu`, sem > 0 && `${nf(sem)} sem finalização`].filter(Boolean).join(' · ');
    const q5 = chega && s.vir + s.nVir > 0, plano = temHoje() && soHoje() ? S.dia.c.q : null, pl = (n, um, muitos) => `${nf(n)} ${n === 1 ? um : muitos}`;
    const quais = plano ? [plano.p[0] && `${nf(plano.p[0])} do plano do dia`, plano.a[0] && pl(plano.a[0], 'adiantado', 'adiantados'), plano.t[0] && pl(plano.t[0], 'atrasado', 'atrasados'), plano.s[0] && `${nf(plano.s[0])} sem plano`].filter(Boolean).join(' · ') : '', vir = porVir(), conta = (o) => vir.filter((v) => v.onde === o).length, onde = ['patio', 'vem', 'origem'].filter(conta).map((o) => `${nf(conta(o))} ${ONDE[o].toLowerCase()}`).join(' · ');
    return consultado(dir) + parcial() + `<div class="trio${q5 ? ' cinco' : ''}">${q('plan', 'Planejado', chega ? (temHoje() ? 'previsão do dia, a mesma da TV' : 'carregado para o CGE') : 'carregado no CGE nos veículos deslacrados', s.planejado, `${st(s.veiculos)} ${s.veiculos === 1 ? 'veículo' : 'veículos'}${chega ? '' : s.veiculos === 1 ? ' deslacrado' : ' deslacrados'}${quais ? `<small>${quais}</small>` : ''}`)}<i>=</i>${
      q('rec', 'Recebido', chega ? 'do planejado, o que já entrou' : 'já descarregado desses veículos', s.recebido, `${st(fim)} de ${nf(s.viagens)} ${chega ? 'deslacrados já ' : ''}finalizados<small title="Término da descarga pela operação no JMS${chega ? '. Sem ele, o FINALIZADO da planilha do Feishu' : ', no destino'}">${de || (chega ? 'nenhum no JMS nem no Feishu' : 'nenhum no JMS')}</small>`)}<i>+</i>${
      q('abe', 'Em descarga', 'falta bipar, veículo ainda não concluído', s.aberto, `${st(s.emDescarga)} de ${nf(s.viagens)} em descarga${s.cedo ? `<small title="A operação finalizou no PDA, mas os bipes de descarga ainda estão entrando">${nf(s.cedo)} já ${s.cedo === 1 ? 'finalizado' : 'finalizados'} no JMS, com bipe entrando</small>` : ''}`)}<i>+</i>${
      q5 ? q('vir', 'Ainda por vir', 'veículo ainda não deslacrado no CGE', s.vir, `${st(s.nVir)} ${s.nVir === 1 ? 'veículo' : 'veículos'}<small>${onde}</small>`) + '<i>+</i>' : ''}${
      q('nao', 'Expedido e não chegou', 'descarga concluída ou 5 h do deslacre', s.nao, `${st(s.comFalta)} de ${nf(s.viagens)} com falta${s.semVer ? `<small>+ ${nf(s.semVer)} ainda conferindo no JMS, fora deste número</small>` : ''}`)}</div>${s.bipado ? `<p class="fora">Bipados na descarga hoje, de qualquer viagem: <b>${nf(s.bipado)}</b>, o mesmo número da TV.</p>` : ''}${explica(s, dir)}`;
  }
  /** por que o número não é o da coluna do JMS */
  function explica(s, dir) {
    const la = dir === 'chega' ? 'no CGE' : 'no destino', vendo = S.conferindo > 0 && s.semVer > 0; if (!s.achadas && !s.semVer) return '';
    return (vendo ? `<p class="parcial">Procurando no JMS, uma a uma, ${nf(s.semVer)} remessas: “não chegou” ainda vai baixar.</p>` : '') +
      (s.achadas ? `<p class="fora">O JMS mostra <b>${nf(s.falta + s.aberto + s.achadas)}</b> sem descarga nestas viagens. <b>${nf(s.achadas)}</b> têm outro bipe ${la}: chegaram, e contam como recebidas.${s.falta - s.semVer ? ` Das <b>${nf(s.falta - s.semVer)}</b> que não chegaram, ${[s.outra && `<b>${nf(s.outra)}</b> ${s.outra === 1 ? 'apareceu' : 'apareceram'} em outra base`].filter(Boolean).join(' e ') || 'nenhuma tem outro bipe'}.` : ''}${!vendo && s.semVer ? ` Mais <b>${nf(s.semVer)}</b> ainda não foram procuradas.` : ''}</p>` : '');
  }
  /** quanto do que não chegou já foi lançado no JMS (bipe de pacote problemático "expedida mas não chegou") e quanto falta: a soma dos veículos da lista */
  function lancamento(s, dir) {
    if (!s.viagens) return ''; const rec = dir === 'chega', l = veiculos(dir).filter((v) => v.c.desl), lido = l.every((v) => lancLido(v.c, dir)), dono = l.every((v) => comDono(v.c, dir));
    const q = (cls, t, v, n) => `<div class="${cls}"><h3>${t}</h3><b>${v}</b><span>${n}</span></div>`, em = (n) => (n ? 'em ' + veic(n) : 'nenhum veículo');
    return `<section class="lanc"><h2>${Icone('lancar')} Lançamento no JMS <small>pacote problemático “expedida mas não chegou”, registrado ${rec ? 'pelo CGE' : 'pelo destino'}</small></h2><div class="lq${rec ? '' : ' tres'}">${
      q('lan', 'Lançado', lido ? nf(s.registro) : '…', lido ? (s.falta ? `${pc1(s.registro, s.falta)} de ${nf(s.falta)}${s.semVer ? `: ${nf(s.falta - s.semVer)} que não chegaram e ${nf(s.semVer)} em conferência` : ' que não chegaram'}` : 'nada a lançar') : 'lendo os lançamentos')}${
      q(corLancar(s), 'Falta lançar', lido ? nf(s.lancar) : '…', lido ? (s.lancar ? em(s.porLancar) + (s.foraLancar ? ` · ${nf(s.foraLancar)} em outra base` : '') : s.falta ? 'tudo lançado' : 'nada a lançar') : 'lendo os lançamentos')}${
      rec ? q('lch' + (s.chegouLanc ? ' tem' : ''), 'Lançado, mas chegou', dono ? nf(s.chegouLanc) : '…', dono ? em(s.comChegouLanc) : 'procurando o veículo de cada um') : ''}${
      q('', 'Último lançamento', !lido ? '…' : s.ult ? s.ult.slice(11, 16) : '—', !lido ? 'lendo os lançamentos' : s.ult ? 'em ' + dm(s.ult) : 'nenhum no período')}</div>${lido && s.lancAberto ? `<p class="fora">Mais <b>${nf(s.lancAberto)}</b> ${s.lancAberto === 1 ? 'lançada' : 'lançadas'} em veículos ainda em descarga.</p>` : ''}</section>`;
  }
  /** número incompleto nunca aparece como se fosse o final */
  function parcial() {
    const n = S.novos.size;
    if (S.listou && !n) return '';
    if (S.erro) return '<p class="parcial">A leitura parou: os números estão incompletos.</p>';
    return `<p class="parcial">${!S.listou ? 'Lendo o JMS: os números ainda estão incompletos.' : S.lendo ? 'Lendo o JMS: ' + (n === 1 ? 'falta 1 veículo' : 'faltam ' + nf(n) + ' veículos') + '. Os números ainda vão subir.' : (n === 1 ? '1 veículo não foi lido' : nf(n) + ' veículos não foram lidos') + ': os números estão incompletos. Tento de novo sozinho.'}</p>`;
  }
  const fora = (s, dir) => (s.semVeic && !(dir === 'chega' && temHoje()) ? `<p class="fora">Fora da conta: <b>${veic(s.semVeic)}</b> sem deslacre registrado ${dir === 'chega' ? 'no CGE' : 'no destino'}, com <b>${nf(s.transito)}</b> remessas ainda não descarregadas.</p>` : '');
  /** barra dividida por situação, com a legenda dizendo nome e valor de cada parte */
  const pilha = (partes) => `<div class="pilha">${partes.filter((p) => p[2]).map(([k, t, v]) => `<i class="${k}" style="flex:${v}" title="${t}: ${nf(v)}"></i>`).join('')}</div><div class="leg">${partes.map(([k, t, v, n]) => `<span><i class="${k}"></i>${t} <b>${nf(v)}</b>${n == null ? '' : `<em>${veic(n)}</em>`}</span>`).join('')}</div>`;
  /** a barra fecha com os cinco números de cima: o que ainda está sendo procurado no JMS fica à parte, e não dentro do que não chegou */
  const partesDe = (y, dir) => { const s = { ...y }; let r = s.semVer || 0; for (const k of ['concluido', 'vencido', 'enc']) { const q = Math.min(r, s[k]); s[k] -= q; r -= q; } return ([['ok', 'Recebido', s.recebido], ['prazo', 'Em descarga', s.prazo], ['alerta', 'Em descarga, pré-alerta 4h30', s.alerta], ...(s.vir ? [['vir', 'Ainda por vir', s.vir]] : []), ['concluido', 'Não chegou, descarga concluída', s.concluido], ['vencido', dir === 'sai' ? 'Não chegou, passou de 5 h' : 'Não chegou, tempo esgotado', s.vencido], ['enc', 'Não chegou, ENC marcado', s.enc], ...(s.semVer ? [['ver', 'Conferindo no JMS', s.semVer]] : [])].filter((p) => dir === 'chega' || !['alerta', 'enc'].includes(p[0]))); };
  /** quem é do dia e ainda não foi deslacrado: está no planejado, como na TV */
  function tabVir() {
    const l = porVir(); if (!l.length) return ''; const ordem = { patio: 0, vem: 1, origem: 2 }; l.sort((a, b) => ordem[a.onde] - ordem[b.onde] || (a.h || '9').localeCompare(b.h || '9'));
    return `<h2>Ainda por vir ou por deslacrar</h2><div class="tbl"><table class="soma vir"><thead><tr><th>Veículo</th><th>Origem</th><th>Onde está</th><th>Chegada planejada</th><th>Chegada ou previsão</th><th>Planejado</th></tr></thead><tbody>${l.map((v) => `<tr><td><b>${esc(v.placa || '—')}</b><small>${esc(v.id)}</small></td><td data-l="Origem">${esc(v.o)}<small>${esc(v.rota)}</small></td><td data-l="Onde está">${ONDE[v.onde]}${doPlano(v.tipo, v.plan)}</td><td data-l="Chegada planejada">${v.plan ? hora(v.plan) : '—'}</td><td data-l="Chegada ou previsão">${v.h ? hora(v.h) : 'sem previsão'}</td><td class="n" data-l="Planejado"><b>${nf(v.prev)}</b></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="5">${veic(l.length)}</td><td class="n"><b>${nf(l.reduce((n, v) => n + v.prev, 0))}</b></td></tr></tfoot></table></div>`;
  }
  // resumo de um sentido, acima da lista de veículos
  function geral(dir) {
    const s = soma(dir), rec = dir === 'chega';
    $('geral').innerHTML = `<div class="pc">${trio(s, dir)}${pilha(partesDe(s, dir))}${fora(s, dir)}${lancamento(s, dir)}</div>` +
      `<div class="duas">${$('de').value !== $('ate').value ? tabela(rec ? 'Por dia (22:00 da véspera às 21:59)' : 'Por dia do deslacre (22:00 da véspera às 21:59)', 'Dia', porDia(dir), true) : ''}${tabela(rec ? 'Por turno' : 'Por turno do deslacre', 'Turno', porTurno(dir), true)}${rec ? tabela('Por origem', 'Origem', porOrigem(), true) : tabela('Por destino', 'Destino', porDestino(), false)}</div>` +
      (rec ? tabVir() : '') + `<h2>${rec && porVir().length ? 'Já deslacrados, veículo a veículo' : 'Veículo a veículo'}</h2>`;
  }
  function porId(dir) {
    const l = veiculos(dir).sort(porUrgencia);
    return `<h2>ID a ID · ${dir === 'sai' ? 'expedição' : 'recebimento'} (${veic(l.length)})</h2><div class="tbl"><table class="veics">${cabeca(dir)}<tbody>${l.map(linhaVeic).join('') || `<tr><td colspan="${CAB(dir).length}">Nada no período.</td></tr>`}</tbody></table></div>`;
  }
  const rosca = (a, b) => {
    const r = 54, volta = 2 * Math.PI * r, p = b ? Math.max(0, Math.min(1, a / b)) : 0;
    return `<svg class="rosca" viewBox="0 0 140 140" role="img" aria-label="${pc1(a, b)} recebido"><circle cx="70" cy="70" r="${r}"/><circle class="v" cx="70" cy="70" r="${r}" stroke-dasharray="${volta * p} ${volta}" transform="rotate(-90 70 70)"/><text x="70" y="74">${pc1(a, b)}</text><text class="s" x="70" y="94">recebido</text></svg>`;
  };
  const barras = (titulo, l) => {
    const top = l.filter((g) => g.falta).slice(0, 8), max = Math.max(1, ...top.map((g) => g.falta));
    return `<div class="pc"><h2>${titulo}</h2>${top.map((g) => `<div class="bh" title="${esc(g.k)}: ${nf(g.falta)} remessas em ${nf(g.viagens)} viagens"><span>${esc(g.k)}</span><div><i style="width:${(100 * g.falta) / max}%"></i></div><b>${nf(g.falta)}</b></div>`).join('') || '<p class="vazio">Nada pendente.</p>'}${l.length > 8 ? `<p class="vazio">8 maiores de ${nf(l.length)}</p>` : ''}</div>`;
  };
  const turnos = (dir) => `<div class="turnos">${porTurno(dir).map((g) => `<div${S.aba === 'tv' && g.k.startsWith(E.turno(E.agoraBR())) ? ' class="agora"' : ''}><h3>${g.k}</h3><p>${g.espera && !g.viagens ? g.espera : veic(g.viagens)}</p><div${g.espera && !g.viagens ? ' class="esp"' : ''}><span>Planejado<b>${nf(g.carregado)}</b></span><span class="rec">Recebido<b>${nf(g.recebido)}</b></span><span class="abe">Em descarga<b>${nf(g.aberto)}</b></span>${g.vir ? `<span>Por vir<b>${nf(g.vir)}</b></span>` : ''}<span class="nao">Não chegou<b>${nf(g.falta - g.semVer)}</b></span></div></div>`).join('')}</div>`;
  function painel() {
    const dia = diaTela();
    const quadro = (dir, titulo) => {
      const s = soma(dir);
      return `<div class="pc"><h2>${titulo}</h2><div class="pcG">${rosca(s.recebido, s.planejado)}${trio(s, dir)}</div>${pilha(partesDe(s, dir))}${fora(s, dir)}${lancamento(s, dir)}${turnos(dir)}</div>`;
    };
    $('secPainel').innerHTML = `<div class="pDia">Dia ${dm(dia)}${dia === hoje() ? ' · hoje' : ''}<small>${Dia.frase(dia)}</small></div>${quadro('chega', 'Recebimento: o que chega no CGE')}${quadro('sai', 'Expedição: o que saiu do CGE')}
      <div class="pares">${barras('Origens com mais remessas que não chegaram', porOrigem())}${barras('Destinos com mais remessas que não chegaram', porDestino())}</div>` + porId('chega') + porId('sai');
  }
  // ---------- TV: o dia, veículo a veículo, com o cronômetro das 5 h a partir do deslacre ----------
  const relogio = (seg) => { const a = Math.abs(seg); return Math.floor(a / 3600) + ':' + String(Math.floor((a % 3600) / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0'); };
  const fimDoPrazo = (x) => E.msBR(x.g.deslacre) + E.PRAZO_MIN * 60e3;
  const faseDe = (fim) => { const r = fim - Date.now(); return r <= 0 ? 'vencido' : r <= (E.PRAZO_MIN - E.AVISO_MIN) * 60e3 ? 'alerta' : 'prazo'; };
  const textoFase = { prazo: 'EM DESCARGA', alerta: 'PRÉ-ALERTA · 4h30', vencido: 'TEMPO ESGOTADO' }, textoConcluido = { prazo: 'CONCLUÍDO COM FALTA', alerta: 'CONCLUÍDO · 4h30', vencido: 'CONCLUÍDO · 5 h' };
  let pagina = 0;
  /** cronômetros: os veículos do dia e, à parte, os do T3 anterior cujo prazo de 5 h termina hoje (não entram nos números) */
  const anterior = (x) => E.diaOp(x.g.deslacre) !== hoje();
  function comTimer() {
    const prio = ({ sit }) => (!sit.fase ? 4 : sit.fase === 'vencido' ? 3 : sit.fase === 'alerta' ? 0 : sit.fim || sit.feito ? 1 : 2), h = hoje();
    return E.linhas(todas()).filter((x) => x.dir === 'chega' && x.g.deslacre && x.pend && (!anterior(x) || E.diaOp(E.agoraBR(fimDoPrazo(x))) === h))
      .sort((a, b) => prio(a) - prio(b) || (a.sit.fase === 'vencido' ? a.sit.min - b.sit.min : b.sit.min - a.sit.min));
  }
  function tv() {
    const dia = hoje();
    const r = soma('chega'), l = comTimer(), n = (k) => l.filter((x) => !anterior(x) && x.sit.chave === k).length, ant = l.filter(anterior).length;
    const partes = partesDe(r, 'chega').map((p) => (p[0] === 'ok' ? p : [p[0], { prazo: 'Em descarga', alerta: 'Pré-alerta', vir: 'Ainda por vir', concluido: 'Concluído com falta', vencido: 'Tempo esgotado', enc: 'ENC lançado' }[p[0]], p[2], p[0] === 'vir' ? r.nVir : n(p[0])]));
    $('tvCorpo').innerHTML = `<div class="tvH">${trio(r, 'chega')}${pilha(partes)}</div>${turnos('chega')}
      <div class="tvT"><h2>Veículos em descarga ou com remessas que não chegaram</h2>${ant ? `<span class="ant">+ <b>${nf(ant)}</b> do T3 anterior</span>` : ''}<small id="tvPag"></small></div><div class="tvV" id="tvV"></div>`;
    cartoesTv(l);
    $('tvHora').textContent = 'Dia ' + dm(dia) + ' · ' + E.turno(E.agoraBR()) + ' · Recebimento' + (S.erro ? ' · SEM LEITURA' : S.lendo ? ' · lendo o JMS…' : S.lidoEm ? ' · lido às ' + E.agoraBR(S.lidoEm).slice(11, 16) : '');
  }
  /** o que não cabe na tela gira em páginas; os de pré-alerta ficam fixos em todas */
  function cartoesTv(l) {
    const area = $('tvV'); if (!area) return;
    // poucos veículos: cartões grandes, ocupando a tela; muitos: cartões menores e páginas
    const celular = innerWidth <= 700, min = innerHeight < 900 ? 1 : 1.2, G = 12, mw = 300 * min, mh = 168 * min, W = area.clientWidth;
    let H = innerHeight - area.getBoundingClientRect().top - scrollY - G; if (H < mh) H = 2 * mh + G;
    const maxC = Math.max(1, Math.floor((W + G) / (mw + G))), maxL = Math.max(1, Math.floor((H + G) / (mh + G))), cabe = celular ? 20 : maxC * maxL;
    const fixos = l.filter((x) => x.sit.fase === 'alerta').slice(0, Math.ceil(cabe / 2)), resto = l.filter((x) => !fixos.includes(x));
    const vagas = Math.max(1, cabe - fixos.length), paginas = Math.max(1, Math.ceil(resto.length / vagas)), n = Math.max(1, paginas > 1 ? cabe : l.length);
    let melhor = { e: 0, c: 1, f: 1 };
    for (let f = 1; f <= maxL; f++) { const c = Math.ceil(n / f), w = (W - (c - 1) * G) / c, h = (H - (f - 1) * G) / f, e = Math.min(w / 300, h / 168, 2.6) * (h > 0.8 * w ? 0.8 : 1); if (c <= maxC && e > melhor.e + 0.01) melhor = { e, c, f, r: Math.min(w / 300, h / 168, 2.6) }; }
    area.style.cssText = celular ? '--e:1.15' : !l.length ? '--e:1' : `--e:${(melhor.r || 1).toFixed(3)};height:${Math.floor(H)}px;grid-template:repeat(${melhor.f},minmax(0,1fr))/repeat(${melhor.c},minmax(0,1fr))`;
    pagina %= paginas;
    $('tvPag').textContent = paginas > 1 ? 'página ' + (pagina + 1) + ' de ' + paginas : '';
    area.innerHTML = fixos.concat(resto.slice(pagina * vagas, (pagina + 1) * vagas)).map((x) => `<div class="tc${x.t.enc ? ' enc' : ''}" data-fim="${fimDoPrazo(x)}"${x.sit.fim || x.sit.feito ? ' data-concluido' : ''}><div class="tcT"><b>${esc(x.t.placa || '—')}</b><span class="tcF">${x.t.enc ? 'ENC LANÇADO' : ''}</span></div>
      <div class="tcC">${x.t.enc ? '✓ ' + E.agoraBR(x.t.enc).slice(11, 16) : ''}</div><div class="tcB"><i></i></div><div class="tcO">${esc(x.origem)} → CGE</div>
      <div class="tcN"><span>Planejado<b>${nf(x.p.carregado)}</b></span><span>Recebido<b>${nf(x.p.carregado - x.pend)}</b></span><span class="${x.sit.fechado ? 'nao">Não chegou' : 'abe">Falta descarregar'}<b>${nf(x.pend)}</b></span></div><div class="tcI">${esc(x.t.id)} · deslacre ${hora(x.g.deslacre)} · ${E.turno(x.g.deslacre)}${anterior(x) ? ' anterior' : ''}</div></div>`).join('') || '<p class="tvNada">Nenhum veículo deslacrado com remessas pendentes hoje.</p>';
    tique();
  }
  const textoRelogio = (fim) => { const seg = Math.ceil((fim - Date.now()) / 1000); return (seg <= 0 ? '+ ' : '') + relogio(seg); };
  function tique() {   // a cada segundo: relógio e cronômetros do quadro de alertas e da TV
    $('tvRel').textContent = E.agoraBR().slice(11, 16);
    for (const c of document.querySelectorAll('#alertas .alC')) c.textContent = textoRelogio(Number(c.dataset.fim));
    for (const c of document.querySelectorAll('#tvV .tc:not(.enc)')) {
      const fim = Number(c.dataset.fim), fase = faseDe(fim), conc = 'concluido' in c.dataset;
      c.className = 'tc ' + (conc && fase === 'prazo' ? 'concluido' : fase);
      c.querySelector('.tcF').textContent = (conc ? textoConcluido : textoFase)[fase];
      c.querySelector('.tcC').textContent = textoRelogio(fim);
      c.querySelector('.tcB i').style.width = (fase === 'vencido' ? 100 : Math.min(100, (100 * (fim - Date.now())) / (E.PRAZO_MIN * 60e3))) + '%';   // esvazia com o tempo
    }
  }
  let fases = '';
  function vigiar() {   // passou de 4h30 ou zerou: avisa na hora, sem esperar a próxima leitura
    const agora = emAlerta().map(idAlerta).join();
    if (agora !== fases) { fases = agora; desenhar(); } else tique();
    avisar();
  }
  function desenhar() {
    andamento(); { const um = S.aba === 'painel' || S.aba === 'tv'; Dia.por({ de: um ? diaTela() : $('de').value, ate: um ? diaTela() : $('ate').value }); }
    const l = E.linhas(corta($('de').value, $('ate').value)), n = (d) => l.filter((x) => x.dir === d && x.sit.chave === 'vencido').length;
    $('nChega').innerHTML = n('chega') ? nf(n('chega')) + `<span> ${n('chega') === 1 ? 'esgotado' : 'esgotados'}</span>` : '';
    quadroAlertas(); periodo();
    document.body.classList.toggle('tv', S.aba === 'tv');
    $('secTv').hidden = S.aba !== 'tv'; $('secPainel').hidden = S.aba !== 'painel'; $('secLista').hidden = S.aba === 'painel' || S.aba === 'tv';
    if (S.aba === 'tv') tv(); else if (S.aba === 'painel') painel(); else lista();
  }

  // ---------- planilhas ----------
  $('exp').addEventListener('click', () => Expurgo.abrir()); Expurgo.aoMudar(() => desenhar());
  const achar = (k) => ['chega', 'sai'].flatMap(veiculos).find((v) => v.k === k);
  const COLS = [['Remessa', 20], ['Saca / lote', 18], ['Situação', 34], ['Bipe de carregamento', 20], ['Próxima parada', 22], ['Destino final', 22], ['Placa', 11], ['Viagem', 24], ['Linha', 30], ['Tipo', 12], ['Origem', 22], ['Destino da descarga', 22], ['Saída', 18], ['Deslacre', 18], ['Dia (22:00 às 21:59)', 16], ['Turno', 8], ['Prazo (deslacre + 5 h)', 20], ['Último bipe no JMS depois do carregamento', 40], ['Lançado no JMS em', 20]];
  const limite = (d) => (E.msBR(d) === null ? '' : E.agoraBR(E.msBR(d) + E.PRAZO_MIN * 60e3));
  /** onde a remessa apareceu depois de carregada na origem */
  const ondeEsta = (g, i) => { const v = (g.onde || {})[i[0]]; return !v ? 'ainda não procurada' : v[0] === 'c' ? g.destino + ' · ' + hora(v[1]) : v[0] === 'o' ? v[2] + ' · ' + hora(v[1]) : 'nenhum'; };
  const NA_VIAGEM = 'descarregada nesta viagem';
  function remessas(x) {
    const sit = { vencido: 'Expedido e não chegou (' + (x.dir === 'sai' ? 'passou de 5 h' : 'tempo esgotado') + ')', alerta: 'Em descarga (pré-alerta)', concluido: 'Expedido e não chegou (descarga concluída)', prazo: 'Em descarga', enc: 'Expedido e não chegou (ENC marcado)', transito: 'Sem deslacre no destino', ok: '' }[x.sit.chave];
    const linha = (i, s) => [i[0], i[1], s, i[2], i[3], i[4], x.t.placa, x.t.id, x.t.nome, x.t.sec ? 'secundária' : 'principal', x.origem, x.destino, x.t.saida, x.g.deslacre, E.diaOp(x.g.deslacre), E.turno(x.g.deslacre), x.dir === 'chega' ? limite(x.g.deslacre) : '', i.onde || ondeEsta(x.g, i), E.lancadaEm(x.g, i[0])];
    const l = x.g.itens.map((i) => linha(i, sit));
    for (const i of x.g.achou || []) l.push(linha(i, E.lancadaEm(x.g, i[0]) ? 'Lançada, mas chegou (sem bipe na viagem)' : 'Chegou sem bipe na viagem'));
    for (const [b] of E.lancadasFora(x.g)) l.push(linha(Object.assign([b, '', '', '', ''], { onde: NA_VIAGEM }), 'Lançada, mas chegou (descarregada na viagem)'));
    const antes = x.dir === 'chega' && S.prazo[x.chave];   // o que faltava quando o prazo venceu e já foi registrado
    if (antes) { const agora = new Set(x.g.itens.concat(x.g.achou || []).map((i) => i[0])); for (const i of antes.itens) if (!agora.has(i[0]) && !Expurgo.tem(i[0]) && !(i[1] && Expurgo.tem(i[1]))) l.push(linha(i, 'Registrado depois do prazo')); }
    return l;
  }
  function folha(wb, nome, cols, dados) {
    const ws = wb.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: c[0], width: c[1] }));
    ws.getRow(1).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE60012' } }; });
    dados.forEach((d) => ws.addRow(d.map((v) => (v === '' || v == null ? null : v))));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: dados.length + 1, column: cols.length } };
    return ws;
  }
  async function salvar(nome, wb) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const carimbo = () => E.agoraBR().replace(/[-:]/g, '').replace(' ', '_').slice(0, 13);
  const COLV = [['Sentido', 16], ['Situação', 20], ['Placa', 11], ['Viagem', 24], ['Linha', 30], ['Origem', 22], ['Destino', 30], ['Saída', 18], ['Deslacre', 18], ['Dia (22:00 às 21:59)', 16], ['Turno', 8], ['Planejado', 12], ['Recebido', 12], ['Em descarga', 14], ['Expedido e não chegou', 22], ['% recebido', 12], ['Fim da descarga', 18], ['ENC marcado em', 20], ['Chegou sem bipe na viagem', 26], ['Não chegou: em outra base', 26], ['Lançado no JMS', 16], ['Falta lançar', 14], ['Falta lançar: em outra base', 26], ['Lançado, mas chegou', 20], ['Primeiro lançamento', 20], ['Último lançamento', 20]];
  const linhaResumo = (v) => [v.dir === 'chega' ? 'Recebimento' : 'Expedição', rotulo(v.sit.chave, v.dir), v.t.placa, v.t.id, v.t.nome, v.p.origem, v.destinos.join(', '), v.t.saida, v.c.deslacre, E.diaOp(v.c.deslacre), E.turno(v.c.deslacre), v.p.carregado,
    v.c.desl ? v.c.recebido : null, v.c.desl ? v.c.aberto : null, v.c.desl ? v.c.falta : null, v.c.desl && v.c.carregado ? Math.floor((1000 * v.c.recebido) / v.c.carregado) / 10 : null, v.sit.fim || null, v.dir === 'chega' && v.t.enc ? E.agoraBR(v.t.enc) : null, v.c.desl ? v.c.achadas : null, v.c.desl ? v.c.outra : null, ...(v.c.desl && lancLido(v.c, v.dir) ? [v.c.registro, v.c.lancar, v.c.foraLancar, v.dir === 'chega' && comDono(v.c, v.dir) ? v.c.chegouLanc : null, v.c.prim || null, v.c.ult || null] : [null, null, null, null, null, null])];
  async function excelUm(k) {
    await abrirLista(k.split('|')[0]); const v = achar(k); if (!v) return;
    await comExcel(); const wb = new ExcelJS.Workbook(); folha(wb, 'Veículo', COLV, [linhaResumo(v)]); folha(wb, 'Remessas', COLS, v.ls.flatMap(remessas));
    fecharListas(); await salvar(`NaoChegou_${v.t.placa || ''}_${v.t.id}_${carimbo()}.xlsx`.replace(/[\\/:*?"<>| ]+/g, '_'), wb);
  }
  const POR_ARQUIVO = 80000;    // linhas de remessa por arquivo: acima disso o Chrome não aguenta montar a planilha
  async function excelTudo() {
    await abrirListas();
    const todos = ['chega', 'sai'].flatMap((d) => veiculos(d).sort(porUrgencia)), l = todos.filter((v) => v.c.falta);   // remessas: só o que já é "expedido e não chegou"
    if (!todos.length) return alert('Nenhum veículo no período.');
    const partes = [[]]; let n = 0;
    for (const x of l) { if (n && n + x.c.falta > POR_ARQUIVO) { partes.push([]); n = 0; } partes[partes.length - 1].push(x); n += x.c.falta; }
    const quando = carimbo(), botao = $('tudo'), diz = botao.querySelector('span'); botao.disabled = true;
    try {
      diz.textContent = 'Preparando…'; await comExcel();
      for (let p = 0; p < partes.length; p++) {
        botao.textContent = 'Gerando ' + (p + 1) + ' de ' + partes.length + '…';
        await new Promise((r) => setTimeout(r, 50));
        const wb = new ExcelJS.Workbook(), usados = new Set(['Totais', 'Turnos', 'Veículos']);
        const abas = partes[p].map((v) => { const base = `${v.dir === 'chega' ? 'R' : 'E'} ${v.t.placa || v.t.id.slice(-8)} ${v.dir === 'chega' ? v.p.origem : v.destinos[0]}`.replace(/[\\/:*?\[\]']/g, ' ').slice(0, 27); let nome = base, k = 1; while (usados.has(nome)) nome = base + ' ' + ++k; usados.add(nome); return nome; });
        folha(wb, 'Totais', [['Sentido', 16], ['Medida', 12], ['Planejado', 14], ['Recebido', 14], ['Em descarga', 14], ['Ainda por vir', 14], ['Expedido e não chegou', 24], ['Conferindo no JMS', 18], ['Lançado no JMS', 16], ['Falta lançar', 14], ['Lançado, mas chegou', 20], ['Finalizados no JMS', 20], ['Finalizados só no Feishu', 24]], ['chega', 'sai'].flatMap((d) => {
          const s = soma(d), n = d === 'chega' ? 'Recebimento' : 'Expedição';
          return [[n, 'Remessas', s.planejado, s.recebido, s.aberto, s.vir, s.nao, s.semVer, s.registro, s.lancar, d === 'chega' ? s.chegouLanc : null, null, null], [n, 'Veículos', s.veiculos, s.completos, s.emDescarga, s.nVir, s.comFalta, null, null, s.porLancar, d === 'chega' ? s.comChegouLanc : null, s.finJms, d === 'chega' ? s.finPlan : null]];
        }));
        folha(wb, 'Turnos', [['Sentido', 16], ['Turno', 20], ['Veículos', 12], ['Planejado', 14], ['Recebido', 14], ['Em descarga', 14], ['Ainda por vir', 14], ['Expedido e não chegou', 24], ['Conferindo no JMS', 18], ['Lançado no JMS', 16], ['Falta lançar', 14]],
          ['chega', 'sai'].flatMap((d) => porTurno(d).map((g) => [d === 'chega' ? 'Recebimento' : 'Expedição', g.k, g.viagens, g.carregado, g.recebido, g.aberto, g.vir, g.falta - g.semVer, g.semVer, g.registro, g.lancar])));
        folha(wb, 'Veículos', COLV, todos.map(linhaResumo));
        partes[p].forEach((v, i) => folha(wb, abas[i], COLS, v.ls.filter((x) => x.falta && x.g.deslacre).flatMap(remessas)));
        await salvar(`Expedido_nao_chegou_CGE_${quando}${partes.length > 1 ? '_parte' + (p + 1) : ''}.xlsx`, wb);
      }
    } finally { fecharListas(); botao.disabled = false; diz.textContent = 'Excel de todos os veículos'; }
  }
  function ver(k) {
    const v = achar(k); if (!v) return; S.vendo = k; if (v.t.leve) abrirLista(aberto()).then(() => { if (S.vendo === k && $('ver').open) ver(k); }, (e) => { $('verN').textContent = e.message; });
    const lin = (x, i, onde, chegou) => { const h = E.lancadaEm(x.g, i[0]); return [...i.slice(0, 5), onde, h ? hora(h) + (chegou ? ' · mas chegou' : '') : 'falta lançar', chegou ? 3 : h ? 2 : ((x.g.onde || {})[i[0]] || [])[0] === 'o' ? 1 : 0]; };   // primeiro o que falta lançar (sem bipe em lugar nenhum, depois o que está em outra base), depois o lançado, e por fim o lançado que chegou
    const itens = v.ls.flatMap((x) => [...x.g.itens.map((i) => lin(x, i, ondeEsta(x.g, i))), ...(x.g.achou || []).filter((i) => E.lancadaEm(x.g, i[0])).map((i) => lin(x, i, ondeEsta(x.g, i), true)), ...E.lancadasFora(x.g).map(([b]) => lin(x, [b, '', '', '', ''], NA_VIAGEM, true))]).filter(Boolean).sort((a, b) => a[7] - b[7]), quantas = v.ls.reduce((n, x) => n + x.pend, 0);
    $('verT').textContent = `${v.t.placa || v.t.id} · ${v.p.origem} → ${v.destinos.join(', ')} · ${nf(quantas)} remessas ${!v.c.desl ? 'a caminho (sem deslacre)' : v.c.aberto ? 'ainda sem bipe (em descarga)' : 'que não chegaram'}${v.c.falta && lancLido(v.c, v.dir) ? ` · ${nf(v.c.registro)} lançadas no JMS e ${nf(v.c.lancar)} por lançar` : ''}${v.c.chegouLanc ? ` · ${nf(v.c.chegouLanc)} lançadas que chegaram` : ''}`;
    $('verC').innerHTML = itens.slice(0, 1000).map((i) => `<tr${i[7] > 1 ? '' : ' class="lcr"'}><td>${esc(i[0])}</td><td data-l="Lançado no JMS">${esc(i[6])}</td><td data-l="Saca / lote">${esc(i[1]) || '—'}</td><td data-l="Bipe de carregamento">${hora(i[2])}</td><td data-l="Próxima parada">${esc(i[3]) || '—'}</td><td data-l="Destino final">${esc(i[4]) || '—'}</td><td data-l="Último bipe depois">${esc(i[5])}</td></tr>`).join('');
    $('verN').textContent = v.t.leve ? 'Lendo as remessas deste veículo…' : itens.length > 1000 ? 'Mostrando 1.000. O Excel tem todas.' : '';
    if (!$('ver').open) $('ver').showModal();
  }

  // ---------- eventos ----------
  $('token').onclick = () => window.Menu.abrirToken();   // a janela de colar é a do menu, a mesma em todas as páginas
  $('voz').onclick = () => { S.voz = !S.voz; Guarda.gravar({ voz: S.voz }); botaoVoz(); };
  TokenJms.aoMudar(() => { $('token').classList.toggle('falta', !TokenJms.ler()); botaoToken(); S.vez++; S.lendo = false; ler(); });   // alguém colou um token, aqui ou em outro aparelho
  $('abas').onclick = (e) => { const b = e.target.closest('[data-a]'); if (!b) return; if (comSom() && b.dataset.a !== 'tv') Voz.parar(); S.aba = b.dataset.a; if (S.aba === 'tv') { audio = audio || new AudioContext(); audio.resume(); } /* este clique libera o som no Chrome */ document.querySelectorAll('#abas button').forEach((x) => x.classList.toggle('on', x === b)); desenhar(); };
  $('cards').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { $('fsit').value = $('fsit').value === b.dataset.f ? '' : b.dataset.f; lista(); } };
  $('tabV').onclick = $('secPainel').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if ('mais' in b.dataset) { S.mostra += 30; lista(); } else if (b.dataset.enc) marcarEnc(b.dataset.enc); else if (b.dataset.ver) ver(b.dataset.ver); else if (b.dataset.xl) excelUm(b.dataset.xl).catch((x) => alert('Não exportou: ' + x.message)); };
  $('tvCheia').hidden = !document.fullscreenEnabled;   // o iPhone não tem tela cheia
  $('tvCheia').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
  $('tvSair').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); document.querySelector('#abas [data-a=chega]').click(); };
  setInterval(vigiar, 1000);
  // TV e gerencial em abas diferentes: ENC marcado, Ciente e som valem nas duas na hora
  Guarda.ouvir((c) => {
    if (c.enc) { S.enc = c.enc; desenhar(); }
    if ('voz' in c) { S.voz = c.voz !== false; botaoVoz(); if (!S.voz) Voz.parar(); }
    if (c.parar) encerrar(c.parar.ids);
  });
  function marcarEnc(id) {
    if (S.enc[id]) delete S.enc[id]; else S.enc[id] = Date.now();
    Guarda.gravar({ enc: S.enc }); desenhar();
  }
  $('alertas').onclick = (e) => {
    const b = e.target.closest('[data-ciente]'); if (!b) return;
    const ids = b.dataset.ciente === '*' ? S.tocando : [b.dataset.ciente];
    Guarda.gravar({ parar: { ids, em: Date.now() } }); encerrar(ids);
  };
  addEventListener('pointerdown', () => { Aviso.pedir(); if (audio && audio.state === 'suspended') audio.resume(); });
  setInterval(() => { if (S.aba === 'tv') { pagina++; cartoesTv(comTimer()); } }, 15000);
  addEventListener('resize', () => { if (S.aba === 'tv') cartoesTv(comTimer()); });
  let digitou = 0; $('busca').oninput = () => { lista(); clearTimeout(digitou); digitou = setTimeout(() => procurar(), 400); }; $('fsit').onchange = lista;
  $('ver').addEventListener('close', () => { S.vendo = null; fecharListas(); desenhar(); });   // volta aos totais, que são os de agora
  const releia = () => { S.vez++; S.listou = false; S.lendo = false; desenhar(); ler(); };
  for (const id of ['de', 'ate']) $(id).onchange = () => {
    datasMexidas = true;
    if (!$('de').value) $('de').value = hoje();
    if (!$('ate').value) $('ate').value = hoje();
    if (S.aba === 'painel') $('de').value = $('ate').value;
    if ($('de').value > $('ate').value) $(id === 'de' ? 'ate' : 'de').value = $(id).value;
    releia();
  };
  $('atalhos').onclick = (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    const [de, ate] = janela(b.dataset.p);
    $('de').value = de; $('ate').value = ate; datasMexidas = b.dataset.p !== 'hoje'; releia();
  };
  $('atualizar').onclick = () => { S.vez++; S.lendo = false; ler(true); };
  $('tudo').onclick = () => excelTudo().catch((x) => alert('Não exportou: ' + x.message));
  $('verF').onclick = () => $('ver').close();
  $('verX').onclick = () => excelUm(S.vendo);

  (async () => {
    $('busca').value = new URLSearchParams(location.search).get('busca') || ''; diaAtual(); await comGuardado(); botaoVoz(); await botaoToken(); desenhar();
    if (!(await salvo())) { $('token').classList.add('falta'); }   // quem pede na entrada é o menu
    ler();
    setInterval(() => { if (!S.lendo && Date.now() - S.lidoEm >= (ehHoje() || (soTotais() && $('ate').value >= hoje()) ? CICLO : S.aba === 'tv' ? 2 * CICLO : 10 * CICLO)) ler(); else if (!S.lendo) desenhar(); }, 15e3);   // período que chega até hoje, a cada 30 s; só com dias que já passaram, a cada 5 min (o botão Atualizar lê na hora)
  })();
})();
