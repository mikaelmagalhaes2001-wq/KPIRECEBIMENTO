'use strict';
/* TV DE RECEBIMENTO: as contas, sem tela e sem rede (usado pela página e pelo servidor).
   QUEM são os veículos e o PREVISTO: planilha CGE Controle de Pátio (aba REC). ONDE estão e QUANDO chegam: Techis e JMS, casados pelo ID.
   RECEBIDO: bipes de descarga da viagem no JMS, na hora de cada bipe; sem eles, a QTD RECEBIDA da planilha, na hora do término. A QTD PREVISTA nunca passa por
   recebido: nas finalizadas de 21 a 25/12/2026 ela somava 23% a mais do que chegou de verdade.
   O dia da operação vai das 22:00 da véspera às 22:00: T3 = 22h às 06h, T1 = 06h às 14h, T2 = 14h às 22h. */
(function (root) {
  const CGE = { lat: -19.8985, lng: -44.0615 };   // média das 34 chegadas reais que a Techis registrou no pátio (dez/2026); o ponto antigo da extensão ficava 3 km ao lado
  const RAIO_KM = 5, RAIO_BASE_KM = 1.5;           // até 5 km com sinal de até 45 min = chegou (16/12/2026); sinal mais velho só vale dentro do pátio
  const SLA_MIN = 180, RECEB_MAX_MIN = 180, SEM_CHECKIN_MIN = 30, SINAL_VELHO_MIN = 30, SEM_SINAL_MIN = 180, LONGE_KM = 50;
  const DIF_MIN = 50, DIF_PCT = 0.02, ENC_PRAZO_MIN = 300, ENC_AVISO_MIN = 270;  // expedido, não chegou: 5 h do deslacre; avisa com 4h30
  const ATRASO_DIAS = 3, ESQUECIDA_DIAS = 4, ADIANTA_MIN = 120;
  const txt = (v) => (v == null || v === 'null' ? '' : String(v).trim());
  const up = (s) => txt(s).toUpperCase();
  const num = (x) => { if (typeof x === 'number') return Number.isFinite(x) ? x : 0; const n = Number(txt(x).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  // horários são texto 'AAAA-MM-DD HH:MM:SS' no horário de Brasília; ms() serve só para diferença
  const ms = (s) => (s ? Date.parse(s.slice(0, 10) + 'T' + (s.slice(11, 19) || '00:00:00') + 'Z') : NaN);
  const deMs = (n) => new Date(n).toISOString().slice(0, 19).replace('T', ' ');
  const soma = (s, min) => (s ? deMs(ms(s) + min * 6e4) : '');
  const entre = (a, b) => Math.round((ms(b) - ms(a)) / 6e4);
  const somaDia = (d, n) => deMs(Date.parse(d + 'T00:00:00Z') + n * 864e5).slice(0, 10);
  const agoraBR = (t) => deMs((t === undefined ? Date.now() : t) - 3 * 3600e3);
  const total = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0);
  function km(a, b) { const r = (x) => (x * Math.PI) / 180, h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); }

  // ---------- dia e turno ----------
  const diaOp = (s) => soma(s, ADIANTA_MIN).slice(0, 10);
  const turno = (s) => { const h = Number(s.slice(11, 13)); return h >= 6 && h < 14 ? 'T1' : h >= 14 && h < 22 ? 'T2' : 'T3'; };
  const noDia = (s, dia, esc) => !!s && diaOp(s) === dia && (esc === 'DIA' || turno(s) === esc);
  /** turno em que um horário conta no dia: o que é de antes do dia já estava pendente quando ele começou (T3) */
  const turnoNoDia = (s, dia) => (diaOp(s) < dia ? 'T3' : turno(s));
  /** começo e fim do dia (ou do turno) da operação */
  const janela = (dia, esc) => { const i = somaDia(dia, -1) + ' 22:00:00', de = { DIA: 0, T3: 0, T1: 480, T2: 960 }[esc], n = esc === 'DIA' ? 1440 : 480; return { ini: soma(i, de), fim: soma(i, de + n) }; };

  // ---------- planilha ----------
  function hora(x) {
    if (typeof x === 'number') return x > 43831 && x < 73051 ? new Date(Math.round((x - 25569) * 864e5)).toISOString().slice(0, 16).replace('T', ' ') + ':00' : '';
    const s = txt(x); let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/.exec(s); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')} ${m[4].padStart(2, '0')}:${m[5]}:00`;
    m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(s); return m ? `${m[1]} ${m[2]}:00` : '';
  }
  const situacao = (st) => (/FINALIZ|CONCLU/i.test(st) ? 'feito' : /CANCEL/i.test(st) ? 'cancel' : /AGUARD|PRIORID/i.test(st) ? 'patio' : /RECEB/i.test(st) ? 'descg' : /PROBLEMA/i.test(st) ? 'problema' : /VIAJ/i.test(st) ? 'viaj' : 'outro');
  /** linhas da aba REC -> Map id -> viagem. O recebido vale pela coluna TÉRMINO DESCARGA, mesmo com o STATUS ainda por trocar (16/12/2026) */
  function daPlanilha(linhas) {
    const m = new Map();
    for (const o of linhas || []) {
      const id = up(o.C), st = txt(o.A); if (!id || (m.has(id) && !st && !num(o.G))) continue;   // linha repetida e vazia não apaga a preenchida
      const s = situacao(st), fim = hora(o.T);
      m.set(id, { id, status: st, sit: s !== 'cancel' && fim ? 'feito' : s, prio: /PRIORID/i.test(st), rota: txt(o.D), origem: txt(o.E), tipo: txt(o.F), prev: num(o.G), sacas: num(o.H), plan: hora(o.J), checkin: hora(o.N), desl: hora(o.O), ini: hora(o.S), fim, rec: num(o.Y), enc: o.AD === undefined || o.AD === '' ? null : num(o.AD) });
    }
    return m;
  }
  /** o que a tela usa: aberta recente, na base (qualquer data) e finalizada há pouco */
  function interessa(x, hoje) {
    if (x.sit === 'cancel') return false;
    if (x.sit === 'patio' || x.sit === 'descg') return true;
    const perto = x.plan && x.plan.slice(0, 10) >= somaDia(hoje, -ESQUECIDA_DIAS) && x.plan.slice(0, 10) <= somaDia(hoje, 3);
    return x.sit === 'feito' ? (x.fim ? x.fim.slice(0, 10) >= somaDia(hoje, -2) : !!perto) : !!perto;
  }

  // ---------- chegada, distância e previsão ----------
  /** hora em que o caminhão chegou e de onde ela veio. Vale a chegada que a Techis registrou no CGE; sem ela, a primeira entre o check-in da planilha e o do JMS;
      sem nenhuma, o GPS dentro do raio e, por último, o deslacre (chegou no máximo até ali). Hora antes da saída ou depois da descarga é impossível e não entra */
  function chegadaDe(x, j, t, agora) {
    const saiu = (j && j.saiu) || (t && (t.saiu || t.inicio)) || '', teto = [x && x.desl, x && x.ini, x && x.fim, j && j.deslacre].filter(Boolean).sort()[0] || agora, cabe = (h) => !!h && (!saiu || h >= saiu) && h <= soma(teto, 1);
    const checkin = (x && x.checkin) || '', jms = j && !j.seguiu && cabe(j.chegou) ? j.chegou : '', techis = ((t && t.chegadas) || []).find(cabe);
    if (techis) return { h: techis, f: 'Techis' };
    if (checkin || jms) return !checkin || (jms && jms < checkin) ? { h: jms, f: 'JMS' } : { h: checkin, f: 'planilha' };
    if (t && t.dentro && cabe(t.dentro.h)) return { h: t.dentro.h, f: 'GPS', ate: !t.dentro.certo };
    if (x && x.desl) return { h: x.desl, f: 'deslacre' };
    return { h: '', f: '' };
  }
  /** previsão de chegada: Techis, depois JMS, depois o plano com o atraso que a viagem já tem */
  function previsao(x, j, t, agora) {
    const plan = (x && x.plan) || (j && j.plan) || '', velho = t && t.pos ? entre(t.pos.em, agora) : null;
    let e = null;
    if (t && t.eta && t.situacao === 'viagem' && velho !== null && velho <= 180) e = { h: t.eta, f: 'Techis' };
    else if (j && j.prev && j.partiu) e = { h: j.prev, f: 'JMS' };
    else if (plan) { const a = Math.max(0, (j && j.atraso) || 0); e = { h: soma(plan, a), f: a ? 'plano + atraso' : 'plano' }; }
    if (!e) return { h: '', f: '', min: null, vencida: false };
    const min = entre(agora, e.h); return Object.assign(e, { min, vencida: min < 0 });
  }

  /** quanto já foi recebido da viagem: { q, f: 'JMS' | 'planilha' | '', t: { 'dia turno': pacotes }, velho }. Contagem do JMS que parou antes do fim da descarga perde para a planilha, se ela tiver mais */
  function recebidoDe(v, b) {
    const pl = v.rec > 0 ? v.rec : 0, quando = v.fim ? diaOp(v.fim) + ' ' + turno(v.fim) : '';
    if (b && b.q > 0 && !(v.sit === 'feito' && !b.fechado && pl > b.q)) return { q: b.q, f: 'JMS', t: b.t, ini: b.ini, ult: b.ult, velho: b.velho ? b.visto : '' };
    if (pl) return { q: pl, f: 'planilha', t: quando ? { [quando]: pl } : null, velho: '' };
    return { q: 0, f: b && !b.velho && v.sit !== 'feito' ? 'JMS' : '', t: {}, velho: '' };
  }
  /** telefone como o WhatsApp quer: 55 + DDD + número. '' = não dá para usar */
  function zap(f) { const d = txt(f).replace(/\D/g, '').replace(/^0+/, ''); return /^\d{10,11}$/.test(d) ? '55' + d : /^55\d{10,11}$/.test(d) ? d : ''; }
  const foneBonito = (f) => { const d = zap(f).slice(2); return d ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : ''; };

  /** junta planilha, JMS e Techis numa lista só. d = { planilha: [viagem], jms: { ID: … }, techis: { ID: … }, bipes: { ID: … }, foraIds: [ID] } */
  function juntar(d, agora, ignoradas) {
    const out = [], js = d.jms || {}, ts = d.techis || {}, bs = d.bipes || {}, hoje = diaOp(agora);
    const montar = (x, id, fora) => {
      const j = js[id] || null, t = ts[id] || null, c = chegadaDe(x, j, t, agora);
      if (/\bteste\b/i.test((j && j.motorista) || '') || (ignoradas && ignoradas.has(id))) return;   // motorista "teste" no JMS: a viagem não conta em nada (12/12/2026)
      const v = Object.assign({ status: '', sit: 'viaj', prio: false, rota: '', origem: '', tipo: '', prev: 0, sacas: 0, plan: '', checkin: '', desl: '', ini: '', fim: '', rec: 0, enc: null }, x, { id, fora });
      if (fora) Object.assign(v, { rota: j.nome, origem: j.origem, prev: j.qtd || 0, plan: j.plan });
      v.saiu = (j && j.saiu) || (t && t.saiu) || ''; v.partiu = v.sit !== 'viaj' && v.sit !== 'outro' && v.sit !== 'problema' ? true : j ? !!j.partiu : t && t.situacao === 'viagem' ? true : v.sit === 'viaj';
      // check-in feito com o caminhão longe: não chegou (GPS de até 30 min, a mais de 50 km)
      const recente = t && t.pos && entre(t.pos.em, agora) <= SINAL_VELHO_MIN, longe = recente ? km(t.pos, CGE) : 0; v.checkinLonge = v.sit === 'viaj' && c.h && c.f !== 'Techis' && longe > LONGE_KM ? Math.round(longe) : 0;
      v.chegou = v.checkinLonge ? '' : c.h; v.fonte = v.checkinLonge ? '' : c.f; v.ate = !!c.ate;
      v.naFila = v.sit === 'patio' || (v.sit === 'viaj' && !!v.chegou && !(j && (j.seguiu || j.fim)));   // chegou e a planilha ainda diz VIAJANDO (ou nem tem a viagem): está no pátio do mesmo jeito
      v.semCheckin = v.naFila && !v.checkin && !(j && j.chegou);
      v.pos = t && t.pos && t.situacao !== 'fim' ? t.pos : null; v.sinal = v.pos ? Math.max(0, entre(v.pos.em, agora)) : null;
      const reta = v.pos ? km(v.pos, CGE) : null, oficial = t && t.km != null && reta !== null && t.km >= reta * 0.9;
      v.km = v.naFila || v.chegou ? 0 : oficial ? t.km : reta === null ? null : reta * 1.25; v.kmAprox = !oficial;
      v.eta = previsao(v, j, t, agora); v.esperada = v.eta.vencida ? agora : v.eta.h; v.atrasado = !v.chegou && (v.eta.vencida || (!!v.plan && !!v.eta.h && entre(v.plan, v.eta.h) > 15));
      v.motorista = (j && j.motorista) || (t && t.motorista) || ''; v.transp = (j && j.transp) || (t && t.transp) || ''; v.placas = j && j.placas && j.placas.length ? j.placas : (t && t.placas) || []; v.fone = (j && j.fone) || ''; v.lugar = (v.pos && v.pos.lugar) || ''; v.veiculo = (j && j.veiculo) || ''; v.naJms = !!j; v.encerrada = v.sit === 'viaj' && !v.chegou && !!t && t.situacao === 'fim'; v.cancelada = !!(j && j.cancelada);
      if (fora && !v.chegou && !vemHoje(v, hoje) && !(v.plan && diaOp(v.plan) <= hoje && diaOp(v.plan) >= somaDia(hoje, -ATRASO_DIAS))) return;   // vem outro dia: ainda não falta na planilha
      v.bipes = bs[id] || null; v.receb = recebidoDe(v, v.bipes); if (v.receb.t === null) v.receb.t = { [hoje + ' ' + turno(agora)]: v.receb.q };   // planilha com quantidade e descarga em curso: conta agora
      out.push(v);
    };
    for (const x of d.planilha || []) montar(x, x.id, false);
    for (const id of d.foraIds || []) if (js[id]) montar(null, id, true);
    return out;
  }

  // ---------- contas do dia ----------
  /** conta no volume: tem quantidade e já saiu da origem (12/12/2026). Fora da planilha não entra: a conta é dela */
  const conta = (v) => !v.fora && v.prev > 0 && (v.sit === 'feito' || v.sit === 'patio' || v.sit === 'descg' || v.partiu);
  /** chega hoje, mesmo planejada para depois? já chegou, ou a previsão rastreada (não o plano) cai no dia */
  const vemHoje = (v, dia) => (v.chegou ? diaOp(v.chegou) === dia : /^(Techis|JMS)$/.test(v.eta.f) && !v.eta.vencida && diaOp(v.eta.h) === dia);
  /** atrasada que o rastreamento só traz em outro dia: está a caminho, mas o volume não é de hoje */
  const soDepois = (v, dia) => !v.chegou && /^(Techis|JMS)$/.test(v.eta.f) && !v.eta.vencida && diaOp(v.eta.h) > dia;
  /** a viagem é deste dia (e turno)? Finalizada conta quando terminou; na base conta hoje; a caminho conta no planejado; atrasada até 3 dias conta hoje, menos a que só chega depois */
  function pertence(v, dia, esc, hoje) {
    if (v.sit === 'feito') return v.fim ? noDia(v.fim, dia, esc) : noDia(v.plan, dia, esc);
    if (v.sit === 'patio' || v.sit === 'descg' || v.naFila) return dia === hoje ? esc === 'DIA' || turnoNoDia(v.chegou || v.plan || dia + ' 12:00:00', dia) === esc : false;
    const p = v.plan ? diaOp(v.plan) : ''; if (!p) return false;
    if (dia === hoje && ((p < dia && p >= somaDia(dia, -ATRASO_DIAS) && !soDepois(v, dia)) || (p > dia && vemHoje(v, dia)))) return esc === 'DIA' || turno(v.esperada || v.plan) === esc;
    return p === dia && (esc === 'DIA' || turno(v.plan) === esc);
  }
  /** pacotes da viagem recebidos dentro do dia (e turno) da operação */
  const recebidoEm = (v, dia, esc) => Object.entries(v.receb.t).reduce((n, [k, q]) => n + (k.slice(0, 10) === dia && (esc === 'DIA' || k.slice(11) === esc) ? q : 0), 0);
  /** previsto: carga das viagens do dia. recebido: o que entrou no dia, viagem por viagem. pendente: o que falta receber das abertas.
      faltou: o previsto que não veio nas já descarregadas. semRec: finalizadas sem quantidade recebida em lugar nenhum: ficam fora do recebido até alguém lançar */
  function cartoes(l, dia, esc, hoje) {
    const doDia = l.filter((v) => conta(v) && pertence(v, dia, esc, hoje)), feitos = doDia.filter((v) => v.sit === 'feito' && v.fim), abertas = doDia.filter((v) => v.sit !== 'feito'), entrou = l.filter((v) => !v.fora && recebidoEm(v, dia, esc) > 0);
    const previsto = total(doDia, 'prev'), recebido = entrou.reduce((n, v) => n + recebidoEm(v, dia, esc), 0), descg = abertas.filter((v) => v.sit === 'descg'), fila = abertas.filter((v) => v.naFila), comRec = feitos.filter((v) => v.receb.q > 0);
    return { doDia, feitos, previsto, recebido, pendente: abertas.reduce((n, v) => n + Math.max(0, v.prev - v.receb.q), 0), pendentes: abertas.length, pct: previsto ? 100 * recebido / previsto : 0, descg, fila, vindo: abertas.filter((v) => v.sit !== 'descg' && !v.naFila),
      faltou: comRec.reduce((n, v) => n + v.prev - v.receb.q, 0), semRec: feitos.filter((v) => !v.receb.q), peloJms: entrou.filter((v) => v.receb.f === 'JMS').length, pelaPlanilha: entrou.filter((v) => v.receb.f === 'planilha').length,
      semQtd: l.filter((v) => !v.fora && !v.prev && v.sit !== 'outro' && v.partiu && pertence(v, dia, esc, hoje)) };
  }
  /** a caminho agora: saiu da origem e vem no dia da operação, sem quem já chegou; quem chega primeiro vem primeiro. Inclui quem falta na planilha e quem
      está sem quantidade nela: não somam no volume, mas o caminhão vem do mesmo jeito */
  const aCaminho = (l, dia, esc, hoje) => l.filter((v) => v.sit !== 'feito' && v.sit !== 'descg' && !v.naFila && v.partiu && (pertence(v, dia, esc, hoje) || (esc === 'DIA' && soDepois(v, dia) && v.plan && diaOp(v.plan) < dia && diaOp(v.plan) >= somaDia(dia, -ESQUECIDA_DIAS)))).sort((a, b) => (a.esperada || '9').localeCompare(b.esperada || '9') || (a.km === null ? 1e9 : a.km) - (b.km === null ? 1e9 : b.km) || a.id.localeCompare(b.id));
  /** fila do pátio: prioridade da planilha, prioridade marcada na tela (na ordem) e depois quem chegou primeiro */
  function fila(l, prioridades) {
    const pr = (prioridades || []).map(up), pos = (v) => { const p = pr.indexOf(v.id); return p < 0 ? pr.length : p; };
    return l.filter((v) => v.naFila).sort((a, b) => (b.prio - a.prio) || pos(a) - pos(b) || (a.chegou || '9').localeCompare(b.chegou || '9') || (a.plan || '9').localeCompare(b.plan || '9') || a.id.localeCompare(b.id));
  }
  const foraDaPlanilha = (l) => l.filter((v) => v.fora);

  // ---------- alertas ----------
  /** [{ sev: 1 urgente | 2 | 3, ic, id, ti, d, ord }]; {n} no texto vira duração na tela */
  function alertas(l, dia, hoje, agora) {
    const out = [], por = (v, sev, ic, d, ord) => out.push({ sev, ic, id: v.id, nome: v.origem || v.rota || v.id, ti: (v.origem || v.rota || 'Veículo') + ' · ' + v.id, d, ord: ord || 0 }), min = (s) => entre(s, agora), dm = (s) => s.slice(8, 10) + '/' + s.slice(5, 7);
    if (dia !== hoje) return out;
    const desdeDia = somaDia(hoje, -3) + ' 22:00:00', milhar = (n) => n.toLocaleString('pt-BR');
    for (const v of l) {
      const naBase = v.naFila || v.sit === 'descg', velha = !v.fora && naBase && v.plan && v.plan.slice(0, 10) < somaDia(hoje, -ESQUECIDA_DIAS) && !(v.chegou && v.chegou.slice(0, 10) >= somaDia(hoje, -ESQUECIDA_DIAS));
      if (velha) { por(v, 2, '🗓', `na planilha como ${v.status} desde ${dm(v.plan)}: conferir se a linha foi esquecida`, 1); continue; }
      if (v.fora) por(v, 1, '🔔', v.naFila ? 'já chegou e falta lançar na planilha' : 'está vindo e falta lançar na planilha', 1e9);
      if (v.cancelada) por(v, 1, '⛔', 'cancelada no JMS e aberta na planilha', 9e8);
      if (v.sit === 'problema') por(v, 1, '⛔', 'marcado com problema');
      if (v.encerrada) por(v, 2, '📡', 'a Techis encerrou a viagem sem registrar a chegada e a planilha diz VIAJANDO: conferir onde está', 4);
      else if (v.sit === 'viaj' && !v.chegou && v.sinal > SEM_SINAL_MIN && v.eta.vencida) por(v, 3, '📡', `sem sinal há {${v.sinal}}: era para chegar em ${dm(v.eta.h)} às ${v.eta.h.slice(11, 16)}`);
      if (v.checkinLonge) por(v, 1, '📍', `tem check-in, mas o rastreador mostra o caminhão a ${v.checkinLonge} km`, 8e8);
      if (!v.fora && !naBase && v.sit !== 'feito' && v.plan && diaOp(v.plan) > hoje && conta(v) && pertence(v, hoje, 'DIA', hoje)) por(v, 1, '🚚', `adiantado: era para ${dm(v.plan)}, chega hoje · ${milhar(v.prev)} pacotes entraram na previsão`, 5e8);
      const desde = v.ini || v.chegou, demorado = v.sit === 'descg' && !!desde && min(desde) > RECEB_MAX_MIN;
      if (demorado) por(v, 1, '⏳', `descarregando há {${min(desde)}}: mais de 3 horas${v.ini ? '' : ' (desde a chegada)'}`, 1e6 + min(desde));
      if (!demorado && naBase && v.chegou && min(v.chegou) > SLA_MIN) por(v, v.naFila ? 1 : 2, '🏁', `${v.naFila ? 'esperando' : 'chegou'} há {${min(v.chegou)}}: passou do limite de 3h`, min(v.chegou));
      if (naBase && v.chegou && !v.ate && v.plan && entre(v.plan, v.chegou) > 15) por(v, 3, '⏰', `chegou {${entre(v.plan, v.chegou)}} depois do combinado`);
      const hs = v.chegou ? (v.chegou.slice(0, 10) === agora.slice(0, 10) ? 'às ' : 'em ' + dm(v.chegou) + ' às ') + v.chegou.slice(11, 16) : '', chegou = v.ate ? `já estava no pátio ${hs}` : `chegou ${hs}`;
      if (v.semCheckin && v.chegou && min(v.chegou) >= SEM_CHECKIN_MIN) por(v, 1, '📵', `${chegou} (${v.fonte}) e está sem check-in há {${min(v.chegou)}}`, 8e8 + min(v.chegou));
      else if (v.naFila && !v.fora && v.sit === 'viaj') por(v, 2, '≠', `${chegou} (${v.fonte}) e a planilha ainda diz VIAJANDO`);
      if ((v.sit === 'descg' || v.sit === 'feito') && v.desl && v.desl >= desdeDia && v.enc == null && min(v.desl) >= ENC_AVISO_MIN) {   // só até a coluna ser preenchida, inclusive com 0 (18/12/2026)
        const m = min(v.desl), venc = m > ENC_PRAZO_MIN, falta = v.sit === 'descg' ? Math.max(0, v.prev - v.receb.q) : 0;
        por(v, venc ? 1 : 2, '📦', `expedido, não chegou: não lançado na planilha${falta ? ` · faltam ${milhar(falta)} a receber` : ''} · ${venc ? `prazo de 5h venceu há {${m - ENC_PRAZO_MIN}}` : `vence em {${ENC_PRAZO_MIN - m}}`} (deslacre há {${m}})`, 5e5 + m);
      }
      if (v.sit === 'feito' && !v.fim) por(v, 2, '✎', 'FINALIZADO sem TÉRMINO DESCARGA: o volume não entra no recebido', 2);
      if (v.sit === 'feito' && noDia(v.fim, hoje, 'DIA') && !v.receb.q) por(v, 2, '✎', 'FINALIZADO sem QTD RECEBIDA: o volume só entra no recebido quando for lançado', 2);
      if (v.sit === 'feito' && noDia(v.fim, hoje, 'DIA') && v.receb.f === 'JMS' && v.bipes.fechado && v.rec > 0 && Math.abs(v.rec - v.receb.q) > Math.max(DIF_MIN, v.rec * DIF_PCT)) por(v, 3, '⚖', `recebido não bate: ${milhar(v.receb.q)} bipes no JMS e ${milhar(v.rec)} na planilha. A tela usa o JMS`, Math.abs(v.rec - v.receb.q));
      if (v.fora && v.receb.q) por(v, 1, '🔔', `${milhar(v.receb.q)} pacotes já descarregados não entram no recebido até lançar`, 1e9);
      if (!v.fora && !v.prev && (naBase || (v.sit === 'feito' && noDia(v.fim, hoje, 'DIA')) || (v.partiu && v.sit === 'viaj' && pertence(v, hoje, 'DIA', hoje)))) por(v, 2, '✎', 'sem QTD PREVISTA na planilha: não entra nos volumes', 3);
    }
    return out.sort((a, b) => a.sev - b.sev || b.ord - a.ord || a.ti.localeCompare(b.ti));
  }

  /** um alerta por caminhão: o mais grave, com os outros motivos junto */
  function porVeiculo(l) {
    const m = new Map(); for (const a of l) { const g = m.get(a.id); if (!g) m.set(a.id, Object.assign({}, a)); else g.d += ' · ' + a.d; }
    return [...m.values()];
  }

  const API = { porVeiculo, turnoNoDia, CGE, RAIO_KM, RAIO_BASE_KM, SLA_MIN, RECEB_MAX_MIN, SINAL_VELHO_MIN, SEM_CHECKIN_MIN, ESQUECIDA_DIAS, txt, up, num, ms, soma, entre, somaDia, agoraBR, km, diaOp, turno, noDia, janela, hora, situacao, recebidoDe, recebidoEm, zap, foneBonito, daPlanilha, interessa, chegadaDe, previsao, juntar, conta, pertence, cartoes, aCaminho, fila, foraDaPlanilha, alertas };
  if (typeof module === 'object' && module.exports) module.exports = API; else root.TV = API;
})(typeof window !== 'undefined' ? window : globalThis);
