'use strict';
/* COMPOSIÇÃO DO RECEBIMENTO: o que cada veículo do dia traz para cada grupo de embarque e para cada base (contas, sem tela e sem rede; usado pela página e pelo servidor).
   VEÍCULOS DO DIA (pedido da operação em 25/12/2026): todos os planejados para hoje, em qualquer situação, e os adiantados que já chegaram (check-in ou Techis).
     Junto vão os que ainda estão no pátio ou na doca e os atrasados de até 3 dias que continuam vindo. O dia vai das 22h às 22h.
   QUEM MANDA É O JMS (pedido da operação em 25/12/2026): horário, linha, viagem e caminho vêm só dele. De fora vem uma coisa: a regra dos grupos de embarque (base -> grupo e a doca dele).
   POR ONDE A BASE SAI: 1) Tempo de Distribuição do JMS (base <- centro <- CGE), só por linha que tem viagem de verdade; com mais de um caminho, o que embarcou nas últimas
   48 h e depois o mais curto; 2) onde ela embarcou; 3) linha do JMS que para nela; 4) a saída do grupo dela; 5) sem saída própria do CGE, segue pelo MG CHV
   (confirmado pela operação em 24/12/2026).
   HORÁRIO IDEAL de cada pacote: a primeira saída do JMS, no caminho da base dele, que ainda recebe carga na chegada PLANEJADA do caminhão. O JMS fecha a carga 60 min
   antes da saída. Conta a chegada planejada, não a real: quem atrasou continua devendo o mesmo horário. Perdeu a saída, vale a próxima que ainda dá tempo. */
