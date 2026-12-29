'use strict';
/* EXPEDIÇÃO AO VIVO: o prazo de cada pacote no momento em que ele é carregado, com a mesma regra que o JMS usa no relatório do dia seguinte (somente leitura; nenhuma consulta a mais).
   HORÁRIO IDEAL = a primeira saída daquela parada no Tempo de Distribuição do JMS (nas SC, na Gestão de Linha Principal) que acontece pelo menos 2 h depois da chegada do pacote. Vale o dia da semana da linha.
   CHEGADA = a mais tarde entre a planejada e a real da viagem que trouxe o pacote; sem viagem, ou viagem sem horário, o bipe de descarga no CGE.
   SC-HUB: no prazo se o bipe de carregamento é até o horário ideal. SC-SC: no prazo se o veículo partiu até o horário ideal.
   Conferido em 29/12/2026 com o relatório publicado de 27/12, pacote a pacote: os 83.550 estavam nos bipes, e a marca deu igual nos 83.548 que têm chegada no JMS. */
const O = require('../public/ordem-descarga/regras.js');
const MIN = 60e3, DIA = 864e5, FUSO = 3 * 3600e3, FOLGA = 120 * MIN, ANTES = 25, DEPOIS = 9, CERTO = 20, PARTE = 0.8, T3 = ['T3', 'T1', 'T2'], ehSC = (p) => /^[A-Z]{2} [A-Z]{3}$/.test(p);
const texto = (t) => new Date(t - FUSO).toISOString().slice(0, 19).replace('T', ' '), msDe = (s) => (s ? Date.parse(s.slice(0, 19).replace(' ', 'T') + 'Z') + FUSO : 0);

/** parada -> horários de saída em ms, em ordem. O JMS também aplica ao passado o horário que passou a valer depois, desde que já esteja valendo hoje */
function criarHorarios(prazos, linhas, agora) {
  const hoje = texto(agora).slice(0, 10), m = new Map(), por = (parada, x, hora) => {
    const k = O.norm(parada), dias = String(x.dias || '').split(/\D+/).filter(Boolean); if (!k || !hora) return; const s = m.get(k) || m.set(k, new Set()).get(k);
    for (let i = -ANTES; i <= DEPOIS; i++) { const d = new Date(Date.parse(hoje + 'T00:00:00Z') + i * DIA), iso = d.toISOString().slice(0, 10); if (dias.length && !dias.includes(String(d.getUTCDay() || 7))) continue; if ((x.fim && x.fim < iso) || (x.ini && x.ini > hoje && x.ini > iso)) continue; s.add(msDe(`${iso} ${hora}:00`)); }
  };
  for (const x of prazos || []) if (x.cge) por(x.b, x, x.sai); for (const l of linhas || []) if (l.tipo === 'P' && !l.passa) for (const s of l.serve) if (ehSC(O.norm(s))) por(s, l, l.hora);
  for (const [k, s] of m) m.set(k, [...s].sort((a, b) => a - b));
  return { tem: (k) => m.has(k), paradas: () => [...m.keys()], de: (k) => m.get(k) || [], /** o horário ideal de quem chegou em ms. 0 = a parada não tem horário */ ideal(k, ms) { const l = m.get(k); if (!l || !l.length) return 0; const alvo = ms + FOLGA; let a = 0, b = l.length; while (a < b) { const c = (a + b) >> 1; if (l[c] < alvo) a = c + 1; else b = c; } return l[a] || 0; } };
}

/** tudo o que a leitura da Composição do recebimento diz sobre a saída. visto = { base: { parada: pacotes } } do que embarcou nos últimos dias */
function criarRegras(o, agora) {
  const horarios = criarHorarios(o.prazos, o.linhas, agora), M = O.malha(o), js = O.janelas(o, texto(agora), M), rota = O.roteador(o, js, M), memo = new Map(), saidas = new Map((o.saidas || []).map((v) => [v.id, v]));
  /** a próxima parada de um pacote que ainda está aqui: a do Tempo de Distribuição; se a base embarca quase toda por outra, vale por onde ela embarca. Medido em 27/12/2026: 92% dos pacotes saíram pela parada prevista */
  const parada = (base) => { const k = O.norm(base); if (horarios.tem(k)) return k; const r = rota(base); return r ? O.norm(r.centro || (r.para && r.para[0]) || '') : ''; };
  return { horarios, saida: (id) => saidas.get(id) || null, para(base, visto) { if (!base) return ''; if (memo.has(base)) return memo.get(base); let p = parada(base), n = 0, mais = ''; const v = visto && visto.get(base); if (v) { for (const q of v.values()) n += q; for (const [x, q] of v) if (q / n >= PARTE) mais = x; if (n >= CERTO && mais && !ehSC(mais)) p = mais; } memo.set(base, p); return p; }, esquecer: () => memo.clear() };
}

