'use strict';
/* TV DE RECEBIMENTO: as contas, sem tela e sem rede (usado pela página e pelo servidor).
   QUEM são os veículos: planilha CGE Controle de Pátio (aba REC) e JMS, casados pelo ID. O JMS manda: o PREVISTO é a carga bipada na origem que desce no CGE, e o
   dia do veículo é a chegada planejada no JMS. A planilha só responde pelo que o JMS ainda não tem. ONDE estão e QUANDO chegam: Techis e JMS (chegada.js).
   EM QUE PÉ estão (pátio, doca, terminado): JMS pelo deslacre, pelo fim da descarga e pelos bipes; o STATUS da planilha só vale onde o JMS não diz nada (25/12/2026).
   RECEBIDO: bipes de descarga da viagem no JMS, na hora de cada bipe; sem eles, a QTD RECEBIDA da planilha, na hora do término. A QTD PREVISTA nunca passa por
   recebido: nas finalizadas de 21 a 25/12/2026 ela somava 23% a mais do que chegou de verdade.
   O dia da operação vai das 22:00 da véspera às 21:59: T3 = 22:00 às 05:59, T1 = 06:00 às 12:59, T2 = 13:00 às 21:59, como em todo o sistema. */
(function (root) {
  const H = typeof module === 'object' && module.exports ? require('../chegada.js') : root.CHEGADA;
  const CGE = { lat: -19.8985, lng: -44.0615 };   // média das 34 chegadas reais que a Techis registrou no pátio (dez/2026); o ponto antigo da extensão ficava 3 km ao lado
  const RAIO_KM = 5, RAIO_BASE_KM = 1.5;           // até 5 km com sinal de até 45 min = chegou (16/12/2026); sinal mais velho só vale dentro do pátio
  const SLA_MIN = 180, RECEB_MAX_MIN = 180, SEM_CHECKIN_MIN = 30, PDA_MIN = 30, PDA_NOVO_MIN = 720, SINAL_VELHO_MIN = 30, SEM_SINAL_MIN = 180, LONGE_KM = 50, PERTO_KM = 10;
  const CEDO_BIPES = 100, CEDO_AGORA = 30, CEDO_MIN = 300, CEDO_PCT = 0.2, CEDO_AVISO_MIN = 180;   // finalizado cedo demais no PDA (cedoDe)
  const DIF_MIN = 50, DIF_PCT = 0.02, ENC_PRAZO_MIN = 300, ENC_AVISO_MIN = 270;  // expedido, não chegou: 5 h do deslacre; avisa com 4h30
  const ATRASO_DIAS = 3, ESQUECIDA_DIAS = 4, ADIANTA_MIN = 120, DOCA_BIPES = 50, TOL_FIM_ANTES = 5, QUASE_TUDO = 0.98;   // menos de 50 bipes é pacote solto, não caminhão na doca
  const SINAL_ETA_MIN = 60, KM_POR_HORA = 50;      // ritmo das previsões da Techis: 46 km/h a 40 km do CGE e 53 km/h a 1.700 km (25/12/2026)
  const txt = (v) => (v == null || v === 'null' ? '' : String(v).trim());
  const up = (s) => txt(s).toUpperCase();
  const num = (x) => { if (typeof x === 'number') return Number.isFinite(x) ? x : 0; const n = Number(txt(x).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  // horários são texto 'AAAA-MM-DD HH:MM:SS' no horário de Brasília; ms() serve só para diferença
  // o servidor faz isto centenas de milhares de vezes por minuto: a data de cada dia é calculada uma vez só
  const DOIS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')), diaMs = new Map(), msDia = new Map(), guarda = (m, k, v) => { if (m.size > 3000) m.clear(); m.set(k, v); return v; };
  const inicioDia = (d) => { const x = diaMs.get(d); return x === undefined ? guarda(diaMs, d, Date.parse(d + 'T00:00:00Z')) : x; };
  const ms = (s) => { if (!s) return NaN; const d = inicioDia(s.slice(0, 10)); if (s.length <= 10) return d; if (s.length < 19) return Date.parse(s.slice(0, 10) + 'T' + s.slice(11, 19) + 'Z'); const n = (i) => (s.charCodeAt(i) - 48) * 10 + s.charCodeAt(i + 1) - 48; return d + (n(11) * 3600 + n(14) * 60 + n(17)) * 1e3; };
  const deMs = (n) => { const t = Math.floor(n / 1e3), k = Math.floor(t / 86400); let d = msDia.get(k); if (d === undefined) d = guarda(msDia, k, new Date(k * 864e5).toISOString().slice(0, 10)); const r = t - k * 86400; return d + ' ' + DOIS[Math.floor(r / 3600)] + ':' + DOIS[Math.floor(r / 60) % 60] + ':' + DOIS[r % 60]; };
  const soma = (s, min) => (s ? deMs(ms(s) + min * 6e4) : '');
  const entre = (a, b) => Math.floor(ms(b) / 6e4) - Math.floor(ms(a) / 6e4);   // de minuto cheio a minuto cheio: a diferença é a dos horários que aparecem na tela, igual em todos os módulos
  const somaDia = (d, n) => deMs(inicioDia(d) + n * 864e5).slice(0, 10);
  const agoraBR = (t) => deMs((t === undefined ? Date.now() : t) - 3 * 3600e3);
  const total = (l, k) => l.reduce((s, x) => s + (x[k] || 0), 0);
  function km(a, b) { const r = (x) => (x * Math.PI) / 180, h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); }

  // ---------- dia e turno ----------
  const diaOp = (s) => soma(s, ADIANTA_MIN).slice(0, 10);
  const turno = (s) => { const h = Number(s.slice(11, 13)); return h >= 6 && h < 13 ? 'T1' : h >= 13 && h < 22 ? 'T2' : 'T3'; };
  const noDia = (s, dia, esc) => !!s && diaOp(s) === dia && (esc === 'DIA' || turno(s) === esc);
  /** turno em que um horário conta no dia: o que é de antes do dia já estava pendente quando ele começou (T3) */
  const turnoNoDia = (s, dia) => (diaOp(s) < dia ? 'T3' : turno(s));
  /** começo e fim do dia (ou do turno) da operação */
  const janela = (dia, esc) => { const i = somaDia(dia, -1) + ' 22:00:00', [de, n] = { DIA: [0, 1440], T3: [0, 480], T1: [480, 420], T2: [900, 540] }[esc]; return { ini: soma(i, de), fim: soma(i, de + n) }; };

  // ---------- planilha ----------
  const hora = (x) => { const h = H.dataPlanilha(x); return h && h.slice(0, 16) + ':00'; };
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
  /** o dia que o próprio ID da viagem traz (quatro letras e AAMMDD): serve quando a planilha está sem a chegada planejada */
  const diaDoId = (id) => { const m = /^[A-Z]{2,6}(\d{2})(0\d|1[0-2])([0-2]\d|3[01])\d{3,}$/.exec(id || ''); return m ? `20${m[1]}-${m[2]}-${m[3]}` : ''; };
  /** o que a tela usa: aberta recente, na base (qualquer data) e finalizada há pouco */
  function interessa(x, hoje) {
    if (x.sit === 'cancel') return false;
    if (x.sit === 'patio' || x.sit === 'descg') return true;
    const plan = x.plan || diaDoId(x.id), perto = plan && plan.slice(0, 10) >= somaDia(hoje, -ESQUECIDA_DIAS) && plan.slice(0, 10) <= somaDia(hoje, 3);
    return x.sit === 'feito' ? (x.fim ? x.fim.slice(0, 10) >= somaDia(hoje, -2) : !!perto) : !!perto;
  }

  // ---------- chegada, distância e previsão ----------
  /** check-in da planilha igual ao deslacre dela é o deslacre copiado, não uma chegada */
  const checkinP = (x) => (x && x.checkin && x.checkin !== x.desl ? x.checkin : '');
  /** limites de uma hora possível: a saída da origem e o deslacre do JMS (sem ele, o primeiro registro da planilha que já é da descarga) */
  const limites = (x, j, t, agora) => ({ saiu: (j && j.saiu) || (t && (t.saiu || t.inicio)) || '', teto: (j && j.deslacre) || (x && [x.desl, x.ini, x.fim].filter(Boolean).sort()[0]) || agora });
  /** hora em que o caminhão chegou e de onde ela veio (chegada.js: Techis, JMS, planilha). Sem nenhuma, o GPS dentro do raio e, por último, o deslacre (chegou no máximo até ali) */
  function chegadaDe(x, j, t, agora) {
    const { saiu, teto } = limites(x, j, t, agora), cabe = (h) => H.cabe(h, saiu, teto), c = H.vale({ saiu, teto, techis: t && t.chegadas, jms: j && j.chegou, planilha: checkinP(x) }); if (c.h) return c;
    const perto = t && t.situacao === 'fim' && t.cge && t.km !== null && t.km <= RAIO_BASE_KM && cabe(t.fimEm) ? t.fimEm : '';   // a Techis encerrou a viagem já no CGE, sem marcar a chegada: estava aqui no máximo nessa hora
    if (t && t.dentro && cabe(t.dentro.h)) return { h: t.dentro.h, f: 'GPS', ate: !t.dentro.certo };
    if (perto) return { h: perto, f: 'Techis', ate: true };
    const desl = (j && j.deslacre) || (x && x.desl); if (desl) return { h: desl, f: 'deslacre', ate: true };
    return { h: '', f: '' };
  }
  /** check-in feito com o caminhão longe (GPS de até 30 min, a mais de 50 km): não chegou. Devolve os km, ou 0. c = chegadaDe */
  function checkinLonge(c, t, agora) { const d = c.h && c.f !== 'Techis' && t && t.pos && entre(t.pos.em, agora) <= SINAL_VELHO_MIN ? (t.pos.lat === undefined ? t.pos.km : km(t.pos, CGE)) : 0; return d > LONGE_KM ? Math.round(d) : 0; }
  /** check-in e rastreador lado a lado (chegada.js) */
  function controleDe(x, j, t, agora, c) {
    const { saiu, teto } = limites(x, j, t, agora), d = H.daTechis(t && t.chegadas, saiu, teto), p = t && t.pos && t.situacao !== 'fim' ? { em: t.pos.em, km: km(t.pos, CGE) } : null;
    return H.controle({ checkin: j && (j.checkin || j.chegou), checkinP: checkinP(x), techis: d.hora, ruim: d.ruim, gps: t && t.dentro && cabeGps(t.dentro.h, saiu, teto) ? t.dentro : c && c.ate && /Techis|GPS/.test(c.f) ? { h: c.h, certo: false } : null, pos: p, aberto: (j && (j.deslacre || j.fim)) || (x && (x.desl || x.fim)) || '' });
  }
  const cabeGps = (h, saiu, teto) => H.cabe(h, saiu, teto);
  /** em que pé o caminhão está: { sit, fSit, fim }. RECEBENDO (descg) começa no deslacre do JMS e só termina com o fim da descarga da operação (regra da operação, 26/12/2026): o do JMS (optUnloadEndTime) ou,
      se lá estiver vazio, o TÉRMINO DESCARGA da planilha. O JMS deixa esse campo vazio em metade das viagens (27 de 54, de 21 a 24/12/2026). Sem nenhum dos dois ele continua em Recebendo: bipe parado não encerra ninguém.
      Término da planilha anterior ao deslacre é erro de digitação e não vale. O QUE NÃO ESTÁ NO JMS SAI DA PLANILHA (28/12/2026): STATUS FINALIZADO encerra mesmo sem a hora do término, e deslacre ou início da
      descarga lançado nela já põe em Recebendo. A cada volta a pergunta é refeita: quando o JMS registra, passa a valer o dele */
  /** sem deslacre no JMS, a partir de que hora um bipe pode ser da descarga deste caminhão. Pacote da carga dele também é bipado aqui antes, vindo em outro veículo: em 28/12/2026 um caminhão que chegou às 21:42 aparecia
      'descarregando há 4 dias' por 110 pacotes assim. Chegada pela Techis ou pelo GPS: dali em diante. Check-in do JMS ou da planilha, que pode ser feito com a descarga já andando: de 3 h antes. Sem chegada: da saída da origem.
      null = ainda na estrada: nenhum bipe é da descarga dele */
  function bipeDesde(x, j, t, agora) {
    const { saiu } = limites(x, j, t, agora), c = chegadaDe(x, j, t, agora);
    if (c.h && c.f !== 'deslacre') { const h = soma(c.h, /Techis|GPS/.test(c.f) && !c.ate ? -10 : -RECEB_MAX_MIN); return saiu > h ? saiu : h; }
    return !c.h && naEstrada(j, t) && entre(t.pos.em, agora) <= SINAL_VELHO_MIN && km(t.pos, CGE) > RAIO_KM ? null : saiu;
  }
  function situar(x, j, b, agora) {
    const p = x ? x.sit : '', bipando = !!b && (b.doca ? b.doca.q : b.q) >= DOCA_BIPES, desl = (j && j.deslacre) || '', de = (sit, fSit, fim) => ({ sit, fSit, fim: fim || '' });
    if (j && j.cancelada && !j.chegou && !desl && !bipando) return de('cancel', 'JMS');
    if (j && j.fim) return de('feito', 'JMS', j.fim);
    if (x && x.fim && (!desl || entre(desl, x.fim) >= -TOL_FIM_ANTES)) return de('feito', 'planilha', x.fim);
    if (j && j.seguiu && j.saiuCge && (desl || bipando)) return de('feito', 'JMS', j.saiuCge);   // já deixou o CGE para a parada seguinte
    if (p === 'feito' && (!desl || situacao(x.status) === 'feito')) return de('feito', 'planilha');
    const aberto = x && !desl && /^(patio|viaj|outro)$/.test(p) && [x.desl, x.ini].filter(Boolean).sort()[0]; if (aberto && !bipando && !(agora && aberto > agora)) return de('descg', 'planilha');
    return !desl && !bipando ? de(p || 'viaj', p ? 'planilha' : 'JMS') : de('descg', 'JMS');
  }
  const acabou = (v) => v.sit === 'feito', fimDe = (v) => v.fim || '';
  /** FALTA FINALIZAR NO PDA (pedido de 28/12/2026): finalizado só na planilha, e 30 min depois de lançado nela o JMS continua sem o fim da descarga da operação. Conta da hora em que o lançamento apareceu ou, sem ela, do
      TÉRMINO DESCARGA. Devolve { min, novo } ou null; novo = das últimas 12 h, que é o que se fala na TV. Com o JMS parado, ou sem o detalhe da viagem, não dá para dizer que falta: não acusa. Some sozinho quando o JMS registra */
  function semPda(v, agora) {
    if (!acabou(v) || v.fSit !== 'planilha' || !v.naJms || v.cancelada || v.cru.fimJ || v.cru.semFimJ || (!v.prev && v.outra)) return null; const de = v.lanc || v.fim; if (!de) return { min: null, novo: false };
    const min = entre(de, agora); return min >= PDA_MIN ? { min, novo: min <= PDA_NOVO_MIN } : null;
  }
  /** está mesmo na estrada para cá? A Techis diz em viagem ou, com ela ainda 'aguardando início', o JMS já lacrou o caminhão na origem antes desta posição (medido em 25/12/2026: 3 de 18 assim, um deles já a 2 km do CGE) */
  const naEstrada = (j, t) => !!(t && t.pos) && (t.situacao === 'viagem' || (t.situacao === 'espera' && !!j && !!j.partiu && !!(j.lacre || j.saiu) && t.pos.em >= (j.lacre || j.saiu)));
  /** quilômetros que faltam: os da Techis, se forem possíveis, ou a reta até o CGE com 25% a mais */
  function falta(t) { const reta = km(t.pos, CGE), oficial = t.km != null && t.km >= reta * 0.9; return { km: oficial ? t.km : reta * 1.25, oficial }; }
  /** previsão que vem de rastreamento ou registro, e não do plano */
  const rastreada = (e) => /^(Techis|JMS|distância)$/.test(e.f);
  /** previsão de chegada: Techis; a do JMS, se ainda não passou; sem as duas, a distância de uma posição recente; por último o plano com o atraso que a viagem já tem */
  function previsao(x, j, t, agora) {
    const plan = (j && j.plan) || (x && x.plan) || '', velho = t && t.pos ? entre(t.pos.em, agora) : null;
    const pela = () => soma(agora, Math.max(5, 60 * falta(t).km / KM_POR_HORA)); let e = null;
    if (t && t.eta && t.situacao === 'viagem' && velho !== null && velho <= 180) e = { h: t.eta, f: 'Techis' };
    else if (j && j.prev && j.partiu && j.prev >= agora) e = { h: j.prev, f: 'JMS' };
    else if (velho !== null && velho <= SINAL_ETA_MIN && naEstrada(j, t) && (t.situacao === 'viagem' || !plan || pela() > plan)) e = { h: pela(), f: 'distância' };   // ainda sem viagem iniciada na Techis e perto daqui: espera a hora dele, vale o plano
    else if (j && j.prev && j.partiu) e = { h: j.prev, f: 'JMS' };
    else if (plan) { const a = Math.max(0, (j && j.atraso) || 0); e = { h: soma(plan, a), f: a ? 'plano + atraso' : 'plano' }; }
    if (!e) return { h: '', f: '', min: null, vencida: false };
    const min = entre(agora, e.h); return Object.assign(e, { min, vencida: min < 0 });
  }

  /** quanto já foi recebido da viagem: { q, f: 'JMS' | 'planilha' | '', t: { 'dia turno': pacotes }, velho }. Havendo bipes no JMS valem eles, sempre; a QTD RECEBIDA da planilha só entra sem nenhum.
      Se o JMS tem a carga e nenhum bipe de descarga depois do fim, não entrou nada: a carga do CGE pode ter seguido no caminhão e descido na base seguinte, e o número da planilha ser o da outra base */
  function recebidoDe(v, b) {
    const pl = v.rec > 0 ? v.rec : 0, quando = fimDe(v) ? diaOp(fimDe(v)) + ' ' + turno(fimDe(v)) : '';
    if (b && b.q > 0) return { q: b.q, f: 'JMS', t: b.t, rep: b.rep || null, semId: b.semId || 0, ini: b.ini, ult: b.ult, velho: b.velho ? b.visto : '' };
    if (pl && b && b.fechado && !b.velho && v.prevF === 'JMS' && v.sit === 'feito') return { q: 0, f: 'JMS', t: {}, velho: '', nada: pl };
    if (pl) return { q: pl, f: 'planilha', t: quando ? { [quando]: pl } : null, velho: '' };
    return { q: 0, f: b && !b.velho && v.sit !== 'feito' ? 'JMS' : '', t: {}, velho: '' };
  }
  /** telefone como o WhatsApp quer: 55 + DDD + número. '' = não dá para usar */
  function zap(f) { const d = txt(f).replace(/\D/g, '').replace(/^0+/, ''); return /^\d{10,11}$/.test(d) ? '55' + d : /^55\d{10,11}$/.test(d) ? d : ''; }
  const foneBonito = (f) => { const d = zap(f).slice(2); return d ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : ''; };

  /** FINALIZADO CEDO NO PDA (29/12/2026): a SHEIN foi finalizada às 14:53 com 18 mil dos 32.884 pacotes sem bipe, e mais 16.677 entraram depois; na semana, 1 em cada 3 caminhões foi assim. O fim do JMS continua valendo,
      mas a tela avisa. segue = os bipes não pararam (30 ou mais nos últimos 15 min): até pararem, o que falta não é dado como "não chegou". Devolve { falta, dep, segue } ou null */
  function cedoDe(v) {
    if (v.fSit !== 'JMS' || !v.cru.fimJ || !v.prev || !v.bipes || v.cancelada) return null; const falta = v.prev - v.receb.q, [dep, ult] = v.bipes.dep || [0, 0], segue = dep >= CEDO_BIPES && ult >= CEDO_AGORA && falta >= Math.max(CEDO_BIPES, v.prev * 0.03);
    return segue || falta >= Math.max(CEDO_MIN, v.prev * CEDO_PCT) ? { falta, dep, segue } : null;
  }
  /** a planilha lançou como recebida a carga inteira de um caminhão que segue para outra base (RBP-CGE-CHV, 29/12/2026: 5.244 lançados, 3.334 do CGE) */
  const lancouTudo = (v) => v.toda > v.prev * 1.02 && Math.abs(v.rec - v.toda) <= Math.max(5, v.toda * 0.01);

  /** junta planilha, JMS e Techis numa lista só. d = { planilha: [viagem], jms: { ID: … }, techis: { ID: … }, bipes: { ID: … }, foraIds: [ID] }.
      comPlanejadas = traz também a viagem que só o JMS planejou para hoje e ainda não saiu da origem (Composição do recebimento) */
  function juntar(d, agora, ignoradas, comPlanejadas) {
    const out = [], js = d.jms || {}, ts = d.techis || {}, bs = d.bipes || {}, hoje = diaOp(agora), temJms = Object.keys(js).length > 0;
    const montar = (x, id, fora) => {
      const j = js[id] || null, t = ts[id] || null, b = bs[id] || null, c = chegadaDe(x, j, t, agora);
      if (/\bteste\b/i.test((j && j.motorista) || '') || (ignoradas && ignoradas.has(id))) return;   // motorista "teste" no JMS: a viagem não conta em nada (12/12/2026)
      const v = Object.assign({ status: '', sit: 'viaj', prio: false, rota: '', origem: '', tipo: '', prev: 0, sacas: 0, plan: '', checkin: '', desl: '', ini: '', fim: '', rec: 0, enc: null }, x, { id, fora });
      if (j) { v.rota = j.nome || v.rota; v.origem = j.origem || v.origem; }
      // o JMS manda no plano e na quantidade; o da planilha fica guardado para a conferência. Carga em rota com paradas só vale contada pacote a pacote: a lista do JMS soma o que é de outra base.
      // E a lista só conta a remessa principal, sem os volumes dela (em 29/12/2026 dizia 11.991 num caminhão com 32.884): enquanto não foi contada, se o controle de pátio tem mais, vale ele
      v.planP = v.plan; v.plan = (j && j.plan) || v.plan; const qs = d.cargas || {}, contada = id in qs ? qs[id] : null, daLista = j && j.direto && j.qtd > 0 && !(v.prev > j.qtd) ? j.qtd : null, qj = contada !== null ? contada : daLista;
      const s = situar(x, j, b, agora); v.sitP = x ? x.sit : ''; v.fimP = v.fim; v.contada = contada !== null; Object.assign(v, s); v.ini = (j && j.deslacre) || v.ini || (s.sit === 'descg' && b ? (b.doca || b).ini : '');   // a descarga começa no deslacre, como no KPI
      v.saiu = (j && j.saiu) || (t && t.saiu) || ''; v.partiu = v.sit === 'cancel' ? false : v.sit !== 'viaj' && v.sit !== 'outro' && v.sit !== 'problema' ? true : j ? !!j.partiu : t && t.situacao === 'viagem' ? true : v.sit === 'viaj';
      v.prevP = v.prev; v.prevJ = qj; const pronta = qj !== null && (saiu(v) || !v.prevP); v.prev = pronta ? qj : v.prevP; v.prevF = pronta ? 'JMS' : v.prevP ? 'planilha' : ''; v.outra = !v.prev && (d.outras || {})[id] || null; v.exp = (d.naoChegou || {})[id] || null;   // ainda carregando na origem: a contagem do JMS sobe, vale a planilha
      const recente = t && t.pos && entre(t.pos.em, agora) <= SINAL_VELHO_MIN, longe = recente ? km(t.pos, CGE) : 0, aberta = v.sit === 'viaj' || v.sit === 'outro' || v.sit === 'problema'; v.checkinLonge = aberta ? checkinLonge(c, t, agora) : 0;
      v.chegou = v.checkinLonge ? '' : c.h; v.fonte = v.checkinLonge ? '' : c.f; v.ate = !!c.ate;
      v.naFila = v.sit === 'patio' || (aberta && !!v.chegou && !(j && (j.seguiu || j.fim))); if (v.naFila) v.partiu = true;   // chegou e a planilha ainda diz VIAJANDO ou PLANEJADO (ou nem tem a viagem): está no pátio do mesmo jeito
      if (fora && j.planejada && !v.chegou && !comPlanejadas && !(v.prev > 0)) return;   // só no JMS e ainda na origem: conta desde o primeiro pacote carregado (veículo do dia)
      v.saiuDaqui = v.naFila && recente && longe > PERTO_KM ? Math.round(longe) : 0;   // fez a chegada e agora está longe do pátio: esperando em outro lugar
      const depois = v.naFila && !recente && t && t.pos && v.chegou && t.pos.em > v.chegou ? Math.round(km(t.pos, CGE)) : 0; v.visto = depois > PERTO_KM ? { km: depois, em: t.pos.em } : null;   // último sinal, já velho, longe daqui e depois da chegada: o cavalo pode ter largado a carreta e ido embora
      v.semCheckin = v.naFila && !v.checkin && !(j && (j.chegou || j.checkin)); v.ponto = controleDe(x, j, t, agora, c);
      v.pos = t && t.pos && t.situacao !== 'fim' ? t.pos : null; v.sinal = v.pos ? Math.max(0, entre(v.pos.em, agora)) : null;
      const resta = v.pos ? falta(t) : null; v.km = v.naFila || v.chegou ? 0 : resta ? resta.km : null; v.kmAprox = !(resta && resta.oficial);
      v.eta = previsao(v, j, t, agora); v.esperada = v.eta.vencida ? agora : v.eta.h; v.atrasado = !v.chegou && (v.eta.vencida || (!!v.plan && !!v.eta.h && entre(v.plan, v.eta.h) > 15));
      v.motorista = (j && j.motorista) || (t && t.motorista) || ''; v.transp = (j && j.transp) || (t && t.transp) || ''; v.placas = j && j.placas && j.placas.length ? j.placas : (t && t.placas) || []; v.fone = (j && j.fone) || ''; v.lugar = (v.pos && v.pos.lugar) || ''; v.veiculo = (j && j.veiculo) || ''; v.naJms = !!j; v.planJ = (j && j.plan) || ''; v.desl = (j && j.deslacre) || v.desl;   // o mesmo deslacre do KPI e do Expedido: JMS e, sem ele, planilha
      v.cru = { lido: temJms, techis: c.f === 'Techis' ? c.h : '', jms: j && (!j.saiu || j.chegou >= j.saiu) ? j.chegou || '' : '', deslP: (x && x.desl) || '', deslJ: (j && j.deslacre) || '', fimJ: (j && j.fim) || '', semFimJ: !!(d.jmsParado || (j && j.semDetalhe)), etaT: t && t.eta && t.situacao === 'viagem' && t.pos && entre(t.pos.em, agora) <= 180 ? t.eta : '', etaJ: (j && j.partiu && j.prev) || '', placasT: (t && t.placas) || [], placasJ: (j && j.placas) || [] };
      v.encerrada = v.sit === 'viaj' && !v.chegou && !!t && t.situacao === 'fim'; v.fechou = !!(t && t.situacao === 'fim' && c.ate && c.f === 'Techis') ? t.fimEm : ''; v.cancelada = !!(j && j.cancelada); v.seguiu = !!(j && j.seguiu);
      if (fora && !v.chegou && !v.encerrada && !(comPlanejadas && v.partiu) && !vemHoje(v, hoje) && !(v.plan && diaOp(v.plan) <= hoje && diaOp(v.plan) >= somaDia(hoje, -ATRASO_DIAS))) return;   // vem outro dia: ainda não falta na planilha
      v.bipes = b; v.receb = recebidoDe(v, v.bipes); if (v.receb.t === null) v.receb.t = { [hoje + ' ' + turno(agora)]: v.receb.q };   // planilha com quantidade e descarga em curso: conta agora
      v.toda = j && !j.direto && j.qtd > 0 ? j.qtd : 0; v.cedo = cedoDe(v);
      out.push(v);
    };
    for (const x of d.planilha || []) montar(x, x.id, false);
    for (const id of d.foraIds || []) if (js[id]) montar(null, id, true);
    return out;
  }

  // ---------- contas do dia ----------
  /** VEÍCULO DO DIA, uma definição só para todos os módulos (pedido de 29/12/2026: TV dizia 15, Composição 17 e Curva 16 no mesmo instante). Conta quem está ou esteve aqui, quem saiu da origem e quem já tem carga.
      Programado sem nenhum pacote que não saiu não conta ('vazia'); também não conta o que o controle de pátio marcou com problema antes de sair. Até 29/12/2026 só contava com quantidade e depois de sair da origem */
  const saiu = (v) => !!(v.partiu || v.encerrada), aqui = (v) => v.sit === 'feito' || v.sit === 'patio' || v.sit === 'descg';
  /** linha secundária de um ponto do próprio CGE que o JMS não diz que saiu nem que chegou: não é caminhão vindo (31/12/2026: a TV contava 16 pacotes de uma e a Curva não) */
  const interna = (v) => /^S[ER]TR/i.test(v.id) && /\bCGE\b/i.test(v.origem || '') && !aqui(v) && !saiu(v);
  /** por que não conta como veículo ('' = conta) */
  const motivo = (v) => (v.sit === 'cancel' || (v.cancelada && !aqui(v)) ? 'cancel' : interna(v) ? 'interna' : aqui(v) || saiu(v) ? '' : v.sit === 'problema' ? 'problema' : v.prev > 0 ? '' : 'vazia');
  const conta = (v) => !motivo(v);
  /** chega hoje, mesmo planejada para depois? já chegou, ou a previsão rastreada (não o plano) cai no dia */
  const vemHoje = (v, dia) => (v.chegou ? diaOp(v.chegou) === dia : /^(Techis|JMS)$/.test(v.eta.f) && !v.eta.vencida && diaOp(v.eta.h) === dia);
  /** atrasada que o rastreamento só traz em outro dia: está a caminho, mas o volume não é de hoje */
  const soDepois = (v, dia) => !v.chegou && rastreada(v.eta) && !v.eta.vencida && diaOp(v.eta.h) > dia;
  /** a viagem é deste dia (e turno)? Finalizada conta quando terminou; na base conta hoje; a caminho conta no planejado; atrasada até 3 dias conta hoje, menos a que só chega depois */
  function pertence(v, dia, esc, hoje) {
    if (acabou(v)) return noDia(fimDe(v) || (v.bipes && v.bipes.ult) || v.plan, dia, esc);   // finalizada sem a hora do término: o dia do último bipe dela
    if (v.sit === 'patio' || v.sit === 'descg' || v.naFila) return dia === hoje ? esc === 'DIA' || turnoNoDia(v.chegou || v.plan || dia + ' 12:00:00', dia) === esc : false;
    const p = v.plan ? diaOp(v.plan) : ''; if (!p || (!saiu(v) && dia !== hoje)) return false;
    if (dia === hoje && saiu(v) && ((p < dia && p >= somaDia(dia, -ATRASO_DIAS) && !soDepois(v, dia)) || (p > dia && vemHoje(v, dia)))) return esc === 'DIA' || turno(v.esperada || v.plan) === esc;
    return p === dia && (esc === 'DIA' || turno(v.plan) === esc);
  }
  /** o turno em que o veículo do dia conta: quem terminou, no do fim da descarga; os outros, no da chegada */
  const turnoDoDia = (v, dia, hoje) => ['T3', 'T1', 'T2'].find((t) => pertence(v, dia, t, hoje)) || '';
  /** o que o veículo é hoje: 'plano' = planejado para hoje | 'adiantado' = planejado para depois e já é de hoje (chegou, ou chega hoje pelo rastreamento) | 'atrasado' = de dia anterior, ainda por terminar ou terminado hoje | 'aqui' = sem plano
      | 'antes' = planejado para hoje, mas descarregado antes das 22h: é do dia anterior | 'depois' = na estrada, com carga de outro dia | 'vazia' = programado para hoje, na origem e sem carga | '' = não é do dia */
  function classe(v, hoje) {
    const d = v.plan ? diaOp(v.plan) : ''; if (!conta(v)) return d === hoje && !v.cancelada && /^(viaj|outro)$/.test(v.sit) ? 'vazia' : '';
    if (pertence(v, hoje, 'DIA', hoje)) return !d ? 'aqui' : d === hoje ? 'plano' : d > hoje ? 'adiantado' : 'atrasado'; if (acabou(v)) return d === hoje ? 'antes' : '';
    return !saiu(v) || (d && d < somaDia(hoje, -ESQUECIDA_DIAS)) ? '' : 'depois';
  }
  const noDiaTurno = (t, dia, esc) => Object.entries(t || {}).reduce((n, [k, q]) => n + (k.slice(0, 10) === dia && (esc === 'DIA' || k.slice(11) === esc) ? q : 0), 0);
  /** pacotes da viagem que já tinham entrado por outro caminhão: não contam de novo no recebido */
  const repetidoEm = (v, dia, esc) => noDiaTurno(v.receb.rep, dia, esc);
  /** pacotes da viagem recebidos dentro do dia (e turno) da operação, cada um uma vez */
  const recebidoEm = (v, dia, esc) => noDiaTurno(v.receb.t, dia, esc) - repetidoEm(v, dia, esc);
  /** a conta do dia (ou do turno), caminhão por caminhão, sempre fechada: previsto = antes + noPrevisto + outroBipe + pendente + naoChegou + conferindo (26/12/2026: "os números têm que bater").
      previsto: carga das viagens do dia. antes: o que delas já tinha entrado fora deste dia ou turno, ou por outro caminhão. noPrevisto: o que delas entrou neste dia. pendente: o que falta das abertas.
      Das já descarregadas, o que falta vem do Expedido e não chegou (v.exp), remessa a remessa, e não de previsto menos recebido (pedido de 29/12/2026: a subtração dizia 6.460 onde 1.181 não tinham chegado).
      naoChegou: sem nenhum bipe no CGE depois do carregamento. outroBipe: está no CGE por outro bipe, não pela descarga deste veículo. conferindo: o servidor ainda procura no JMS.
      recebido: tudo o que entrou no dia. geral = a contagem única do servidor (recebidos.js: todo pacote bipado na descarga); sem ela, a soma das viagens. fora = recebido que não estava no previsto:
      de viagem de outro dia, de base que não bipou o carregamento, ou acima do previsto. deFora = de quem são, um a um: a soma é sempre fora. pct = quanto do previsto já entrou */
  const deTurno = (s, esc) => ['T1', 'T2', 'T3'].reduce((n, t, i) => n + (esc === 'DIA' || esc === t ? (s[i] || 0) + (s[i + 3] || 0) : 0), 0);
  /** [{ q, id?, v?: caminhão que a TV acompanha, nome?, dia?, base?, tipo }]: tipo = 'mais' (acima da carga prevista de um caminhão do dia), 'semq' (o JMS não tem a carga dele), 'longe' (o caminhão ainda não chegou), 'outro' (viagem de outro dia), 'base' (saiu de lá sem bipe de carregamento) ou 'nada' (sem registro antes daqui) */
  function deForaDe(g, esc, l, aqui) {
    const o = [], por = new Map(l.map((v) => [v.id, v])); for (const id in g.v) { const v = por.get(id) || null, q = deTurno(g.v[id], esc) - (aqui.get(id) || 0), n = (g.nomes || {})[id] || [], h = v ? fimDe(v) || v.chegou || v.plan || '' : ''; if (q > 0) o.push({ q, id, v, nome: (v && v.rota) || n[0] || '', origem: (v && v.origem) || n[1] || '', dia: h ? diaOp(h) : n[2] || '', tipo: v && !v.prev ? 'semq' : v && !acabou(v) && v.sit !== 'descg' && !v.naFila ? 'longe' : aqui.has(id) ? 'mais' : 'outro' }); }
    for (const b in g.b) { const q = deTurno(g.b[b], esc); if (q) o.push({ q, base: b, tipo: 'base' }); } const q = deTurno(g.n || [], esc); if (q) o.push({ q, tipo: 'nada' }); return o.sort((a, b) => b.q - a.q);
  }
  /** a carga prevista de um caminhão, repartida: veio (bipada na descarga dele) + outroBipe + pendente + naoChegou + conferindo = prev. emDescarga = a parte do pendente que já está sendo descarregada; o resto ainda vem.
      Caminhão deslacrado se reparte pela conta do Expedido e Não Chegou (v.exp), remessa a remessa, com o que foi bipado depois da leitura dele descontado: as duas telas mostram o mesmo número.
      Finalizado no PDA com os bipes ainda entrando: o que falta dele é "em descarga", nas duas */
  function partesDe(v) {
    const x = { veio: Math.min(v.prev, v.receb.q), outroBipe: 0, pendente: 0, emDescarga: 0, naoChegou: 0, conferindo: 0 }, e = v.exp, feito = acabou(v), aberto = !feito || !!(v.cedo && v.cedo.segue);
    if (!e || (e.length < 4 && !feito)) { x[aberto ? 'pendente' : 'conferindo'] = v.prev - x.veio; if (feito || v.sit === 'descg') x.emDescarga = x.pendente; return x; }
    let resta = v.prev; const tira = (n) => { const q = Math.max(0, Math.min(resta, n)); resta -= q; return q; }; x.naoChegou = tira(e[0]); x.conferindo = tira(e[2]); x.pendente = x.emDescarga = tira((e[3] || 0) - Math.max(0, v.receb.q - (e[4] || 0))); x.outroBipe = tira(e[1]); x.veio = Math.min(resta, v.receb.q); x.outroBipe += resta - x.veio; return x;
  }
  function cartoes(l, dia, esc, hoje, geral) {
    const doDia = l.filter((v) => conta(v) && pertence(v, dia, esc, hoje)), feitos = doDia.filter(acabou), abertas = doDia.filter((v) => !acabou(v)), entrou = l.filter((v) => recebidoEm(v, dia, esc) > 0), previsto = total(doDia, 'prev'), k = { antes: 0, noPrevisto: 0, outroBipe: 0, pendente: 0, emDescarga: 0, naoChegou: 0, conferindo: 0 }, veioDe = new Map(), finalizando = [];
    for (const v of doDia) { const x = partesDe(v), aqui = Math.max(0, Math.min(x.veio, recebidoEm(v, dia, esc))); k.antes += x.veio - aqui; k.noPrevisto += aqui; veioDe.set(v.id, aqui); if (x.emDescarga && acabou(v)) finalizando.push(v); for (const c of ['outroBipe', 'pendente', 'emDescarga', 'naoChegou', 'conferindo']) k[c] += x[c]; }
    const soma = entrou.reduce((n, v) => n + recebidoEm(v, dia, esc), 0), g = geral && geral[dia], recebido = g ? Math.max(k.noPrevisto, esc === 'DIA' ? g.total : g.turnos[esc]) : soma, descg = abertas.filter((v) => v.sit === 'descg'), fila = abertas.filter((v) => v.naFila);
    return Object.assign(k, { doDia, feitos, previsto, recebido, unico: !!g, fora: recebido - k.noPrevisto, deFora: g && g.v ? deForaDe(g, esc, l, veioDe) : [], pendentes: abertas.length + finalizando.length, finalizando, porVir: k.pendente - k.emDescarga, repetidos: l.reduce((n, v) => n + repetidoEm(v, dia, esc), 0), entrou: k.antes + k.noPrevisto + k.outroBipe, pct: previsto ? 100 * (k.antes + k.noPrevisto + k.outroBipe) / previsto : 0, descg, fila, vindo: abertas.filter((v) => v.sit !== 'descg' && !v.naFila && saiu(v)), origem: abertas.filter((v) => v.sit !== 'descg' && !v.naFila && !saiu(v)), semCarga: doDia.filter((v) => !(v.prev > 0)),
      tipos: doDia.reduce((n, v) => { const d = v.plan ? diaOp(v.plan) : '', k = !d ? 'aqui' : d === dia ? 'plano' : d > dia ? 'adiantado' : 'atrasado'; n[k]++; return n; }, { plano: 0, adiantado: 0, atrasado: 0, aqui: 0 }), antesDoDia: esc === 'DIA' && dia === hoje ? l.filter((v) => classe(v, hoje) === 'antes') : [],
      semRec: feitos.filter((v) => !v.receb.q && !v.receb.nada), peloJms: entrou.filter((v) => v.receb.f === 'JMS').length, pelaPlanilha: entrou.filter((v) => v.receb.f === 'planilha').length,
      semQtd: l.filter((v) => !v.prev && !v.prevF && v.sit !== 'outro' && v.partiu && pertence(v, dia, esc, hoje)) });
  }
  /** a conta do dia em poucos números, para os outros módulos mostrarem a mesma. c = { d: dia, p: previsto, v: veículos, e: já entraram, x: em descarga, f: por vir, n: não chegaram, c: conferindo, r: bipados no dia, vf vd vp vv vo: veículos descarregados,
      descarregando, no pátio, a caminho e na origem, q: [veículos, pacotes] por dia do plano (p de hoje, a adiantado, t de dia anterior, s sem plano; b = de hoje, descarregado antes das 22h) }.
      vs = os veículos dela: [[ID, origem, rota, chegada planejada, previsto, ainda por vir, onde está, plano (p a t s), turno, chegada ou previsão, placas]] */
  function contaDoDia(l, hoje, geral) {
    const c = cartoes(l, hoje, 'DIA', hoje, geral), tipo = (v) => { const d = v.plan ? diaOp(v.plan) : ''; return !d ? 's' : d === hoje ? 'p' : d > hoje ? 'a' : 't'; }, soma = (g) => [g.length, total(g, 'prev')], q = { b: soma(c.antesDoDia) }; for (const x of 'pats') q[x] = soma(c.doDia.filter((v) => tipo(v) === x));
    const onde = (v) => (acabou(v) ? 'feito' : v.sit === 'descg' ? 'descg' : v.naFila ? 'patio' : saiu(v) ? 'vem' : 'origem');
    return { c: { d: hoje, p: c.previsto, v: c.doDia.length, e: c.entrou, x: c.emDescarga, f: c.porVir, n: c.naoChegou, c: c.conferindo, vf: c.feitos.length, vd: c.descg.length, vp: c.fila.length, vv: c.vindo.length, vo: c.origem.length, r: c.recebido, q },
      vs: c.doDia.map((v) => { const y = partesDe(v); return [v.id, v.origem || v.rota || '', v.rota || '', v.plan || '', v.prev, y.pendente - y.emDescarga, onde(v), tipo(v), turnoDoDia(v, hoje, hoje), v.chegou || (v.eta.vencida ? '' : v.eta.h) || '', v.placas.join(' + ')]; }) };
  }
  /** a carga do caminhão em palavras. O que vem para outra parada da viagem não é nosso, mas explica o caminhão sem pacote para o CGE */
  const carga = (v) => (v.prev ? v.prev.toLocaleString('pt-BR') + ' pacotes' : v.outra ? `0 para o CGE, ${v.outra[1].toLocaleString('pt-BR')} para ${v.outra[0]}` : 'sem quantidade');
  /** a caminho agora: saiu da origem e vem no dia da operação, sem quem já chegou; quem chega primeiro vem primeiro. Inclui quem
      está sem quantidade: não soma no volume, mas o caminhão vem do mesmo jeito */
  const aCaminho = (l, dia, esc, hoje) => l.filter((v) => v.sit !== 'feito' && v.sit !== 'descg' && !v.naFila && saiu(v) && (pertence(v, dia, esc, hoje) || (esc === 'DIA' && soDepois(v, dia) && v.plan && diaOp(v.plan) < dia && diaOp(v.plan) >= somaDia(dia, -ESQUECIDA_DIAS)))).sort((a, b) => (a.esperada || '9').localeCompare(b.esperada || '9') || (a.km === null ? 1e9 : a.km) - (b.km === null ? 1e9 : b.km) || a.id.localeCompare(b.id));
  /** onde está cada caminhão agora, uma conta só para todos os quadros: doca (do deslacre até o fim da descarga), pátio, a caminho com carga do dia e a caminho com carga de outro dia (depois) */
  function agoraNoCge(l, hoje, prioridades) { const doca = l.filter((v) => v.sit === 'descg'), vem = aCaminho(l, hoje, 'DIA', hoje), depois = vem.filter((v) => !pertence(v, hoje, 'DIA', hoje)); return { doca, patio: fila(l, prioridades), vem: vem.filter((v) => !depois.includes(v)), depois }; }
  /** quem vem do CHV passa na frente da fila e gera alerta (pedido de 28/12/2026). Só a origem conta: a viagem que veio de outra base e segue para o CHV não entra. Quem está longe daqui agora também não, até voltar */
  const daCHV = (v) => !v.saiuDaqui && /^(MG )?CHV\b/.test(up(v.origem || v.rota));
  /** fila do pátio: prioridade da planilha, prioridade marcada na tela (na ordem), origem CHV e depois quem chegou primeiro */
  function fila(l, prioridades) {
    const pr = (prioridades || []).map(up), pos = (v) => { const p = pr.indexOf(v.id); return p < 0 ? pr.length : p; };
    return l.filter((v) => v.naFila).sort((a, b) => (b.prio - a.prio) || pos(a) - pos(b) || daCHV(b) - daCHV(a) || !!a.saiuDaqui - !!b.saiuDaqui ||   // fez a chegada e está longe daqui agora: não dá para chamar, fica no fim até voltar
       (a.chegou || '9').localeCompare(b.chegou || '9') || (a.plan || '9').localeCompare(b.plan || '9') || a.id.localeCompare(b.id));
  }
  const foraDaPlanilha = (l) => l.filter((v) => v.fora && (saiu(v) || aqui(v) || v.naFila));   // quem ainda carrega na origem não precisa estar lançado

  // ---------- cruzamento das fontes ----------
  const TOL_MIN = 15, TOL_FIM_MIN = 30, TOL_ETA_MIN = 60;
  const durar = (m) => (m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0'));
  /** cada ponto em que planilha, JMS e Techis não dizem a mesma coisa deste caminhão: [{ sev, tipo, vs: [[fonte, valor]], vale, causa, acao, avisa? }]. avisa = também vira alerta na TV e na
      página principal (os outros já têm alerta próprio ou não pedem pressa). Fonte que ainda não foi lida não acusa nada */
  function cruzar(v, agora) {
    const out = [], c = v.cru, naBase = v.naFila || v.sit === 'descg', feito = v.sit === 'feito', b = v.bipes && !v.bipes.velho ? v.bipes : null, milhar = (n) => n.toLocaleString('pt-BR'), hs = (s) => (!s ? '—' : (s.slice(0, 10) === agora.slice(0, 10) ? '' : s.slice(8, 10) + '/' + s.slice(5, 7) + ' ') + s.slice(11, 16)), placa = (l) => l.map((x) => up(x).replace(/[^A-Z0-9]/g, '')).filter(Boolean);
    const por = (sev, tipo, vs, vale, causa, acao, avisa) => out.push(Object.assign({ sev, tipo, vs, vale, causa, acao }, avisa ? { avisa: true } : {}));
    if (v.fora) por(v.partiu ? 1 : 3, 'Falta na planilha', [['JMS', v.naFila ? 'já chegou' : v.partiu ? 'a caminho' : 'planejada para hoje, ainda na origem'], ['planilha', 'sem a viagem']], 'JMS', 'a viagem não foi lançada na aba REC', 'Lance a viagem na planilha: aqui o volume dela já conta, pela carga do JMS.');
    else if (c.lido && !v.naJms && !/^S[ER]TR/.test(v.id) && !feito && v.sit !== 'outro' && v.plan >= soma(agora, -8 * 1440)) por(2, 'Não está no JMS', [['planilha', v.status || 'lançada'], ['JMS', 'ID não encontrado']], 'nenhuma confirmada', 'ID digitado errado na planilha ou viagem ainda não criada', 'Confira o ID na planilha: sem ele não há carga, placa nem previsão.', true);
    if (v.cancelada) por(1, 'Cancelada no JMS', [['JMS', 'cancelada'], ['planilha', v.status || 'aberta']], 'JMS', 'a viagem foi cancelada e a planilha não acompanhou', 'Troque o STATUS para CANCELADO.');
    if (!v.fora && !feito && v.planP && v.planJ && (diaOp(v.planP) !== diaOp(v.planJ) || Math.abs(entre(v.planP, v.planJ)) > TOL_ETA_MIN)) por(3, 'Plano diferente', [['planilha', hs(v.planP)], ['JMS', hs(v.planJ)]], 'JMS', 'a chegada planejada mudou no JMS e a planilha não acompanhou', `Corrija a CHEGADA PLANEJADA na planilha para ${hs(v.planJ)}.`);
    if (v.ponto.sit === 'antes') por(1, 'Check-in antes de chegar', [['check-in no ' + (v.ponto.f === 'JMS' ? 'JMS' : 'pátio'), hs(v.ponto.h)], [v.ponto.fReal === 'GPS' ? 'GPS da Techis' : 'chegada na Techis', hs(v.ponto.real)]], `${v.fonte} ${hs(v.chegou)}`, `o check-in foi feito ${durar(v.ponto.dif)} antes de o caminhão chegar`, 'Confira com o motorista: o check-in só pode ser feito no pátio.', true);
    else if (v.ponto.sit === 'longe' && !v.checkinLonge) por(1, 'Check-in sem chegada na Techis', [['check-in', hs(v.ponto.h)], ['Techis', `a ${v.ponto.km} km às ${hs(v.ponto.em)}, sem registrar a chegada`]], 'nenhuma confirmada', 'o check-in foi feito longe daqui, ou o caminhão veio e saiu', 'Confira se o caminhão está mesmo no pátio.', true);
    // chegada
    const hc = [['Techis', c.techis], ['planilha', v.checkin], ['JMS', c.jms]], tem = hc.filter(([, h]) => h).map(([, h]) => h).sort(), lanc = [v.checkin, c.jms].filter(Boolean).sort(), vsC = () => hc.map(([f, h]) => [f, h ? hs(h) : 'sem hora']);
    if (v.checkinLonge) por(1, 'Check-in longe do pátio', [['check-in', hs(lanc[0])], ['rastreador', `a ${v.checkinLonge} km`]], 'rastreador', 'o check-in foi feito antes de o caminhão chegar', 'Refaça o check-in quando ele chegar.');
    else if (v.ponto.sit !== 'antes' && tem.length > 1 && entre(tem[0], tem[tem.length - 1]) > TOL_MIN) {
      const vale = `${v.fonte} ${hs(v.chegou)}`, antes = c.techis ? entre(lanc[0], c.techis) : 0, depois = c.techis ? entre(c.techis, lanc[0]) : 0;
      if (antes > TOL_MIN) por(2, 'Chegada diferente', vsC(), vale, `o check-in foi lançado ${durar(antes)} antes de o rastreador ver o caminhão no CGE`, 'Confira o CHECK-IN: pode ser a hora planejada ou erro de digitação.');
      else if (depois > TOL_MIN) por(3, 'Chegada diferente', vsC(), vale, `o caminhão já estava no CGE e o check-in só foi feito ${durar(depois)} depois`, 'A espera já conta desde a chegada real. O check-in deve ser feito na chegada.');
      else por(3, 'Chegada diferente', vsC(), vale, 'um dos check-ins foi lançado depois do outro', 'Vale o do JMS. Corrija o da planilha para a mesma hora.');
    }
    if (v.saiuDaqui) por(2, 'Fora do pátio agora', [[v.fonte, 'chegou ' + hs(v.chegou)], ['rastreador', `a ${v.saiuDaqui} km agora`]], `${v.fonte} para a ordem, rastreador para onde está`, 'o caminhão marcou a chegada e foi esperar em outro lugar', 'Chame o motorista antes de liberar a doca para ele.', true);
    if (v.visto) por(2, 'Rastreador longe depois da chegada', [[v.fonte, (v.ate ? 'no pátio às ' : 'chegou ') + hs(v.chegou)], ['rastreador', `a ${v.visto.km} km em ${hs(v.visto.em)}`]], `${v.fonte} para a ordem`, 'o cavalo pode ter deixado a carreta no pátio e ido embora', 'Confira se a carga está no pátio antes de separar a doca.', true);
    if (naBase && !v.checkinLonge) {
      if (v.semCheckin && v.chegou) por(1, 'Chegou sem check-in', [[v.fonte, hs(v.chegou)], ['planilha e JMS', 'sem check-in']], `${v.fonte} ${hs(v.chegou)}`, 'o caminhão entrou no pátio e ninguém registrou', 'Faça o check-in com o motorista.');
      else if (!v.fora && c.jms && !v.checkin) por(2, 'Falta o check-in na planilha', [['JMS', hs(c.jms)], ['planilha', 'vazio']], `${v.fonte} ${hs(v.chegou)}`, 'o check-in foi feito só no JMS', `Lance o CHECK-IN ${hs(c.jms)} na planilha.`);
      else if (v.naJms && v.checkin && !c.jms) por(3, 'Falta a chegada no JMS', [['planilha', hs(v.checkin)], ['JMS', 'vazio']], `${v.fonte} ${hs(v.chegou)}`, 'o check-in foi feito só na planilha', 'Registre a chegada no JMS: o KPI e o prazo usam a hora dele.');
    }
    // situação: o que a planilha diz x o que os bipes mostram
    if (v.sit === 'descg' && v.fSit === 'JMS' && !v.fora && v.sitP !== 'descg') por(2, 'Já está descarregando', [['planilha', v.status || 'sem status'], ['JMS', c.deslJ ? 'deslacrado às ' + hs(c.deslJ) + (b && b.q ? `, ${milhar(b.q)} bipes` : '') : `${milhar(b ? b.q : 0)} bipes de descarga`]], 'JMS', `a descarga começou às ${hs(v.ini)} e a planilha não foi atualizada`, 'Troque o STATUS para RECEBENDO e lance o INÍCIO DESCARGA.', true);
    if (v.sit === 'descg' && v.naJms && b && !b.q && v.ini && entre(v.ini, agora) > TOL_FIM_MIN) por(2, 'Doca sem bipe', [[v.fSit === 'JMS' ? 'deslacre no JMS' : 'planilha', (v.fSit === 'JMS' ? '' : 'RECEBENDO desde ') + hs(v.ini)], ['JMS', 'nenhum bipe de descarga']], 'nenhuma confirmada', 'a descarga não começou, ou os pacotes estão sendo bipados em outra viagem', 'Confira na doca se o coletor está com o ID desta viagem.', true);
    if (v.sit === 'descg' && b && v.prev && b.q >= v.prev * QUASE_TUDO && b.ult && entre(b.ult, agora) > TOL_FIM_MIN) por(2, 'Parece terminada', [['JMS', `${milhar(b.q)} de ${milhar(v.prev)}, último bipe às ${hs(b.ult)}`]], 'JMS', `quase tudo foi bipado e não há bipe há ${durar(entre(b.ult, agora))}`, 'Se acabou, finalize a descarga da operação no JMS e libere a doca.', true);
    if (c.fimJ && !v.fora && v.sitP !== 'feito' && !(v.cedo && v.cedo.segue)) por(2, 'Terminada no JMS', [['JMS', 'fim às ' + hs(c.fimJ)], ['planilha', v.status || 'sem linha']], 'JMS', 'a descarga foi encerrada no JMS e continua aberta na planilha', `Lance o TÉRMINO DESCARGA ${hs(c.fimJ)} na planilha.`, true);
    // horários da descarga
    if (c.deslP && c.deslJ && Math.abs(entre(c.deslP, c.deslJ)) > TOL_MIN) por(3, 'Deslacre diferente', [['JMS', hs(c.deslJ)], ['planilha', hs(c.deslP)]], 'JMS', `diferença de ${durar(Math.abs(entre(c.deslP, c.deslJ)))}: um dos dois foi registrado depois`, 'O prazo de 5 h conta pelo JMS. Registre o deslacre na hora em que o lacre é aberto.');
    if (feito && v.fimP && c.fimJ && Math.abs(entre(v.fimP, c.fimJ)) > TOL_FIM_MIN) por(3, 'Término diferente', [['JMS', hs(c.fimJ)], ['planilha', hs(v.fimP)]], 'JMS', `diferença de ${durar(Math.abs(entre(v.fimP, c.fimJ)))}: um dos dois foi registrado depois`, 'Corrija o que estiver errado: ele muda o tempo de descarga.');
    // quantidades
    const cj = v.partiu ? v.prevJ : null, qp = v.prevP; if (cj !== null && cj !== undefined && !v.fora && Math.abs(cj - qp) > Math.max(DIF_MIN, qp * DIF_PCT)) por(qp ? 3 : 2, 'Quantidade diferente', [['planilha', qp ? milhar(qp) : 'vazia'], ['carga no JMS', milhar(cj)]], 'JMS', qp > cj ? 'a planilha conta pacotes que seguem para outra base, desceram antes ou não foram carregados' : qp ? 'foi carregado mais do que estava lançado' : 'a QTD PREVISTA não foi lançada', `Corrija a QTD PREVISTA para ${milhar(cj)}.`);
    if (feito && b && v.bipes.fechado && v.rec > 0 && b.q > 0 && Math.abs(v.rec - b.q) > Math.max(DIF_MIN, v.rec * DIF_PCT)) por(3, 'Recebido diferente', [['JMS', milhar(b.q) + ' bipes'], ['planilha', milhar(v.rec)]], 'JMS', lancouTudo(v) ? `a planilha lançou a carga inteira da viagem: para o CGE eram ${milhar(v.prev)}, e o resto segue para outra base` : v.rec > b.q ? 'pacotes descarregados sem bipe, ou a planilha repetiu o previsto' : 'a QTD RECEBIDA foi lançada antes do fim', 'Confira a QTD RECEBIDA: vale a contagem dos bipes.');
    // quem é o caminhão e quando chega
    const pj = placa(c.placasJ), pt = placa(c.placasT); if (!feito && pj.length && pt.length && !pj.some((x) => pt.includes(x))) por(2, 'Placa diferente', [['JMS', c.placasJ.join(' · ')], ['Techis', c.placasT.join(' · ')]], 'JMS para a placa', 'o caminhão foi trocado em um dos sistemas: a posição no mapa pode ser de outro veículo', 'Confirme a placa com a transportadora.', true);
    if (v.sit === 'viaj' && !v.chegou && c.etaT > agora && c.etaJ > agora && Math.abs(entre(c.etaT, c.etaJ)) > TOL_ETA_MIN) por(3, 'Previsão diferente', [['Techis', hs(c.etaT)], ['JMS', hs(c.etaJ)]], 'Techis', `diferença de ${durar(Math.abs(entre(c.etaT, c.etaJ)))}: a Techis calcula pela posição do caminhão, o JMS pelo registro das paradas`, 'Nada a corrigir: a tela usa a posição real.');
    return out.sort((a, b) => a.sev - b.sev);
  }
  /** quais fontes conhecem este caminhão */
  const conhecem = (v) => [v.naJms && 'JMS', !v.fora && 'planilha', (v.pos || v.cru.techis || v.cru.placasT.length) && 'Techis'].filter(Boolean);

  // ---------- alertas ----------
  /** [{ sev: 1 urgente | 2 | 3, ic, id, ti, d, ord }]; {n} no texto vira duração na tela */
  function alertas(l, dia, hoje, agora) {
    const out = [], por = (v, sev, ic, d, ord) => out.push({ sev, ic, id: v.id, nome: v.origem || v.rota || v.id, ti: (v.origem || v.rota || 'Veículo') + ' · ' + v.id, d, ord: ord || 0 }), min = (s) => entre(s, agora), dm = (s) => s.slice(8, 10) + '/' + s.slice(5, 7);
    if (dia !== hoje) return out;
    const desdeDia = somaDia(hoje, -3) + ' 22:00:00', milhar = (n) => n.toLocaleString('pt-BR');
    for (const v of l) {
      const naBase = v.naFila || v.sit === 'descg', velha = !v.fora && naBase && v.plan && v.plan.slice(0, 10) < somaDia(hoje, -ESQUECIDA_DIAS) && !(v.chegou && v.chegou.slice(0, 10) >= somaDia(hoje, -ESQUECIDA_DIAS));
      if (velha) { por(v, 2, '🗓', `na planilha como ${v.status} desde ${dm(v.plan)}: conferir se a linha foi esquecida`, 1); continue; }
      for (const x of cruzar(v, agora)) if (x.avisa) por(v, x.sev, '≠', `${x.tipo[0].toLowerCase() + x.tipo.slice(1)}: ${x.vs.map((y) => y.join(' ')).join(', ')}. ${x.acao}`.replace(/\.$/, ''), 6);
      if (v.fora && (saiu(v) || aqui(v) || v.naFila)) por(v, 1, '🔔', v.naFila ? 'já chegou e falta lançar na planilha' : 'está vindo e falta lançar na planilha', 1e9);
      if (v.cancelada) por(v, 1, '⛔', 'cancelada no JMS e aberta na planilha', 9e8);
      if (v.sit === 'problema') por(v, 1, '⛔', 'marcado com problema');
      if (v.encerrada) por(v, 2, '📡', 'a Techis encerrou a viagem sem registrar a chegada: conferir onde está', 4);
      else if (v.sit === 'viaj' && !v.chegou && v.sinal > SEM_SINAL_MIN && v.eta.vencida) por(v, 3, '📡', `sem sinal há {${v.sinal}}: era para chegar em ${dm(v.eta.h)} às ${v.eta.h.slice(11, 16)}`);
      if (v.checkinLonge) por(v, 1, '📍', `tem check-in, mas o rastreador mostra o caminhão a ${v.checkinLonge} km`, 8e8);
      if (!v.fora && !naBase && v.sit !== 'feito' && v.plan && diaOp(v.plan) > hoje && conta(v) && pertence(v, hoje, 'DIA', hoje)) por(v, 1, '🚚', `adiantado: era para ${dm(v.plan)} às ${v.plan.slice(11, 16)}${v.plan.slice(0, 10) <= hoje ? `, que já é o dia ${dm(diaOp(v.plan))} (vira às 22h)` : ''}, e chega antes · ${milhar(v.prev)} pacotes entraram na previsão de hoje`, 5e8);
      const desde = v.ini || v.chegou, demorado = v.sit === 'descg' && !!desde && min(desde) > RECEB_MAX_MIN;
      if (demorado) por(v, 1, '⏳', `descarregando há {${min(desde)}}: mais de 3 horas${v.ini ? '' : ' (desde a chegada)'}`, 1e6 + min(desde));
      if (!demorado && naBase && v.chegou && min(v.chegou) > SLA_MIN) por(v, v.naFila ? 1 : 2, '🏁', `${v.naFila ? 'esperando' : 'chegou'} há {${min(v.chegou)}}: passou do limite de 3h`, min(v.chegou));
      if (naBase && v.chegou && !v.ate && v.plan && entre(v.plan, v.chegou) > 15) por(v, 3, '⏰', `chegou {${entre(v.plan, v.chegou)}} depois do combinado`);
      const hs = v.chegou ? (v.chegou.slice(0, 10) === agora.slice(0, 10) ? 'às ' : 'em ' + dm(v.chegou) + ' às ') + v.chegou.slice(11, 16) : '', chegou = v.ate ? `já estava no pátio ${hs}` : `chegou ${hs}`;
      if (v.naFila && daCHV(v)) por(v, 1, '⭐', `prioridade: origem CHV, passa na frente da fila${v.chegou ? ' · ' + chegou : ''} · ${carga(v)}`, 2e9);
      if (v.semCheckin && v.chegou && min(v.chegou) >= SEM_CHECKIN_MIN) por(v, 1, '📵', `${chegou} (${v.fonte}) e está sem check-in há {${min(v.chegou)}}`, 8e8 + min(v.chegou));
      else if (v.naFila && !v.fora && v.sit === 'viaj') por(v, 2, '≠', `${chegou} (${v.fonte}) e a planilha ainda diz VIAJANDO`);
      if ((v.sit === 'descg' || v.sit === 'feito') && v.desl && v.desl >= desdeDia && v.enc == null && min(v.desl) >= ENC_AVISO_MIN) {   // só até a coluna ser preenchida, inclusive com 0 (18/12/2026)
        const m = min(v.desl), venc = m > ENC_PRAZO_MIN, falta = v.sit === 'descg' ? Math.max(0, v.prev - v.receb.q) : 0;
        por(v, venc ? 1 : 2, '📦', `expedido, não chegou: não lançado na planilha${falta ? ` · faltam ${milhar(falta)} a receber` : ''} · ${venc ? `prazo de 5h venceu há {${m - ENC_PRAZO_MIN}}` : `vence em {${ENC_PRAZO_MIN - m}}`} (deslacre há {${m}})`, 5e5 + m);
      }
      const pda = semPda(v, agora); if (pda) por(v, pda.novo ? 1 : 3, '📲', `atenção, operação: o veículo "${v.rota || v.origem || v.id}" não foi finalizado no PDA, favor verificar${pda.min === null ? '' : ` · finalizado na planilha há {${pda.min}} e sem a finalização da operação no JMS`}`, pda.novo ? 1.5e9 - pda.min : 1);
      const cedo = v.cedo && noDia(v.fim, hoje, 'DIA') ? v.cedo : null; if (cedo) por(v, cedo.segue || min(v.fim) <= CEDO_AVISO_MIN ? 1 : 3, '🔁', cedo.segue ? `finalizado no PDA às ${v.fim.slice(11, 16)} com a descarga em curso: ${milhar(cedo.dep)} pacotes já entraram depois do fim e ${milhar(cedo.falta)} estão sem bipe. Finalizar de novo quando terminar` : `finalizado no PDA às ${v.fim.slice(11, 16)} com ${milhar(cedo.falta)} dos ${milhar(v.prev)} pacotes sem bipe. Se a descarga não acabou, finalizar de novo no fim`, 1.2e9 + cedo.falta);
      const rd = v.bipes && v.bipes.repDe, dono = rd && (v.sit === 'descg' || (v.sit === 'feito' && noDia(v.fim || v.bipes.ult, hoje, 'DIA'))) && rd[1] >= v.bipes.q * 0.5 ? l.find((x) => x.id === rd[0]) || {} : null;
      if (dono) por(v, 2, '⚖', `${milhar(rd[1])} dos ${milhar(v.bipes.q)} bipes são de pacotes que já tinham entrado por outro caminhão, ${dono.origem ? dono.origem + ' · ' : ''}${rd[0]}, e não contam de novo. Conferir se foram bipados na viagem errada`, rd[1]);
      if (v.sit === 'feito' && !v.fim) por(v, !v.prev && v.outra ? 3 : 2, '✎', !v.prev && v.outra ? `veio sem pacote para o CGE: a carga era de ${v.outra[0]}, ${milhar(v.outra[1])} pacotes. Falta só o TÉRMINO DESCARGA na planilha` : 'FINALIZADO sem TÉRMINO DESCARGA: o volume não entra no recebido', 2);
      if (v.sit === 'feito' && noDia(v.fim, hoje, 'DIA') && v.receb.nada) por(v, 1, '⚖', `nenhum dos ${milhar(v.prev)} pacotes do CGE foi bipado na descarga: a planilha diz ${milhar(v.receb.nada)} recebidos e o JMS, nenhum${v.seguiu ? '. O caminhão seguiu viagem: confira se desceram em outra base' : ''}`, v.prev);
      else if (v.sit === 'feito' && noDia(v.fim, hoje, 'DIA') && !v.receb.q) por(v, 2, '✎', 'FINALIZADO sem QTD RECEBIDA: o volume só entra no recebido quando for lançado', 2);
      if (v.sit === 'feito' && noDia(v.fim, hoje, 'DIA') && v.receb.f === 'JMS' && v.bipes.fechado && v.rec > 0 && Math.abs(v.rec - v.receb.q) > Math.max(DIF_MIN, v.rec * DIF_PCT)) por(v, 3, '⚖', `recebido não bate: ${milhar(v.receb.q)} bipes no JMS e ${milhar(v.rec)} na planilha${lancouTudo(v) ? `, que lançou a carga inteira da viagem. Para o CGE eram ${milhar(v.prev)}; o resto segue para outra base` : ''}. A tela usa o JMS`, Math.abs(v.rec - v.receb.q));
      if (!v.prev && !v.prevF && (naBase || (v.sit === 'feito' && noDia(v.fim, hoje, 'DIA')) || (v.partiu && v.sit === 'viaj' && pertence(v, hoje, 'DIA', hoje)))) por(v, 2, '✎', 'sem quantidade no JMS e na planilha: não entra nos volumes', 3);
    }
    return out.sort((a, b) => a.sev - b.sev || b.ord - a.ord || a.ti.localeCompare(b.ti));
  }

  /** um alerta por caminhão: o mais grave, com os outros motivos junto */
  function porVeiculo(l) {
    const m = new Map(); for (const a of l) { const g = m.get(a.id); if (!g) m.set(a.id, Object.assign({}, a)); else g.d += ' · ' + a.d; }
    return [...m.values()];
  }

  const API = { turnoDoDia, contaDoDia, motivo, CEDO_BIPES, cedoDe, partesDe, situar, bipeDesde, DOCA_BIPES, semPda, carga, controleDe, acabou, fimDe, porVeiculo, turnoNoDia, CGE, RAIO_KM, RAIO_BASE_KM, SLA_MIN, RECEB_MAX_MIN, SINAL_VELHO_MIN, SEM_CHECKIN_MIN, ESQUECIDA_DIAS, txt, up, num, ms, soma, entre, somaDia, agoraBR, km, naEstrada, rastreada, diaOp, turno, noDia, janela, hora, situacao, recebidoDe, recebidoEm, zap, foneBonito, daPlanilha, interessa, chegadaDe, checkinLonge, previsao, juntar, conta, classe, saiu, pertence, cartoes, aCaminho, agoraNoCge, fila, daCHV, foraDaPlanilha, cruzar, conhecem, durar, alertas };
  if (typeof module === 'object' && module.exports) module.exports = API; else root.TV = API;
})(typeof window !== 'undefined' ? window : globalThis);
