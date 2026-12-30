'use strict';
/* KPI Recebimento (tela). Regras e leitura das viagens em analiserecebcore.js. Somente leitura no JMS.
   A página fala só com o próprio servidor (servidor/app.js), que repassa as consultas ao JMS e lê a planilha do Feishu.
   Período = dia da chegada ao CGE. Os cartões e a tabela seguem período, origem e busca; clicar em "fora", "sem registro"…
   de um cartão filtra só a tabela. Período com o dia de hoje é relido sozinho a cada 5 min.
   As visões de gestão (evolução, carta de controle, fechamento e check-in) estão em gestao.js; as viagens lidas ficam em memoria.js. */
(function () {
  const A = window.ANREC, PARALELO = 5, CICLO_MIN = 2, MAX_DIAS = 31;
  const cartoes = matchMedia('(max-width:900px)'), PAGINA = cartoes.matches ? 20 : 100;   // celular e tablet: cada viagem é um cartão, então vêm menos por vez
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (n) => Number(n || 0).toLocaleString('pt-BR');
  const hoje = () => A.diaOp(A.agoraBR());   // o dia vira às 22:00
  const hora = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16) : '—');
  const ddmm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const dur = (m) => { if (m == null) return '—'; const s = m < 0 ? '−' : '', x = Math.round(Math.abs(m)); return s + (x < 60 ? x + ' min' : x < 1440 ? Math.floor(x / 60) + 'h' + String(x % 60).padStart(2, '0') : Math.floor(x / 1440) + 'd ' + Math.floor((x % 1440) / 60) + 'h'); };
  const horas = (m) => { if (m == null) return '—'; const x = Math.round(m); return Math.floor(x / 60) + 'h' + String(x % 60).padStart(2, '0'); };   // sempre em horas, para o rótulo que diz "em horas"
  const pc = (p) => (p == null ? '—' : (p * 100).toLocaleString('pt-BR', { maximumFractionDigits: p > 0 && p < 0.1 ? 1 : 0 }) + '%');

  const IND = {
    s: { nome: 'Saída da origem', regra: 'lacre na origem → saída real · tolerância de 10 min', dentro: 'saíram em até 10 min do lacre', grafico: '% dentro da tolerância, por dia de chegada', col: 'Lacre → saída' },
    c: { nome: 'Chegada no CGE', regra: 'chegada planejada → chegada real no CGE', dentro: 'chegaram até o horário planejado', grafico: '% até o horário planejado, por dia de chegada', col: 'Planejada → real', rot: { ok: 'até o horário', fora: 'depois do horário' } },
    p: { nome: 'Espera no pátio', regra: 'chegada real no CGE → deslacre', dentro: 'em média, da chegada ao deslacre', grafico: 'tempo médio, por dia de chegada', col: 'Chegada → deslacre' },
    d: { nome: 'Descarga', regra: 'deslacre → fim da descarga da operação · máximo de 3 h', dentro: 'descarregados em até 3 h', grafico: '% em até 3 h, por dia de chegada', col: 'Deslacre → fim' }
  };
  /** o que cada quadro do cartão significa (pedido do usuário) */
  const SENTIDO = {
    s: { me: 'tempo médio do lacre até a saída real', mx: 'viagem que mais demorou para sair depois do lacre' },
    c: { at: 'de quem chegou depois do horário planejado', ad: 'de quem chegou antes do horário planejado', mx: 'viagem que mais passou do horário planejado' },
    p: { me: 'tempo médio da chegada ao CGE até o deslacre', mx: 'viagem que mais esperou no pátio pelo deslacre' },
    d: { me: 'tempo médio do deslacre até o fim da descarga', mx: 'viagem que mais demorou para descarregar' }
  };
  const ADIANTADOS = 'Média em horas de veículos adiantados';   // nome pedido pelo usuário, no lugar de "Adianto médio"
  const SIT = { ok: ['✓', 'dentro'], fora: ['!', 'fora'], inv: ['⇄', 'horários invertidos'], sem: ['–', 'sem registro'] };
  const CAMPOS = ['s', 'c', 'p', 'd'], rotulo = (k, sit) => (IND[k].rot || {})[sit] || (sit === 'inv' && INVERTIDO[k]) || SIT[sit][1];
  const INVERTIDO = { s: 'saída antes do lacre', p: 'deslacre antes da chegada', d: 'fim antes do deslacre' };   // o usuário não entendeu "fora de ordem": dizer o que está invertido
  /** diferença para o horário planejado, em palavras */
  const difPlano = (m) => (m === 0 ? 'na hora' : (m < 0 ? 'adiantou ' : 'atrasou ') + dur(Math.abs(m)));
  const COLS = [
    { k: 'id', t: 'Viagem', v: (v) => v.id }, { k: 'origem', t: 'Origem', v: (v) => v.origem },
    { k: 'lacre', t: 'Lacre na origem', v: (v) => v.lacre }, { k: 'saida', t: 'Saída real', v: (v) => v.saida }, { k: 's', t: IND.s.col, v: (v) => v.s.min, i: true },
    { k: 'plano', t: 'Chegada planejada', v: (v) => v.plano }, { k: 'chegada', t: 'Chegada no CGE', v: (v) => v.chegada || v.deslacre }, { k: 'c', t: IND.c.col, v: (v) => v.c.min, i: true },
    { k: 'deslacre', t: 'Deslacre', v: (v) => v.deslacre }, { k: 'p', t: IND.p.col, v: (v) => v.p.min, i: true },
    { k: 'fim', t: 'Fim da descarga', v: (v) => v.fim }, { k: 'd', t: IND.d.col, v: (v) => v.d.min, i: true }
  ];

  const S = { de: A.somaDia(hoje(), -6), ate: hoje(), origem: '', busca: '', f: null, ord: 'chegada', desc: true, mostra: PAGINA,
    vista: 'periodo', viagens: [], viagensFora: [], todas: [], fora: [], cache: new Map(), meses: {}, pedidos: new Set(), naFila: new Set(), mesFech: '', mesCarta: '', ind: 's', fChk: '', tol: 10, inicio: Date.now(), srv: { marca: null, em: 0, indo: null, ok: false },   // ok: o servidor está lendo os meses, esta página não precisa
   
    fs: { mapa: null, em: 0, erro: '', sem: false }, tc: { mapa: new Map(), lendo: false, falta: 0, erro: '', sem: false, em: 0 }, vez: 0, lendo: false, prog: 0, msg: '', erro: '', falhas: 0, lidoEm: 0, acao: '' };

  // ---------- JMS (somente consulta) ----------
  class SemSessao extends Error {} // falta o token ou o JMS recusou: quem resolve é o botão do token
  const { ler: tkSalvo } = window.TokenJms;
  /** consulta o servidor da página: { status, json } */
  async function buscar(url, token, seg) {
    let r;
    try { r = await fetch(url, { headers: { authToken: token }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(seg * 1000) }); }
    catch (e) { throw new Error(e.name === 'TimeoutError' ? 'o servidor da página não respondeu em ' + seg + ' s' : 'este aparelho não alcançou o servidor da página: confira a internet'); }
    try { return { status: r.status, json: (await r.json()) || {} }; } catch (_) { throw new Error('o servidor da página respondeu ' + r.status + ' sem dados'); }
  }
  async function api(caminho, q, teste) {
    const tk = teste || (tkSalvo() || {}).valor; if (!tk) throw new SemSessao('falta o token do JMS');
    let ultimo = '';
    for (let t = 0; t < 3; t++) {
      if (t) await new Promise((r) => setTimeout(r, 2000 * t));
      try {
        const { status, json: j } = await buscar('/api/jms/' + caminho + '?' + new URLSearchParams(q), tk, 60);
        if (status === 401 || status === 403 || j.code === 401 || (!j.erro && j.code !== 1 && /token|login|expir|登录/i.test(String(j.msg || '')))) { if (!teste) window.TokenJms.recusado(); throw new SemSessao('o JMS recusou o token: está vencido ou foi copiado incompleto'); }
        if (j.code === 1) { if (!teste) window.TokenJms.valeu(); return j.data || {}; }
        ultimo = j.erro || 'o JMS respondeu: ' + String(j.msg || 'sem mensagem').slice(0, 120) + ' (código ' + j.code + ')';
      } catch (e) { if (e instanceof SemSessao) throw e; ultimo = String((e && e.message) || e); }
    }
    throw new Error(ultimo);
  }

  // ---------- planilha do Feishu (somente leitura): chegada, deslacre e fim da descarga quando o JMS não tem ----------
  /** nunca derruba a leitura do JMS: com falha, segue o que já tinha lido da planilha e avisa */
  async function atualizarPlanilha() {
    const tk = (tkSalvo() || {}).valor; if (!tk) return;
    try {
      const { status, json: j } = await buscar('/api/planilha', tk, 120);
      if (status === 401) { window.TokenJms.recusado(); if (!S.lendo && !S.fundo && !S.erro) { S.erro = 'o JMS recusou o token: está vencido ou foi copiado incompleto'; S.acao = 'token'; desenhar(); } return; }   // lendo o JMS, é a leitura que avisa
      if (j.erro || !j.linhas) throw new Error(j.erro || 'o servidor da página respondeu ' + status);
      if (j.expurgo !== undefined) window.Expurgo.daPlanilha(j.expurgo);   // null = a planilha não tem a aba; sem o campo = não deu para ler, fica a última lista
      S.fs.sem = !j.configurada; S.fs.mapa = j.configurada ? A.horarios(j.linhas) : null; S.fs.em = Date.now(); S.fs.erro = '';
    } catch (e) { S.fs.erro = String((e && e.message) || e); }
    juntar(); desenhar();
  }
  /** tudo o que já foi lido, com a planilha completando o que o JMS não tem; as desconsideradas ficam à parte */
  function juntar() {
    S.todas = []; S.fora = []; const X = window.Expurgo;
    for (const v0 of S.cache.values()) { if (!v0) continue; const v = A.valer(v0, S.fs.mapa, S.tc.mapa.get(v0.id)); if (v.dia) (X.tem(v.id) ? S.fora : S.todas).push(v); }   // sem chegada nem deslacre no JMS nem chegada na Techis a viagem ainda não chegou, mesmo que a planilha tenha horário
    const quando = (v) => (v.chegada || v.deslacre) + v.id; for (const l of [S.todas, S.fora]) l.sort((a, b) => (quando(a) < quando(b) ? 1 : -1));   // mais novas primeiro: no empate do maior tempo aparece a mais recente, seja qual for a ordem da leitura
    const noPeriodo = (v) => v.dia >= S.de && v.dia <= S.ate; S.viagens = S.todas.filter(noPeriodo); S.viagensFora = S.fora.filter(noPeriodo);
  }

  // ---------- rastreamento da Techis (somente leitura): a hora de chegada que vale em todas as visões ----------
  /** viagem terminada na Techis não muda mais; as outras são relidas de tempos em tempos enquanto são recentes */
  function techisVencida(v) {
    const x = S.tc.mapa.get(v.id); if (!x) return true; const idade = Date.now() - x.em;
    return !v.dia || v.dia >= A.somaDia(hoje(), -3) ? idade >= (x.fim && x.chegadas.length ? 6 * 60 : CICLO_MIN) * MIN : !x.fim && idade >= 24 * 60 * MIN;
  }
  /** as viagens que a visão aberta mostra ou pode mostrar: as que chegaram nela (com folga de um dia, porque a Techis pode mudar o dia da chegada) e as que saíram e o JMS ainda não dá como chegadas */
  function daVisao() {
    const f = doPeriodo() ? [[S.de, S.ate]] : G.meses().map((m) => [m + '-01', ateDe(m)]), h = hoje();
    return [...S.cache.values()].filter((v) => v && f.some(([a, b]) => (v.dia ? v.dia >= A.somaDia(a, -1) && v.dia <= A.somaDia(b, 1) : (v.saida || v.lacre) && (v.saida || v.lacre).slice(0, 10) <= b && (v.saida || v.lacre).slice(0, 10) >= A.somaDia(a, -A.ANTES) && (v.saida || v.lacre).slice(0, 10) >= A.somaDia(h, -A.ANTES))))
      .sort((a, b) => ((a.dia || a.saida) < (b.dia || b.saida) ? 1 : -1));
  }
  /** das mais novas para as mais antigas, em lotes */
  const lerTechis = () => S.tc.indo || (S.tc.indo = lerTechis1().finally(() => { S.tc.indo = null; }));   // já em andamento: espera a mesma
  async function lerTechis1() {
    const T = S.tc, tk = (tkSalvo() || {}).valor; if (!tk || (T.erro || T.sem) && Date.now() - T.em < CICLO_MIN * MIN) return;
    let fila = daVisao().filter(techisVencida).map((v) => v.id); if (!fila.length) return; T.lendo = true; T.erro = ''; T.falta = T.total = fila.length; desenhar();
    try {
      while (fila.length) {
        const lote = fila.slice(0, 20), { status, json: j } = await buscar('/api/techis?ids=' + lote.map(encodeURIComponent).join(','), tk, 120);
        if (j.erro || !j.viagens) throw new Error(j.erro || 'o servidor da página respondeu ' + status);
        T.sem = !j.configurada; T.em = Date.now(); if (T.sem) break;
        const pares = Object.entries(j.viagens).map(([id, x]) => [id, { chegadas: x.chegadas, fim: x.fim, achou: x.achou, pos: x.pos, em: Date.now() }]); for (const [id, x] of pares) T.mapa.set(id, x); guardar(pares.map(([id, x]) => ['t:' + id, x]));
        fila = fila.slice(lote.length); T.falta = fila.length; if (window.Carga.aberta()) { juntar(); desenhar(); } else andamento();
        if (!pares.length) throw new Error('a Techis não devolveu nenhuma viagem');
      }
    } catch (e) { T.erro = String((e && e.message) || e); T.em = Date.now(); }
    T.lendo = false; T.falta = 0; juntar(); desenhar();
  }

  // ---------- leitura: o que a visão mostra e, em segundo plano, os três últimos meses ----------
  const MIN = 60e3, DO_PERIODO = ['periodo', 'checkin'], Mem = window.Memoria;
  /** viagens guardadas neste navegador. Sem token elas não aparecem */
  async function carregar() {
    try {
      const m = new Map(await Mem.tudo()), corte = A.somaMes(hoje().slice(0, 7), -12) + '-01', velhas = [];
      S.srv.marca = m.get('versao') === A.VERSAO ? m.get('srv') : null; if (m.get('versao') !== A.VERSAO) { await Mem.limpar(); await Mem.gravar([['versao', A.VERSAO]]); return; }   // guardadas com regra antiga: lê de novo
      for (const [k, x] of m) if (k.startsWith('t:') && x && x.chegadas) { if (x.em < Date.now() - 400 * 864e5) velhas.push(k); else S.tc.mapa.set(k.slice(2), x); }
      for (const [k, v] of m) if (k.startsWith('v:')) { if (v && v.dia && v.dia < corte) velhas.push(k); else if (!S.cache.has(k.slice(2))) S.cache.set(k.slice(2), v); }
      S.meses = Object.fromEntries(Object.entries(m.get('meses') || {}).filter(([x]) => x + '-01' >= corte)); if (velhas.length) await Mem.apagar(velhas);
    } catch (_) { S.semMemoria = true; }
  }
  /** o servidor lê para todos a cada 30 s: aqui se pega o que mudou. Hoje e os três últimos meses vêm prontos; fora disso, ou sem o servidor, esta página lê o JMS ela mesma */
  async function doServidor() {
    if (S.srv.indo) return S.srv.indo; S.srv.v = S.cache; S.srv.t = S.tc.mapa; S.srv.em = Date.now();
    return S.srv.indo = window.Prontos.kpi(S.srv).then((x) => {
      const j = x && !x.espera && x.j; S.srv.ok = !!x; if (!j) return false; let novo = j.m.length > 0; const T = S.tc; if (j.techis.em) { T.em = j.techis.em; T.erro = j.techis.erro; T.sem = false; for (const id of S.cache.keys()) { const t = T.mapa.get(id); if (t) t.em = Math.max(t.em, j.techis.em); } }
      for (const [m, y] of Object.entries(j.meses)) if (!S.meses[m] || y.em > S.meses[m].em) { S.meses[m] = y; novo = true; } const h = hoje(); S.srv.semana = !j.inteiro && doPeriodo() && S.de < h && S.de >= A.somaDia(h, -7) ? j.semana : null;
      if (S.ate <= h && (S.de === h || (j.inteiro && S.de >= j.inteiro))) { S.lidoPeriodo = S.de + S.ate; S.lidoEm = S.ate === h ? j.em : Date.now(); S.quantas = S.quantas || [1, 1]; S.falhas = S.ate === h ? j.faltas : 0; }
      const m = A.mesDe(h); if (j.meses[m]) S.meses[m] = { em: Math.max(S.meses[m].em, j.em), falhas: j.meses[m].falhas }; return novo;   // o mês corrente está em dia enquanto o servidor estiver lendo hoje
    }).finally(() => { S.srv.indo = null; });
  }
  const guardar = (pares) => Mem.gravar(pares).catch(() => { S.semMemoria = true; });
  const ateDe = (m) => (A.fimMes(m) < hoje() ? A.fimMes(m) : hoje());
  /** o mês precisa ser lido? Lido depois de 10 dias do fim, não muda mais; antes disso relê de tempos em tempos */
  function vencido(m) {
    const x = S.meses[m]; if (!x) return true; const idade = Date.now() - x.em; if (x.falhas) return idade >= CICLO_MIN * MIN;
    return A.agoraBR(x.em).slice(0, 10) > A.somaDia(A.fimMes(m), 10) ? false : idade >= (A.fimMes(m) >= hoje() ? CICLO_MIN * MIN : 6 * 60 * MIN);
  }
  const doPeriodo = () => DO_PERIODO.includes(S.vista);
  const periodoVencido = () => S.lidoPeriodo !== S.de + S.ate || (S.ate >= hoje() && Date.now() - S.lidoEm >= CICLO_MIN * MIN);
  function tarefas(forcar) {   // o período que o servidor acabou de entregar não é lido de novo no JMS por este aparelho: abre na hora, com a leitura de até 30 s atrás
    const t = [], mes = (m, fundo) => ({ de: m + '-01', ate: ateDe(m), mes: m, fundo });
    if (doPeriodo()) { if (forcar || !S.srv.ok || periodoVencido()) t.push({ de: S.de, ate: S.ate }); } else for (const m of G.meses()) if (forcar || vencido(m)) t.push(mes(m));
    for (const m of [...S.pedidos, ...(S.srv.ok ? [] : G.ultimos(3))]) if (vencido(m) && !t.some((x) => x.mes === m) && (!S.meses[m] || m !== hoje().slice(0, 7))) t.push(mes(m, true));   // o mês atual já lido só é relido quando está na tela
    return t;
  }
  /** a tela mostra algo que ainda está sendo lido? */
  const ocupado = () => S.lendo || (S.fundo && G.meses().some((m) => S.naFila.has(m)));
  /** viagem que não precisa ser lida de novo: a que já tem tudo e a antiga; lida logo que chegou, é conferida mais uma vez depois de 3 dias */
  function guardada(r, forcar) {
    const v = S.cache.get(r.shipmentNo); if (v === undefined) return false; if (v === null) return true; if (!v.dia) return false;
    if (v.chk && v.chk.app === undefined && A.conferir(v, null, 0).quem === 'outro') return false;   // guardada antes de se anotar como o check-in foi feito
    const firme = v.em >= S.inicio || A.agoraBR(v.em).slice(0, 10) >= A.somaDia(v.dia, 3); return firme && (A.completa(v) || (!forcar && v.dia < A.somaDia(hoje(), -2)));
  }
  /** lê uma faixa de dias de chegada (o período da tela ou um mês inteiro) */
  async function lerFaixa({ de, ate, mes, fundo }, forcar, vale) {
    const de_ = mes ? ' de ' + G.nomeMes(mes).toLowerCase() : ''; S.prog = 0.03; S.msg = 'lendo a lista de viagens' + de_ + '…'; andamento();
    const lista = await A.listar(api, de, ate); if (!vale()) return; const conta = !fundo || !doPeriodo(); if (conta) S.listou = true;
    // o que o JMS tirou da lista (viagem cancelada) sai também do que está guardado
    const tem = new Set(lista.map((r) => r.shipmentNo)), a = A.somaDia(de, 1 - A.ANTES), b = A.somaDia(ate, A.DEPOIS - 1), sumiram = [...S.cache].filter(([id, v]) => v && v.partida && v.partida.slice(0, 10) >= a && v.partida.slice(0, 10) <= b && !tem.has(id)).map(([id]) => id);
    if (sumiram.length) { sumiram.forEach((id) => S.cache.delete(id)); Mem.apagar(sumiram.map((id) => 'v:' + id)).catch(() => {}); }
    const fila = lista.filter((r) => !guardada(r, forcar)), total = fila.length, lidas = [], antes = S.quantas || [0, 0]; let feitas = 0, falhas = 0; if (conta) S.quantas = [antes[0], antes[1] + total];
    const naTela = () => (mes ? !doPeriodo() && G.meses().includes(mes) : true); juntar();
    await Promise.all(Array.from({ length: fundo ? 3 : PARALELO }, async () => {
      while (fila.length && vale()) {
        const r = fila.shift();
        try { const v = await A.ler(api, r); if (v) v.em = Date.now(); S.cache.set(r.shipmentNo, v); lidas.push(['v:' + r.shipmentNo, v]); } catch (e) { if (e instanceof SemSessao) throw e; falhas++; }
        feitas++; if (!vale()) return; if (conta && S.quantas) S.quantas[0]++;
        S.prog = 0.1 + 0.9 * (feitas / total); S.msg = 'lendo as viagens' + de_ + ': ' + nf(feitas) + ' de ' + nf(total);
        if (feitas % 25 === 0) { guardar(lidas.splice(0)); if (naTela()) { juntar(); desenhar(); } else andamento(); } else andamento();
      }
    })).finally(() => { if (lidas.length) guardar(lidas.splice(0)); });
    if (!vale()) return;
    const m = A.mesDe(de); if (de === m + '-01' && ate === ateDe(m)) { S.meses[m] = { em: Date.now(), falhas }; guardar([['meses', S.meses]]); }
    if (mes) S.naFila.delete(mes); else { S.lidoEm = Date.now(); S.lidoPeriodo = de + ate; } if (!falhas && de <= hoje() && ate >= hoje()) try { localStorage.setItem('kpi-recebimento.hojeEm', String(Date.now())); } catch (_) { /* só a página principal usa */ } if (!fundo) S.falhas += falhas;
    juntar();
  }

  /** forcar = relê também as viagens antigas que ainda não têm todos os horários */
  async function ler(forcar) {
    if (S.aberta !== alvo()) cobrir();
    if (window.TokenJms.estado() === 'lendo') await window.TokenJms.conferir();   // primeira vez neste aparelho: o servidor diz se o sistema já tem token
    const vez = ++S.vez, vale = () => vez === S.vez, token = !!tkSalvo();
    if (token && !S.carregou) { S.carregou = S.lendo = true; andamento(); await carregar(); if (!vale()) return; juntar(); }
    const planilha = token ? atualizarPlanilha().catch(() => {}) : null;   // junto com o servidor, não depois dele
    if (token) for (const t0 = Date.now(); ;) { await doServidor(); if (!vale()) return; if (!S.srv.semana || forcar || Date.now() - t0 > 4 * MIN) break; S.lendo = S.listou = true; S.quantas = S.srv.semana; S.msg = 'o servidor está lendo a semana para todos…'; juntar(); if (S.aberta === alvo()) desenhar(); else andamento(); await new Promise((ok) => setTimeout(ok, 2500)); if (!vale()) return; }   // servidor recém-ligado: um lê, todos esperam o mesmo
    const fila = tarefas(forcar); S.naFila = new Set(fila.map((t) => t.mes).filter(Boolean)); S.lendoPeriodo = doPeriodo() ? S.de + S.ate : '';
    S.lendo = fila.some((t) => !t.fundo); S.fundo = !S.lendo && !!fila.length; S.erro = S.acao = S.erroFundo = ''; S.falhas = 0; S.prog = 0.03; S.msg = ''; S.listou = false; S.quantas = null; desenhar();
    if (!fila.length) { S.msg = ''; juntar(); await planilha; await lerTechis(); abrir(); return; }   // tudo guardado e em dia: a planilha confirma o token
    const frenteFeita = async () => { S.msg = 'lendo a planilha do Feishu…'; andamento(); await planilha; if (!vale()) return; S.msg = 'lendo a chegada na Techis…'; await lerTechis(); if (!vale()) return; S.lendo = false; S.lendoPeriodo = ''; S.fundo = true; S.msg = ''; juntar(); abrir(); desenhar(); };
    try {
      for (const t of fila) {
        if (t.fundo && S.lendo) { await frenteFeita(); if (!vale()) return; }
        try { await lerFaixa(t, forcar && !t.fundo, vale); } catch (e) { if (!t.fundo || e instanceof SemSessao) throw e; S.erroFundo = String((e && e.message) || e); break; }
        if (!vale()) return; if (t.fundo) desenhar();
      }
      if (S.lendo) await frenteFeita(); if (!vale()) return;
    } catch (e) { if (!vale()) return; S.vez++; S.erro = String((e && e.message) || e); S.acao = e instanceof SemSessao ? 'token' : ''; juntar(); }
    S.lendo = S.fundo = false; S.naFila = new Set(); S.lendoPeriodo = ''; S.msg = ''; S.prog = 0; desenhar(); if (!S.erro) { await lerTechis(); if (vale()) abrir(); } else if (S.aberta !== alvo()) { andamento(); if (S.acao !== 'token') setTimeout(() => { if (vale2()) ler(false); }, 20e3); }
  }
  /** o que a tela está mostrando: mudou para algo ainda não lido, a tela de carregamento volta */
  const alvo = () => (doPeriodo() ? S.de + S.ate : G.meses().join());
  /** período dentro de outro já lido inteiro nesta visita: os números já estão certos, não precisa cobrir. Senão cobre, com um botão para desistir e voltar ao período que estava aberto */
  function cobrir() {
    const [de, ate] = S.inteiro || []; if (doPeriodo() && de && de <= S.de && ate >= S.ate) { S.aberta = alvo(); juntar(); window.Carga.por('kpi', passos(true), true); return; }
    window.Carga.cobrir('kpi'); if (de) window.Carga.voltar(`Voltar para ${de === ate ? ddmm(de) : ddmm(de) + ' a ' + ddmm(ate)}`, () => { S.vista = 'periodo'; history.replaceState(null, '', location.pathname); periodo(de, ate); });
  }
  const pronto = () => (doPeriodo() ? S.lidoPeriodo === S.de + S.ate : G.meses().every((m) => S.meses[m]));
  const vale2 = () => !S.lendo && S.erro && S.acao !== 'token';
  /** tudo lido? abre a tela. Viagem que o JMS não entregou é tentada de novo duas vezes; depois abre dizendo quantas faltaram */
  function abrir() {
    if (S.erro || S.lendo || S.aberta === alvo() || !pronto()) return; if (S.falhas && (S.voltas = (S.voltas || 0) + 1) < 3) { S.lidoPeriodo = ''; return void setTimeout(() => ler(false), 1500); }
    S.voltas = 0; S.aberta = alvo(); if (doPeriodo() && !(S.inteiro && S.inteiro[0] <= S.de && S.inteiro[1] >= S.ate)) S.inteiro = [S.de, S.ate]; juntar(); desenhar(); window.Carga.por('kpi', passos(true), true);
  }
  function passos(fim) {
    const T = S.tc, n = S.quantas || [0, 0], ms = doPeriodo() ? [] : G.meses(), p = (nome, feito, de, erro) => ({ n: nome, feito, de, erro: feito < de ? erro || '' : '', vai: S.lendo });
    return [...(ms.length ? [p(ms.length === 1 ? 'Mês no JMS' : 'Meses no JMS', ms.filter((m) => S.meses[m]).length, ms.length)] : []), p('Lista de viagens no JMS', fim || S.listou ? 1 : 0, 1, S.erro), p('Viagens lidas uma a uma no JMS', fim ? n[1] - S.falhas : n[0], fim || S.listou ? n[1] : 1, S.falhas ? nf(S.falhas) + ' não lidas' : ''), p('Controle de pátio', S.fs.em || S.fs.sem ? 1 : 0, 1, S.fs.erro),
      p('Chegada na Techis', fim && !T.erro && !T.sem ? 1 : T.total && !T.sem ? T.total - T.falta : 0, fim || !T.total ? 1 : T.total, T.erro || (T.sem ? 'Techis desligada no servidor' : ''))];
  }
  /** lê só se a visão aberta precisa de algo que não está sendo lido */
  function lerSePreciso() {
    if (!S.lendo && !S.erro) lerTechis().then(() => { if (!S.lendo) abrir(); });
    const lendoIsso = doPeriodo() ? S.lendo && S.lendoPeriodo === S.de + S.ate : (S.lendo || S.fundo) && G.meses().every((m) => S.naFila.has(m) || !vencido(m));
    if (!lendoIsso && (doPeriodo() ? periodoVencido() : G.meses().some(vencido))) ler(false);
  }

  // ---------- dados da tela ----------
  const filtradas = () => { const b = S.busca.trim().toUpperCase(); return S.viagens.filter((v) => (!S.origem || v.origem === S.origem) && (!b || [v.id, v.linha, v.placa, v.carreta, v.transp].join(' ').toUpperCase().includes(b))); };
  /** filtro aberto por um clique no cartão: situação, viagem do maior tempo ou fim da descarga vindo do Feishu */
  /** a viagem usa neste indicador (sem k: em algum) horário que veio da planilha? */
  const doFeishu = (v, k) => !!(((!k || k === 'c' || k === 'p') && v.chegPlanilha) || ((!k || k === 'p' || k === 'd') && v.deslPlanilha) || ((!k || k === 'd') && v.fimPlanilha));
  const passa = (v) => { const f = S.f; return !f || (f.id ? v.id === f.id : f.fonte ? doFeishu(v, f.campo) : v[f.campo].sit === f.sit); };
  const tituloF = (f) => IND[f.campo].nome + ': ' + (f.id ? (f.campo === 'c' || f.campo === 's' ? 'maior atraso' : 'maior tempo') : f.fonte ? 'horário não achado no JMS, vindo do Feishu' : rotulo(f.campo, f.sit));
  function daTabela(l) {
    const col = COLS.find((c) => c.k === S.ord), s = S.desc ? -1 : 1, vazio = (x) => x === '' || x == null;
    return l.filter(passa).sort((a, b) => {
      const x = col.v(a), y = col.v(b);
      if (vazio(x) || vazio(y)) return vazio(x) - vazio(y); // sem horário sempre no fim
      return s * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) || a.id.localeCompare(b.id);
    });
  }

  // ---------- desenho ----------
  function cartao(k, l, dias) {
    const I = IND[k], r = A.resumo(l, k), meta = k !== 'p';
    const bt = (sit, rot) => (r[sit] || sit === 'ok' || sit === 'fora' ? `<button type="button" class="fb${S.f && S.f.campo === k && S.f.sit === sit ? ' on' : ''}" data-c="${k}" data-s="${sit}"><span class="ic ${sit}">${SIT[sit][0]}</span><b>${nf(r[sit])}</b> ${rot}</button>` : '');
    const maxM = Math.max(1, ...dias.map((d) => d.p.media || 0)), passo = Math.ceil(dias.length / 8);
    const barras = dias.map((d) => {
      const x = d[k], val = meta ? x.pct : x.media, alt = val == null ? 0 : Math.max(2, (meta ? val : val / maxM) * 100);
      const dica = `<b>${ddmm(d.dia)}</b><br>` + (val == null ? 'sem viagem medida' : meta ? `${pc(val)}: ${nf(x.ok)} de ${nf(x.base)} viagens` : `${dur(val)} em média, ${nf(x.medidos)} viagens`);
      return `<div class="b" tabindex="0" data-d="${esc(dica)}" aria-label="${esc(dica.replace(/<[^>]+>/g, ' '))}">${dias.length <= 10 && val != null ? `<em>${meta ? pc(val) : dur(val)}</em>` : ''}<i style="height:${(alt * 0.76).toFixed(1)}%"></i></div>`;
    }).join('');
    const doJms = { c: [['chegPlanilha', 'a chegada']], p: [['chegPlanilha', 'a chegada'], ['deslPlanilha', 'o deslacre']], d: [['fimPlanilha', 'o fim da descarga'], ['deslPlanilha', 'o deslacre']] }[k] || [];
    const partes = doJms.map(([c, oque]) => [l.filter((v) => v[c]).length, oque]).filter(([n]) => n).map(([n, oque], i) => `<b>${nf(n)}</b> ${i ? '' : n === 1 ? 'viagem ' : 'viagens '}${n === 1 ? 'não tinha' : 'não tinham'} ${oque}`);
    const nT = l.filter((v) => v.chegTechis).length, nJ = l.filter((v) => v.chegada && !v.chegTechis && !v.chegPlanilha).length, tec = (k === 'c' || k === 'p') && l.length ? `Chegada pela Techis em <b>${nf(nT)}</b> e pelo check-in do JMS em <b>${nf(nJ)}</b>. ` : '';
    return `<article class="cd${dias.length > 1 ? '' : ' sg'}"><h2>${I.nome}<small>${I.regra}</small></h2>
      <div class="gr"><b>${meta ? pc(r.pct) : dur(r.media)}</b><span>${I.dentro}</span></div>
      <div class="fx">${meta ? bt('ok', rotulo(k, 'ok')) + bt('fora', rotulo(k, 'fora')) : `<span class="fb"><b>${nf(r.medidos)}</b> medidas</span>`}${bt('sem', 'sem registro')}${bt('inv', k === 'd' ? 'fim com hora errada' : rotulo(k, 'inv'))}</div>${partes.length ? `<button type="button" class="fonte${S.f && S.f.fonte && S.f.campo === k ? ' on' : ''}" data-c="${k}" data-fonte="feishu"><span class="fsh">Feishu</span><span>${tec}${partes.join(' e ')} no JMS: ${partes.length > 1 ? 'vieram' : 'veio'} da planilha</span></button>` : `<div class="fonte jms"><span class="fsh">JMS</span><span>${tec || 'horários lidos só do JMS'}</span></div>`}
      <div class="st">${(k === 'c' ? [['Atraso médio', r.atraso, 'at'], [ADIANTADOS, r.adianto, 'ad', horas], ['Maior atraso', r.maior > 0 ? r.maior : null, 'mx']] : [['Média', r.media, 'me'], k === 's' ? ['Maior atraso', r.maior > 0 ? r.maior : null, 'mx'] : ['Maior tempo', r.maior, 'mx']]).map(([t, x, c, f]) => `<div class="kv ${c}${x == null ? ' nd' : ''}"><small>${t}</small><em>${SENTIDO[k][c]}</em><span><b>${(f || dur)(x)}</b>${c === 'mx' && x != null ? `<button type="button" class="mid" data-c="${k}" data-id="${esc(r.maiorId)}" title="Mostrar esta viagem na tabela">${esc(r.maiorId)}</button>` : ''}</span></div>`).join('')}</div>
      ${dias.length > 1 ? `<div class="gf"><small>${I.grafico}</small><div class="bs">${barras}</div><div class="ex">${dias.map((d, i) => `<span>${i % passo ? '' : ddmm(d.dia)}</span>`).join('')}</div></div>` : ''}</article>`;
  }
  /** de onde veio cada horário, para explicar o invertido: deslacre do JMS com fim da planilha pode se cruzar */
  const origemHoras = (v, k) => (k === 'd' ? `Deslacre ${hora(v.deslacre)} (${v.deslPlanilha ? 'Feishu' : 'JMS'}) e fim ${hora(v.fim)} (${v.fimPlanilha ? 'Feishu' : 'JMS'}). ${v.d.curta ? 'O JMS não tem o término da operação e o da planilha é curto demais para uma descarga. ' : ''}` : '') + 'Não entra no percentual nem na média.';
  const COPIA = 'O check-in da planilha é igual ao deslacre: não mede o atraso nem a espera.';
  const etiquetaDe = (v, k) => (k === 'p' && v.p.sit === 'sem' && !v.chegPlanilha ? '<span class="tg sem">sem registro</span>' : (k === 'p' || k === 'c') && v.chegPlanilha && v[k].sit === 'sem' ? `<span title="${COPIA}">${etiqueta(v[k])}</span>` : v[k].sit === 'inv' ? `<span class="tg inv" title="${esc(origemHoras(v, k))}"><span class="ic inv">${v[k].curta ? SIT.fora[0] : SIT.inv[0]}</span><span>${v[k].curta ? `só ${dur(v[k].min)}` : INVERTIDO[k]}</span></span>` : etiqueta(v[k]));
  const etiqueta = (x) => (x.sit === 'med' ? `<span class="tg">${dur(x.min)}</span>` : `<span class="tg ${x.sit}"><span class="ic ${x.sit}">${SIT[x.sit][0]}</span>${x.sit === 'ok' || x.sit === 'fora' ? dur(x.min) : SIT[x.sit][1]}</span>`);
  const doFs = (s, col) => `<td title="Não achado no JMS: ${col} da planilha CGE Controle de Pátio">${hora(s)} <span class="fsh">Feishu</span><small>não achado no JMS</small></td>`;
  const quando = (s, plan) => (s ? `<td${plan ? ' title="JMS e planilha não batem: vale o do JMS"' : ''}>${hora(s)}${plan ? `<small class="dif">planilha ${hora(plan)}</small>` : ''}</td>` : '<td class="q">—</td>');
  /** a chegada que vale e, embaixo, o check-in do JMS e a Techis lado a lado */
  const chegou = (v, d) => (v.ponto && v.ponto.sit ? `<td class="chg" title="${esc(window.CHEGADA.diz(v.ponto))}"><span class="hf">${v.chegada ? `${hora(v.chegada)} <span class="fsh">${v.chegTechis ? 'Techis' : v.chegPlanilha ? 'Feishu' : 'JMS'}</span>` : '<span class="nao">sem hora de chegada</span>'}</span>${window.CHEGADA.selo(v.ponto, '', true)}${d.chegada ? `<small class="dif">planilha ${hora(d.chegada)}</small>` : ''}</td>` : v.chegPlanilha ? doFs(v.chegada, 'CHECK-IN') : quando(v.chegada, d.chegada));
  const etiquetaPlano = (x) => (x.sit === 'sem' ? etiqueta(x) : `<span class="tg ${x.sit}"><span class="ic ${x.sit}">${SIT[x.sit][0]}</span>${difPlano(x.min)}</span>`);
  const tira = (v) => `<button type="button" class="tira" data-exp="${esc(v.id)}" title="Desconsiderar esta viagem" aria-label="Desconsiderar a viagem ${esc(v.id)}">${window.Icone('tirar')}<span>Desconsiderar</span></button>`;
  const linha = (v, d = A.diferente(v, S.fs.mapa) || {}) => `<tr><td><b>${esc(v.id)}</b>${tira(v)}<small class="ln" title="${esc(v.linha)}">${esc(v.linha)}</small><small>${esc([v.placa, v.carreta].filter(Boolean).join(' + ') || 'sem placa')}</small></td>
    <td title="${esc(v.rota)}">${esc(v.origem)}${v.segue ? `<small>segue para ${esc(v.segue)}</small>` : ''}<small>${v.fimCarga ? 'fim da carga ' + hora(v.fimCarga) : 'fim da carga sem registro'}</small></td>
    ${quando(v.lacre)}${quando(v.saida)}<td class="i">${etiquetaDe(v, 's')}</td>${quando(v.plano)}${chegou(v, d)}<td class="i">${etiquetaPlano(v.c)}</td>${v.deslPlanilha ? doFs(v.deslacre, 'DESLACRE') : quando(v.deslacre, d.deslacre)}<td class="i">${etiquetaDe(v, 'p')}</td>${v.fimPlanilha ? doFs(v.fim, 'TÉRMINO DESCARGA') : quando(v.fim, d.fim)}<td class="i">${etiquetaDe(v, 'd')}</td></tr>`;

  function planilhaTxt() {
    const f = S.fs; if (f.erro) return `<span class="erro">Planilha do Feishu não lida: ${esc(f.erro)}${f.mapa ? ' (valendo a leitura das ' + A.agoraBR(f.em).slice(11, 16) + ')' : ''}</span>`;
    return f.sem ? 'Planilha do Feishu não configurada no servidor: valem só os horários do JMS' : f.mapa ? `Planilha do Feishu lida às <b>${A.agoraBR(f.em).slice(11, 16)}</b>, ${nf(f.mapa.size)} viagens com horário` : '';
  }
  /** com token aceito o botão some do topo (fica o link do rodapé); volta quando falta o token ou o JMS o recusa */
  function botoesTk() {
    const tem = !!tkSalvo(), falta = S.acao === 'token';
    $('token').hidden = tem && !falta; $('token').classList.toggle('falta', falta); $('trocar').hidden = !tem;
  }
  function andamento() {
    if (S.aberta !== alvo()) { window.Carga.por('kpi', passos(false), false); window.Carga.motivo(S.erro && S.acao !== 'token' ? S.erro[0].toUpperCase() + S.erro.slice(1) + '. Tentando de novo.' : S.acao === 'token' ? 'O sistema está sem token do JMS.' : '', S.acao === 'token'); }
    const par = !!S.erro, lendo = ocupado();
    $('vivo').className = 'live' + (lendo ? ' ler' : par ? ' par' : ''); $('liveTxt').textContent = lendo ? 'LENDO O JMS…' : par ? 'SEM LEITURA' : 'ATUALIZADO';
    $('progBox').classList.toggle('off', !S.lendo && !S.fundo); $('prog').style.width = Math.round(S.prog * 100) + '%';
    $('erro').textContent = S.erro; botoesTk();
    $('frescor').innerHTML = [S.msg && esc(S.msg), !S.lendo && doPeriodo() && S.lidoEm && `Lido às <b>${A.agoraBR(S.lidoEm).slice(11, 16)}</b>` + (S.ate >= hoje() ? ` · relê sozinho a cada ${S.srv.ok ? window.ritmoDaLeitura() : CICLO_MIN + " min"}` : ''), S.erro && S.cache.size && 'mostrando o que já estava guardado neste navegador', S.erroFundo && `<span class="erro">Meses anteriores não lidos: ${esc(S.erroFundo)}</span>`, S.falhas && `<span class="erro">${nf(S.falhas)} ${S.falhas === 1 ? 'viagem não lida' : 'viagens não lidas'}: clique em Atualizar</span>`, planilhaTxt()].filter(Boolean).join(' · ');
  }
  function desenhar() {
    andamento();
    const l = filtradas(), h = hoje(), v = S.vista, per = v === 'periodo', fora = S.viagensFora.length, X = window.Expurgo.todos().size;
    document.querySelectorAll('#abas button').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    for (const x of ['periodos', 'de', 'ateTxt', 'ate', 'busca']) $(x).hidden = !doPeriodo();
    $('mes').hidden = v === 'evolucao'; const ms = G.ultimos(12), op1 = doPeriodo() ? '<option value="">Escolher o mês</option>' : v === 'carta' ? '<option value="">Últimos 3 meses</option>' : '', opM = op1 + ms.map((m) => `<option value="${m}">${G.nomeMes(m)}</option>`).join('');
    if ($('mes').dataset.h !== opM) { $('mes').innerHTML = opM; $('mes').dataset.h = opM; } $('mes').value = v === 'fechamento' ? G.mesFech() : v === 'carta' ? S.mesCarta : ms.find((m) => S.de === m + '-01' && S.ate === ateDe(m)) || '';
    $('abreExp').innerHTML = 'Desconsiderar' + (X ? ` <b>${nf(X)}</b>` : '');
    for (const x of ['cards', 'tbl', 'nota']) $(x).hidden = !per; $('visao').hidden = per; $('dica').hidden = true;
    if (S.de) Dia.por({ de: S.de, ate: S.ate });
    $('resumo').innerHTML = !doPeriodo() ? '' : `<b>${nf(l.length)}</b> ${l.length === 1 ? 'viagem chegou' : 'viagens chegaram'} ao CGE ${S.de === S.ate ? 'em ' + ddmm(S.de) : 'de ' + ddmm(S.de) + ' a ' + ddmm(S.ate)}${fora ? ` · ${nf(fora)} ${fora === 1 ? 'desconsiderada' : 'desconsideradas'}` : ''}`;
    $('de').value = S.de; $('ate').value = S.ate; $('de').max = $('ate').max = h;
    const atalho = S.ate === h ? (S.de === h ? 'hoje' : S.de === A.somaDia(h, -6) ? '7' : S.de === A.somaDia(h, -29) ? '30' : '') : S.de === S.ate && S.de === A.somaDia(h, -1) ? 'ontem' : '';
    document.querySelectorAll('#periodos button').forEach((b) => b.classList.toggle('on', b.dataset.p === atalho));
    const ors = [...new Set((doPeriodo() ? S.viagens : S.todas).map((v) => v.origem).concat(S.origem || []))].sort((a, b) => a.localeCompare(b)), op = '<option value="">Todas as origens</option>' + ors.map((o) => `<option>${esc(o)}</option>`).join('');
    if ($('origem').dataset.h !== op) { $('origem').innerHTML = op; $('origem').dataset.h = op; } $('origem').value = S.origem;
    $('excel').disabled = ocupado();
    if (!per) { const foco = document.activeElement; if (S.lendo && foco && foco.id === 'tol') return; const aberto = !!document.querySelector('#visao details[open]'); G.desenhar(); const d = document.querySelector('#visao details'); if (d) d.open = aberto; return; }
    const t = daTabela(l), dias = A.porDia(l, S.de, S.ate);
    $('cards').innerHTML = CAMPOS.map((k) => cartao(k, l, dias)).join('');
    $('cab').innerHTML = COLS.map((c) => `<th data-o="${c.k}"${c.i ? ' class="i"' : ''} aria-sort="${S.ord === c.k ? (S.desc ? 'descending' : 'ascending') : 'none'}">${c.t}${S.ord === c.k ? (S.desc ? ' ↓' : ' ↑') : ''}</th>`).join('');
    $('tTit').textContent = S.f ? tituloF(S.f) : 'Viagens';
    const nDif = t.filter((v) => A.diferente(v, S.fs.mapa)).length; $('tSub').textContent = nf(t.length) + (t.length === 1 ? ' viagem' : ' viagens') + (nDif ? ` · ${nf(nDif)} com horário diferente na planilha (vale o JMS)` : ''); $('limpar').hidden = !S.f; $('legFs').hidden = !t.some((v) => doFeishu(v));
    $('corpo').innerHTML = t.slice(0, S.mostra).map((v) => linha(v)).join('') || `<tr><td colspan="${COLS.length}" class="vazio">${S.lendo ? 'lendo o JMS…' : S.erro ? esc(S.erro) : 'Nenhuma viagem com esses filtros.'}</td></tr>`;
    for (const tr of $('corpo').rows) if (tr.cells.length > 1) COLS.forEach((c, i) => { tr.cells[i].dataset.l = c.t; });   // no celular, cada horário mostra o nome da coluna
    $('mais').hidden = t.length <= S.mostra; $('mais').textContent = 'Mostrar mais ' + nf(Math.min(PAGINA, t.length - S.mostra));
    $('excel').disabled = !t.length || ocupado();
  }

  // ---------- Excel: resumo geral + as viagens que estão na tabela, ou a visão de gestão aberta ----------
  const dt = (s) => { const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/.exec(s || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))) : null; };
  const topo = (ws) => { const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF212529' } }; h.alignment = { vertical: 'middle', wrapText: true }; h.height = 32; };
  async function exportar() {
    await window.comExcel(); const wb = new ExcelJS.Workbook(); wb.creator = 'Painel CGE';
    const nome = S.vista === 'periodo' ? doPeriodoExcel(wb) : G.excel(wb);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = nome + '.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function doPeriodoExcel(wb) {
    const l = filtradas(), t = daTabela(l);
    const r = wb.addWorksheet('Resumo', { views: [{ state: 'frozen', ySplit: 1 }] });
    r.columns = [['Indicador', 22], ['Regra', 52], ['% dentro', 11], ['Dentro', 10], ['Fora', 10], ['Sem registro', 13], ['Horários invertidos', 19], ['Média (min)', 13], ['Maior tempo (min)', 13], ['Viagem do maior tempo', 22], ['Atraso médio (min)', 13], [ADIANTADOS, 20]].map(([header, width]) => ({ header, width }));
    const int = (x) => (x == null ? null : Math.round(x));
    for (const k of CAMPOS) { const x = A.resumo(l, k), m = k !== 'p', c = k === 'c', sem = c && !(x.maior > 0); r.addRow([IND[k].nome, IND[k].regra, m ? x.pct : null, m ? x.ok : null, m ? x.fora : null, x.sem, x.inv, c ? null : int(x.media), sem ? null : x.maior, sem ? '' : x.maiorId, c ? int(x.atraso) : null, c && x.adianto != null ? Math.round(x.adianto) / 1440 : null]); if (c) r.lastRow.getCell(12).numFmt = '[h]:mm'; }
    r.getColumn(3).numFmt = '0.0%'; [8, 9, 11].forEach((c) => (r.getColumn(c).numFmt = '#,##0')); topo(r);
    r.addRow([]); r.addRow(['Período', ddmm(S.de) + ' a ' + ddmm(S.ate) + ' (chegada ao CGE)']); r.addRow(['Origem', S.origem || 'Todas']); if (S.busca.trim()) r.addRow(['Busca', S.busca.trim()]); r.addRow(['Viagens', l.length]); if (S.viagensFora.length) r.addRow(['Desconsideradas', S.viagensFora.length, 'fora da conta por decisão da equipe; ver a aba Desconsideradas']);
    r.addRow(['Chegada: Techis', l.filter((v) => v.chegTechis).length, 'rastreador; é a que vale']); r.addRow(['Chegada: JMS', l.filter((v) => v.chegada && !v.chegPlanilha && !v.chegTechis).length, 'check-in do JMS; a Techis não tinha a hora']); r.addRow(['Check-in feito antes de chegar', l.filter((v) => window.CHEGADA.pego(v.ponto)).length]); r.addRow(['Chegada: Feishu', l.filter((v) => v.chegPlanilha).length, 'não achada no JMS; horário da planilha CGE Controle de Pátio (CHECK-IN)']); r.addRow(['Chegada: nenhuma', l.filter((v) => !v.chegada).length]);
    r.addRow(['Deslacre: JMS', l.filter((v) => v.deslacre && !v.deslPlanilha).length]); r.addRow(['Deslacre: Feishu', l.filter((v) => v.deslPlanilha).length, 'não achado no JMS; horário da planilha CGE Controle de Pátio (DESLACRE)']); r.addRow(['Deslacre: nenhum', l.filter((v) => !v.deslacre).length]);
    r.addRow(['Fim da descarga: JMS', l.filter((v) => v.fim && !v.fimPlanilha).length]); r.addRow(['Fim da descarga: Feishu', l.filter((v) => v.fimPlanilha).length, 'não achado no JMS; horário da planilha CGE Controle de Pátio (TÉRMINO DESCARGA)']); r.addRow(['Fim da descarga: nenhum', l.filter((v) => !v.fim).length]);
    folhaViagens(wb, t); if (S.viagensFora.length) G.folhaExp(wb, S.viagensFora);
    return 'KPI_Recebimento_' + S.de + '_a_' + S.ate;
  }
  function folhaViagens(wb, t) {
    const ws = wb.addWorksheet('Viagens', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] }), H = 17;
    ws.columns = [['Viagem', 20], ['Linha', 24], ['Placa', 11], ['Carreta', 11], ['Transportadora', 28], ['Origem', 14], ['Destino final', 14], ['Rota', 30], ['Fim da carga na origem', H], ['Lacre na origem', H], ['Saída real', H], ['Lacre → saída (min)', 13], ['Saída em até 10 min', 16],
      ['Chegada planejada no CGE', H], ['Chegada no CGE', H], ['Fonte da chegada', 27], ['Check-in no JMS', H], ['Chegada na Techis', H], ['Check-in x chegada', 38], ['Planejada → real (min; negativo = adiantou)', 19], ['Chegada x planejado', 18], ['Deslacre', H], ['Fonte do deslacre', 27], ['Chegada → deslacre (min)', 15], ['Fim da descarga', H], ['Fonte do fim da descarga', 27], ['Deslacre → fim (min)', 13], ['Descarga em até 3 h', 16]].map(([header, width]) => ({ header, width }));
    const res = (x, k) => ({ ok: 'Dentro', fora: 'Fora', inv: x.curta ? 'Curta demais (planilha)' : INVERTIDO[k][0].toUpperCase() + INVERTIDO[k].slice(1), sem: 'Sem registro' }[x.sit]);
    const fonte = (fs, x) => (fs ? 'Feishu (não achado no JMS)' : x ? 'JMS' : '');
    for (const v of t) ws.addRow([v.id, v.linha, v.placa, v.carreta, v.transp, v.origem, v.segue || 'MG CGE', v.rota, dt(v.fimCarga), dt(v.lacre), dt(v.saida), v.s.min, res(v.s, 's'), dt(v.plano), dt(v.chegada), v.chegTechis ? 'Techis' : fonte(v.chegPlanilha, v.chegada), dt(v.ponto && v.ponto.h), dt(v.ponto && v.ponto.fReal === 'Techis' ? v.ponto.real : ''), v.ponto && v.ponto.sit ? window.CHEGADA.diz(v.ponto) : '', v.c.min, { ok: 'Até o horário', fora: 'Depois do horário', sem: 'Sem registro' }[v.c.sit], dt(v.deslacre), fonte(v.deslPlanilha, v.deslacre), v.p.min, dt(v.fim), fonte(v.fimPlanilha, v.fim), v.d.min, res(v.d, 'd')]);
    [9, 10, 11, 14, 15, 17, 18, 22, 25].forEach((c) => (ws.getColumn(c).numFmt = 'dd/mm/yyyy hh:mm')); [12, 20, 24, 27].forEach((c) => (ws.getColumn(c).numFmt = '#,##0')); topo(ws);
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 28 } };
  }

  const G = window.Gestao({ S, A, IND, CAMPOS, esc, nf, hora, ddmm, dur, $, hoje, filtradas, folhaViagens, tira, PAGINA });

  // ---------- eventos ----------
  function periodo(de, ate) {
    if (!de || !ate) return desenhar();
    if (de > ate) [de, ate] = [ate, de];
    if (A.somaDia(de, MAX_DIAS - 1) < ate) { alert('Período longo demais\nEscolha até ' + MAX_DIAS + ' dias.'); return desenhar(); }
    Object.assign(S, { de, ate, f: null, mostra: PAGINA }); juntar(); ler(false);
  }
  $('periodos').addEventListener('click', (e) => { const p = e.target.dataset.p, h = hoje(); if (!p) return; if (p === 'hoje') periodo(h, h); else if (p === 'ontem') periodo(A.somaDia(h, -1), A.somaDia(h, -1)); else periodo(A.somaDia(h, 1 - Number(p)), h); });
  $('de').addEventListener('change', (e) => periodo(e.target.value, S.ate < e.target.value ? e.target.value : S.ate));
  $('ate').addEventListener('change', (e) => periodo(S.de > e.target.value ? e.target.value : S.de, e.target.value));
  // ---------- visões de gestão ----------
  const VISTAS = ['periodo', 'evolucao', 'carta', 'fechamento', 'checkin'];
  function ver(v, mais) { Object.assign(S, { vista: v, f: null, mostra: PAGINA }, mais); history.replaceState(null, '', location.pathname + (v === 'periodo' ? '' : '#' + v)); if (S.aberta !== alvo()) cobrir(); desenhar(); lerSePreciso(); }
  $('abas').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; ver(b.dataset.v); if (cartoes.matches) b.scrollIntoView({ inline: 'center', block: 'nearest' }); });
  $('mes').addEventListener('change', (e) => { const m = e.target.value; if (S.vista === 'fechamento') ver('fechamento', { mesFech: m }); else if (S.vista === 'carta') ver('carta', { mesCarta: m }); else if (m) periodo(m + '-01', ateDe(m)); });
  $('visao').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.ler) { S.pedidos.add(d.ler); ler(false); } else if (d.fechar) { ver('fechamento', { mesFech: d.fechar }); scrollTo(0, 0); } else if (d.ind) { S.ind = d.ind; desenhar(); }
    else if (d.dia) { ver('periodo'); periodo(d.dia, d.dia); } else if (d.abre) window.Expurgo.abrir(); else if (d.volta) { window.Expurgo.tirar(d.volta); juntar(); desenhar(); }
    else if (d.chk !== undefined) { S.fChk = d.chk; S.mostra = PAGINA; desenhar(); } else if (d.maischk !== undefined) { S.mostra += PAGINA; desenhar(); }
    else if (d.exp) window.Expurgo.abrir(d.exp);
  });
  $('visao').addEventListener('change', (e) => { if (e.target.id === 'tol') { S.tol = Number(e.target.value); S.mostra = PAGINA; e.target.blur(); desenhar(); } });
  $('abreExp').addEventListener('click', () => window.Expurgo.abrir()); $('corpo').addEventListener('click', (e) => { const b = e.target.closest('[data-exp]'); if (b) window.Expurgo.abrir(b.dataset.exp); });
  window.Expurgo.aoMudar(() => { juntar(); desenhar(); });
  let larg = innerWidth, medir = 0; addEventListener('resize', () => { if (innerWidth === larg) return; larg = innerWidth; clearTimeout(medir); medir = setTimeout(() => { if (S.vista !== 'periodo') desenhar(); }, 200); });   // o gráfico é desenhado na largura da tela

  $('origem').addEventListener('change', (e) => { S.origem = e.target.value; S.mostra = PAGINA; desenhar(); });
  $('busca').addEventListener('input', (e) => { S.busca = e.target.value; S.mostra = PAGINA; desenhar(); });
  $('cards').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; const d = b.dataset, n = { campo: d.c, sit: d.s, id: d.id, fonte: d.fonte }; S.f = S.f && Object.keys(n).every((c) => S.f[c] === n[c]) ? null : n; S.mostra = PAGINA; desenhar(); $('rol').scrollTop = 0; if (S.f && cartoes.matches) document.querySelector('.tbl').scrollIntoView({ behavior: 'smooth' }); });   // no celular as viagens ficam longe do cartão tocado
  $('limpar').addEventListener('click', () => { S.f = null; desenhar(); $('rol').scrollTop = 0; });
  $('cab').addEventListener('click', (e) => { const h = e.target.closest('[data-o]'); if (!h) return; if (S.ord === h.dataset.o) S.desc = !S.desc; else { S.ord = h.dataset.o; S.desc = true; } desenhar(); $('cab').parentElement.scrollLeft = 0; });   // no celular a ordem escolhida vai para o começo da fila
  $('mais').addEventListener('click', () => { S.mostra += PAGINA; desenhar(); });
  // ---------- token do JMS: a janela de colar é a do menu, a mesma em todas as páginas ----------
  for (const b of ['token', 'trocar']) $(b).addEventListener('click', () => window.Menu.abrirToken());
  window.TokenJms.aoMudar(() => { S.lidoEm = 0; S.erro = S.acao = ''; ler(false); });   // alguém colou um token, aqui ou em outro aparelho
  $('atualizar').addEventListener('click', () => ler(true));
  $('excel').addEventListener('click', () => exportar().catch((e) => alert('Não exportou\n' + ((e && e.message) || e))));
  const dica = (b) => { const d = $('dica'); if (!b) { d.hidden = true; return; } d.innerHTML = b.dataset.d; d.hidden = false; const r = b.getBoundingClientRect(), z = parseFloat(getComputedStyle(document.body).zoom) || 1; d.style.left = Math.max(8, Math.min(innerWidth / z - d.offsetWidth - 8, (r.left + r.width / 2) / z - d.offsetWidth / 2)) + 'px'; d.style.top = Math.max(8, r.top / z - d.offsetHeight - 6) + 'px'; };
  for (const q of [$('cards'), $('visao')]) {
    q.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') dica(e.target.closest('.b')); }); q.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') dica(null); });
    q.addEventListener('focusin', (e) => dica(e.target.closest('.b'))); q.addEventListener('focusout', () => dica(null));
  }
  document.addEventListener('click', (e) => dica(e.target.closest('#cards .b,#visao .b'))); document.addEventListener('touchmove', () => dica(null), { passive: true });   // no celular: o toque na barra mostra o número; rolar a tela ou tocar fora esconde
  setInterval(async () => { if (document.hidden || S.lendo || S.erro) return; if (S.carregou && Date.now() - S.srv.em >= window.Prontos.RITMO - 1e3 && await doServidor()) { await atualizarPlanilha(); } if (!S.lendo && !S.erro) lerSePreciso(); }, 15e3);
  S.busca = $('busca').value = new URLSearchParams(location.search).get('busca') || '';
  const pedida = location.hash.slice(1); if (VISTAS.includes(pedida)) S.vista = pedida;
  desenhar(); ler(false);   // sem token, quem pede na entrada é o menu
})();
