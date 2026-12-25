'use strict';
/* EXPEDIDO E NÃO CHEGOU. Lógica pura (sem tela). SOMENTE LEITURA no JMS.
   Número = lista "carregado mas não descarregado" (from=1) de cada viagem por origem, a mesma da coluna do JMS.
   CHEGA: o que foi carregado na origem para o CGE e o CGE não registrou.   SAI: o que o CGE carregou e o destino não registrou.
   O que ainda não tem bipe só vira "expedido e não chegou" quando o veículo fecha: descarga concluída, 5 h do deslacre ou, no que CHEGA, ENC lançado
   (pedido de 23/12/2026). Antes disso é "em descarga". Descarga concluída = optUnloadEndTime da parada onde descarrega; sem ele, no CGE, o TÉRMINO DESCARGA da planilha
   CGE Controle de Pátio. A viagem secundária não traz esse término no JMS: no que SAI por ela valem as 5 h.
   Prazo com aviso e alerta (só no que CHEGA no CGE): 5 h depois do deslacre REGISTRADO no JMS (bipe de descarga não substitui: há bipe solto antes de o caminhão chegar); aviso a partir de 4h30. Não são lidos nomes de pessoas. */
(function (root) {
  const BASE = '53102';
  const VERSAO = 7;   // muda quando a regra muda: o que foi lido com a regra antiga é relido
  const PRAZO_MIN = 300, AVISO_MIN = 270, CANCELADA = 5;
  const txt = (v) => (v == null || v === 'null' ? '' : String(v).trim());
  const num = (v) => Number(v) || 0;
  const norm = (s) => txt(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const ehCGE = (s) => norm(s) === 'MGCGE';
  const msBR = (s) => { const m = /(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + 3, +m[5], +(m[6] || 0)) : null; };
  const agoraBR = (ms) => new Date((ms === undefined ? Date.now() : ms) - 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  const somaDia = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  // dia operacional: das 06:00 às 06:00 do dia seguinte; T1 06-14, T2 14-22, T3 22-06 (a madrugada é do T3 do dia anterior)
  const VIRA = 6;
  const diaOp = (s) => { const m = msBR(s); return m === null ? '' : agoraBR(m - VIRA * 3600e3).slice(0, 10); };
  const TURNOS = [['T1', '06h às 14h'], ['T2', '14h às 22h'], ['T3', '22h às 06h']];
  const turno = (s) => { const m = msBR(s); if (m === null) return ''; const h = Number(agoraBR(m).slice(11, 13)); return h >= 6 && h < 14 ? 'T1' : h >= 14 && h < 22 ? 'T2' : 'T3'; };
  const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

  /** lê uma lista em uma página só (paginando, o JMS repete umas linhas e pula outras); se não couber, divide o período */
  async function periodo(um, de, ate) {
    const d = await um(de, ate), r = (d && d.records) || [];
    if (r.length >= num(d && d.total)) return r;
    if (de === ate) throw new Error('o JMS não entregou a lista inteira de ' + de + ' (' + r.length + ' de ' + d.total + ')');
    const meio = somaDia(de, Math.floor(diasEntre(de, ate) / 2));
    return (await periodo(um, de, meio)).concat(await periodo(um, somaDia(meio, 1), ate));
  }
  /** viagens principais e secundárias que envolvem o CGE, do período (datas AAAA-MM-DD) */
  async function listar(api, de, ate) {
    const faixas = async (um) => { const l = []; for (let a = de; a <= ate; a = somaDia(a, 7)) { const b = somaDia(a, 6); l.push(...await periodo(um, a, b < ate ? b : ate)); } return l; };
    const p = await faixas((a, b) => api('tmsShipment/page', 'monitoringSearch', { q: { current: 1, size: 1000, searchType: 'manage', pointNetworkCode: BASE, startDateTime: a + ' 00:00:00', endDateTime: b + ' 23:59:59' } }));
    const s = await faixas((a, b) => api('tmsBranchTrackingDetail/page', 'brancTaskTrackSearch', { corpo: { current: 1, size: 1000, startDepartureTime: a + ' 00:00:00', endDepartureTime: b + ' 23:59:59', countryId: '1' } }));
    const m = new Map();
    for (const [lista, sec] of [[p, false], [s, true]]) for (const r of lista) {
      const st = Number(r.shipmentState); if (!(st >= 2) || st === CANCELADA) continue;
      m.set(r.shipmentNo, { id: r.shipmentNo, sec, r });
    }
    return [...m.values()];
  }

  const deslacreDe = (r) => txt(r.actualUnlockTime) || txt(r.unlockTime);
  const chegadaDe = (r) => txt(r.actualArrivalTime) || txt(r.appTrackArrivalTime) || txt(r.appArrivalTime);

  /** lê uma viagem: resumo de carga/descarga e a lista "carregado sem descarga" de cada origem */
  async function ler(api, v, antiga) {
    const r = v.r, pre = v.sec ? 'tmsBranchTrackingDetail/' : 'trackingDeatil/', rotaLista = v.sec ? 'brancTaskTrackSearchLoading' : 'monitoringSearchLoading';
    const resumo = await api(pre + 'loading/scan/list', 'monitoringSearchView', { q: { shipmentNo: v.id } });
    const linhas = Array.isArray(resumo) ? resumo : [];
    const cargas = linhas.filter((x) => String(x.loadingTypeName) === '1' && num(x.scanWaybillNum) > 0);
    const descargas = linhas.filter((x) => String(x.loadingTypeName) === '2');
    const sai = String(r.startCode) === BASE, direta = String(r.endCode) === BASE;
    let paradas = null;   // paradas da viagem principal, só quando precisa do deslacre de um ponto do meio
    const lerParadas = async () => {
      if (paradas || v.sec) return paradas || [];
      const d = await api('tmsShipment/traceDetail', 'monitoringSearch', { q: { shipmentNo: v.id } });
      paradas = (((d || {}).shipmentDetail || {}).tmsShipmentStopVOList || []).slice().sort((a, b) => num(a.sortNum) - num(b.sortNum));
      return paradas;
    };
    // o resumo da descarga atrasa no JMS: recebido = planejado - lista de pendentes, nunca o resumo
    const base = {};
    /** quantas remessas carregadas nesta origem têm o CGE como próxima parada (a carga não muda depois da saída: relê só se o total mudar) */
    const paraCge = async (o) => {
      const cod = String(o.scanNetworkCode), total = num(o.scanWaybillNum), a = antiga && antiga.base && antiga.base[cod];
      if (a && a[0] === total) return (base[cod] = a)[1];
      const d = await api(pre + 'loading/scan/page', rotaLista, { q: { current: 1, size: 60000, shipmentNo: v.id, scanNetworkCode: cod } }), l = (d && d.records) || [];
      if (l.length < num(d && d.total)) completa = false;
      return (base[cod] = [total, new Set(l.filter((x) => ehCGE(x.nextStation)).map((x) => txt(x.billCode))).size])[1];
    };
    const lista = async (cod) => {
      const d = await api(pre + 'loading/scan/page', rotaLista, { q: { current: 1, size: 60000, shipmentNo: v.id, scanNetworkCode: cod, from: 1 } });
      const l = (d && d.records) || [];
      const vistos = new Set(), itens = [];
      for (const x of l) { const b = txt(x.billCode); if (b && !vistos.has(b)) { vistos.add(b); itens.push([b, txt(x.packageCode), txt(x.scanTime), txt(x.nextStation), txt(x.destsite)]); } }
      return { itens, completa: l.length >= num(d && d.total) };
    };
    /** término da descarga de um destino. Só está nas paradas: um pedido a mais, até ele aparecer, e só para quem tem remessa sem bipe */
    const termino = async (dir, dest, desl, itens, parada) => {
      const ja = (((antiga && antiga.pernas) || []).find((p) => p.dir === dir) || { grupos: [] }).grupos.find((g) => norm(g.destino) === norm(dest));
      if (ja && ja.fim) return ja.fim;
      if (v.sec || !desl || !itens.length) return '';
      try { return txt((await parada()).optUnloadEndTime); } catch (_) { return ''; }   // sem as paradas valem a planilha e as 5 h
    };
    const pernas = []; let completa = true;

    // ---------- SAI do CGE ----------
    const cargaCge = cargas.filter((x) => String(x.scanNetworkCode) === BASE);
    if (!direta && cargaCge.length) {
      const l = await lista(BASE); completa = completa && l.completa;
      const porDestino = new Map();
      for (const i of l.itens) { const d = ehCGE(i[3]) || !i[3] ? txt(r.endName) : i[3]; (porDestino.get(d) || porDestino.set(d, []).get(d)).push(i); }
      // destinos com descarga registrada entram mesmo sem falta, para o painel
      if (!porDestino.size) porDestino.set(txt(r.endName), []);
      const grupos = [];
      for (const [dest, itens] of porDestino) {
        let desl = ''; const final = norm(dest) === norm(r.endName), parada = async () => (await lerParadas()).find((x) => (final ? String(x.networkCode) === String(r.endCode) : norm(x.networkName) === norm(dest))) || {};
        if (final) desl = deslacreDe(r); else if (!v.sec) desl = txt((await parada()).unlockTime);
        if (!desl) desl = deslacreDe(r);   // parada do meio sem deslacre próprio: vale o deslacre do destino final, que vem depois dela
        grupos.push({ destino: dest, deslacre: desl, fim: await termino('sai', dest, desl, itens, parada), itens });
      }
      pernas.push({ dir: 'sai', origem: cargaCge[0].scanNetworkName || 'MG CGE', carregado: cargaCge.reduce((s, x) => s + num(x.scanWaybillNum), 0), grupos });
    }

    // ---------- CHEGA no CGE ----------
    if (!sai) {
      let desl = '', fim = '', antes = null;
      if (direta) desl = deslacreDe(r);
      else {
        const ps = await lerParadas(); const i = ps.findIndex((p) => String(p.networkCode) === BASE);
        if (i > 0) { antes = new Set(ps.slice(0, i).map((p) => String(p.networkCode))); desl = txt(ps[i].unlockTime); fim = txt(ps[i].optUnloadEndTime); }
      }
      if (direta || antes) {
        const origens = cargas.filter((x) => String(x.scanNetworkCode) !== BASE && (!antes || antes.has(String(x.scanNetworkCode))));
        // para em outra base além do CGE: conta só o que tem o CGE como próxima parada, no planejado e no pendente
        const divide = !direta || descargas.some((x) => String(x.scanNetworkCode) !== BASE);
        const itens = [], nomes = []; const vistos = new Set(); let carregado = 0;
        for (const o of origens) {
          const l = await lista(String(o.scanNetworkCode)); completa = completa && l.completa;
          let n = 0;
          for (const i of l.itens) if ((!divide || ehCGE(i[3])) && !vistos.has(i[0])) { vistos.add(i[0]); itens.push(i); n++; }
          const c = Math.max(n, divide ? await paraCge(o) : num(o.scanWaybillNum)); carregado += c;
          nomes.push({ nome: o.scanNetworkName || String(o.scanNetworkCode), falta: n, carregado: c });
        }
        if (direta) fim = await termino('chega', 'MG CGE', desl || txt(v.deslPlan), itens, async () => (await lerParadas()).find((x) => String(x.networkCode) === BASE) || {});
        if (carregado) {
          const principal = nomes.slice().sort((a, b) => b.falta - a.falta || b.carregado - a.carregado)[0];
          pernas.push({ dir: 'chega', origem: principal.nome, carregado, grupos: [{ destino: 'MG CGE', deslacre: desl, fim, itens }] });
        }
      }
    }
    return { v: VERSAO, deslFinal: deslacreDe(r), passagem: !sai && !direta, id: v.id, sec: v.sec, nome: txt(r.shipmentName) || txt(r.lineName), placa: txt(r.plateNumber), transp: txt(r.carrierName), estado: Number(r.shipmentState),
      saida: txt(r.actualDepartureTime) || txt(r.plannedDepartureTime), chegada: chegadaDe(r), previsto: txt(r.plannedArrivalTime), pernas, base, completa, lidoEm: agoraBR() };
  }

  /** no que CHEGA, sem deslacre do CGE no JMS vale o DESLACRE da planilha (t.deslPlan, posto pela tela; pedido de 23/12/2026). Antes da saída da origem ou no futuro
      é erro de digitação. Não altera a viagem lida (devolve outra): quando o JMS registrar o deslacre, vale o dele */
  function comPlanilha(t, agora) {
    const d = msBR(t.deslPlan), falta = (p) => p.dir === 'chega' && p.grupos.some((g) => !g.deslacre);
    if (d === null || d > msBR(agora || agoraBR()) || d < msBR(t.saida) || !t.pernas.some(falta)) return t;
    return Object.assign({}, t, { pernas: t.pernas.map((p) => (!falta(p) ? p : Object.assign({}, p, { grupos: p.grupos.map((g) => (g.deslacre ? g : Object.assign({}, g, { deslacre: t.deslPlan, deslPlanilha: true }))) }))) });
  }
  /** viagem sem o que foi desconsiderado: null se a própria viagem está na lista; remessa ou saca da lista sai da falta e do planejado. tem(x) diz se x está na lista */
  function semExpurgo(t, tem) {
    if (tem(t.id)) return null; let mudou = false;
    const pernas = t.pernas.map((p) => {
      let n = 0; const grupos = p.grupos.map((g) => { const itens = g.itens.filter((i) => !tem(i[0]) && !(i[1] && tem(i[1]))); n += g.itens.length - itens.length; return itens.length === g.itens.length ? g : Object.assign({}, g, { itens }); });
      if (!n) return p; mudou = true; return Object.assign({}, p, { grupos, carregado: Math.max(0, p.carregado - n), expurgadas: n });
    });
    return mudou ? Object.assign({}, t, { pernas }) : t;
  }
  /** término da descarga que vale: o do JMS, sempre (há deslacre registrado horas depois da descarga: DKGX26122200055 em 23/12/2026) ou, sem ele,
      o da planilha (t.fimPlan, posto pela tela). Ela é digitada: no futuro ou antes do deslacre é erro. O deslacre da comparação é o mais cedo entre o do JMS e o da
      própria planilha, porque o do JMS às vezes é registrado depois da descarga (DKGX26122200186 em 22/12/2026) */
  function terminoDe(t, g, agora) {
    const m = msBR(t.fimPlan), d = Math.min(...[g.deslacre, t.deslPlan].map(msBR).filter((x) => x !== null));
    return g.fim ? { fim: g.fim } : m !== null && m >= d && m <= msBR(agora) ? { fim: t.fimPlan, planilha: true } : { fim: '' };
  }
  /** chave: ok | transito | concluido = descarga concluída com falta, a qualquer hora ; sem conclusão: prazo = em descarga | vencido = passou das 5 h ;
      só no que chega: alerta = passou de 4h30 sem conclusão | enc = ENC já lançado, marcado na tela.
      fechado = o que falta já conta como "expedido e não chegou" ; min = minutos desde o deslacre ;
      fase (só no que chega) = prazo | alerta | vencido, só pelo relógio e até lançar o ENC: é o que move alerta e cronômetro, também no concluído */
  function situacao(t, p, g, agora) {
    agora = agora || agoraBR();
    const d = msBR(g.deslacre), min = d === null ? null : Math.max(0, Math.floor((msBR(agora) - d) / 60000)), s = (chave, fechado) => ({ chave, min, fechado });
    if (!g.itens.length) return s(d === null ? 'transito' : 'ok', d !== null);
    if (min === null) return s('transito', false);
    if (p.dir === 'sai') return Object.assign(g.fim ? s('concluido', true) : min >= PRAZO_MIN ? s('vencido', true) : s('prazo', false), { fim: g.fim || '' });   // a planilha é do pátio do CGE: aqui não vale
    const f = terminoDe(t, g, agora); if (t.enc) return Object.assign(s('enc', true), f);
    const fase = min >= PRAZO_MIN ? 'vencido' : min >= AVISO_MIN ? 'alerta' : 'prazo';
    return Object.assign(f.fim ? s('concluido', true) : s(fase, fase === 'vencido'), f, { fase });
  }

  /** uma linha por veículo × destino. pend = sem bipe de descarga; falta = a parte dele que já é "expedido e não chegou" */
  function linhas(viagens, agora) {
    const l = [];
    for (const t of viagens) for (const p of t.pernas) for (const g of p.grupos) {
      const sit = situacao(t, p, g, agora), pend = g.itens.length;
      l.push({ t, p, g, dir: p.dir, chave: t.id + '|' + p.dir + '|' + norm(g.destino), origem: p.origem, destino: g.destino, pend, falta: sit.fechado ? pend : 0, sit });
    }
    return l;
  }

  /** conta de um veículo SÓ com o que já foi deslacrado: carregado = recebido + aberto (em descarga) + falta (expedido e não chegou).
      O resto (sem deslacre) fica em `sem`, fora do carregado e do pendente */
  function conta(t, p, agora) {
    const n = (l) => l.reduce((s, g) => s + g.itens.length, 0), com = p.grupos.filter((g) => g.deslacre);
    const pend = n(com), sem = n(p.grupos) - pend, desl = com.length > 0, falta = n(com.filter((g) => situacao(t, p, g, agora).fechado));
    const carregado = desl ? Math.max(pend, p.carregado - sem) : 0;
    return { desl, falta, aberto: pend - falta, pend, sem, carregado, recebido: carregado - pend, deslacre: com.map((g) => g.deslacre).sort()[0] || '', deslPlanilha: com.some((g) => g.deslPlanilha) };
  }

  /** soma de um sentido. carregado, recebido, aberto e falta = só veículos deslacrados; semVeic e transito = ainda sem deslacre */
  function somar(viagens, dir, agora) {
    const s = { viagens: 0, carregado: 0, recebido: 0, aberto: 0, falta: 0, vencido: 0, alerta: 0, prazo: 0, concluido: 0, enc: 0, transito: 0, semVeic: 0, completos: 0, emDescarga: 0, comFalta: 0 };
    for (const t of viagens) for (const p of t.pernas) {
      if (p.dir !== dir) continue;
      const c = conta(t, p, agora);
      if (!c.desl) s.semVeic++; else { s.viagens++; if (c.falta) s.comFalta++; else if (c.aberto) s.emDescarga++; else s.completos++; }
      s.carregado += c.carregado; s.recebido += c.recebido; s.aberto += c.aberto; s.falta += c.falta;
      for (const g of p.grupos) { const k = situacao(t, p, g, agora).chave; if (k !== 'ok') s[k] += g.itens.length; }
    }
    return s;
  }

  /** UMA regra de "o que é do período" para todas as telas (abas, painel, TV e planilhas), pelo DESLACRE e pelo dia operacional (06:00 às 06:00).
      Cada veículo × sentido cai em UM dia só (o do primeiro deslacre), então os dias somados dão o total do período.
      Sem deslacre: só aparece à parte, se há remessa pendente, o período alcança hoje e a chegada prevista (ou a saída) já é de hoje ou antes.
      Devolve a viagem só com os sentidos do período, ou null. */
  function recorte(t, de, ate, hoje) {
    const ps = t.pernas.filter((p) => {
      const c = conta(t, p); if (c.desl) { const d = diaOp(c.deslacre); return d >= de && d <= ate; }
      return c.sem > 0 && ate >= hoje && diaOp(p.dir === 'chega' ? t.previsto || t.saida : t.saida) <= hoje;
    });
    return !ps.length ? null : ps.length === t.pernas.length ? t : Object.assign({}, t, { pernas: ps });
  }

  /** ordem de leitura, só com o que a lista de viagens já diz (deslacre do destino final) ou, no que chega, com o deslacre da planilha (v.deslPlan):
      0 = chegada deslacrada no período ou hoje; 1 = passa pelo CGE (o deslacre daqui só aparece lendo); 2 = saída deslacrada no período; 3 = o resto (sem deslacre);
      null = deslacrou fora do período e do dia: não muda nenhum número, não precisa ler */
  function prioridade(v, de, ate, hoje) {
    const r = v.r, d = deslacreDe(r), ontem = somaDia(hoje, -1), chega = String(r.endCode) === BASE, sai = String(r.startCode) === BASE;
    if (!d && chega && v.deslPlan) { const dia = diaOp(v.deslPlan); return (dia >= de && dia <= ate) || dia === hoje ? 0 : 3; }
    if (d) {
      const dia = diaOp(d); if (dia < de && (sai || dia < ontem)) return null;
      if (chega) return (dia >= de && dia <= ate) || dia === hoje ? 0 : dia >= ontem ? 2 : null;
    }
    return !chega && !sai ? 1 : d ? 2 : 3;
  }

  /** a viagem precisa ser relida? O deslacre novo vem na própria lista de viagens, lida em todo ciclo: deslacrou, relê na hora */
  function precisaReler(t, v, agora) {
    if (!t) return true;
    agora = agora || agoraBR();
    const idade = (msBR(agora) - msBR(t.lidoEm)) / 60000;
    if (Number(v.r.shipmentState) !== t.estado || deslacreDe(v.r) !== t.deslFinal) return true;
    const ls = linhas([t], agora);
    if (!ls.length) return idade >= 15;
    const horasSaida = (msBR(agora) - (msBR(t.saida) || msBR(agora))) / 3600e3, tem = (...k) => ls.some((x) => k.includes(x.sit.chave));
    if (ls.some((x) => x.sit.fase === 'prazo' || x.sit.fase === 'alerta')) return idade >= 2.5;
    if (tem('transito')) return idade >= (t.passagem ? 5 : 30);   // de passagem, o deslacre do CGE só aparece lendo a viagem
    if (ls.every((x) => x.sit.chave === 'ok')) return horasSaida < 48 && idade >= 30;
    return horasSaida < 96 ? idade >= 15 : idade >= 240;
  }

  const API = { VERSAO, BASE, PRAZO_MIN, AVISO_MIN, msBR, agoraBR, somaDia, diaOp, turno, TURNOS, norm, ehCGE, listar, ler, semExpurgo, comPlanilha, situacao, linhas, conta, somar, recorte, prioridade, precisaReler };
  if (typeof module === 'object' && module.exports) module.exports = API;
  root.ENC = API;
})(typeof window !== 'undefined' ? window : globalThis);
