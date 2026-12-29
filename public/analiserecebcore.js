'use strict';
/* KPI Recebimento: quatro tempos de cada viagem que chega ao MG CGE (pedido de 23/12/2026).
   Entram as que terminam no CGE e também as que param aqui e seguem (ex.: RBP-CGE-CHV): "não só como destino final".
   Nestas, chegada, deslacre e fim da descarga são os da parada do CGE. Só fica fora a viagem que SAI do CGE.
   1) SAÍDA DA ORIGEM   lacre na origem → saída real da origem          tolerância 10 min
   2) CHEGADA NO CGE    chegada planejada → chegada real no CGE         sem tolerância definida: até o horário ou depois dele
   3) ESPERA NO PÁTIO   chegada real no CGE → deslacre no CGE           sem limite definido: só mede
   4) DESCARGA          deslacre no CGE → fim da descarga da operação   máximo 3 h
   Tudo vem do interno da viagem (tmsShipment/traceDetail, uma linha por parada):
   lacre = lockTime e saída = actualDepartureTime da 1ª parada; chegada planejada = plannedArrivalTime, chegada = actualArrivalTime, deslacre = unlockTime e
   fim da descarga = optUnloadEndTime ("Hora de término do descarregamento da operação") da parada do CGE
   (o plannedArrivalTime da LISTA é o do destino final: não serve para quem só passa por aqui).
   O unloadEndTime NÃO serve de fim: é o último bipe da viagem e aparece dias depois (medido em 23/12/2026).
   Sem o actualArrivalTime, o unlockTime ou o optUnloadEndTime no JMS valem o CHECK-IN, o DESLACRE e o TÉRMINO DESCARGA da planilha CGE Controle de Pátio do Feishu
   (aba REC, pelo ID da viagem), marcados como vindos dela (pedidos de 23/12/2026). Se o JMS tiver o horário, vale sempre o do JMS.
   A CHEGADA vale a da Techis (rastreador), depois o check-in do JMS, depois a planilha; o check-in do JMS aparece sempre ao lado dela (pedidos de 25/12/2026; regra em chegada.js).
   Medido em 17 a 23/12/2026: nas 107 viagens com o deslacre nos dois, diferença mediana de 1 min.
   Sem o horário em nenhum dos dois o indicador fica "sem registro" e fora do percentual: nada é estimado.
   SOMENTE LEITURA no JMS. Só viagens principais: as secundárias que terminam no CGE vêm sem lacre, chegada e deslacre. */
