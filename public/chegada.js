'use strict';
/* CHEGADA DO CAMINHÃO NO CGE E CONTROLE DO CHECK-IN. Uma regra só, usada por todos os módulos (KPI, TV, Mapa, Fila, Ordem e página principal) e pelo servidor.
   CHEGADA: vale a hora da Techis (rastreador); sem ela, o check-in do JMS; sem os dois, o CHECK-IN da planilha do pátio (pedidos de 25/12/2026).
   Hora de antes da saída da origem ou de depois do deslacre é impossível e não vale: em 233 viagens de dezembro/2026 a Techis tinha hora possível em 77, impossível em 29 e nenhuma em 127.
   CONTROLE: o check-in do JMS e a Techis lado a lado, para pegar quem fez o check-in antes de chegar (foram 5 daquelas 233, de 22 min a 19 h antes). O JMS não guarda onde o
   check-in foi feito, então quem prova é o rastreador; sem a hora dele, a tela diz que não dá para comparar e não acusa ninguém. */
(function (root) {
  const TOL = 10, LONGE = 10;   // min de diferença aceitos entre os dois relógios (o mesmo da visão Check-in do KPI); km do CGE a partir dos quais o caminhão não está aqui
  const ms = (s) => Date.parse(s.slice(0, 10) + 'T' + (s.slice(11, 19) || '00:00:00').padEnd(8, ':00') + 'Z'), entre = (a, b) => Math.round((ms(b) - ms(a)) / 6e4);
  /** a hora cabe na viagem? depois da saída da origem e até o deslacre (1 min de folga: a Techis não marca os segundos) */
  const cabe = (h, saiu, teto) => !!h && (!saiu || h >= saiu) && (!teto || ms(h) <= ms(teto) + 6e4);
  /** chegada pela Techis: { hora, ruim }. ruim = só tinha hora impossível */
  function daTechis(chegadas, saiu, teto) { const l = chegadas || [], h = l.find((c) => cabe(c, saiu, teto)) || ''; return { hora: teto && h > teto ? teto : h, ruim: h ? '' : l[l.length - 1] || '' }; }
  /** c = { saiu, teto, techis: [horas], jms, planilha } -> { h, f }: a chegada que vale e a fonte dela */
  function vale(c) {
    const t = daTechis(c.techis, c.saiu, c.teto).hora; if (t) return { h: t, f: 'Techis' };
    return cabe(c.jms, c.saiu, c.teto) ? { h: c.jms, f: 'JMS' } : cabe(c.planilha, c.saiu, c.teto) ? { h: c.planilha, f: 'planilha' } : { h: '', f: '' };
  }
  /** c = { checkin (JMS), checkinP (planilha), techis, ruim, gps: { h, certo } | null, pos: { em, km } | null, aberto: deslacre ou fim da descarga no CGE } ->
      { h, f: check-in e a fonte dele; real, fReal: chegada pelo rastreador; dif: min do check-in até a chegada (positivo = feito ANTES de chegar); sit; km, em }
      sit: antes | longe (fez o check-in e o rastreador não mostra a chegada: está a km daqui) | depois | ok | sem (chegou, sem check-in) | semTechis (não dá para comparar) | '' (ainda não chegou) */
  function controle(c) {
    const h = c.checkin || c.checkinP || '', r = { h, f: c.checkin ? 'JMS' : h ? 'planilha' : '', real: c.techis || '', fReal: c.techis ? 'Techis' : '', dif: null, sit: '', km: null, em: '', ruim: c.ruim || '' };
    if (!r.real && c.gps && c.gps.certo) { r.real = c.gps.h; r.fReal = 'GPS'; }   // o rastreador viu o caminhão longe e depois aqui dentro: a hora em que entrou
    if (!h) { if (r.real || c.gps) { r.sit = 'sem'; if (!r.real) { r.real = c.gps.h; r.fReal = 'GPS'; r.ate = true; } } return r; }
    if (r.real) { r.dif = entre(h, r.real); r.sit = r.dif > TOL ? 'antes' : r.dif < -TOL ? 'depois' : 'ok'; return r; }
    if (c.gps && c.gps.h <= h) return Object.assign(r, { real: c.gps.h, fReal: 'GPS', ate: true, sit: 'ok' });   // já estava no pátio quando fez o check-in
    // já deslacrado, esteve aqui: vê-lo longe depois só diz que foi embora (28/12/2026: a Techis não encerrou a viagem e o caminhão aparecia a 220 km, horas depois do deslacre)
    if (!c.aberto && c.pos && c.pos.em >= h && c.pos.km > LONGE) return Object.assign(r, { sit: 'longe', km: Math.round(c.pos.km), em: c.pos.em });
    return Object.assign(r, { sit: 'semTechis' });
  }
  const pego = (p) => !!p && (p.sit === 'antes' || p.sit === 'longe');
  const dura = (m) => { const x = Math.abs(Math.round(m)); return x < 60 ? x + ' min' : x < 1440 ? Math.floor(x / 60) + 'h' + String(x % 60).padStart(2, '0') : Math.floor(x / 1440) + 'd ' + Math.floor((x % 1440) / 60) + 'h'; };
  /** a conclusão em poucas palavras */
  function diz(p) {
    return p.sit === 'antes' ? `Check-in ${dura(p.dif)} antes de chegar` : p.sit === 'longe' ? `Fez check-in e a Techis não mostra a chegada: a ${p.km} km` : p.sit === 'depois' ? `Check-in ${dura(p.dif)} depois da chegada` : p.sit === 'ok' ? 'Check-in na chegada' : p.sit === 'sem' ? 'Chegou e não fez check-in'
      : p.sit === 'semTechis' ? (p.ruim ? 'A hora da Techis não cabe na viagem: não dá para comparar' : 'Techis sem hora de chegada: não dá para comparar') : '';
  }
  /** a mesma coisa em poucas palavras, para a TV e a tabela */
  const dizCurto = (p) => (p.sit === 'longe' ? `Check-in sem chegada: a ${p.km} km` : p.sit === 'semTechis' ? (p.ruim ? 'Techis com hora impossível' : 'Techis sem hora de chegada') : p.sit === 'depois' ? `Check-in ${dura(p.dif)} após chegar` : p.sit === 'sem' ? 'Chegou sem check-in' : diz(p));
  /** hora curta: só HH:MM quando é do dia de agora */
  const curta = (h, agora) => (!h ? '—' : (agora && h.slice(0, 10) === agora.slice(0, 10) ? '' : h.slice(8, 10) + '/' + h.slice(5, 7) + ' ') + h.slice(11, 16));
  /** os dois horários em evidência (o visual está em menu.css, que toda página carrega). Só recebe hora e número: nada aqui vem de texto digitado. ≤ = já estava no pátio nessa hora, mas pode ter chegado antes */
  function selo(p, agora, breve) {
    if (!p || !p.sit) return ''; const um = (n, h, q) => `<span><small>${n}</small><b>${q && h ? '≤ ' : ''}${curta(h, agora)}</b></span>`;
    return `<span class="ck ${p.sit}"><span class="ckh">${um(p.f === 'planilha' ? 'Check-in no pátio' : 'Check-in JMS', p.h)}${p.sit === 'longe' ? `<span><small>Techis</small><b>a ${p.km} km</b></span>` : um(p.fReal === 'GPS' ? 'GPS da Techis' : 'Chegada Techis', p.real, p.ate)}</span><em>${breve ? dizCurto(p) : diz(p)}</em></span>`;
  }
  /** horário escrito na planilha, do jeito que vier: data do Feishu (número), 28/12/2026 14:30, 28/12/26 14h30, 28-12-2026 às 14:30, 28/12 14:30 (o ano que deixa mais perto de hoje) ou 2026-12-28 14:30 */
  function dataPlanilha(x) {
    if (typeof x === 'number') return x > 43831 && x < 73051 ? new Date(Math.round((x - 25569) * 86400) * 1e3).toISOString().slice(0, 19).replace('T', ' ') : '';
    const s = String(x == null ? '' : x).trim(), p = (n) => String(n).padStart(2, '0'), certa = (a, m, d, h, mi) => { const t = new Date(Date.UTC(+a, m - 1, +d, +h, +mi)); return t.getUTCMonth() === m - 1 && t.getUTCDate() === +d && +h < 24 && +mi < 60 ? `${a}-${p(m)}-${p(d)} ${p(h)}:${p(mi)}:00` : ''; };
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T]+(\d{1,2})[:h](\d{2})/.exec(s); if (m) return certa(...m.slice(1)); m = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?(?:\s*,|\s+[aà]s)?\s+(\d{1,2})[:h](\d{2})/i.exec(s); if (!m) return '';
    if (m[3]) return certa(m[3].length === 2 ? '20' + m[3] : m[3], m[2], m[1], m[4], m[5]);
    const hoje = Date.now(), ano = new Date(hoje).getUTCFullYear(), l = [ano - 1, ano, ano + 1].map((a) => certa(a, m[2], m[1], m[4], m[5])).filter(Boolean); return l.sort((a, b) => Math.abs(ms(a) - hoje) - Math.abs(ms(b) - hoje))[0] || '';
  }
  const API = { dataPlanilha, TOL, LONGE, cabe, daTechis, vale, controle, pego, diz, dizCurto, dura, curta, selo };
  if (typeof module === 'object' && module.exports) module.exports = API; else root.CHEGADA = API;
})(typeof window !== 'undefined' ? window : globalThis);