const conta = (x) => ({ n: 0, ok: 0, fora: 0, sem: 0, ver: 0, t: { T3: [0, 0], T1: [0, 0], T2: [0, 0] }, ...x });
/** a conta do que saiu para DC e base. por(parada, viagem, 1º bipe de carregamento, bipe de descarga, chegada pela regra), tudo em ms. chegada -1 = ainda não se sabe; 0 = o JMS não tem descarga aqui */
function criarConta(R, turno, ini) {
  const hub = conta({ h: Array.from({ length: 24 }, () => [0, 0]), atraso: [[0, 0], [0, 0], [0, 0], [0, 0]], causa: { piso: 0, descarga: 0 }, semCheg: 0 }), paradas = new Map(), viagens = new Map(), nomes = new Map(), turnos = hub.h.map((_, h) => turno(ini + h * 3600e3)), chave = (p) => { let k = nomes.get(p); if (k === undefined) nomes.set(p, (k = O.norm(p))); return k; };
  return {
    chave, ehSC: (p) => ehSC(chave(p)),
    por(p, id, s, desc, base) {
      const k = chave(p), P = paradas.get(k) || paradas.set(k, conta({ k, p })).get(k), V = viagens.get(id) || viagens.set(id, conta({ id, p, ini: s, fim: s })).get(id), h = Math.min(23, Math.floor((s - ini) / 3600e3)), t = turnos[h], soma = (campo) => { for (const x of [hub, P, V]) x[campo]++; };
      soma('n'); if (s < V.ini) V.ini = s; if (s > V.fim) V.fim = s; if (!R.horarios.tem(k)) return soma('sem'); if (base < 0) return soma('ver'); if (!base) { hub.semCheg++; return soma('sem'); } const z = R.horarios.ideal(k, base), ok = !!z && s <= z; soma(ok ? 'ok' : 'fora'); for (const x of [hub, P, V]) x.t[t][ok ? 0 : 1]++; hub.h[h][ok ? 0 : 1]++;
      if (ok) return; const a = z ? (s - z) / 3600e3 : 0, aqui = desc <= z; hub.atraso[a < 1 ? 0 : a < 6 ? 1 : a < 24 ? 2 : 3][aqui ? 0 : 1]++; hub.causa[aqui ? 'piso' : 'descarga']++;   // atraso: [já estava descarregado, foi descarregado depois]
    },
    fim: () => ({ hub, paradas: [...paradas.values()].sort((a, b) => b.n - a.n), viagens: [...viagens.values()].sort((a, b) => b.fim - a.fim) })
  };
}

/** SC-SC: conta a viagem pela saída real. por(viagem, destino, bipe, chegada) para cada pacote, de hoje e de ontem. fim() devolve as que saíram neste dia, as que ainda carregam e as que já andaram sem a hora da saída no JMS: estas o relatório oficial não conta */
function criarContaSC(R) {
  const V = new Map(), k = new Map(); return {
    por(id, p, s, base) { let v = V.get(id); if (!v) V.set(id, (v = { id, p, n: 0, ok: 0, fora: 0, sem: 0, ver: 0, ini: s, fim: s, z: new Map() })); v.n++; if (s < v.ini) v.ini = s; if (s > v.fim) v.fim = s; if (base < 0) return v.ver++; if (!base) return v.sem++; let c = k.get(p); if (c === undefined) k.set(p, (c = O.norm(p))); const z = R.horarios.ideal(c, base); v.z.set(z, (v.z.get(z) || 0) + 1); },
    fim: (ini, fim, agora) => fecharSC(R, V, ini, fim, agora)
  };
}
function fecharSC(R, V, ini, fim, agora) {
  const saiu = [], espera = [], semHora = []; for (const { z, ...v } of V.values()) {
    const s = R.saida(v.id) || {}, foi = msDe(s.saiu || ''), ref = foi || agora; for (const [i, q] of z) v[i && ref <= i ? 'ok' : 'fora'] += q; Object.assign(v, { plan: msDe(s.t || ''), saiu: foi, nome: s.nome || '' }); if (s.cancel || (!foi && !s.t && v.fim < ini)) continue; if (!foi && s.foi) { if (v.plan >= ini && v.plan < fim) semHora.push(v); } else if (foi) { if (foi >= ini && foi < fim) saiu.push(v); } else espera.push(v); }
  const ord = (a, b) => (b.saiu || b.fim) - (a.saiu || a.fim); return { saiu: saiu.sort(ord), espera: espera.sort(ord), semHora: semHora.sort(ord) };
}
module.exports = { criarHorarios, criarRegras, criarConta, criarContaSC, ehSC, FOLGA, T3, texto, msDe };
