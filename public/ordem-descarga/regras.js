'use strict';
/* ORDEM DE DESCARGA: qual caminhão descarregar primeiro para a carga pegar a saída do CGE (contas, sem tela e sem rede; usado pela página e pelo servidor).
   HORÁRIO DA SAÍDA: só do JMS. A viagem criada manda; sem viagem ainda, vale o cadastro da linha (habilitada, vigente e que roda no dia), marcado como cadastro.
   EM QUAL SAÍDA CADA BASE VAI, na ordem: 1) onde ela embarcou de verdade nas últimas 48 h; 2) linha do JMS que para nela; 3) grupo do plano de docas; 4) grupo sem
   saída própria no JMS segue pelo MG CHV (confirmado pela operação em 24/12/2026). Fora disso fica "sem saída confirmada": nunca se presume um horário.
   CARGA PRONTA = começar a descarga + tempo de descarga e triagem. JANELA = 1ª saída depois da carga pronta. COMEÇAR ATÉ = hora da saída − esse tempo. */
(function (root) {
  const no = typeof module === 'object' && module.exports, R = no ? require('../tv-q7m4xk/regras.js') : root.TV, { txt, up, soma, entre, somaDia } = R;
  const PADRAO = { tempo: 120, critico: 60, atencao: 120, min: 30, por: 'janela' }, CHV = 'MG CHV';
  const MESMO_NOME = 360, MESMO_LUGAR = 45, SEM_VIAGEM = 30, MUDOU = 5, MIN_REAL = 5, PARTE = 0.2, NIVEIS = ['priorizar', 'atencao', 'normal', 'semjan'];

  // ---------- nomes ----------
  /** 'DC TFL- MG' e 'DC TFL -MG' são o mesmo nome */
  const norm = (s) => up(s).replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-');
  /** mesmo lugar com nomes diferentes: a planilha escreve 'DC VAG' e 'VAG', o JMS 'VAG -MG'. 'BTM -MG' e 'F BTM-MG' continuam sendo duas bases */
  const lugar = (s) => { const n = norm(s); return /^(MG |DC |PA )?CHV\b/.test(n) ? CHV : n.replace(/-MG$/, '').replace(/^DC /, '').replace(/ ?001$/, '').trim(); };

  // ---------- saídas do CGE ----------
  /** a linha roda neste dia? dias: 1 = segunda ... 7 = domingo */
  function roda(l, dia) {
    if ((l.ini && l.ini > dia) || (l.fim && l.fim < dia)) return false; const d = txt(l.dias), w = new Date(dia + 'T12:00:00Z').getUTCDay() || 7;
    return !d || (/^\d{2,7}$/.test(d) ? d.split('') : d.split(/\D+/)).includes(String(w));
  }
  /** cadastro + viagens -> saídas de ontem até depois de amanhã, em ordem. st: confirmada (viagem criada) | cadastro (viagem ainda não criada) | atrasada (passou da hora e não saiu) | saiu | cancelada | semviagem */
  function janelas(o, agora) {
    const hoje = agora.slice(0, 10), oc = [], pares = [], out = [], usadas = new Set(), lidas = !!(o.linhas && o.linhas.length), falta = (o.falta || []).join(' '), faltaTipo = (t) => (t === 'P' ? /principais/ : /secund/).test(falta), vs = (o.saidas || []).filter((v) => v.t);
    for (let d = -1; d <= 2; d++) { const dia = somaDia(hoje, d); for (const l of o.linhas || []) if (l.passa || roda(l, dia)) oc.push({ l, t: dia + ' ' + l.hora + ':00' }); }
    for (const x of oc) for (const v of vs) {
      if (v.tipo !== x.l.tipo) continue; const m = Math.abs(entre(x.t, v.t)), igual = !!v.nome && norm(v.nome) === norm(x.l.nome);
      if (igual ? m <= MESMO_NOME : !x.l.passa && !v.passa && m <= MESMO_LUGAR && lugar(v.para) === lugar(x.l.para)) pares.push({ x, v, n: m + (igual ? 0 : 1000) + (v.cancel ? 5000 : 0) });
    }
    pares.sort((a, b) => a.n - b.n || a.v.id.localeCompare(b.v.id)); for (const p of pares) if (!p.x.v && !usadas.has(p.v.id)) { p.x.v = p.v; usadas.add(p.v.id); }
    const poe = (l, v, cad) => {
      const t = v ? v.t : cad, base = v && v.serve.length ? v : l, serve = [...new Set(base.serve.concat(l ? l.serve : []))];
      const st = !v ? (o.saidas && entre(t, agora) > SEM_VIAGEM ? 'semviagem' : 'cadastro') : v.cancel ? 'cancelada' : v.saiu ? 'saiu' : t < agora ? 'atrasada' : 'confirmada';
      out.push({ t, cad, dif: v && cad ? entre(cad, v.t) : 0, para: (v || l).para, lugar: lugar((v || l).para), serve: serve.map(lugar), nomes: serve, nome: (v && v.nome) || (l && l.nome) || '', tipo: (v || l).tipo, id: v ? v.id : '', saiu: v ? v.saiu : '', qtd: v ? v.qtd : 0, st, semLinha: lidas && !l && !faltaTipo((v || l).tipo) });
    };
    for (const x of oc) if (x.v || !x.l.passa) poe(x.l, x.v || null, x.t);
    for (const v of vs) if (!usadas.has(v.id) && !v.cancel) poe(null, v, '');
    return out.sort((a, b) => a.t.localeCompare(b.t) || a.para.localeCompare(b.para));
  }
  /** ainda dá para embarcar nela? */
  const aberta = (j, agora) => (j.st === 'confirmada' || j.st === 'cadastro') && j.t >= agora;

  // ---------- em qual saída cada base vai ----------
  /** devolve f(base) -> { para: [lugares], f: 'embarque' | 'linha' | 'plano' | 'chv', g, n, pct } ou null */
  function roteador(o, js) {
    const real = new Map(), sondado = new Set(), direto = new Map(), saem = new Set(), porNome = new Map(), porLugar = new Map(), memo = new Map(), grupos = new Map();
    for (const e of o.embarques || []) { const L = lugar(e.para); sondado.add(L); for (const [b, n] of Object.entries(e.d)) { const k = norm(b), m = real.get(k) || new Map(); m.set(L, (m.get(L) || 0) + n); real.set(k, m); } }
    for (const j of js) if (j.st !== 'cancelada') { saem.add(j.lugar); for (const s of j.serve) { if (!direto.has(s)) direto.set(s, new Set()); direto.get(s).add(j.lugar); } }
    for (const [b, x] of Object.entries((o.docas && o.docas.bases) || {})) { porNome.set(norm(b), x.g); const k = lugar(b); porLugar.set(k, porLugar.has(k) && porLugar.get(k) !== x.g ? '' : x.g); }
    const doGrupo = (g) => { if (!grupos.has(g)) { const l = new Set(); for (const p of g.split('|')) { const k = lugar(p); if (saem.has(k)) l.add(k); else for (const x of direto.get(k) || []) l.add(x); } grupos.set(g, [...l]); } return grupos.get(g); };
    function achar(base) {
      const k = norm(base), L = lugar(base), g = porNome.get(k) || porLugar.get(L) || '', r = real.get(k), d = [...(direto.get(L) || [])];
      if (r) { const n = [...r.values()].reduce((a, x) => a + x, 0), bons = [...r].filter(([, x]) => x >= MIN_REAL && x / n >= PARTE).sort((a, b) => b[1] - a[1]); if (bons.length && (!d.length || d.some((x) => sondado.has(x)))) return { para: bons.map((x) => x[0]), f: 'embarque', g, n, pct: Math.round(100 * bons[0][1] / n) }; }
      if (d.length) return { para: d, f: 'linha', g };
      if (g) { const l = doGrupo(g); if (l.length) return { para: l, f: 'plano', g }; if (saem.has(CHV)) return { para: [CHV], f: 'chv', g }; }
      return null;
    }
    return (base) => { if (!memo.has(base)) memo.set(base, achar(base)); return memo.get(base); };
  }

  // ---------- cada caminhão ----------
  const estagio = (v) => (v.sit === 'feito' ? 'feito' : v.sit === 'descg' ? 'doca' : v.naFila ? 'patio' : 'caminho');
  /** c = { js, rota, cargas, agora, p }. Reparte a carga pelas saídas e diz até que horas começar */
  function avaliar(v, c) {
    const { agora, p } = c, est = estagio(v), carga = c.cargas[v.id], d = (carga && carga.d) || null, m = new Map();
    const inicio = est === 'patio' ? agora : est === 'doca' ? v.ini || v.desl || v.chegou || agora : v.esperada ? (v.esperada > agora ? v.esperada : agora) : ''; let pronta = inicio ? soma(inicio, p.tempo) : ''; if (est === 'doca' && pronta < agora) pronta = agora;
    for (const [b, n] of Object.entries(d || {})) { const r = b === '—' ? null : c.rota(b), k = r ? r.para.slice().sort().join('|') : ''; if (!m.has(k)) m.set(k, { k, para: r ? r.para : [], q: 0, bases: [] }); const g = m.get(k); g.q += n; g.bases.push({ b, n, r }); }
    const grupos = [...m.values()].map((g) => {
      g.bases.sort((a, b) => b.n - a.n); const js = c.js.filter((j) => g.para.includes(j.lugar)), livres = js.filter((j) => aberta(j, agora)), plano = v.plan ? js.find((j) => j.st !== 'cancelada' && j.st !== 'semviagem' && j.t >= v.plan) : null;
      const alvo = pronta ? livres.find((j) => j.t >= pronta) : null, k = alvo ? livres.indexOf(alvo) : -1; Object.assign(g, { nome: alvo ? alvo.para : js.length ? js[0].para : g.para.join(' / '), alvo: alvo || null, depois: livres[k + 1] || null, folga: alvo ? entre(pronta, alvo.t) : null, limite: alvo ? soma(alvo.t, -p.tempo) : '' });
      g.perdeu = plano && plano !== alvo && (plano.saiu || !alvo || plano.t < alvo.t) ? plano : null;
      g.nivel = !alvo ? 'semjan' : g.folga <= p.critico ? 'priorizar' : g.folga <= p.atencao ? 'atencao' : 'normal'; return g;
    }).sort((a, b) => (a.alvo ? a.alvo.t : '9').localeCompare(b.alvo ? b.alvo.t : '9') || b.q - a.q);
    const total = grupos.reduce((s, g) => s + g.q, 0), min = Math.min(p.min, Math.max(1, total)), pac = Object.fromEntries(NIVEIS.map((n) => [n, grupos.filter((g) => g.nivel === n).reduce((s, g) => s + g.q, 0)])), nivel = !d || !total ? 'semcarga' : NIVEIS.find((n) => pac[n] >= min) || NIVEIS.find((n) => pac[n]) || 'semjan';
    const urg = grupos.filter((g) => g.alvo && g.q >= min).concat(grupos.filter((g) => g.alvo)).sort((a, b) => (a.q < min) - (b.q < min) || a.limite.localeCompare(b.limite))[0] || null;
    const atraso = est !== 'feito' && v.plan ? Math.max(0, entre(v.plan, v.chegou || (v.esperada > agora ? v.esperada : agora))) : 0;
    return { v, est, grupos, total, pac, nivel, urg, limite: urg ? urg.limite : '', pronta, atraso, erro: !!(carga && carga.erro), lida: !!d, risco: pac.priorizar + pac.atencao, perdeu: grupos.filter((g) => g.perdeu && g.q >= min) };
  }
  /** quem descarrega primeiro. Prioridade marcada (planilha ou Fila do pátio) vem antes; depois a janela mais apertada ou, se a pessoa escolher, o mais atrasado */
  function ordenar(l, p, marcadas) {
    const pr = (marcadas || []).map(up), pos = (t) => { const i = pr.indexOf(t.v.id); return t.v.prio ? -1 : i < 0 ? pr.length : i; }, nv = (t) => (t.nivel === 'semcarga' ? 4 : NIVEIS.indexOf(t.nivel)), chega = (t) => t.v.chegou || t.v.esperada || '9';
    const janela = (a, b) => nv(a) - nv(b) || (a.limite || '9').localeCompare(b.limite || '9') || b.risco - a.risco;
    return l.slice().sort((a, b) => pos(a) - pos(b) || (p.por === 'atraso' ? b.atraso - a.atraso || janela(a, b) : janela(a, b) || b.atraso - a.atraso) || chega(a).localeCompare(chega(b)) || a.v.id.localeCompare(b.v.id));
  }

  /** tudo de uma vez. lista = TV.juntar(...); o = dados da ordem. Devolve { p, js, rota, patio, doca, caminho, feitos } */
  function calcular(lista, o, agora, opcoes, marcadas) {
    const p = Object.assign({}, PADRAO, opcoes), js = janelas(o || {}, agora), rota = roteador(o || {}, js), c = { js, rota, cargas: (o && o.cargas) || {}, agora, p }, hoje = R.diaOp(agora);
    const l = lista.filter((v) => !v.cancelada && (v.sit === 'feito' ? v.fim && R.diaOp(v.fim) === hoje : v.naFila || v.sit === 'descg' || (v.partiu && v.sit !== 'outro' && !v.encerrada))).map((v) => avaliar(v, c)), de = (e) => l.filter((t) => t.est === e);
    return { p, js, rota, patio: ordenar(de('patio'), p, marcadas), doca: ordenar(de('doca'), p, []), caminho: de('caminho').sort((a, b) => (a.v.esperada || '9').localeCompare(b.v.esperada || '9')), feitos: de('feito').sort((a, b) => b.v.fim.localeCompare(a.v.fim)) };
  }

  // ---------- interpretação ----------
  const milhar = (n) => n.toLocaleString('pt-BR'), pac = (n) => milhar(n) + (n === 1 ? ' pacote' : ' pacotes');
  /** o que fazer com este caminhão, em uma frase. hora(t) = como a tela escreve o horário */
  function conselho(t, hora) {
    if (t.erro && !t.lida) return 'O JMS não entregou a lista de carga deste caminhão: sem ela não dá para saber quais saídas ele atende.';
    if (!t.lida) return t.v.naJms || t.est !== 'caminho' ? 'Lendo no JMS para onde vai cada pacote.' : 'Ainda não está no JMS: sem o destino dos pacotes.';
    if (!t.total) return 'O JMS não tem pacote carregado para o CGE nesta viagem.';
    const g = t.urg; if (!g) return 'Nenhuma saída confirmada no JMS para as bases desta carga. Confira na aba Conferência.';
    const da = `a saída das ${hora(g.alvo.t)} para ${g.nome}`, dep = g.depois ? `Se passar, a próxima é ${hora(g.depois.t)}.` : 'É a última saída que o JMS mostra para essa carga.';
    if (t.est === 'doca') return `Na doca. Pelo tempo configurado fica pronto às ${hora(t.pronta)} e ${pac(g.q)} pegam ${da}.`;
    if (t.nivel === 'normal' || t.nivel === 'semjan') return `${t.est === 'caminho' ? 'Dá tempo: pode' : 'Pode'} começar até ${hora(g.limite)} sem perder ${da} (${pac(g.q)}).`;
    return `${t.est === 'caminho' ? 'Precisa de doca livre' : 'Comece'} até ${hora(g.limite)}: ${pac(g.q)} pegam ${da}. ${dep}`;
  }
  /** por base de destino: quanto tem no pátio, na doca e a caminho, e em qual saída vai */
  function porBase(r, agora) {
    const m = new Map(); for (const [e, l] of [['patio', r.patio], ['doca', r.doca], ['caminho', r.caminho]]) for (const t of l) for (const g of t.grupos) for (const x of g.bases) {
      if (!m.has(x.b)) m.set(x.b, { b: x.b, r: x.r, patio: 0, doca: 0, caminho: 0, total: 0, ids: [], urg: 0 }); const y = m.get(x.b); y[e] += x.n; y.total += x.n; y.ids.push({ id: t.v.id, origem: t.v.origem, n: x.n, est: e, nivel: g.nivel, alvo: g.alvo }); if (e === 'patio' && (g.nivel === 'priorizar' || g.nivel === 'atencao')) y.urg += x.n;
    }
    for (const y of m.values()) { y.prox = y.r ? r.js.find((j) => y.r.para.includes(j.lugar) && aberta(j, agora)) || null : null; y.ids.sort((a, b) => b.n - a.n); }
    return [...m.values()].sort((a, b) => (a.prox ? a.prox.t : '9').localeCompare(b.prox ? b.prox.t : '9') || b.total - a.total || a.b.localeCompare(b.b));
  }
  /** pacotes que contam com cada saída (caminhões no pátio, na doca e a caminho) */
  function esperados(r) { const m = new Map(); for (const t of [...r.patio, ...r.doca, ...r.caminho]) for (const g of t.grupos) if (g.alvo) m.set(g.alvo, (m.get(g.alvo) || 0) + g.q); return m; }

  /** CONFERÊNCIA: cada ponto em que duas fontes não batem, com quem vale, por quê e o que fazer. [{ sev, tipo, onde, a: [fonte, valor], b: [fonte, valor], vale, causa, acao }] */
  function conferir(r, o, agora, hora) {
    const out = [], hoje = agora.slice(0, 10), fim = somaDia(hoje, 1) + ' 06:00:00', por = (sev, tipo, onde, a, b, vale, causa, acao) => out.push({ sev, tipo, onde, a, b, vale, causa, acao });
    for (const j of r.js) {
      if (j.t < soma(agora, -12 * 60) || j.t > fim) continue; const onde = j.para + (j.nome ? ' · ' + j.nome : ''), prox = () => { const k = r.js.find((x) => x.lugar === j.lugar && x !== j && x.t > j.t && aberta(x, agora)); return k ? 'a carga vai na próxima, ' + hora(k.t) : 'não há outra saída no JMS até depois de amanhã'; };
      if (j.st === 'cancelada') por(1, 'Saída cancelada', onde, ['cadastro', j.cad ? hora(j.cad) : '—'], ['viagem', j.id + ' cancelada'], 'JMS (viagem)', 'a viagem do dia foi cancelada no JMS', 'Confirme com a expedição: ' + prox() + '.');
      else if (j.st === 'semviagem') por(1, 'Linha sem viagem', onde, ['cadastro', hora(j.cad)], ['viagem', 'nenhuma'], 'JMS (viagem)', 'passou da hora e o JMS não tem viagem criada para esta linha', 'Não conte com esta saída: ' + prox() + '. Se a linha parou de rodar, desabilite no cadastro do JMS.');
      else if (j.st === 'atrasada' && entre(j.t, agora) > SEM_VIAGEM) por(1, 'Saída atrasada', onde, ['planejada', hora(j.t)], ['saída real', 'sem registro'], 'nenhuma ainda', 'o caminhão está atrasado ou saiu e ninguém registrou no JMS', `Verifique a doca da viagem ${j.id}; se já saiu, falta registrar a saída.`);
      if (j.id && j.cad && Math.abs(j.dif) >= MUDOU && j.st !== 'cancelada') por(2, 'Horário mudou', onde, ['cadastro', hora(j.cad)], ['viagem ' + j.id, hora(j.t)], 'a viagem', 'a viagem de hoje foi criada com outro horário', 'Já usamos o da viagem. Se for definitivo, corrija a linha no JMS.');
      if (j.semLinha && j.st !== 'cancelada' && j.st !== 'saiu') por(3, 'Viagem sem linha', onde, ['cadastro', 'sem linha habilitada'], ['viagem ' + j.id, hora(j.t)], 'a viagem', 'viagem extra ou linha desabilitada no cadastro', 'Já entra como saída. Se roda sempre, habilite a linha no JMS.');
    }
    // H EXPED da planilha x cadastro do JMS, pelas linhas que rodam hoje
    const doDia = (o.linhas || []).filter((l) => l.passa || roda(l, hoje)), horasDe = (g) => { const k = g.split('|').map(lugar); return [...new Set(doDia.filter((l) => l.serve.some((s) => k.includes(lugar(s)))).map((l) => l.hora))].sort(); };
    if ((o.linhas || []).length) for (const [g, x] of Object.entries((o.docas && o.docas.grupos) || {})) {
      const j = horasDe(g), h = x.h || []; if (!h.length && !j.length) continue; if (j.join() === h.join()) continue;
      if (!j.length && (o.falta || []).length) continue;   // cadastro incompleto: a linha pode existir
      if (!j.length) por(2, 'Só na planilha', g, ['H EXPED', h.join(' · ')], ['JMS', 'nenhuma linha hoje'], 'JMS', 'não há linha habilitada para este grupo no JMS que rode hoje', 'Não usamos o horário da planilha. Se o caminhão existe, falta cadastrar ou habilitar a linha no JMS.');
      else por(2, h.length ? 'Planilha diferente' : 'Falta na planilha', g, ['H EXPED', h.join(' · ') || 'a definir'], ['JMS', j.join(' · ')], 'JMS', h.length ? 'o plano de docas não acompanhou a mudança da linha' : 'o grupo está sem horário no plano de docas', `Atualize o H EXPED de ${g} para ${j.join(' · ')}.`);
    }
    // onde a base embarcou x grupo da planilha
    const vistas = new Set(); for (const t of [...r.patio, ...r.doca, ...r.caminho]) for (const g of t.grupos) for (const x of g.bases) {
      if (vistas.has(x.b)) continue; vistas.add(x.b); const q = x.r;
      if (!q) { if (x.b !== '—') por(x.n >= 100 ? 2 : 3, 'Base sem saída', x.b, ['JMS', 'nenhum embarque em 48 h'], ['planilha', 'sem grupo com saída'], 'nenhuma', 'nenhuma linha para nela, ela não embarcou nas últimas 48 h e o plano de docas não diz o grupo', 'Informe o grupo de embarque desta base no plano de docas.'); continue; }
      if (q.f === 'embarque' && q.g && q.n >= 20 && q.pct >= 80) { const alvo = q.g.split('|').map(lugar); if (!alvo.includes(q.para[0]) && !r.js.some((j) => j.lugar === q.para[0] && j.serve.some((s) => alvo.includes(s)))) por(3, 'Grupo diferente', x.b, ['planilha', q.g], ['embarque real', `${q.para[0]} (${q.pct}% de ${milhar(q.n)})`], 'JMS (embarque real)', 'a base mudou de caminhão e o plano de docas não acompanhou', `Já usamos a saída real. Corrija o grupo de ${x.b} no plano de docas.`); }
    }
    // carga do JMS x QTD PREVISTA da planilha
    for (const t of [...r.patio, ...r.doca, ...r.caminho]) if (t.lida && t.total && !t.v.fora && Math.abs(t.total - t.v.prev) > Math.max(50, t.v.prev * 0.02)) por(t.v.prev ? 3 : 2, 'Quantidade diferente', `${t.v.origem || t.v.rota} · ${t.v.id}`, ['planilha', t.v.prev ? milhar(t.v.prev) : 'vazia'], ['carga no JMS', milhar(t.total)], 'JMS', t.v.prev > t.total ? 'a planilha conta pacotes que seguem para outra base, desceram antes ou não foram carregados' : 'foi carregado mais do que estava lançado', 'A ordem usa a carga do JMS. Corrija a QTD PREVISTA na planilha.');
    return out.sort((a, b) => a.sev - b.sev || a.tipo.localeCompare(b.tipo) || a.onde.localeCompare(b.onde));
  }
  /** quanto leva uma descarga de verdade: mediana entre INÍCIO e TÉRMINO das finalizadas que a planilha ainda mostra */
  function medir(lista) { const l = lista.filter((v) => v.sit === 'feito' && v.ini && v.fim).map((v) => entre(v.ini, v.fim)).filter((m) => m >= 5 && m <= 720).sort((a, b) => a - b); return l.length >= 3 ? { min: l[Math.floor(l.length / 2)], n: l.length } : null; }

  const API = { PADRAO, NIVEIS, norm, lugar, roda, janelas, aberta, roteador, avaliar, ordenar, calcular, conselho, porBase, esperados, conferir, medir, estagio };
  if (no) module.exports = API; else root.ORDEM = API;
})(typeof window !== 'undefined' ? window : globalThis);
