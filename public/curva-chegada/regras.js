'use strict';
/* CURVA DE CHEGADA, as contas. Sem tela e sem rede: a página e os testes usam o mesmo arquivo. O plano e os pacotes vêm do JMS (servidor/curva.js); a chegada, da Techis e, sem ela, do JMS (cg). Horas em texto, no horário de Brasília.
   O dia é o da operação: das 22:00 da véspera às 21:59, com os turnos T3, T1 e T2 (dia.js); hora a hora, a primeira coluna é a das 22h.
   ATRASO E ADIANTAMENTO (29/12/2026: "deve usar o planejamento mais o techis em caso de atraso ou adiantamento"): plano do JMS contra a chegada que vale no sistema inteiro.
   v = viagem lida: { id, st, o: origem, t: 'D' destino CGE | 'P' só para no CGE | 'S' linha secundária, plan, cheg, desl, fim, fimP, sai, car, fora, dc, b1, certo }
     cg    [hora, fonte, km] da chegada pela regra única (chegadaDe, em tv-q7m4xk/regras.js): Techis, JMS (check-in), planilha (controle de pátio), GPS ou deslacre; 'longe' = fez o check-in a km daqui e ainda não chegou; ['', ''] = não chegou
     prev  hora em que a Techis prevê a chegada de quem ainda vem
     plan  "Horário planejado de chegada" no CGE            cheg  "Tempo real de chegada" (check-in) desl  deslacre        fim  "Hora de término do descarregamento da operação"
     fimP  TÉRMINO DESCARGA do controle de pátio, só quando o JMS não tem o fim (de 544 viagens recebidas em 30 dias, 373 não tinham: contadas na chegada, 104 caíam no dia errado). Com '|F' no fim: STATUS FINALIZADO lá
     sai   "Saída" do CGE (só quem segue viagem)            car   bipados no carregamento           fora  descarregados em paradas antes do CGE
     certo carga com destino CGE, contada pacote a pacote, de quem passou por outra base antes de terminar aqui e de quem para aqui e segue viagem
     dc    bipados na descarga no CGE                       b1    1º bipe de descarga no CGE        */