(function (root) {
  const H = typeof module === 'object' && module.exports ? require('./chegada.js') : root.CHEGADA;
  const BASE = '53102', CANCELADA = 5, TOL_SAIDA = 10, MAX_DESCARGA = 180, MIN_DESCARGA = 5;
  const VERSAO = 1;   // muda quando muda o que se guarda de cada viagem: o que foi guardado antes é relido
  const ANTES = 10, DEPOIS = 2; // o JMS filtra pela saída PLANEJADA: lê 10 dias antes (já houve viagem que chegou 8 dias depois da planejada) e 2 depois (saiu adiantada)
  const txt = (v) => (v === null || v === undefined ? '' : String(v).trim());
  const ms = (s) => { const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null; };
  const agoraBR = (t) => new Date((t === undefined ? Date.now() : t) - 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  const somaDia = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  /** minutos inteiros entre dois horários (o que aparece na tela é o mesmo número que decide dentro/fora) */
  const minutos = (a, b) => { const x = ms(a), y = ms(b); return x === null || y === null ? null : Math.trunc((y - x) / 60000); };

  /** sit: ok | fora | inv (horários fora de ordem no JMS) | sem (falta horário) | med (medido, sem limite) */
  function saida(v) {
    const min = minutos(v.lacre, v.saida);
    if (min === null) return { min: null, sit: 'sem' };
    // a tolerância vale para os dois lados: lacre registrado poucos minutos depois da saída é diferença de registro
    return { min, sit: min < -TOL_SAIDA ? 'inv' : min <= TOL_SAIDA ? 'ok' : 'fora' };
  }
  /** planejada → real no CGE: min negativo = adiantou, positivo = atrasou. ok = chegou até o horário planejado */
  /** check-in da planilha igual ao deslacre é o deslacre copiado: serve de chegada, mas não mede a espera nem o atraso (seria um falso 0 min, e um atraso de até um dia que ninguém viu) */
  const copiado = (v) => !!v.chegPlanilha && (!!v.chegCopia || v.chegada === v.deslacre);
  function chegada(v) {
    if (copiado(v)) return { min: null, sit: 'sem' };
    const min = minutos(v.plano, v.chegada);
    return min === null ? { min: null, sit: 'sem' } : { min, sit: min <= 0 ? 'ok' : 'fora' };
  }
  function patio(v) {
    if (copiado(v)) return { min: null, sit: 'sem' };
    const min = minutos(v.chegada, v.deslacre);
    return min === null ? { min: null, sit: 'sem' } : { min, sit: ms(v.deslacre) < ms(v.chegada) ? 'inv' : 'med' };
  }
  function descarga(v) {
    const min = minutos(v.deslacre, v.fim);
    if (min === null) return { min: null, sit: 'sem' };
    // término da planilha a menos de 5 min do deslacre não é descarga: 35 viagens de 10 a 12/2026, várias sem nenhum pacote bipado, contavam como excelentes. O término da operação no JMS vale sempre
    if (v.fimPlanilha && min >= 0 && min < MIN_DESCARGA) return { min, sit: 'inv', curta: true };
    return { min, sit: ms(v.fim) < ms(v.deslacre) ? 'inv' : min <= MAX_DESCARGA ? 'ok' : 'fora' };
  }

  // ---------- check-in do motorista ----------
  /* O check-in de chegada é o evento 6 (到车打卡) da parada do CGE em traceDetail.eventList. Quem fez está em createByName (visto em 99 viagens reais de 19 a 25/12/2026:
     86 com check-in, todas com nome). operatorCode = -1 é o check-in pelo app do motorista; com um código, foi um usuário do JMS.
     O telefone do evento NÃO serve de prova: não se sabe se é o de quem fez ou o do motorista da viagem.
     Sem nome para comparar, a resposta é "não dá para saber", nunca "outra pessoa". */
  const CHECKIN = 6;
  const pessoas = (o, campo) => Object.entries(o || {}).filter(([k, v]) => campo.test(k) && (typeof v === 'string' || typeof v === 'number') && !/^(|-1|0|null)$/.test(txt(v))).map(([, v]) => txt(v));
  const temLetra = (s) => /[A-Za-zÀ-ÿ]{2}/.test(s);
  const unicos = (l) => [...new Set(l)];
  const nomesMotorista = (...os) => unicos(os.flatMap((o) => pessoas(o, /driver.*name|name.*driver/i)).filter(temLetra));
  const SISTEMA = /^(system|sistema|admin|app|api|gps|job|driver|motorista|auto)\b/i;   // quem "fez" foi o programa, não uma pessoa
  /** { quando, nome, app } do check-in no CGE, ou null sem check-in. Com mais de um vale o primeiro: é o da chegada.
      app = true pelo app do motorista, false por um usuário do JMS, null sem como saber */
  function checkin(eventos, parada) {
    const l = (eventos || []).filter((e) => e && Number(e.eventType) === CHECKIN && String(e.networkCode) === BASE && txt(e.eventDate)).sort((a, b) => txt(a.eventDate).localeCompare(txt(b.eventDate))), e = l[0];
    if (!e) { const t = txt(parada && parada.appArrivalTime); return t ? { quando: t, nome: '', app: null } : null; }
    const gente = (l) => l.filter((s) => temLetra(s) && !/\d/.test(s) && !SISTEMA.test(s))[0];
    const nome = gente(nomesMotorista(e)) || gente(pessoas(e, /^(operat|scan|staff|sign|check).*name$/i)) || gente(pessoas(e, /^(creat|user).*name$/i)) || gente(pessoas(e, /^operatorCode$/)) || '';
    const cod = txt(e.operatorCode); return { quando: txt(e.eventDate), nome, app: cod ? cod === '-1' : null };
  }
  const palavras = (s) => txt(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z*]+/).filter((p) => p && !/^(DE|DA|DO|DAS|DOS|E)$/.test(p));
  /** mesmo nome, sem ligar para acento, "de/da" e sobrenome faltando ("João Silva" = "JOAO PEREIRA DA SILVA"). Nome mascarado (JO***) compara o que está à vista */
  function mesmoNome(a, b) {
    if (/\*/.test(a + b)) { const x = palavras(a).join(' ').split('*')[0], y = palavras(b).join(' ').split('*')[0], n = Math.min(x.length, y.length); return n >= 2 && x.slice(0, n) === y.slice(0, n); }
    let x = palavras(a), y = palavras(b); if (!x.length || !y.length) return false;
    if (x.length > y.length) [x, y] = [y, x];
    return x[0] === y[0] && x.every((p) => y.includes(p));
  }
  /** chegada no CGE pelo rastreamento (Techis): { hora, ruim }. Só vale hora possível: depois da saída da origem e até o deslacre. ruim = havia hora, mas impossível */
  function chegadaTechis(v, t) { const r = H.daTechis(t && t.chegadas, v.saida, v.deslacre); return { hora: r.hora, ruim: !!r.ruim }; }
  /** confere o check-in de uma viagem que chegou. x = linha da planilha; t = resposta da Techis; tol = minutos aceitos de diferença.
      quem: igual | outro | sem (o JMS não diz quem fez). hora: igual | dif | sem (não há chegada apurada).
      A chegada apurada é a do rastreamento da Techis (pedido de 25/12/2026); sem ela, o CHECK-IN da planilha do pátio. A chegada do JMS costuma ser o próprio
      check-in, então só entra quando é diferente dele */
  function conferir(v, x, tol, t) {
    const k = v.chk, r = { quem: 'sem', hora: 'sem', dif: null, apurado: '', fonte: '', feito: !!k }, tc = chegadaTechis(v, t); r.techisRuim = tc.ruim;
    const p = x && x.chegada && x.chegada !== x.deslacre && x.chegada !== v.deslacre ? x.chegada : '';
    if (tc.hora) Object.assign(r, { apurado: tc.hora, fonte: 'Techis' }); else if (p) Object.assign(r, { apurado: p, fonte: 'planilha' });
    if (!k) return Object.assign(r, { anomalia: true });
    const nomes = v.motoristas || [];
    if (k.nome && nomes.some((n) => mesmoNome(n, k.nome))) r.quem = 'igual';
    else if (nomes.length && palavras(k.nome).length > 1) r.quem = 'outro';   // um nome só ("JOSE") não basta para dizer que é outra pessoa
    const jms = v.chegTechis ? v.chegJms : v.chegada && !v.chegPlanilha ? v.chegada : '';
    if (!r.apurado && jms && Math.abs(minutos(jms, k.quando)) > tol) Object.assign(r, { apurado: jms, fonte: 'JMS' });
    if (r.apurado) { r.dif = minutos(r.apurado, k.quando); r.hora = Math.abs(r.dif) <= tol ? 'igual' : 'dif'; }
    return Object.assign(r, { anomalia: r.quem === 'outro' || r.hora === 'dif' });
  }

  /** r = linha da lista; det = resposta do traceDetail (eventos e motorista); paradas = tmsShipmentStopVOList. Devolve null se a viagem sai do CGE ou não para nele */
  function montar(r, paradas, det) {
    const ps = (paradas || []).slice().sort((a, b) => (a.sortNum || 0) - (b.sortNum || 0));
    const i = ps.findIndex((p) => String(p.networkCode) === BASE);
    if (i <= 0) return null;
    const o = ps[0], c = ps[i];
    const v = {
      id: txt(r.shipmentNo), linha: txt(r.shipmentName), estado: Number(r.shipmentState), segue: i < ps.length - 1 ? txt(ps[ps.length - 1].networkName) : '', // destino final, quando só passa pelo CGE
     
      placa: txt(r.plateNumber), carreta: txt(r.plateNumberTwo || r.trailerNumber), transp: txt(r.carrierName),
      origem: txt(o.networkName || r.startName), rota: ps.map((p) => txt(p.networkName)).join(' → '),
      fimCarga: txt(o.optLoadEndTime), lacre: txt(o.lockTime), saida: txt(o.actualDepartureTime),
      plano: txt(c.plannedArrivalTime), chegada: txt(c.actualArrivalTime), deslacre: txt(c.unlockTime), fim: txt(c.optUnloadEndTime)
    };
    const d = det || {}; v.partida = txt(r.plannedDepartureTime); v.motoristas = nomesMotorista(r, d.shipmentDetail); v.chk = checkin(d.eventList, c);
    v.dia = (v.chegada || v.deslacre).slice(0, 10); // dia em que chegou ao CGE; sem chegada no JMS, o dia do deslacre
    v.s = saida(v); v.c = chegada(v); v.p = patio(v); v.d = descarga(v);
    return v;
  }
  // ---------- planilha do Feishu ----------
  /** data da planilha: número de série do Excel ou texto. Só hora, sem dia, não serve (não dá para saber de que dia é) */
  function dataPlanilha(x) {
    if (typeof x === 'number') { if (!(x > 43831 && x < 73051)) return ''; return new Date(Math.round((x - 25569) * 864e5)).toISOString().slice(0, 19).replace('T', ' '); }
    const s = txt(x); let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/.exec(s);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')} ${m[4].padStart(2, '0')}:${m[5]}:00`;
    m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(s); return m ? `${m[1]} ${m[2]}:00` : '';
  }
  /** linhas da aba REC (C = ID VIAGEM, N = CHECK-IN, O = DESLACRE, T = TÉRMINO DESCARGA) -> Map id -> { chegada, deslacre, fim }.
      Linha repetida com o horário vazio não apaga a preenchida */
  function horarios(rec) {
    const m = new Map();
    for (const o of rec || []) {
      const id = txt(o.C).toUpperCase(), n = { chegada: dataPlanilha(o.N), deslacre: dataPlanilha(o.O), fim: dataPlanilha(o.T) }; if (!id || !(n.chegada || n.deslacre || n.fim)) continue;
      const x = m.get(id) || {}; m.set(id, { chegada: n.chegada || x.chegada || '', deslacre: n.deslacre || x.deslacre || '', fim: n.fim || x.fim || '' });
    }
    return m;
  }
  /** completa chegada, deslacre e fim da descarga com a planilha, cada um só quando o JMS não tem. Não altera a viagem lida do JMS (v): devolve outra.
      Horário da planilha que se cruza com os outros não vale: fica só o JMS, e o que ele não tem fica vazio (pedido de 23/12/2026) */
  function comPlanilha(v, m) {
    const x = m && m.get(v.id.toUpperCase()); if (!x) return v;
    let n = v; const des = !v.deslacre && !!x.deslacre, fim = !v.fim && !!x.fim;
    if (des || fim) {
      const t = Object.assign({}, v, des && { deslacre: x.deslacre, deslPlanilha: true }, fim && { fim: x.fim, fimPlanilha: true });
      const d = descarga(t); if (!((des && patio(t).sit === 'inv') || (d.sit === 'inv' && !d.curta))) n = t;
    }
    if (!v.chegada && x.chegada) { // chegada tem de cair entre a saída da origem e o deslacre (já houve check-in da planilha que era o horário planejado, 11 h antes de o caminhão sair)
      const a = ms(x.chegada), sai = ms(n.saida || n.lacre), ate = ms(n.deslacre || n.fim);
      if (!(sai !== null && a < sai) && !(ate !== null && a > ate)) n = Object.assign({}, n, { chegada: x.chegada, chegPlanilha: true, chegCopia: x.chegada === x.deslacre });
    }
    if (n === v) return v;
    n.dia = (n.chegada || n.deslacre).slice(0, 10); n.c = chegada(n); n.p = patio(n); n.d = descarga(n); return n;
  }

  /** a viagem como vale na tela: deslacre e fim do JMS (a planilha só completa) e CHEGADA da Techis; sem ela, o check-in do JMS; sem os dois, a planilha (pedido de 25/12/2026).
      m = Map da planilha; t = resposta da Techis para a viagem. chegJms guarda a chegada do JMS e ponto compara o check-in com a chegada (chegada.js).
      Sem dia no JMS a viagem só entra se a Techis tiver visto a chegada: horário só da planilha não prova que chegou */
  function valer(v0, m, t) {
    let v = v0.dia ? comPlanilha(v0, m) : v0; const c = chegadaTechis(v, t), chk = (v0.chk && v0.chk.quando) || v0.chegada || '', x = m && m.get(v0.id.toUpperCase());
    if (!v.dia && !(c.hora && (v.saida || v.lacre))) return v;
    if (c.hora) { v = Object.assign({}, v, { chegada: c.hora, chegTechis: true, chegPlanilha: false }); if (!v0.dia) v = Object.assign({}, comPlanilha(v, m)); v.dia = c.hora.slice(0, 10); } else v = Object.assign({}, v);
    v.c = chegada(v); v.p = patio(v); v.d = descarga(v);   // sempre refeitas: o aparelho guarda a viagem com a conta do dia em que a leu
    v.chegJms = v0.chegada; v.ponto = H.controle({ checkin: chk, checkinP: !chk && x && x.chegada && x.chegada !== x.deslacre ? x.chegada : '', techis: c.hora, ruim: c.ruim ? 'sim' : '', pos: (t && t.pos) || null, aberto: v.deslacre || v.fim || '' }); if (!chk && !v.ponto.h && !c.hora) v.ponto.sit = v.deslacre ? 'sem' : '';
    if (v.ponto.sit === 'longe' && v.ponto.km > FORA_KM) v.dia = '';   // fez o check-in e o rastreador o mostra na estrada: ainda não chegou (a mesma regra da TV)
    return v;
  }

  /** horário que o JMS e a planilha têm e não batem (mais de 15 min): { chegada?, deslacre?, fim? } com a hora da planilha, ou null. Vale o do JMS; a tela só mostra os dois */
  const DIF_FONTES = 15, FORA_KM = 50;
  function diferente(v, m) {
    const x = m && m.get(v.id.toUpperCase()); if (!x) return null; const d = {};
    for (const [k, veio] of [['chegada', 'chegPlanilha'], ['deslacre', 'deslPlanilha'], ['fim', 'fimPlanilha']]) { const j = k === 'chegada' && v.chegTechis ? v.chegJms : v[k]; if (j && x[k] && !v[veio] && Math.abs(ms(j) - ms(x[k])) > DIF_FONTES * 6e4) d[k] = x[k]; }
    return Object.keys(d).length ? d : null;
  }
  /** nada mais muda nesta viagem: não precisa reler */
  const completa = (v) => !!(v.lacre && v.saida && v.chegada && v.deslacre && v.fim);

  /** maiorId = viagem do maior tempo (pedido de 23/12/2026: média e maior tempo com o ID, sem a mediana).
      números gerais de um indicador (campo = 's' | 'c' | 'p' | 'd'). pct só conta quem tem os dois horários em ordem.
      atraso e adianto (só fazem sentido em 'c'): média de quem chegou depois e de quem chegou antes da hora, separadas para um não esconder o outro */
  function resumo(l, campo) {
    const n = { ok: 0, fora: 0, inv: 0, sem: 0, med: 0 }, mins = []; let maior = null, maiorId = '';
    for (const v of l) { const x = v[campo]; n[x.sit]++; if (x.sit !== 'sem' && x.sit !== 'inv') { mins.push(x.min); if (maior === null || x.min > maior) { maior = x.min; maiorId = v.id; } } }
    const media = (x) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : null);
    const k = mins.length, base = n.ok + n.fora;
    return Object.assign(n, { total: l.length, medidos: k, base, pct: base ? n.ok / base : null, media: media(mins), atraso: media(mins.filter((x) => x > 0)), adianto: media(mins.filter((x) => x < 0).map((x) => -x)),
      maior, maiorId });
  }
  // ---------- meses, semanas e carta de controle ----------
  const mesDe = (d) => d.slice(0, 7);
  const somaMes = (m, n) => { const t = new Date(m + '-01T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() + n); return t.toISOString().slice(0, 7); };
  const fimMes = (m) => somaDia(somaMes(m, 1) + '-01', -1);
  /** semanas de segunda a domingo que tocam o período; a primeira e a última podem vir cortadas */
  function porSemana(l, de, ate) {
    const s = []; for (let a = de; a <= ate;) { const dow = (new Date(a + 'T00:00:00Z').getUTCDay() + 6) % 7, b0 = somaDia(a, 6 - dow), b = b0 < ate ? b0 : ate, x = l.filter((v) => v.dia >= a && v.dia <= b); s.push({ de: a, ate: b, n: x.length, s: resumo(x, 's'), c: resumo(x, 'c'), p: resumo(x, 'p'), d: resumo(x, 'd') }); a = somaDia(b, 1); }
    return s;
  }
  /** carta de controle por dia. Percentual (s, c, d): carta p, limites = média ± 3 desvios da proporção, que mudam com o nº de viagens do dia.
      Tempo no pátio (p): carta de valores individuais da média do dia, limites = média ± 2,66 × amplitude móvel média.
      sinal: 'alto' | 'baixo' (fora do limite) | 'seq' (8 dias seguidos do mesmo lado da média) | ''. seqs = essas sequências: { de, ate, dias, n, lado: 1 acima | -1 abaixo } */
  function carta(dias, campo) {
    const pt = dias.map((d) => { const x = d[campo]; return campo === 'p' ? { dia: d.dia, v: x.media, n: x.medidos } : { dia: d.dia, v: x.pct, n: x.base, ok: x.ok }; }).filter((x) => x.v !== null && x.n > 0);
    if (!pt.length) return { pontos: [], media: null, seqs: [] };
    let media;
    if (campo === 'p') {
      media = pt.reduce((a, x) => a + x.v, 0) / pt.length;
      const am = pt.length > 1 ? pt.slice(1).reduce((a, x, i) => a + Math.abs(x.v - pt[i].v), 0) / (pt.length - 1) : 0;
      for (const x of pt) { x.lsc = media + 2.66 * am; x.lic = Math.max(0, media - 2.66 * am); }
    } else {
      media = pt.reduce((a, x) => a + x.ok, 0) / pt.reduce((a, x) => a + x.n, 0);
      for (const x of pt) { const s = 3 * Math.sqrt((media * (1 - media)) / x.n); x.lsc = Math.min(1, media + s); x.lic = Math.max(0, media - s); }
    }
    let lado = 0, seq = 0; const e = 1e-9, igual = campo === 'p' ? 0.5 : 0.0005, seqs = [];   // diferença que nem aparece na tela não põe o dia de um lado da média
    pt.forEach((x, i) => {
      const l = x.v > media + igual ? 1 : x.v < media - igual ? -1 : 0; seq = l && l === lado ? seq + 1 : l ? 1 : 0; lado = l;
      x.sinal = x.v > x.lsc + e ? 'alto' : x.v < x.lic - e ? 'baixo' : '';
      if (seq === 8) seqs.push({ lado }); if (seq >= 8) Object.assign(seqs[seqs.length - 1], { de: pt[i - seq + 1].dia, ate: x.dia, dias: seq });
    });
    for (const s of seqs) { s.n = 0; for (const x of pt) if (x.dia >= s.de && x.dia <= s.ate) { s.n += x.n; x.sinal = x.sinal || 'seq'; } }
    return { pontos: pt, media, seqs };
  }

  /** resumo dia a dia, com todos os dias do período (dia sem viagem fica vazio) */
  function porDia(l, de, ate) {
    const saidaD = [];
    for (let d = de; d <= ate; d = somaDia(d, 1)) { const x = l.filter((v) => v.dia === d); saidaD.push({ dia: d, n: x.length, s: resumo(x, 's'), c: resumo(x, 'c'), p: resumo(x, 'p'), d: resumo(x, 'd') }); }
    return saidaD;
  }

  /** lista do JMS: viagens com parada no CGE (final ou no caminho), menos cancelada, não iniciada e a que sai do próprio CGE.
      SEMPRE EM PÁGINA ÚNICA: paginada de 100 em 100 a lista repete umas viagens e pula outras (medido em 23/12/2026: a mesma
      consulta deu 208 e depois 247 viagens; em página única vieram as 438 do total, duas vezes iguais). Vai em blocos de 10 dias;
      bloco que não vier inteiro é dividido até um dia só. */
  async function bloco(api, de, ate) {
    const d = await api('tmsShipment/page', { current: 1, size: 1000, searchType: 'manage', pointNetworkCode: BASE, startDateTime: de + ' 00:00:00', endDateTime: ate + ' 23:59:59' });
    const r = (d && d.records) || [];
    if (r.length >= (Number(d && d.total) || 0)) return r;
    if (de === ate) throw new Error('o JMS não entregou a lista inteira de ' + de + ' (' + r.length + ' de ' + d.total + ')');
    const meio = somaDia(de, Math.floor((Date.parse(ate) - Date.parse(de)) / 864e5 / 2));
    return (await bloco(api, de, meio)).concat(await bloco(api, somaDia(meio, 1), ate));
  }
  async function listar(api, de, ate) {
    const l = [], fim = somaDia(ate, DEPOIS);
    for (let a = somaDia(de, -ANTES); a <= fim; a = somaDia(a, 10)) { const b = somaDia(a, 9); l.push(...await bloco(api, a, b < fim ? b : fim)); }
    return [...new Map(l.map((x) => [x.shipmentNo, x])).values()].filter((r) => { const st = Number(r.shipmentState); return st >= 1 && st !== CANCELADA && String(r.startCode) !== BASE; });
  }
  async function ler(api, r) {
    const d = await api('tmsShipment/traceDetail', { shipmentNo: r.shipmentNo });
    return montar(r, (d.shipmentDetail || {}).tmsShipmentStopVOList, d);
  }

  const API = { valer, VERSAO, ANTES, DEPOIS, CHECKIN, BASE, TOL_SAIDA, MAX_DESCARGA, MIN_DESCARGA, checkin, mesmoNome, conferir, chegadaTechis, mesDe, somaMes, fimMes, porSemana, carta, agoraBR, minutos, somaDia, saida, chegada, patio, descarga, montar, dataPlanilha, horarios, comPlanilha, diferente, completa, resumo, porDia, listar, ler };
  if (typeof module === 'object' && module.exports) module.exports = API;
  root.ANREC = API;
})(typeof window !== 'undefined' ? window : globalThis);
