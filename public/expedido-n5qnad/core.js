'use strict';
/* EXPEDIDO E NÃO CHEGOU. Lógica pura (sem tela). SOMENTE LEITURA no JMS.
   Número = lista "carregado mas não descarregado" (from=1) de cada viagem por origem, a mesma da coluna do JMS.
   CHEGA: o que foi carregado na origem para o CGE e o CGE não registrou.   SAI: o que o CGE carregou e o destino não registrou.
   O que ainda não tem bipe só vira "expedido e não chegou" quando o veículo fecha: descarga concluída, 5 h do deslacre ou, no que CHEGA, ENC lançado
   (pedido de 23/12/2026). Antes disso é "em descarga". Descarga concluída = optUnloadEndTime da parada onde descarrega; sem ele, no CGE, o TÉRMINO DESCARGA da planilha
   CGE Controle de Pátio. A viagem secundária não traz esse término no JMS: no que SAI por ela valem as 5 h.
   A lista do JMS só olha o bipe de descarga feito NAQUELA viagem. Quando o veículo fecha, cada remessa dela é procurada no histórico do JMS (servidor/chegou.js): a que tem outro
   bipe no destino depois do carregamento chegou e conta como recebida (g.achou); a que não tem é "expedido e não chegou". Em 23 e 24/12/2026, 84% da lista tinha chegado.
   LANÇADO (pedido de 30/12/2026): do que não chegou, quanto o destino já registrou no JMS com o bipe de pacote problemático "expedida mas não chegou", e quanto falta lançar. No que CHEGA ele é lido ao vivo, com o veículo de
   cada um (servidor/lancados.js); no que SAI, vem do histórico de cada remessa. O lançamento não prova que faltou: a lançada que chegou é contada à parte (chegouLanc).
   Prazo com aviso e alerta (só no que CHEGA no CGE): 5 h depois do deslacre REGISTRADO no JMS (bipe de descarga não substitui: há bipe solto antes de o caminhão chegar); aviso a partir de 4h30. Não são lidos nomes de pessoas. */