(function (root) {
  const no = typeof module === 'object' && module.exports, R = no ? require('../tv-q7m4xk/regras.js') : root.TV, { txt, up, soma, entre, somaDia } = R;
  const PADRAO = { por: 'ideal' }, ORDENS = ['ideal', 'chegada', 'atraso', 'volume'], ATRASO_DIAS = 3, CHV = 'MG CHV', DIRETAS = 'Linhas diretas', OUTROS = 'Outros estados';
  const MESMO_NOME = 360, MESMO_LUGAR = 45, SEM_VIAGEM = 30, MUDOU = 5, MIN_REAL = 5, CERTO_REAL = 20, PARTE = 0.2, MARGEM = 60, DIAS_ANTES = 4, DIAS_DEPOIS = 4, LIDOS = 2, DESISTE = 180, ESTAGIOS = ['patio', 'doca', 'caminho', 'previsto', 'feito'];

  const milhar = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '.');

  // ---------- nomes ----------
  /** 'DC TFL- MG' e 'DC TFL -MG' são o mesmo nome */
  const norm = (s) => up(s).replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-');
  /** mesmo lugar com nomes diferentes: a regra dos grupos escreve 'DC VAG' e 'VAG', o JMS 'VAG -MG'. 'BTM -MG' e 'F BTM-MG' continuam sendo duas bases */
  const lugar = (s) => { const n = norm(s); return /^(MG |DC |PA )?CHV\b/.test(n) ? CHV : n.replace(/-MG$/, '').replace(/^DC /, '').replace(/ ?001$/, '').trim(); };

  // ---------- malha do JMS ----------
  const minutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  /** Tempo de Distribuição do JMS. paradas(nome) = por onde passa uma linha ou viagem que sai do CGE; margem(nome) = minutos antes da saída em que ela fecha;
      cadeia(base) = Map(lugar onde a carga pode descer -> { s: trechos depois dele, r: o horário do trecho seguinte }), da própria base até 3 centros acima; base(b) = o JMS conhece? */
  function malha(o) {
    const de = new Map(), linhas = new Map(), nomes = new Map(), margens = new Map(), pais = new Set(), memo = new Map(), lidas = new Map();
    for (const x of o.prazos || []) {
      const b = norm(x.b), c = norm(x.de); nomes.set(b, x.b); nomes.set(c, x.de); if (!de.has(b)) de.set(b, []); de.get(b).push(x); if (!x.cge) { pais.add(c); continue; }
      const k = norm(x.linha); if (!linhas.has(k)) linhas.set(k, []); if (!linhas.get(k).includes(b)) linhas.get(k).push(b); if (x.ate) margens.set(k, (minutos(x.sai) - minutos(x.ate) + 1440) % 1440);
    }
    const porTamanho = [...nomes.keys()].sort((a, b) => b.length - a.length);
    /** viagem extra não tem linha: o nome dela traz as paradas ('MG CGE-IBR -MG-BDC-MG0000(99)') */
    function doNome(k) { let r = k.replace(/^MG CGE-/, '').replace(/\d{4}\(\d+\)$/, ''); const l = []; while (r) { const n = porTamanho.find((x) => r === x || r.startsWith(x + '-')); if (!n) return []; l.push(n); r = r.slice(n.length + 1); } return l; }
    const paradas = (nome) => { const k = norm(nome); if (!lidas.has(k)) lidas.set(k, linhas.get(k) || doNome(k)); return lidas.get(k); };
    function cadeia(base) {
      const b0 = norm(base); if (memo.has(b0)) return memo.get(b0); const m = new Map([[b0, { s: 0, r: null }]]); let nivel = [b0];
      for (let s = 1; s <= 3 && nivel.length; s++) { const prox = []; for (const b of nivel) for (const x of de.get(b) || []) { const c = norm(x.de); if (!x.cge && !m.has(c)) { m.set(c, { s, r: x }); prox.push(c); } } nivel = prox; }
      memo.set(b0, m); return m;
    }
    return { tem: de.size > 0, paradas, cadeia, base: (b) => de.has(norm(b)), pai: (n) => pais.has(n), nome: (n) => nomes.get(n) || n, margem: (nome) => margens.get(norm(nome)) || MARGEM, bases: () => [...de.keys()].map((k) => nomes.get(k)) };
  }

  // ---------- saídas do CGE ----------
  /** a linha roda neste dia? dias: 1 = segunda ... 7 = domingo */
  function roda(l, dia) {
    if ((l.ini && l.ini > dia) || (l.fim && l.fim < dia)) return false; const d = txt(l.dias), w = new Date(dia + 'T12:00:00Z').getUTCDay() || 7;
    return !d || (/^\d{2,7}$/.test(d) ? d.split('') : d.split(/\D+/)).includes(String(w));
  }
  /** cadastro + viagens -> saídas de 4 dias atrás até daqui a 4 dias, em ordem. st: confirmada (viagem criada) | cadastro (viagem ainda não criada) | atrasada (passou da hora e não saiu) | saiu | cancelada
      | semviagem (passou da hora e ninguém criou a viagem) | antiga (antes das viagens que lemos). parada = linha habilitada em que o JMS não tem nenhuma viagem: não dá para contar com ela */
  function janelas(o, agora, M = malha(o)) {
    const hoje = agora.slice(0, 10), oc = [], pares = [], out = [], usadas = new Set(), lidas = !!(o.linhas && o.linhas.length), falta = (o.falta || []).join(' '), faltaTipo = (t) => (t === 'P' ? /principais/ : /secund/).test(falta), vs = (o.saidas || []).filter((v) => v.t), de = somaDia(hoje, -LIDOS), ate = somaDia(hoje, LIDOS) + ' 23:59:59';
    for (let d = -DIAS_ANTES; d <= DIAS_DEPOIS; d++) { const dia = somaDia(hoje, d); for (const l of o.linhas || []) if (l.passa || roda(l, dia)) oc.push({ l, t: dia + ' ' + l.hora + ':00' }); }
    for (const x of oc) for (const v of vs) {
      if (v.tipo !== x.l.tipo) continue; const m = Math.abs(entre(x.t, v.t)), igual = !!v.nome && norm(v.nome) === norm(x.l.nome);
      if (igual ? m <= MESMO_NOME : !x.l.passa && !v.passa && m <= MESMO_LUGAR && lugar(v.para) === lugar(x.l.para)) pares.push({ x, v, n: m + (igual ? 0 : 1000) + (v.cancel ? 5000 : 0) });
    }
    pares.sort((a, b) => a.n - b.n || a.v.id.localeCompare(b.v.id)); for (const p of pares) if (!p.x.v && !usadas.has(p.v.id)) { p.x.v = p.v; usadas.add(p.v.id); }
    const poe = (l, v, cad) => {
      const t = v ? v.t : cad, base = v && v.serve.length ? v : l, nome = (v && v.nome) || (l && l.nome) || '', mais = M.paradas(l ? l.nome : nome), serve = [...new Set(base.serve.concat(l ? l.serve : []))], tem = serve.map(norm); for (const p of mais) if (!tem.includes(p)) serve.push(M.nome(p));
      const st = !v ? (!o.saidas || t > ate ? 'cadastro' : t < de ? 'antiga' : entre(t, agora) > SEM_VIAGEM ? 'semviagem' : 'cadastro') : v.cancel ? 'cancelada' : v.saiu || v.foi ? 'saiu' : t < agora ? 'atrasada' : 'confirmada';
      out.push({ t, cad, dif: v && cad ? entre(cad, v.t) : 0, para: (v || l).para, lugar: lugar((v || l).para), serve: serve.map(lugar), pts: serve.map(norm), nomes: serve, nome, linha: l ? l.nome : '', margem: M.margem(l ? l.nome : nome), tipo: (v || l).tipo, id: v ? v.id : '', saiu: v ? v.saiu : '', qtd: v ? v.qtd : 0, st, semLinha: lidas && !l && !faltaTipo((v || l).tipo) });
    };
    for (const x of oc) if (x.v || !x.l.passa) poe(x.l, x.v || null, x.t);
    for (const v of vs) if (!usadas.has(v.id) && !v.cancel) poe(null, v, '');
    const viva = new Set([...vs.map((v) => norm(v.nome)), ...out.filter((j) => j.id && j.linha).map((j) => norm(j.linha))]), furou = new Set(out.filter((j) => j.st === 'semviagem' && j.linha).map((j) => norm(j.linha)));
    for (const j of out) j.parada = !j.id && furou.has(norm(j.linha)) && !viva.has(norm(j.linha));
    return out.sort((a, b) => a.t.localeCompare(b.t) || a.para.localeCompare(b.para));
  }
  /** ainda dá para embarcar nela? */
  const aberta = (j, agora) => !j.parada && (j.st === 'confirmada' || j.st === 'cadastro') && j.t >= agora, conta = (j) => !j.parada && j.st !== 'cancelada' && j.st !== 'semviagem';

  // ---------- em qual saída cada base vai ----------
  /** devolve f(base) -> { g, fora, para: [lugares], f: 'jms' | 'embarque' | 'linha' | 'plano' | 'chv' | 'parada', n, pct, centro, trecho } ou null. centro = onde desce o caminhão do CGE; trecho = horário do JMS de lá até a base.
      f.grupo(base) -> em qual grupo de embarque ela vai; f.saidas(base) -> as saídas do JMS que servem a ela; f.lugares(grupo) e f.saidasG(grupo) -> por onde e quando o grupo sai */
  function roteador(o, js, M = malha(o)) {
    const plano = o.docas || {}, chaves = Object.keys(plano.grupos || {}), real = new Map(), sondado = new Set(), direto = new Map(), saem = new Set(), porNome = new Map(), porLugar = new Map(), memo = new Map(), memoG = new Map(), grupos = new Map(), nomes = new Map(), realG = new Map(), memoS = new Map(), memoSG = new Map();
    for (const e of o.embarques || []) { const L = lugar(e.para); sondado.add(L); for (const [b, n] of Object.entries(e.d)) { const k = norm(b), m = real.get(k) || new Map(); m.set(L, (m.get(L) || 0) + n); real.set(k, m); } }
    for (const j of js) { if (!nomes.has(j.lugar)) nomes.set(j.lugar, j.para); if (j.st !== 'cancelada' && !j.parada) { saem.add(j.lugar); for (const s of j.serve) { if (!direto.has(s)) direto.set(s, new Set()); direto.get(s).add(j.lugar); } } }
    // o mesmo grupo escrito de outro jeito ('DC TFL' é o 'DC TFL- MG') ou pelo DC de origem ('ITA' é uma base do 'BA VDC') vira um só
    const lugaresDe = (g) => g.split('|').map(lugar), escrito = (g) => (chaves.includes(g) ? g : chaves.find((k) => norm(k) === norm(g)) || chaves.find((k) => lugaresDe(k).includes(lugar(g))) || g);
    for (const [b, x] of Object.entries(plano.bases || {})) { const gs = [...new Set((x.gs || [x.g]).map(escrito))]; porNome.set(norm(b), gs); const k = lugar(b), y = porLugar.get(k); porLugar.set(k, y === undefined || String(y) === String(gs) ? gs : []); }
    const doPlano = (base) => { const l = porNome.get(norm(base)) || porLugar.get(lugar(base)) || []; return [...new Set(l.map((g) => { if (chaves.includes(g)) return g; const y = porLugar.get(lugar(g)); return y && y.length === 1 ? y[0] : g; }))]; };
    /** de qual grupo é uma saída: o que tem o nome dela; senão o da base de destino no plano */
    const donos = (L) => { const k = chaves.filter((g) => lugaresDe(g).includes(L)); return k.length ? k : porLugar.get(L) || []; };
    const doGrupo = (g) => { if (!grupos.has(g)) { const l = new Set(); for (const p of lugaresDe(g)) { if (saem.has(p)) l.add(p); else for (const x of direto.get(p) || []) l.add(x); } if (!l.size) for (const L of saem) if (donos(L).includes(g)) l.add(L); grupos.set(g, [...l]); } return grupos.get(g); };
    const pertence = (L, g) => doGrupo(g).includes(L) || donos(L).includes(g);
    /** de qual grupo é um caminhão que sai do CGE, pelas paradas dele: o centro ou a base que dá nome ao grupo; senão o grupo das bases em que ele para */
    function donoDe(pts, para) {
      for (const p of pts) { const g = chaves.find((k) => lugaresDe(k).includes(lugar(p)) && (M.pai(p) || lugar(p) === CHV || doPlano(p).includes(k))); if (g) return { g }; }
      const n = new Map(); for (const p of pts) for (const g of doPlano(p)) if (chaves.includes(g)) n.set(g, (n.get(g) || 0) + 1); const m = [...n].sort((a, b) => b[1] - a[1])[0]; if (m) return { g: m[0] };
      const d = M.tem ? [] : donos(lugar(para)); return d.length ? { g: d[0] } : { g: para, fora: true };
    }
    for (const j of js) Object.assign(j, { g: '', fora: false }, donoDe(j.pts, j.para));
    for (const e of o.embarques || []) { const pts = e.nome ? M.paradas(e.nome) : [], d = donoDe(pts.length ? pts : [norm(e.para)], e.para).g; for (const [b, n] of Object.entries(e.d)) { const k = norm(b), m = realG.get(k) || new Map(); m.set(d, (m.get(d) || 0) + n); realG.set(k, m); } }
    /** em qual grupo a base embarcou nas últimas 48 h: { g, x: pacotes nele, n: ao todo, pct } */
    const embarcou = (k, so) => { const r = realG.get(k); if (!r) return null; const n = [...r.values()].reduce((a, x) => a + x, 0), m = [...r].filter(([g]) => !so || so.includes(g)).sort((a, b) => b[1] - a[1])[0]; return m ? { g: m[0], x: m[1], n, pct: Math.round((100 * m[1]) / n) } : null; };
    /** caminho do Tempo de Distribuição. As linhas paradas só servem quando não há outra, e aí o embarque de verdade vale mais */
    function pelaMalha(base) {
      if (!M.base(base)) return null; const c = M.cadeia(base), serve = js.filter((j) => j.pts.some((p) => c.has(p))), vivas = serve.filter((j) => !j.parada), l = vivas.length ? vivas : serve; if (!l.length) return null;
      const k = norm(base), op = new Map(), gs = doPlano(base); for (const j of l) { const p = j.pts.filter((x) => c.has(x)).sort((a, b) => c.get(a).s - c.get(b).s)[0], s = c.get(p).s, y = op.get(j.g); if (!y || s < y.s) op.set(j.g, { g: j.g, fora: j.fora, s, p }); }
      const real = embarcou(k, [...op.keys()]), todo = embarcou(k); if (!vivas.length) return todo && todo.x >= CERTO_REAL && todo.pct >= 50 ? { g: todo.g, f: 'embarque', n: todo.n, pct: todo.pct, para: [], centro: '' } : { g: DIRETAS, fora: true, f: 'parada', para: [...new Set(l.map((j) => j.lugar))], centro: '' };
      const e = real && real.x >= MIN_REAL && real.x / real.n >= PARTE ? op.get(real.g) : null, y = e || [...op.values()].sort((a, b) => a.s - b.s || gs.includes(b.g) - gs.includes(a.g) || a.g.localeCompare(b.g))[0];
      const r = { g: y.g, fora: y.fora, f: 'jms', para: [...new Set(l.filter((j) => j.g === y.g).map((j) => j.lugar))], centro: y.s ? M.nome(y.p) : '', trecho: c.get(y.p).r }; if (e) Object.assign(r, { n: real.n, pct: real.pct }); if (todo && todo.g !== y.g && todo.x >= CERTO_REAL && todo.pct >= 80) r.outro = todo; return r;
    }
    function achar(base) {
      const pm = pelaMalha(base); if (pm) return pm;
      const k = norm(base), L = lugar(base), gs = doPlano(base), g = gs[0] || '', r = real.get(k), d = [...(direto.get(L) || [])];
      if (r) { const n = [...r.values()].reduce((a, x) => a + x, 0), bons = [...r].filter(([, x]) => x >= MIN_REAL && x / n >= PARTE).sort((a, b) => b[1] - a[1]); if (bons.length && (M.base(base) || /-MG$/.test(k) || bons[0][1] >= CERTO_REAL) && (!d.length || d.some((x) => sondado.has(x)))) return { para: bons.map((x) => x[0]), f: 'embarque', g, n, pct: Math.round(100 * bons[0][1] / n) }; }
      if (d.length) return { para: d, f: 'linha', g };
      const com = gs.find((x) => doGrupo(x).length); if (com) return { para: doGrupo(com), f: 'plano', g: com };
      if (g && saem.has(CHV)) return { para: [CHV], f: 'chv', g };
      return null;
    }
    const rota = (base) => { if (!memo.has(base)) memo.set(base, achar(base)); return memo.get(base); };
    /** { g, gs, mudou, fora }. mudou = o plano diz um grupo que tem saída, e ela embarca em outro; fora = a saída não é de nenhum grupo do plano */
    function grupo(base) {
      const gs = base === '—' ? [] : doPlano(base), r = base === '—' ? null : rota(base); if (!r) return gs.length || base === '—' || !/-(?!MG$)[A-Z]{2}$/.test(norm(base)) ? { g: gs[0] || '', gs } : { g: OUTROS, gs, fora: true };
      if (r.g && ('fora' in r || r.f === 'jms' || r.centro !== undefined)) return { g: r.g, gs, fora: !!r.fora, mudou: gs.length > 0 && !gs.includes(r.g) };
      const certo = gs.find((g) => r.para.some((L) => pertence(L, g))); if (certo) return { g: certo, gs }; if (gs.length && gs.every((g) => !doGrupo(g).length)) return { g: gs[0], gs };
      const dono = donos(r.para[0])[0] || chaves.find((g) => pertence(r.para[0], g)); return dono ? { g: dono, gs, mudou: gs.length > 0 } : { g: nomes.get(r.para[0]) || r.para[0], gs, mudou: gs.length > 0, fora: true };
    }
    rota.grupo = (base) => { if (!memoG.has(base)) memoG.set(base, grupo(base)); return memoG.get(base); };
    rota.lugares = (g) => { const l = doGrupo(g); return l.length ? { para: l, via: false } : { para: saem.has(CHV) && g !== CHV ? [CHV] : [], via: true }; }; rota.chaves = chaves;
    const uteis = js.filter(conta), doCHV = uteis.filter((j) => j.serve.includes(CHV));
    rota.saidas = (base) => {
      if (memoS.has(base)) return memoS.get(base); const x = base === '—' ? null : rota(base); let l = [];
      if (x) { const c = M.cadeia(base), g = rota.grupo(base).g; l = x.f === 'jms' ? uteis.filter((j) => j.g === g && j.pts.some((p) => c.has(p))) : x.f === 'embarque' && x.g ? uteis.filter((j) => j.g === g) : uteis.filter((j) => x.para.includes(j.lugar)); }
      memoS.set(base, l); return l;
    };
    rota.saidasG = (g) => { if (!memoSG.has(g)) { const l = uteis.filter((j) => j.g === g); memoSG.set(g, l.length ? l : g && g !== DIRETAS && g !== OUTROS && chaves.includes(g) ? doCHV : []); } return memoSG.get(g); };
    rota.embarcou = (base) => embarcou(norm(base)); rota.plano = doPlano; rota.M = M;
    return rota;
  }

  // ---------- quem é do dia ----------
  const estagio = (v) => (R.acabou(v) ? 'feito' : v.sit === 'descg' ? 'doca' : v.naFila ? 'patio' : v.partiu || v.encerrada ? 'caminho' : 'previsto');
  /** chegada planejada: a do JMS; a do controle de pátio só para quem o JMS não tem (TV.juntar) */
  const planoDe = (v) => v.plan || '';
  /** 'plano' = planejado para hoje | 'adiantado' = planejado para depois e já chegou | 'atrasado' = de dia anterior, ainda por terminar | 'aqui' = está na base (ou terminou hoje), sem plano
      | 'depois' = a caminho, planejado para outro dia | '' = não é do dia */
  function doDia(v, hoje) {
    if (v.cancelada || v.sit === 'cancel') return ''; const d = [planoDe(v)].filter(Boolean).map(R.diaOp), aqui = R.acabou(v) ? !!R.fimDe(v) && R.diaOp(R.fimDe(v)) === hoje : v.naFila || v.sit === 'descg';
    if (d.includes(hoje)) return 'plano'; if (aqui) return !d.length ? 'aqui' : d[0] > hoje ? 'adiantado' : 'atrasado'; if (R.acabou(v)) return '';
    if (!d.length) return v.partiu ? 'depois' : ''; if (d[0] > hoje) return v.partiu ? 'depois' : ''; if (d[0] < somaDia(hoje, -ATRASO_DIAS)) return '';
    return !v.partiu && !v.encerrada ? '' : R.rastreada(v.eta) && !v.eta.vencida && R.diaOp(v.eta.h) > hoje ? 'depois' : 'atrasado';
  }

  // ---------- horário ideal ----------
  /** js = saídas que servem à base; chega = chegada planejada; pronta = quando a carga está (ou estará) aqui. { j, t: horário ideal, fecha, s: 'ok' | 'risco' (já não chega 60 min antes) | 'perdeu' (já saiu, ou passou 3 h da hora sem sair), prox, vai: a saída em que ela ainda vai, alvo: a hora dela } */
  function ideal(js, chega, pronta, agora) {
    const j = js.find((x) => soma(x.t, -x.margem) >= chega); if (!j) return null; const foi = j.st === 'saiu' || (j.t < agora && (j.st !== 'atrasada' || entre(j.t, agora) > DESISTE)), fecha = soma(j.t, -j.margem), s = foi ? 'perdeu' : pronta > fecha ? 'risco' : 'ok';
    const prox = s === 'ok' ? null : js.find((x) => x !== j && x.t > j.t && aberta(x, agora) && soma(x.t, -x.margem) >= pronta) || null; const vai = foi ? prox : j; return { j, t: j.t, fecha, s, prox, vai, alvo: vai ? vai.t : '' };
  }

  // ---------- cada caminhão ----------
  /** c = { rota, cargas, agora, hoje }. Reparte a carga pelos grupos de embarque: { v, est, dia, grupos: [{ g, fora, q, i, bases: [{ b, n, r, g, i }] }], total, lida, erro, dif, prazo, perdeu, risco }. i = horário ideal (o do grupo é o da maior parte dele);
      prazo = { t, q }: a hora em que pelo menos 20% da carga já tem de ter saído, contando para quem perdeu a próxima saída; perdeu e risco = pacotes. dif = minutos depois (+) ou antes (−) do planejado */
  function avaliar(v, c) {
    const est = estagio(v), carga = c.cargas[v.id], d = (carga && carga.d) || null, m = new Map(), p = planoDe(v), h = v.chegou || (v.esperada > c.agora ? v.esperada : est === 'feito' ? '' : c.agora), feito = est === 'feito';
    const chega = p || h || c.agora, pronta = feito ? R.fimDe(v) || v.chegou || chega : v.chegou || h < c.agora ? c.agora : h, relogio = feito ? pronta : c.agora;
    for (const [b, n] of Object.entries(d || {})) { const g = c.rota.grupo(b); if (!m.has(g.g)) m.set(g.g, { g: g.g, fora: !!g.fora, q: 0, bases: [] }); const x = m.get(g.g); x.q += n; x.bases.push({ b, n, r: b === '—' ? null : c.rota(b), g, i: ideal(c.rota.saidas(b), chega, pronta, relogio) }); }
    const grupos = [...m.values()].sort((a, b) => b.q - a.q || a.g.localeCompare(b.g)), todas = grupos.flatMap((g) => g.bases), soma1 = (l) => l.reduce((n, x) => n + x.n, 0);
    for (const g of grupos) { g.bases.sort((a, b) => b.n - a.n || a.b.localeCompare(b.b)); const q = new Map(); for (const x of g.bases) if (x.i) { const y = q.get(x.i.t) || { i: x.i, n: 0 }; y.n += x.n; q.set(x.i.t, y); } g.i = ([...q.values()].sort((a, b) => b.n - a.n)[0] || {}).i || null; }
    const com = todas.filter((x) => x.i && x.i.alvo).sort((a, b) => a.i.alvo.localeCompare(b.i.alvo)), meta = PARTE * soma1(com); let prazo = null, ac = 0; for (const x of com) { ac += x.n; if (prazo && x.i.alvo !== prazo.t) break; if (ac >= meta && !prazo) prazo = { t: x.i.alvo, q: 0 }; } if (prazo) prazo.q = soma1(com.filter((x) => x.i.alvo <= prazo.t));
    return { v, est, dia: doDia(v, c.hoje), grupos, total: grupos.reduce((s, g) => s + g.q, 0), lida: !!d, erro: !!(carga && carga.erro), plano: p, dif: p && h ? entre(p, h) : 0, prazo, perdeu: soma1(todas.filter((x) => x.i && x.i.s === 'perdeu')), risco: soma1(todas.filter((x) => x.i && x.i.s === 'risco')) };
  }
  /** pacotes que contam para a tela: a carga lida no JMS ou, enquanto ela não vem, a quantidade do controle de pátio */
  const pacotes = (t) => (t.lida ? t.total : t.v.prev);
  /** quem descarrega primeiro, na mesma regra da Fila do pátio: prioridade do controle de pátio, prioridade marcada (na ordem), origem CHV e, no 'ideal', quem tem carga que precisa sair antes (depois a maior quantidade nessa saída e quem chegou antes). por: ideal | chegada | atraso | volume */
  function ordenar(l, p, marcadas) {
    const pr = (marcadas || []).map(up), pos = (t) => { const i = pr.indexOf(t.v.id); return t.v.prio ? -1 : i >= 0 ? i : pr.length + !R.daCHV(t.v); }, chega = (a, b) => (a.v.chegou || '9').localeCompare(b.v.chegou || '9') || (a.plano || '9').localeCompare(b.plano || '9') || a.v.id.localeCompare(b.v.id);
    return l.slice().sort((a, b) => pos(a) - pos(b) || !!a.v.saiuDaqui - !!b.v.saiuDaqui || (p.por === 'ideal' ? ((a.prazo && a.prazo.t) || '9').localeCompare((b.prazo && b.prazo.t) || '9') || (b.prazo ? b.prazo.q : 0) - (a.prazo ? a.prazo.q : 0) : p.por === 'atraso' ? b.dif - a.dif : p.por === 'volume' ? pacotes(b) - pacotes(a) : 0) || chega(a, b));
  }

  /** tudo de uma vez. lista = TV.juntar(..., true); o = dados da ordem; opcoes = { por, mais }. mais = mostra também quem vem outro dia e as viagens sem carga que só o JMS tem.
      Devolve { p, M, js, rota, docas, hoje, patio, doca, caminho, previsto, feito, todos, conta, outros, vazias } */
  function calcular(lista, o, agora, opcoes, marcadas) {
    const p = Object.assign({}, PADRAO, opcoes), M = malha(o || {}), js = janelas(o || {}, agora, M), rota = roteador(o || {}, js, M), hoje = R.diaOp(agora), c = { rota, cargas: (o && o.cargas) || {}, agora, hoje }; if (!ORDENS.includes(p.por)) p.por = PADRAO.por;
    const vs = lista.map((v) => [v, doDia(v, hoje)]).filter((x) => x[1]), oca = (v) => v.fora && estagio(v) === 'previsto' && !(v.prev > 0), outros = vs.filter((x) => x[1] === 'depois').map((x) => x[0]), vazias = vs.filter((x) => x[1] !== 'depois' && oca(x[0])).map((x) => x[0]);
    const l = vs.filter(([v, d]) => p.mais || (d !== 'depois' && !oca(v))).map(([v]) => avaliar(v, c)), de = (e) => l.filter((t) => t.est === e), vem = (a, b) => (a.v.esperada || '9').localeCompare(b.v.esperada || '9') || a.v.id.localeCompare(b.v.id), n = (d) => l.filter((t) => t.dia === d).length;
    return { p, M, js, rota, docas: (o && o.docas) || null, hoje, patio: ordenar(de('patio'), p, marcadas), doca: ordenar(de('doca'), p, []), caminho: de('caminho').sort(vem), previsto: de('previsto').sort((a, b) => (a.plano || '9').localeCompare(b.plano || '9') || a.v.id.localeCompare(b.v.id)), feito: de('feito').sort((a, b) => (b.v.fim || '').localeCompare(a.v.fim || '') || a.v.id.localeCompare(b.v.id)),
      todos: l, conta: { plano: n('plano'), adiantado: n('adiantado'), atrasado: n('atrasado'), aqui: n('aqui'), depois: n('depois') }, outros, vazias };
  }

  // ---------- por grupo e por base ----------
  /** por base de destino: quanto tem em cada situação e em quais caminhões */
  function porBase(r) {
    const m = new Map(); for (const e of ESTAGIOS) for (const t of r[e]) for (const g of t.grupos) for (const x of g.bases) { if (!m.has(x.b)) m.set(x.b, { b: x.b, r: x.r, g: x.g.g, patio: 0, doca: 0, caminho: 0, previsto: 0, feito: 0, total: 0, ids: [] }); const y = m.get(x.b); y[e] += x.n; y.total += x.n; y.ids.push({ id: t.v.id, origem: t.v.origem, n: x.n, est: e }); }
    for (const y of m.values()) y.ids.sort((a, b) => b.n - a.n); return [...m.values()].sort((a, b) => b.total - a.total || a.b.localeCompare(b.b));
  }
  /** quanto este caminhão traz para o destino escolhido. k = 'g' + grupo ou 'b' + base */
  const doDestino = (t, k) => (k[0] === 'g' ? t.grupos.filter((g) => g.g === k.slice(1)).reduce((n, g) => n + g.q, 0) : t.grupos.reduce((n, g) => n + g.bases.reduce((a, x) => a + (x.b === k.slice(1) ? x.n : 0), 0), 0));
  /** GRADE: um caminhão por linha e, nas colunas, os grupos de embarque (por = 'grupo') ou as bases de destino dentro do grupo (por = 'base'), sempre na ordem das docas.
      op: serve(t) filtra os caminhões; foco = destino que manda na ordem (quem traz mais para ele vem primeiro); lim = máximo de bases em coluna (as menores somam em uma); vazios = mostra também os grupos sem carga.
      Cada pacote entra uma vez só e total é sempre a soma das colunas; sem = pacotes informados em caminhão cujo destino o JMS ainda não deu. abertos = o mesmo, sem os finalizados.
      { grupos: [{ g, nome, via, fora, doca, cols, q }], cols, secoes: [{ est, todos, l: [{ t, n, cel, max }], q, total, sem }], q, total, sem, abertos: { n, q, total, sem }, maior, resto } */
  function grade(r, por, op) {
    const { serve, foco, lim = 1e9, vazios } = op || {}, cols = new Map(), G = new Map(), RESTO = '#resto', soma1 = (m, k, n) => m.set(k, (m.get(k) || 0) + n), plano = (r.docas && r.docas.grupos) || {}, ordem = new Map(r.rota.chaves.map((g, i) => [g, i]));
    const grupo = (g, fora) => { if (!G.has(g)) G.set(g, { g, nome: g, fora: !!fora, via: false, doca: (plano[g] || {}).doca || '', cols: [], q: 0 }); return G.get(g); }, col = (k, nome, g, x) => { if (!cols.has(k)) cols.set(k, { k, nome, g, r: x || null, q: 0 }); return cols.get(k); };
    const secoes = ESTAGIOS.map((est) => { const l = foco ? r[est].map((t) => [t, doDestino(t, foco)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]) : r[est]; return { est, todos: l.length, l: l.map((t, i) => ({ t, n: i + 1, cel: new Map(), max: 0 })).filter((x) => !serve || serve(x.t)), q: new Map(), total: 0, sem: 0 }; });
    for (const s of secoes) for (const x of s.l) for (const g of x.t.grupos) for (const b of g.bases) {
      grupo(g.g, g.fora); const c = por === 'base' ? col('b' + b.b, b.b, g.g, b.r) : col('g' + g.g, g.g, g.g); c.q += b.n; if (!x.cel.has(c.k)) x.cel.set(c.k, { q: 0, bases: [] }); const y = x.cel.get(c.k); y.q += b.n; y.bases.push(b);
    }
    if (vazios && por === 'grupo') for (const g of r.rota.chaves) { grupo(g); col('g' + g, g, g); }
    let l = [...cols.values()], resto = 0;
    if (l.length > lim) {
      l.sort((a, b) => (b.k === foco) - (a.k === foco) || b.q - a.q || a.nome.localeCompare(b.nome)); const fora = new Set(l.splice(lim).map((c) => c.k)); resto = fora.size; grupo(RESTO); l.push({ k: RESTO, nome: 'Outras ' + resto + ' bases', g: RESTO, r: null, q: [...fora].reduce((n, k) => n + cols.get(k).q, 0) });
      for (const s of secoes) for (const x of s.l) { const c = { q: 0, bases: [], resto: true }; for (const k of fora) { const y = x.cel.get(k); if (y) { c.q += y.q; c.bases.push(...y.bases); x.cel.delete(k); } } if (c.q) { c.bases.sort((a, b) => b.n - a.n); x.cel.set(RESTO, c); } }
    }
    for (const c of l) { const g = G.get(c.g); g.cols.push(c); g.q += c.q; }
    const grupos = [...G.values()].filter((g) => g.cols.length), fim = (g) => (g.g === RESTO ? 4 : g.g === '' ? 3 : !g.q ? 2 : ordem.has(g.g) ? 0 : 1); for (const g of grupos) { if (g.g && g.g !== RESTO && !g.fora) { const w = r.rota.lugares(g.g); g.via = w.via && !!w.para.length; } g.cols.sort((a, b) => b.q - a.q || a.nome.localeCompare(b.nome)); }
    grupos.sort((a, b) => fim(a) - fim(b) || (ordem.has(a.g) ? ordem.get(a.g) : 0) - (ordem.has(b.g) ? ordem.get(b.g) : 0) || a.g.localeCompare(b.g)); const q = new Map(), abertos = { n: 0, q: new Map(), total: 0, sem: 0 }; let maior = 0;
    for (const s of secoes) for (const x of s.l) { const ab = s.est !== 'feito'; if (x.t.lida) s.total += x.t.total; else s.sem += x.t.v.prev; if (ab) { abertos.n++; if (x.t.lida) abertos.total += x.t.total; else abertos.sem += x.t.v.prev; } for (const [k, c] of x.cel) { x.max = Math.max(x.max, c.q); if (!c.resto) maior = Math.max(maior, c.q); soma1(s.q, k, c.q); soma1(q, k, c.q); if (ab) soma1(abertos.q, k, c.q); } }
    return { grupos, cols: grupos.flatMap((g) => g.cols), secoes, q, total: secoes.reduce((n, s) => n + s.total, 0), sem: secoes.reduce((n, s) => n + s.sem, 0), abertos, maior, resto };
  }

  /** CONFERÊNCIA: cada ponto em que duas fontes não batem, com quem vale, por quê e o que fazer. [{ sev, tipo, onde, vs: [[fonte, valor]], vale, causa, acao }].
      Saídas e grupos são conferidos aqui, só com o JMS; cada caminhão, em TV.cruzar (a mesma conferência da Fila do pátio), com os nomes que esta página usa */
  const DITO = [['pela planilha', 'pelo controle de pátio'], ['na planilha', 'no controle de pátio'], ['da planilha', 'do controle de pátio'], ['a planilha', 'o controle de pátio'], ['planilha', 'controle de pátio'], ['Planilha', 'Controle de pátio']];
  /** nesta página nada se chama planilha (pedido da operação em 25/12/2026): o que vem do CGE Controle de Pátio leva o nome dele */
  const dito = (s) => DITO.reduce((t, [a, b]) => t.replace(new RegExp('(^|[^\\p{L}])' + a + '(?!\\p{L})', 'gu'), '$1' + b), String(s || ''));
  function conferir(r, o, agora, hora) {
    const out = [], todos = ESTAGIOS.flatMap((e) => r[e]), lidas = !!((o.linhas || []).length && o.saidas), hoje = agora.slice(0, 10), fim = somaDia(hoje, 1) + ' 06:00:00', por = (sev, tipo, onde, a, b, vale, causa, acao) => out.push({ sev, tipo, onde, vs: [a, b], vale, causa, acao });
    const paradas = new Map(); for (const j of r.js) if (j.parada) paradas.set(j.nome, j);
    if (paradas.size) { const l = [...paradas.values()].sort((a, b) => a.t.slice(11).localeCompare(b.t.slice(11))); por(3, 'Linha parada', milhar(l.length) + (l.length === 1 ? ' linha do CGE' : ' linhas do CGE'), ['cadastro', 'habilitadas: ' + l.map((j) => `${j.para} ${j.t.slice(11, 16)}`).join(', ')], ['viagens', 'nenhuma nos últimos dias nem nos próximos'], 'JMS (viagem)', 'a linha continua habilitada no JMS, mas ninguém cria viagem para ela', 'Não contamos com estas saídas. Se não rodam mais, desabilite no JMS.'); }
    for (const j of r.js) {
      if (j.parada || j.t < soma(agora, -12 * 60) || j.t > fim) continue; const onde = j.para + (j.nome ? ' · ' + j.nome : ''), prox = () => { const k = r.js.find((x) => x.lugar === j.lugar && x !== j && x.t > j.t && aberta(x, agora)); return k ? 'a carga vai na próxima, ' + hora(k.t) : 'não há outra saída no JMS até depois de amanhã'; };
      if (j.st === 'cancelada') por(1, 'Saída cancelada', onde, ['cadastro', j.cad ? hora(j.cad) : '—'], ['viagem', j.id + ' cancelada'], 'JMS (viagem)', 'a viagem do dia foi cancelada no JMS', 'Confirme com a expedição: ' + prox() + '.');
      else if (j.st === 'semviagem') por(1, 'Linha sem viagem', onde, ['cadastro', hora(j.cad)], ['viagem', 'nenhuma'], 'JMS (viagem)', 'passou da hora e o JMS não tem viagem criada para esta linha', 'Não conte com esta saída: ' + prox() + '. Se a linha parou de rodar, desabilite no cadastro do JMS.');
      else if (j.st === 'atrasada' && entre(j.t, agora) > SEM_VIAGEM) por(1, 'Saída atrasada', onde, ['planejada', hora(j.t)], ['saída real', 'sem registro'], 'nenhuma ainda', 'o caminhão está atrasado ou saiu e ninguém registrou no JMS', `Verifique a doca da viagem ${j.id}; se já saiu, falta registrar a saída.`);
      if (j.id && j.cad && Math.abs(j.dif) >= MUDOU && j.st !== 'cancelada') por(2, 'Horário mudou', onde, ['cadastro', hora(j.cad)], ['viagem ' + j.id, hora(j.t)], 'a viagem', 'a viagem de hoje foi criada com outro horário', 'Já usamos o da viagem. Se for definitivo, corrija a linha no JMS.');
      if (j.semLinha && j.st !== 'cancelada' && j.st !== 'saiu') por(3, 'Viagem sem linha', onde, ['cadastro', 'sem linha habilitada'], ['viagem ' + j.id, hora(j.t)], 'a viagem', 'viagem extra ou linha desabilitada no cadastro', 'Já entra como saída. Se roda sempre, habilite a linha no JMS.');
    }
    // grupo sem saída própria e base que só tem linha direta parada: pelo JMS
    const M = r.M, naMalha = lidas && M.tem, de = somaDia(hoje, -1), ate = somaDia(hoje, 2) + ' 23:59:59', temSaida = new Set(r.js.filter((j) => !j.parada && j.t >= de && j.t <= ate).map((j) => j.g));
    if (lidas && !(o.falta || []).length) for (const g of r.rota.chaves) if (!temSaida.has(g)) por(3, 'Grupo sem saída própria', g, ['grupo de embarque', g + ((r.docas.grupos[g] || {}).doca ? ' · doca ' + r.docas.grupos[g].doca : '')], ['JMS', 'nenhuma saída do CGE para ele'], 'JMS', 'o JMS não tem linha nem viagem do CGE para este grupo', r.rota.lugares(g).via ? 'A carga segue pelo MG CHV, e é a saída dele que mostramos.' : 'Se o caminhão existe, falta cadastrar ou habilitar a linha no JMS.');
    const diretas = naMalha ? Object.keys((o.docas && o.docas.bases) || {}).filter((b) => M.base(b) && (r.rota(b) || {}).f === 'parada') : [];
    if (diretas.length) por(2, 'Linha direta sem viagem', milhar(diretas.length) + (diretas.length === 1 ? ' base' : ' bases'), ['bases', diretas.join(', ')], ['JMS', 'só linha direta do CGE, que não tem nenhuma viagem'], 'nenhuma ainda', 'no Tempo de Distribuição elas têm caminhão direto, mas ninguém cria a viagem', 'Confirme por onde vão. Se seguem com um grupo de embarque, corrija o caminho no JMS; se é direto, falta criar a viagem.');
    // o que veio nos caminhões
    const vistas = new Set(), fora = new Map(); for (const t of todos) for (const g of t.grupos) for (const x of g.bases) {
      if (x.b === '—') continue; if (x.g.g === OUTROS) { fora.set(x.b, (fora.get(x.b) || 0) + x.n); continue; } if (vistas.has(x.b)) continue; vistas.add(x.b); const q = x.r;
      if (!x.g.g) { por(x.n >= 100 ? 2 : 3, 'Base sem grupo', x.b, ['grupo de embarque', 'não definido'], ['JMS', 'nenhum caminho nem embarque'], 'nenhuma', 'a base não está em nenhum grupo nem no Tempo de Distribuição', 'Informe o grupo de embarque desta base.'); continue; }
      if (!q) { if (lidas) por(3, 'Base sem saída', x.b, ['grupo de embarque', x.g.g], ['JMS', 'nenhuma linha nem viagem para ele'], 'nenhuma ainda', 'o grupo não tem saída cadastrada no JMS', `Confirme por onde sai o grupo ${x.g.g}.`); continue; }
      if (q.outro) por(2, 'Embarque fora do caminho', x.b, ['Tempo de Distribuição', x.g.g], ['embarque real', `${q.outro.g} (${q.outro.pct}% de ${milhar(q.outro.n)})`], 'Tempo de Distribuição', 'a carga desta base foi embarcada em outro caminhão', 'Confirme com a expedição por qual caminhão ela deve sair.');
    }
    if (fora.size) por(3, 'Outros estados', `${milhar(fora.size)} ${fora.size === 1 ? 'base' : 'bases'} fora de MG`, ['carga', milhar([...fora.values()].reduce((a, b) => a + b, 0)) + ' pacotes'], ['Tempo de Distribuição', 'sem caminho a partir do CGE'], 'nenhuma', 'o Tempo de Distribuição só tem caminho do CGE para bases de MG', 'Confirme por onde seguem (as maiores): ' + [...fora].sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => `${x[0]} ${milhar(x[1])}`).join(', ') + '.');
    for (const t of todos) for (const x of R.cruzar(t.v, agora)) out.push({ sev: x.sev, tipo: dito(x.tipo), onde: `${t.v.origem || t.v.rota || 'Caminhão'} · ${t.v.id}`, vs: x.vs.map((y) => y.map(dito)), vale: dito(x.vale), causa: dito(x.causa), acao: dito(x.acao) });
    return out.sort((a, b) => a.sev - b.sev || a.tipo.localeCompare(b.tipo) || a.onde.localeCompare(b.onde));
  }

  const API = { PADRAO, ORDENS, ESTAGIOS, DIRETAS, OUTROS, malha, ideal, conta, norm, lugar, roda, janelas, aberta, roteador, estagio, doDia, planoDe, avaliar, pacotes, ordenar, calcular, porBase, doDestino, grade, conferir, dito };
  if (no) module.exports = API; else root.ORDEM = API;
})(typeof window !== 'undefined' ? window : globalThis);