(function (root, f) { if (typeof module !== 'undefined' && module.exports) module.exports = f(require('../dia.js')); else root.CURVA = f(root.Dia); })(typeof self !== 'undefined' ? self : this, function (D) {
  const CONCLUIDO = 4, PROVA = 0.1, METADE = 0.5, ESQUECIDA = 7, DESCARGA_MIN = 300, SEM_FIM_MIN = 4 * 1440, TOL_FIM = 5, SEM = 'Sem grupo', SCSC = 'MG CHV', OUTROS = 'Outros estados', ESTADOS = ['Planejado', 'Programado', 'Carregando', 'Em trânsito', 'Descarregando', 'Descarga finalizada', 'Concluído'], ORDEM = [...ESTADOS.slice(0, 4), 'No pátio', ...ESTADOS.slice(4)], FLUXOS = ['SC-SC', 'SC-DC', SEM], TURNOS = D.TURNOS.map((t) => t[0]), HORAS = D.HORAS;
  const ms = (s) => Date.parse(s.slice(0, 19).replace(' ', 'T') + 'Z'), entre = (a, b) => (ms(b) - ms(a)) / 60e3, dia = D.diaOp, abre = D.inicio, fecha = D.fim, hora = (s) => Number(s.slice(11, 13)), coluna = (s) => HORAS.indexOf(hora(s)), soma = (l, f) => l.reduce((n, x) => n + f(x), 0);
  const somaDia = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10), dias = (de, ate) => { const l = []; for (let d = de; d <= ate && l.length < 400; d = somaDia(d, 1)) l.push(d); return l; };
  /** posição do turno em TURNOS */
  const turno = (s) => TURNOS.indexOf(D.turno(s));

  const DE_ONDE = { Techis: 'techis', JMS: 'jms', planilha: 'patio', GPS: 'gps', deslacre: 'deslacre' };
  /** contada sem a hora da chegada: pelo deslacre ou pelo 1º bipe */
  const semHora = (x) => !x.ch || x.por === 'deslacre' || x.por === 'bipe';
  /** minutos entre o plano e a previsão da Techis de quem ainda vem (positivo = deve atrasar), ou null */
  const preve = (x) => (!x.ch && x.prev && x.plan ? Math.round(entre(x.plan, x.prev)) : null);
  const TOL_PREV = 3;
  /** no prazo pelo plano, mas a Techis prevê a chegada depois dele: em palavras, para o cartão ('' = nenhuma). r = doDia */
  const vaoAtrasar = (r) => { const n = r.noPrazo.viagens.filter((x) => preve(x) > TOL_PREV).length; return n ? ` · ${n} ${n === 1 ? 'deve' : 'devem'} atrasar` : ''; };
  /** as datas e o volume que valem em cada viagem, numa regra só */
  function ver(v, agora) {
    const conc = v.st === CONCLUIDO, carga = v.certo !== undefined ? v.certo : Math.max(0, v.car - v.fora), metade = carga > 0 && v.dc >= METADE * carga, prova = v.b1 && v.dc > 0 && v.dc >= PROVA * (carga || v.dc) && (conc || v.t === 'S' || metade) ? v.b1 : '';   // bipe solto no CGE em viagem que nem saiu da origem não é chegada; metade da carga descarregada aqui é, mesmo que o JMS siga dizendo "em trânsito"
    const h = v.cg ? v.cg[0] : v.cheg && !(v.desl && entre(v.desl, v.cheg) > 1) ? v.cheg : '';   // sem cg (Techis desligada): o check-in, que depois do deslacre é impossível
    const ch = h || v.desl || prova, por = h ? (v.cg ? DE_ONDE[v.cg[1]] || 'jms' : 'jms') : v.desl ? 'deslacre' : ch ? 'bipe' : '', abriu = v.desl > ch ? v.desl : ch;
    /* recebida quando a descarga termina, como na TV: o término da operação no JMS; sem ele, o do controle de pátio (antes do deslacre ou no futuro é erro de digitação) e a saída do CGE de quem segue viagem.
       Sem nenhum continua descarregando. Depois de 4 dias ninguém mais vai lançar: vale o deslacre. O JMS não fecha a linha secundária: nela vale o fim do prazo de 5 h da descarga já bipada */
    const [fimP, fechP] = (v.fimP || '').split('|'), digitado = fimP && ch && fimP <= agora && entre(v.desl || ch, fimP) >= -TOL_FIM ? fimP : '', saiu = v.sai && !(v.desl > v.sai) ? v.sai : '';
    const semHora = fechP && ch ? abriu : '';   // finalizado no controle de pátio sem a hora do término: já não está no pátio, como na TV; vale o deslacre ou, sem ele, a chegada
    const rec = v.fim || digitado || saiu || semHora || (ch && (v.t === 'S' ? (conc || v.dc > 0) && entre(ch, agora) >= DESCARGA_MIN : (conc || metade) && entre(abriu, agora) >= SEM_FIM_MIN) ? abriu : ''), de = v.desl || (rec || por === 'deslacre' ? ch : '') || (prova && ch);
    const semC = v.tq === 0 && ch && !v.car, q = v.tq !== undefined && !semC ? v.tq : v.t === 'P' ? v.certo || v.dc : v.certo !== undefined ? carga : carga || (ch ? v.dc : 0);   // a carga é a mesma da TV; sem carregamento bipado na origem (semC) ela não prevê nada, e aqui valem os descarregados
    return Object.assign({}, v, { ch, por, de, rec, q, semC, real: rec ? ch || rec : '', fonteFim: !rec ? '' : v.fim ? 'jms' : digitado ? 'patio' : saiu ? 'saida' : semHora ? 'semHora' : 'prazo', estado: rec ? (conc ? 'Concluído' : 'Descarga finalizada') : de ? 'Descarregando' : ch ? 'No pátio' : conc ? 'Concluído' : ESTADOS[v.st] || 'Planejado', desvio: ch && v.plan ? Math.round(entre(v.plan, ch) / 6) / 10 : null });
  }
  /** O QUE NÃO É VEÍCULO DO DIA, para o número de viagens ser o mesmo da TV, do KPI e da Composição (29/12/2026): 'vazia' = programada, não saiu da origem e não tem nenhum pacote; 'soBipe' = linha secundária que o JMS
      não diz que saiu nem que chegou, só com pacotes soltos bipados ou de um ponto do próprio CGE (o ponto que fica no próprio CGE: 6 em 10 dias, de 2 a 279 pacotes). Os pacotes dela estão no recebido da TV, fora do previsto. 'cancel' e 'problema' = no controle de pátio, com o JMS ainda sem dizer que saiu. A viagem que a TV acompanha segue o veredito dela. '' = conta */
  const foraDaConta = (x) => (x.tm ? (x.tm === 'interna' ? 'soBipe' : x.tm) : x.tm === '' ? '' : !x.ch && !x.rec && x.st < 3 && !x.q ? 'vazia' : x.t === 'S' && x.por === 'bipe' ? 'soBipe' : '');
  /** as que ficaram fora da conta no período, em palavras ('' = nenhuma) */
  function deFora(l, de, ate) {
    const t = (k) => l.filter((x) => foraDaConta(x) === k && toca(x, de, ate)).sort((a, b) => (a.id < b.id ? -1 : 1)), v = t('vazia'), s = t('soBipe'), c = t('cancel'), p = t('problema'), ids = (x) => x.slice(0, 6).map((y) => y.id).join(', ') + (x.length > 6 ? '…' : ''), mil = (n) => n.toLocaleString('pt-BR');
    return [v.length && `${v.length} ${v.length === 1 ? 'viagem programada que não saiu' : 'viagens programadas que não saíram'} da origem e não ${v.length === 1 ? 'tem' : 'têm'} nenhum pacote (${ids(v)})`, s.length && `${s.length} ${s.length === 1 ? 'linha secundária que o JMS não registra como saída nem como chegada, só com' : 'linhas secundárias que o JMS não registra como saídas nem como chegadas, só com'} ${mil(soma(s, (x) => x.dc))} ${soma(s, (x) => x.dc) === 1 ? 'pacote bipado' : 'pacotes bipados'} (${ids(s)})`, c.length && `${c.length} ${c.length === 1 ? 'viagem cancelada' : 'viagens canceladas'} no controle de pátio que o JMS ainda mostra como ${c.length === 1 ? 'planejada' : 'planejadas'}, ${mil(soma(c, (x) => x.q))} pacotes (${ids(c)})`, p.length && `${p.length} ${p.length === 1 ? 'viagem com problema' : 'viagens com problema'} no controle de pátio, sem sair da origem, ${mil(soma(p, (x) => x.q))} pacotes (${ids(p)})`].filter(Boolean).join('; ');
  }
  /** o que o plano do dia tem a mais que a previsão da TV, por quê, em grupos [viagens, pacotes, motivo]: fecha a diferença entre as duas contas. pl = as planejadas para o dia de hoje */
  function aMais(pl) {
    const g = (serve, por) => { const l = pl.filter(serve); return [l.length, soma(l, (x) => x.q), por]; };
    return [g((x) => x.tk === 'antes', 'descarregados antes das 22:00, já na previsão de ontem'), g((x) => x.tk === 'depois', 'que só chegam em outro dia, pelo rastreamento'), g((x) => x.semC && x.tk !== 'antes' && x.tk !== 'depois', 'sem carregamento bipado na origem: vale o que foi descarregado')].filter((x) => x[0]);
  }
  const noPeriodo = (s, de, ate) => !!s && dia(s) >= de && dia(s) <= ate, toca = (x, de, ate) => [x.plan, x.ch, x.de, x.rec].some((s) => noPeriodo(s, de, ate));
  /** ficou de antes: já estava no pátio quando o período começou, ou era para ter chegado antes e continua na estrada. Planejada que nunca saiu e não tem pacote não é atraso: é viagem que não aconteceu. Aberta há mais de 7 dias do plano também não: ficou esquecida no JMS */
  const tarde = (x, de) => !!x.plan && x.plan < abre(de) && dia(x.plan) >= somaDia(de, -ESQUECIDA) && (!!x.ch || ((x.st === 3 || x.q > 0) && x.st !== CONCLUIDO)), pendente = (x, de, ate) => (x.ch && x.ch <= fecha(ate) ? x.ch < abre(de) && (!x.rec || x.rec >= abre(de)) : tarde(x, de));
  const doPeriodo = (x, de, ate) => toca(x, de, ate) || pendente(x, de, ate);
  /** chegou até a hora planejada. O desvio é em décimos de hora: até 3 minutos depois ainda é no horário */
  const noHorario = (x) => x.desvio !== null && x.desvio <= 0;

  /** curva do período. eixo 'dia' ou 'hora' (com vários dias, cada hora soma todos). peso(x) = pacotes que contam */
  function curva(l, eixo, de, ate, peso = (x) => x.q) {
    const rot = eixo === 'dia' ? dias(de, ate) : HORAS, pos = new Map(rot.map((r, i) => [r, i])), zero = () => rot.map(() => 0), s = { rot, planejado: zero(), chegada: zero(), deslacrado: zero(), plano: zero(), anteriores: zero(), posteriores: zero(), recebido: zero() };
    const por = (k, h, q) => { if (noPeriodo(h, de, ate)) s[k][pos.get(eixo === 'dia' ? dia(h) : hora(h))] += q; };
    for (const x of l) {
      const q = peso(x); if (!q) continue; por('planejado', x.plan, q); por('chegada', x.ch, q); por('deslacrado', x.de, q); if (!noPeriodo(x.rec, de, ate)) continue;
      const p = x.plan ? dia(x.plan) : dia(x.rec), a = eixo === 'dia' ? dia(x.rec) : de, b = eixo === 'dia' ? dia(x.rec) : ate; por(p < a ? 'anteriores' : p > b ? 'posteriores' : 'plano', x.rec, q); por('recebido', x.rec, q);
    }
    return s;
  }
  const acumulado = (l) => { let n = 0; return l.map((x) => (n += x)); };
  /** os quatro cartões. diaria: tudo o que aconteceu no período; senão, só das viagens planejadas para ele, até onde cada uma já foi */
  function cartoes(l, diaria, de, ate, peso = (x) => x.q) {
    const itens = [['planejado', 'plan'], ['chegada', 'ch'], ['deslacrado', 'de'], ['recebido', 'rec']].map(([k, c]) => {
      const m = l.filter((x) => (diaria ? noPeriodo(x[c], de, ate) : noPeriodo(x.plan, de, ate) && x[c])), t = [0, 0, 0]; for (const x of m) t[turno(x[c])] += peso(x); return { k, viagens: m, ids: diaria ? m.length : m.length, q: soma(m, peso), turnos: t };
    });
    const [p, c, d, r] = itens.map((x) => x.q), plan = itens[0].viagens, sem = itens[3].viagens.filter(semHora), div = (a, b) => (b ? a / b : null);
    return { itens, gap: { planejamento: [c - p, div(c, p)], docagem: [d - c, div(d, c)], recebimento: [r - c, div(r, c)], volume: r - p, aderencia: div(r, p) }, noHorario: plan.filter(noHorario).length, planejadas: plan.length, semChegada: { ids: sem.length, q: soma(sem, peso) } };
  }

  /** o período inteiro em contas que fecham, cada viagem uma vez em cada conta (até agora, quando o período ainda não acabou):
        plano   planejadas = chegou no horário + chegou atrasada + falta e já passou da hora + falta e está no prazo;  deAntes = de dias anteriores que ainda não chegaram;  antes = das planejadas, as que chegaram antes do período
        pátio   já estava + chegou - descarregou = ficou
        chegou  do plano do período + atrasadas de dias anteriores + adiantadas de dias seguintes + sem plano */
  function doDia(l, de, ate, agora, peso = (x) => x.q) {
    const a = abre(de), z = fecha(ate) < agora ? fecha(ate) : agora, g = (f) => { const v = l.filter(f); return { viagens: v, ids: v.length, q: soma(v, peso) }; };
    const veio = (x) => x.ch || x.rec, foi = (x) => (x.rec && x.rec < veio(x) ? veio(x) : x.rec), ja = (x) => !!veio(x) && veio(x) <= z, noDia = (x) => ja(x) && veio(x) >= a, plano = (x) => noPeriodo(x.plan, de, ate), acabou = (x) => !!foi(x) && foi(x) <= z;
    return { ate: z, planejadas: g(plano), noHorario: g((x) => plano(x) && ja(x) && noHorario(x)), atrasadas: g((x) => plano(x) && ja(x) && !noHorario(x)), venceu: g((x) => plano(x) && !ja(x) && x.plan < z), noPrazo: g((x) => plano(x) && !ja(x) && x.plan >= z), chegaramAntes: g((x) => plano(x) && ja(x) && veio(x) < a),
      deAntes: g((x) => !ja(x) && tarde(x, de)),
      estava: g((x) => ja(x) && veio(x) < a && !(foi(x) && foi(x) < a)), chegou: g(noDia), descarregou: g((x) => ja(x) && acabou(x) && foi(x) >= a), ficou: g((x) => ja(x) && !acabou(x)),
      doPlano: g((x) => noDia(x) && plano(x)), velhas: g((x) => noDia(x) && !!x.plan && x.plan < a), adiantadas: g((x) => noDia(x) && !!x.plan && x.plan > fecha(ate)), semPlano: g((x) => noDia(x) && !x.plan), todas: g((x) => plano(x) || noDia(x) || (ja(x) && !(foi(x) && foi(x) < a)) || (!ja(x) && tarde(x, de))) };
  }

  /** o que cada viagem é no período, em palavras: { plano, sit, tom, min } min = atraso em minutos (negativo = adiantou; de quem não chegou, até agora) */
  function noDiaDe(x, de, ate, agora) {
    const z = fecha(ate) < agora ? fecha(ate) : agora, veio = x.ch || x.rec, ja = !!veio && veio <= z, fim = x.rec && x.rec >= veio ? x.rec : x.rec && veio, saiu = x.st >= 3 || x.q > 0, d = x.plan ? dia(x.plan) : '';
    const plano = !d ? 'Sem plano no JMS' : d < de ? 'De dia anterior' : d > ate ? 'De dia seguinte' : 'Do dia', min = !x.plan ? null : ja ? Math.round(entre(x.plan, veio)) : x.plan < z ? Math.round(entre(x.plan, z)) : null;
    if (!ja) return { plano, min, sit: x.plan && x.plan < z ? (saiu ? 'Atrasada, não chegou' : 'Atrasada, não saiu da origem') : saiu ? (preve(x) > TOL_PREV ? 'A caminho, deve atrasar' : 'A caminho, no prazo') : 'Ainda não saiu da origem', tom: (x.plan && x.plan < z) || preve(x) > TOL_PREV ? 'mau' : 'vai' };
    return fim && fim <= z ? { plano, min, sit: 'Descarregada', tom: 'ok' } : { plano, min, sit: x.de && x.de <= z ? (x.st === CONCLUIDO ? 'Sem fim da descarga' : 'Descarregando') : 'No pátio, lacrada', tom: 'des' };
  }

  // ---------- para onde vai: a carga real de cada viagem, por base ----------
  /** base -> grupo de embarque pela regra da Composição do recebimento (O = public/ordem-descarga/regras.js, o = o que o servidor leu no JMS): onde a base embarca de verdade, e a tabela da operação só no que o JMS não diz */
  function agrupador(O, o, agora) { const M = O.malha(o), f = O.roteador(o, O.janelas(o, agora, M), M), m = new Map(); return (b) => { let g = m.get(b); if (!g) m.set(b, g = f.grupo(b).g || SEM); return g; }; }
  const fluxo = (g) => (g === SEM || g === OUTROS ? SEM : g === SCSC ? 'SC-SC' : 'SC-DC');
  /** divide q na proporção de d sem perder pacote. Quando a soma das bases é o próprio volume, sai a contagem do JMS sem mexer */
  function repartir(q, d) {
    const l = Object.entries(d || {}).filter((x) => x[1] > 0), t = soma(l, (x) => x[1]); if (!t || !q) return new Map(); if (t === q) return new Map(l);
    const r = l.map(([b, n]) => { const e = q * n / t; return [b, Math.floor(e), e - Math.floor(e)]; }); let falta = q - soma(r, (x) => x[1]); r.sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : 1)); for (const x of r) { if (falta <= 0) break; x[1]++; falta--; } return new Map(r.map((x) => [x[0], x[1]]));
  }
  /** pacotes de cada viagem por base; cargas: Map id -> { d }. tem(x) = já dá para dividir */
  function divisor(cargas) {
    const m = new Map(), tem = (x) => !x.q || !!(cargas.get(x.id) && Object.keys(cargas.get(x.id).d).length);
    return { tem, de(x) { const c = cargas.get(x.id), k = m.get(x.id); if (k && k.q === x.q && k.c === c) return k.m; const n = { q: x.q, c, m: repartir(x.q, c && c.d) }; m.set(x.id, n); return n.m; } };
  }
  /** pacotes da viagem que vão para o que foi escolhido: { fluxo, grupo, base } vazio = tudo */
  function pesoDe(div, grupo, f) {
    if (!f || !(f.fluxo || f.grupo || f.base)) return (x) => x.q;
    return (x) => { let n = 0; for (const [b, q] of div.de(x)) { const g = grupo(b); if ((!f.fluxo || fluxo(g) === f.fluxo) && (!f.grupo || g === f.grupo) && (!f.base || b === f.base)) n += q; } return n; };
  }
  function porFluxo(l, div, grupo, peso) { const o = { 'SC-SC': 0, 'SC-DC': 0, [SEM]: 0 }; for (const x of l) if (peso(x)) for (const [b, q] of div.de(x)) o[fluxo(grupo(b))] += q; return o; }

  const VEICULOS = [[3000, 'VUC'], [8500, 'TK'], [15000, 'TKA'], [20000, 'CAR']], CHEIO = 20000;
  /** veículo que o acumulado ocupa: cada 20.000 fecham uma carreta e o resto vai no da faixa dele */
  function veiculo(n) { if (n <= 0) return ''; const r = n % CHEIO, v = r ? VEICULOS.find((x) => r <= x[0])[1] : '', c = Math.floor(n / CHEIO) + (v === 'CAR' ? 1 : 0), f = v === 'CAR' ? '' : v; return [c && (c > 1 || f ? c + ' CAR' : 'CAR'), f].filter(Boolean).join(' + '); }

  /** hora a hora por grupo e por base. curva: 'plano' o que era do plano e chegou | 'tudo' tudo o que chegou no período | 'planejado' */
  const daCurva = { planejado: (x, de, ate) => (noPeriodo(x.plan, de, ate) ? x.plan : ''), plano: (x, de, ate) => (noPeriodo(x.plan, de, ate) && noPeriodo(x.real, de, ate) ? x.real : ''), tudo: (x, de, ate) => (noPeriodo(x.ch, de, ate) ? x.ch : '') };
  function embarques(l, div, grupo, de, ate, qual, f = {}, ids = null) {
    const m = new Map(), novo = (k) => ({ k, plan: 0, real: 0, horas: Array(24).fill(0) }), tudo = novo('TOTAL'), fl = new Map(FLUXOS.map((k) => [k, novo(k)]));
    for (const x of l) {
      if (ids && !ids.some((i) => x.id.includes(i))) continue; const p = daCurva.planejado(x, de, ate), r = daCurva[qual === 'tudo' ? 'tudo' : 'plano'](x, de, ate), h = qual === 'planejado' ? p : r; if (!p && !r) continue;
      for (const [b, q] of div.de(x)) {
        const g = grupo(b), fx = fluxo(g); if ((f.fluxo && fx !== f.fluxo) || (f.grupo && g !== f.grupo) || (f.base && b !== f.base)) continue;
        const a = m.get(g) || m.set(g, Object.assign(novo(g), { fluxo: fx, bases: new Map() })).get(g), c = a.bases.get(b) || a.bases.set(b, novo(b)).get(b);
        for (const o of [a, c, tudo, fl.get(fx)]) { if (p) o.plan += q; if (r) o.real += q; if (h) o.horas[coluna(h)] += q; }
      }
    }
    const v = (o) => (qual === 'planejado' ? o.plan : o.real), ordem = (a, b) => v(b) - v(a) || b.plan - a.plan || (a.k < b.k ? -1 : 1);
    return { grupos: [...m.values()].sort((a, b) => (a.k === SEM) - (b.k === SEM) || ordem(a, b)).map((g) => Object.assign(g, { bases: [...g.bases.values()].sort(ordem) })), total: tudo, fluxos: FLUXOS.map((k) => fl.get(k)).filter((o) => o.plan || o.real) };
  }

  /** por unidade de origem. desc: Map id -> { sacas, ens (pacotes em sacas), bat, d } da digitalização de descarga no CGE */
  function origens(l, desc, grupo, de, ate) {
    const m = new Map(), pega = (o) => m.get(o) || m.set(o, { o, vp: 0, pp: 0, vr: 0, pr: 0, pd: 0, sacas: 0, ens: 0, bat: 0, ss: 0, sd: 0, un: 0, ler: 0, ids: 0 }).get(o);
    for (const x of l) {
      const p = noPeriodo(x.plan, de, ate), c = noPeriodo(x.ch, de, ate); if (!p && !c) continue; const a = pega(x.o || '—');
      if (p) { a.vp++; a.pp += x.q; if (noPeriodo(x.real, de, ate)) { a.vr++; a.pr += x.q; if (semHora(x)) a.pd += x.q; } }
      if (c && x.dc) { a.ids++; const d = desc.get(x.id); if (!d) { a.ler++; continue; } a.sacas += d.sacas; a.ens += d.ens; a.bat += d.bat; for (const [b, n] of Object.entries(d.d)) { const f = fluxo(grupo(b)); a.un += n; if (f === 'SC-SC') a.ss += n; else if (f === 'SC-DC') a.sd += n; } }
    }
    const linhas = [...m.values()].sort((a, b) => b.pp - a.pp || b.pr - a.pr || (a.o < b.o ? -1 : 1)), total = linhas.reduce((t, a) => { for (const k in t) if (typeof t[k] === 'number') t[k] += a[k]; return t; }, Object.assign(pega('TOTAL'), { o: 'TOTAL' })); m.delete('TOTAL'); return { linhas, total };
  }

  /** todas as viagens com alguma data no período */
  function lista(l, de, ate, peso = (x) => x.q) {
    const r = l.filter((x) => toca(x, de, ate)).map((x) => ({ x, q: peso(x), fora: !noPeriodo(x.plan, de, ate) })).sort((a, b) => ORDEM.indexOf(a.x.estado) - ORDEM.indexOf(b.x.estado) || (a.x.plan < b.x.plan ? -1 : a.x.plan > b.x.plan ? 1 : a.x.id < b.x.id ? -1 : 1)), t = soma(r, (y) => y.q);
    for (const y of r) y.pct = t ? y.q / t : 0; return { linhas: r, total: t };
  }
  function situacao(x, fora) {
    const p = { techis: ' (Techis)', patio: ' (controle de pátio)', gps: ' (GPS da Techis)', deslacre: ' (pelo deslacre)', bipe: ' (pelo 1º bipe de descarga)' }[x.por] || ''; return (!x.ch ? (x.st === CONCLUIDO ? 'Concluída sem horário no JMS' : x.cg && x.cg[1] === 'longe' ? `Check-in feito a ${x.cg[2]} km daqui: ainda não chegou` : 'Ainda não chegou') : !x.plan ? 'Chegou, sem plano no JMS' : (noHorario(x) ? 'Chegou no horário ou antes' : 'Chegou atrasada') + p) + (fora && x.plan ? ' · planejada para fora do período' : '');
  }

  /** um dia por linha: realizado = viagens que chegaram no próprio dia */
  function porDia(l, de, ate) {
    const m = new Map(dias(de, ate).map((d) => [d, { d, vp: 0, pp: 0, vr: 0, pr: 0, vf: 0, pf: 0, ant: 0, pos: 0, tot: 0, desl: 0, hora: 0 }]));
    for (const x of l) {
      const p = x.plan && m.get(dia(x.plan)), r = x.real && m.get(dia(x.real)); if (p) { p.vp++; p.pp += x.q; if (noHorario(x)) p.hora++; } if (!r) continue; r.tot += x.q; if (semHora(x)) r.desl += x.q;
      if (r === p || !x.plan) { r.vr++; r.pr += x.q; } else { r.vf++; r.pf += x.q; if (dia(x.plan) < r.d) r.ant += x.q; else r.pos += x.q; }
    }
    return [...m.values()];
  }

  /** semanas (segunda a domingo) e meses que caem no histórico, do mais novo para o mais velho */
  function semanas(ini, fim) { const l = []; let f = fim; while (new Date(f + 'T00:00:00Z').getUTCDay() !== 0) f = somaDia(f, 1); for (; f >= ini; f = somaDia(f, -7)) l.push([somaDia(f, -6) < ini ? ini : somaDia(f, -6), f]); return l; }
  function meses(ini, fim) { const l = []; for (let m = fim.slice(0, 7); m >= ini.slice(0, 7);) { const a = m + '-01', b = somaDia(somaDia(a, 31).slice(0, 7) + '-01', -1); l.push([a < ini ? ini : a, b, m]); m = somaDia(a, -1).slice(0, 7); } return l; }

  return { foraDaConta, deFora, aMais, ver, semHora, preve, vaoAtrasar, toca, pendente, doPeriodo, doDia, noDiaDe, noHorarioDe: noHorario, curva, acumulado, cartoes, agrupador, fluxo, repartir, divisor, pesoDe, porFluxo, veiculo, embarques, origens, lista, situacao, porDia, semanas, meses, dias, dia, somaDia, entre, turno, HORAS, coluna, noPeriodo, ESTADOS, FLUXOS, TURNOS, SEM };
});