(function (root) {
  const BASE = '53102';
  const VERSAO = 7;   // muda quando a regra muda: o que foi lido com a regra antiga é relido
  const FIM_MUDA = 24 * 3600e3, PRAZO_MIN = 300, AVISO_MIN = 270, CANCELADA = 5;
  const txt = (v) => (v == null || v === 'null' ? '' : String(v).trim());
  const num = (v) => Number(v) || 0;
  const norm = (s) => txt(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const ehCGE = (s) => norm(s) === 'MGCGE';
  const msBR = (s) => { const m = /(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + 3, +m[5], +(m[6] || 0)) : null; };
  const agoraBR = (ms) => new Date((ms === undefined ? Date.now() : ms) - 3 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');
  const somaDia = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  // dia da operação: das 22:00 da véspera às 21:59, com os turnos T3, T1 e T2 (dia.js)
  const { diaOp, TURNOS: HORARIO } = typeof module === 'object' && module.exports ? require('../dia.js') : root.Dia, TURNOS = HORARIO.map(([k, a, z]) => [k, a + ' às ' + z]);
  const turno = (s) => { const m = msBR(s); if (m === null) return ''; const h = Number(agoraBR(m).slice(11, 13)); return h >= 6 && h < 13 ? 'T1' : h >= 13 && h < 22 ? 'T2' : 'T3'; };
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
  async function ler(api, v, antiga, agora) {
    agora = agora || agoraBR();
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
      if (ja && ja.fim && !(msBR(agora) - msBR(ja.fim) < FIM_MUDA)) return ja.fim;   // a operação finaliza de novo quando finalizou cedo: a SHEIN de 29/12/2026 passou de 14:53 para 15:54
      if (v.sec || !desl || !itens.length) return '';
      try { return txt((await parada()).optUnloadEndTime); } catch (_) { return (ja && ja.fim) || ''; }   // sem as paradas valem a planilha e as 5 h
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
      saida: txt(r.actualDepartureTime) || txt(r.plannedDepartureTime), chegada: chegadaDe(r), previsto: txt(r.plannedArrivalTime), pernas, base, completa, lidoEm: agora };
  }

  /** a hora que faz as vezes do deslacre na planilha (x = linha dela): o DESLACRE ou, sem ele, a do término ou do check-in de quem já está FINALIZADO */
  const deslDaPlanilha = (x) => (x ? x.deslacre || (x.fim || x.feito ? x.fim || x.chegada || '' : '') : '');
  /** põe na viagem o que a planilha diz dela: deslacre, término, check-in e se o STATUS é FINALIZADO. Tudo é posto de novo a cada leitura: mudou lá, muda aqui */
  const daPlanilha = (t, x) => { x = x || {}; return Object.assign(t, { deslPlan: x.deslacre || '', fimPlan: x.fim || '', chegPlan: x.chegada || '', feitoPlan: !!x.feito }); };
  /** no que CHEGA, sem deslacre do CGE no JMS vale o DESLACRE da planilha (t.deslPlan, posto pela tela; pedido de 23/12/2026). Antes da saída da origem ou no futuro
      é erro de digitação. Sem deslacre em lugar nenhum, mas finalizada na planilha (a operação às vezes não abre nem encerra a viagem no JMS; pedido de 28/12/2026), vale a hora do término, do check-in
      ou da chegada (semDesl: a tela diz que não há deslacre). Não altera a viagem lida (devolve outra): quando o JMS registrar o deslacre, vale o dele */
  function comPlanilha(t, agora) {
    const ate = msBR(agora || agoraBR()), serve = (h) => { const m = msBR(h); return m !== null && m <= ate && !(m < msBR(t.saida)); }, falta = (p) => p.dir === 'chega' && p.grupos.some((g) => !g.deslacre);
    const d = serve(t.deslPlan) ? t.deslPlan : t.feitoPlan || serve(t.fimPlan) ? [t.fimPlan, t.chegPlan, ...(t.passagem ? [] : [t.chegada, t.previsto])].find(serve) || '' : '';
    if (!d || !t.pernas.some(falta)) return t; const posto = Object.assign({ deslacre: d, deslPlanilha: true }, d !== t.deslPlan && { semDesl: true });
    return Object.assign({}, t, { pernas: t.pernas.map((p) => (!falta(p) ? p : Object.assign({}, p, { grupos: p.grupos.map((g) => (g.deslacre ? g : Object.assign({}, g, posto))) }))) });
  }
  /** viagem sem o que foi desconsiderado: null se a própria viagem está na lista; remessa ou saca da lista sai da falta e do planejado. tem(x) diz se x está na lista */
  const semEles = (l, tem) => { const r = {}; for (const b in l) if (!tem(b)) r[b] = l[b]; return r; };
  function semExpurgo(t, tem) {
    if (tem(t.id)) return null; let mudou = false;
    const pernas = t.pernas.map((p) => {
      let n = 0; const grupos = p.grupos.map((g) => { if (g.leve) return g; const itens = g.itens.filter((i) => !tem(i[0]) && !(i[1] && tem(i[1]))); n += g.itens.length - itens.length; return itens.length === g.itens.length ? g : Object.assign({}, g, { itens }, g.lanc && { lanc: semEles(g.lanc, tem) }); });
      if (!n) return p; mudou = true; return Object.assign({}, p, { grupos, carregado: Math.max(0, p.carregado - n), expurgadas: n });
    });
    return mudou ? Object.assign({}, t, { pernas }) : t;
  }
  /** término da descarga que vale: o do JMS, sempre (há deslacre registrado horas depois da descarga: caso em 23/12/2026) ou, sem ele,
      o da planilha (t.fimPlan, posto pela tela). Ela é digitada: no futuro ou antes do deslacre é erro. O deslacre da comparação é o mais cedo entre o do JMS e o da
      própria planilha, porque o do JMS às vezes é registrado depois da descarga (visto em 22/12/2026).
      STATUS FINALIZADO encerra mesmo sem hora, ou com hora que não combina: feito = encerrada, e a tela diz que falta a hora (28/12/2026) */
  function terminoDe(t, g, agora) {
    const m = msBR(t.fimPlan), d = Math.min(...[g.deslacre, t.deslPlan].map(msBR).filter((x) => x !== null));
    if (g.fim && t.descendo) return { fim: '', cedo: g.fim };   // finalizada no PDA com a descarga em curso (tv: cedoDe): até os bipes pararem, valem as 5 h
    return g.fim ? { fim: g.fim } : m !== null && m >= d && m <= msBR(agora) ? { fim: t.fimPlan, planilha: true } : t.feitoPlan ? { fim: '', planilha: true, feito: true } : { fim: '' };
  }
  // ---------- conferência remessa a remessa ----------
  const LOTE = 240, DE_NOVO = 30 * 60e3, DE_NOVO_VELHA = 6 * 3600e3;
  /** o que ainda precisa ser procurado no histórico: [{ base, l: [[remessa, hora do carregamento]] }]. Só veículo fechado ou em pré-alerta: antes disso falta bipe porque ainda descarrega.
      c = o que já se sabe da viagem: { b: { DESTINO: { remessa: resposta } }, em: { DESTINO: ms } }. Quem chegou não muda mais; quem não chegou é procurado de novo */
  function paraConferir(t, c, ms) {
    const out = [], agora = agoraBR(ms);
    for (const p of t.pernas) for (const g of p.grupos) {
      const s = situacao(t, p, g, agora); if (!g.itens.length || !(s.fechado || s.fase === 'alerta')) continue;
      const k = norm(g.destino), m = (c && c.b[k]) || {}, velha = ms - ((c && c.em[k]) || 0) > (s.min < 1440 ? DE_NOVO : DE_NOVO_VELHA), l = g.itens.filter((i) => { const v = m[i[0]]; return i[2] && (!v || (velha && v[0] !== 'c')); }).map((i) => [i[0], i[2]]);
      if (l.length) out.push({ base: g.destino, l });
    }
    return out;
  }
  /** quem não tinha chegado e acabou de ser bipado na descarga do CGE passa a chegado agora, sem esperar a próxima procura. bipou(remessa, desde) = hora do bipe ou ''. Devolve quantos */
  function apareceu(t, c, bipou) {
    let n = 0; for (const p of t.pernas) for (const g of p.grupos) { const m = ehCGE(g.destino) && c.b[norm(g.destino)]; if (m) for (const i of g.itens) { const v = m[i[0]], h = v && v[0] !== 'c' && i[2] ? bipou(i[0], i[2]) : ''; if (h) { m[i[0]] = ['c', h]; n++; } } }
    if (n) c.n = (c.n || 0) + 1; return n;
  }
  /** procura tudo, em lotes. o = { viagens (sem a conferência), sabe: Map id -> c, pedir(base, l) -> { remessa: resposta }, gravar(id, c), vale(), avancou(falta) }. Devolve quantos lotes falharam */
  async function conferir(o) {
    const fila = [], relogio = o.relogio || Date.now; let falhas = 0; for (const t of o.viagens) for (const { base, l } of paraConferir(t, o.sabe.get(t.id), relogio())) for (let i = 0; i < l.length; i += LOTE) fila.push({ id: t.id, base, l: l.slice(i, i + LOTE) });
    let falta = fila.reduce((n, x) => n + x.l.length, 0); if (falta) o.avancou(falta);
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (fila.length && o.vale()) {
        const x = fila.shift(), k = norm(x.base); let r = null; try { r = await o.pedir(x.base, x.l); } catch (e) { if (e.semSessao) throw e; falhas++; }
        if (r) { const c = o.sabe.get(x.id) || { b: {}, em: {} }; c.b[k] = Object.assign(c.b[k] || {}, r); c.em[k] = relogio(); c.n = (c.n || 0) + 1; o.sabe.set(x.id, c); await o.gravar(x.id, c); }
        o.avancou(falta -= x.l.length);
      }
    }));
    return falhas;
  }
  /** a viagem com a conferência: quem chegou sai de g.itens (o que falta) e vai para g.achou. g.onde = o que se sabe de cada uma. Não altera a viagem lida */
  const partido = new WeakMap(), contado = new WeakMap();   // g.itens -> o que já foi separado e contado: a tela refaz as contas a cada segundo
  function partir(itens, m, n) {
    const x = partido.get(itens); if (x && x.m === m && x.n === n) return x; const achou = [], falta = []; for (const i of itens) { const v = m[i[0]]; (v && v[0] === 'c' ? achou : falta).push(i); }
    const r = { m, n, achou, itens: achou.length ? falta : itens }; partido.set(itens, r); return r;
  }
  function comConferencia(t, c) {
    if (!c || t.leve) return t;
    return Object.assign({}, t, { pernas: t.pernas.map((p) => Object.assign({}, p, { grupos: p.grupos.map((g) => {
      const m = c.b[norm(g.destino)], l = c.l && p.dir === 'chega' && ehCGE(g.destino) && { lanc: c.l }; if (!m) return l ? Object.assign({}, g, l, { ondeN: c.n }) : g; const { achou, itens } = partir(g.itens, m, c.n); return Object.assign({}, g, { itens, achou, onde: m, ondeN: c.n }, l);
    }) })) });
  }
  /** a viagem com as remessas contadas em vez de listadas (uns 300 bytes em vez de centenas de KB): abre a tela na hora, e as listas vêm em seguida. tem(x) = desconsideradas na planilha, que saem da conta aqui, onde a lista está inteira */
  function leve(t, c, tem) {
    const x = semExpurgo(comConferencia(t, c), tem || (() => false)); if (!x) return null;
    return Object.assign({}, x, { leve: true, pernas: x.pernas.map((p) => Object.assign({}, p, { grupos: p.grupos.map((g) => { const { onde, ondeN, lanc, ...r } = g; return Object.assign(r, { itens: g.itens.length, achou: (g.achou || []).length, leve: contar(g) }); }) })) });
  }
  /** do lado da página: as listas voltam com o tamanho certo e sem conteúdo, e todas as contas valem como estão */
  function daLeve(t, vivo) {
    const x = Object.assign({}, t, { pernas: t.pernas.map((p) => Object.assign({}, p, { grupos: p.grupos.map((g) => Object.assign({}, g, { itens: Array(g.itens), achou: Array(g.achou) })) })) }), n = Math.max(0, ((vivo || {})[t.id.toUpperCase()] || 0) - (t.q0 || 0)); if (!n || !t.q0) return x;
    for (const p of x.pernas) if (p.dir === 'chega') for (const g of p.grupos) if (g.itens.length && g.deslacre && !situacao(x, p, g).fechado) g.itens = Array(Math.max(0, g.itens.length - n)); return x;   // ainda em descarga: o que já foi bipado depois desta leitura do veículo (t.q0 = bipes dele naquela hora; vivo = bipes agora) saiu do que falta, como na TV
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
    return Object.assign(f.fim || f.feito ? s('concluido', true) : s(fase, fase === 'vencido'), f, { fase });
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

  /** hora em que a remessa foi lançada como "expedida mas não chegou": a lida ao vivo (g.lanc, do CGE) ou a que o histórico dela mostrou. '' = não foi lançada */
  const lancadaEm = (g, b) => (g.lanc && g.lanc[b]) || ((g.onde && g.onde[b]) || [])[3] || '';
  /** as lançadas deste veículo que a viagem não dá mais como faltando: descarregadas nela mesma. [[remessa, hora do lançamento]] */
  const lancadasFora = (g) => { if (!g.lanc) return []; const na = new Set(); for (const l of [g.itens, g.achou || []]) for (const i of l) na.add(i[0]); return Object.keys(g.lanc).filter((b) => !na.has(b)).map((b) => [b, g.lanc[b]]); };
  /** do que falta: outra = apareceu em outra base; registro = já lançada no JMS; semVer = ainda não procurada. foraLancar = apareceu em outra base e não foi lançada; chegouLanc = lançada, mas chegou; prim e ult = 1º e último lançamento do veículo */
  function contar(g) {
    if (g.leve) return g.leve; const x = contado.get(g.itens); if (x && x.m === g.onde && x.n === g.ondeN && x.l === g.lanc) return x.r;
    const r = { outra: 0, registro: 0, semVer: 0, foraLancar: 0, chegouLanc: 0, prim: '', ult: '' }; for (const i of g.itens) { const v = g.onde && g.onde[i[0]], h = lancadaEm(g, i[0]); if (!v) r.semVer++; else if (v[0] === 'o') { r.outra++; if (!h) r.foraLancar++; } if (h) { r.registro++; if (!r.prim || h < r.prim) r.prim = h; if (h > r.ult) r.ult = h; } }
    if (g.lanc) { let na = 0; for (const i of g.itens) if (g.lanc[i[0]]) na++; for (const b in g.lanc) { const h = g.lanc[b]; r.chegouLanc++; if (!r.prim || h < r.prim) r.prim = h; if (h > r.ult) r.ult = h; } r.chegouLanc -= na; }
    contado.set(g.itens, { m: g.onde, n: g.ondeN, l: g.lanc, r }); return r;
  }
  /** conta de um veículo SÓ com o que já foi deslacrado: carregado = recebido + aberto (em descarga) + falta (expedido e não chegou).
      O resto (sem deslacre) fica em `sem`, fora do carregado e do pendente */
  function conta(t, p, agora) {
    const n = (l) => l.reduce((s, g) => s + g.itens.length, 0), com = p.grupos.filter((g) => g.deslacre);
    const pend = n(com), sem = n(p.grupos) - pend, desl = com.length > 0, falta = n(com.filter((g) => situacao(t, p, g, agora).fechado));
    const carregado = desl ? Math.max(pend, p.carregado - sem) : 0;
    const c = { achadas: 0, outra: 0, registro: 0, semVer: 0, foraLancar: 0, lancAberto: 0, chegouLanc: 0, prim: '', ult: '' };   // achadas = chegaram sem bipe na viagem; do que não chegou: em outra base, já lançadas no JMS e ainda não procuradas; lancAberto = lançadas com o veículo ainda em descarga
    for (const g of com) {
      const x = contar(g), fechou = situacao(t, p, g, agora).fechado; c.achadas += (g.achou || []).length; c.chegouLanc += x.chegouLanc || 0; if (x.prim && (!c.prim || x.prim < c.prim)) c.prim = x.prim; if (x.ult > c.ult) c.ult = x.ult;
      if (fechou) { c.outra += x.outra; c.registro += x.registro; c.semVer += x.semVer; c.foraLancar += x.foraLancar || 0; } else c.lancAberto += x.registro;
    }
    // finalizado = a operação encerrou a descarga em todos os destinos: 'jms' ou, quando só a planilha diz, 'planilha'. cedo = finalizada no PDA com os bipes ainda entrando: segue em descarga
    const fins = com.map((g) => (p.dir === 'sai' ? { fim: g.fim || '' } : terminoDe(t, g, agora || agoraBR()))), finalizado = desl && fins.every((f) => f.fim || f.feito) ? (fins.some((f) => f.planilha) ? 'planilha' : 'jms') : '', fim = fins.map((f) => f.fim || f.cedo || '').sort().pop() || '';
    return { ...c, finalizado, fim, cedo: fins.some((f) => f.cedo), lancar: falta - c.registro, desl, falta, aberto: pend - falta, pend, sem, carregado, recebido: carregado - pend, deslacre: com.map((g) => g.deslacre).sort()[0] || '', deslPlanilha: com.some((g) => g.deslPlanilha), semDesl: com.some((g) => g.semDesl) };
  }

  /** soma de um sentido. carregado, recebido, aberto e falta = só veículos deslacrados; semVeic e transito = ainda sem deslacre */
  function somar(viagens, dir, agora) {
    const s = { viagens: 0, carregado: 0, recebido: 0, aberto: 0, falta: 0, vencido: 0, alerta: 0, prazo: 0, concluido: 0, enc: 0, transito: 0, semVeic: 0, completos: 0, finJms: 0, finPlan: 0, cedo: 0, emDescarga: 0, comFalta: 0, achadas: 0, outra: 0, registro: 0, semVer: 0, lancar: 0, foraLancar: 0, lancAberto: 0, chegouLanc: 0, porLancar: 0, comChegouLanc: 0, ult: '' };   // porLancar e comChegouLanc = quantos veículos
    for (const t of viagens) for (const p of t.pernas) {
      if (p.dir !== dir) continue;
      const c = conta(t, p, agora);
      if (!c.desl) s.semVeic++; else { s.viagens++; if (c.falta) s.comFalta++; else if (c.aberto) s.emDescarga++; else s.completos++; if (c.finalizado === 'jms') s.finJms++; else if (c.finalizado) s.finPlan++; else if (c.cedo && c.aberto) s.cedo++; }
      for (const k of ['achadas', 'outra', 'registro', 'semVer', 'lancar', 'foraLancar', 'lancAberto', 'chegouLanc']) s[k] += c[k]; if (c.lancar) s.porLancar++; if (c.chegouLanc) s.comChegouLanc++; if (c.ult > s.ult) s.ult = c.ult;
      s.carregado += c.carregado; s.recebido += c.recebido; s.aberto += c.aberto; s.falta += c.falta;
      for (const g of p.grupos) { const k = situacao(t, p, g, agora).chave; if (k !== 'ok') s[k] += g.itens.length; }
    }
    return s;
  }

  /** O DIA DO VEÍCULO, neste sentido. No que chega é o mesmo da TV de Recebimento (regras.js: pertence), para nenhum módulo ter outra conta (31/12/2026: a TV previa 261 mil pacotes em 21 veículos e aqui eram 139 mil em 10, porque aqui valia o dia do deslacre):
      descarregado conta no dia em que a descarga terminou; ainda aberto, conta hoje. t.diaTv = o dia que a própria TV deu, posto pelo servidor. Aberto há mais de um dia e fora da TV: fica no dia do deslacre, para o período antigo não perder o veículo.
      No que sai, o dia do primeiro deslacre no destino. '' = ainda sem deslacre */
  function diaDe(t, p, hoje, c = conta(t, p)) {
    if (!c.desl) return ''; const d = diaOp(c.deslacre); if (p.dir === 'sai') return d; if (t.diaTv) return t.diaTv;
    if (c.fim) { const f = diaOp(c.fim); return f > hoje ? hoje : f; } return !c.finalizado && d >= somaDia(hoje, -1) ? hoje : d;
  }

  /** o turno dele: no que chega, o mesmo da TV (quem terminou, no turno do fim); no que sai, o do deslacre no destino */
  const turnoDe = (t, p, c) => (p.dir === 'sai' ? turno(c.deslacre) : t.turnoTv || turno(c.fim || c.deslacre));

  /** UMA regra de "o que é do período" para todas as telas (abas, painel, TV e planilhas), pelo dia do veículo (diaDe) e da operação (22:00 da véspera às 21:59).
      Cada veículo × sentido cai em UM dia só, então os dias somados dão o total do período.
      Sem deslacre: só aparece à parte, se há remessa pendente, o período alcança hoje e a chegada prevista (ou a saída) já é de hoje ou antes.
      Devolve a viagem só com os sentidos do período, ou null. */
  function recorte(t, de, ate, hoje) {
    const ps = t.pernas.filter((p) => {
      const c = conta(t, p); if (c.desl) { const d = diaDe(t, p, hoje, c); return d >= de && d <= ate; }
      return c.sem > 0 && ate >= hoje && diaOp(p.dir === 'chega' ? t.previsto || t.saida : t.saida) <= hoje;
    });
    return !ps.length ? null : ps.length === t.pernas.length ? t : Object.assign({}, t, { pernas: ps });
  }

  /** ordem de leitura, só com o que a lista de viagens já diz (deslacre do destino final) ou, no que chega, com o deslacre da planilha (v.deslPlan):
      0 = chegada deslacrada no período ou hoje; na véspera dele também se lê (2), porque a descarga pode ter terminado já dentro do período; 1 = passa pelo CGE (o deslacre daqui só aparece lendo); 2 = saída deslacrada no período; 3 = o resto (sem deslacre);
      null = deslacrou fora do período e do dia: não muda nenhum número, não precisa ler */
  function prioridade(v, de, ate, hoje) {
    const r = v.r, d = deslacreDe(r), ontem = somaDia(hoje, -1), chega = String(r.endCode) === BASE, sai = String(r.startCode) === BASE;
    if (!d && chega && v.deslPlan) { const dia = diaOp(v.deslPlan); return (dia >= de && dia <= ate) || dia === hoje ? 0 : 3; }
    if (d) {
      const dia = diaOp(d), vespera = chega && dia === somaDia(de, -1); if (dia < de && !vespera && (sai || dia < ontem)) return null;
      if (chega) return (dia >= de && dia <= ate) || dia === hoje ? 0 : dia >= ontem || vespera ? 2 : null;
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
    if (ls.some((x) => x.sit.fase === 'prazo' || x.sit.fase === 'alerta')) return idade >= 1.5;
    if (tem('transito')) return idade >= (t.passagem ? 5 : 15);   // de passagem, o deslacre do CGE só aparece lendo a viagem
    if (ls.every((x) => x.sit.chave === 'ok')) return idade >= (horasSaida < 48 ? 15 : 240);
    return horasSaida < 96 ? idade >= 15 : idade >= 240;
  }

  const API = { VERSAO, BASE, PRAZO_MIN, AVISO_MIN, msBR, agoraBR, somaDia, diaOp, turno, TURNOS, norm, ehCGE, listar, ler, semExpurgo, daPlanilha, deslDaPlanilha, comPlanilha, paraConferir, apareceu, conferir, comConferencia, leve, daLeve, contar, lancadaEm, lancadasFora, situacao, linhas, conta, somar, diaDe, turnoDe, recorte, prioridade, precisaReler };
  if (typeof module === 'object' && module.exports) module.exports = API;
  root.ENC = API;
})(typeof window !== 'undefined' ? window : globalThis);
