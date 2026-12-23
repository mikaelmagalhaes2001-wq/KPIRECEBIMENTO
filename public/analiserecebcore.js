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
   Medido em 17 a 23/12/2026: nas 107 viagens com o deslacre nos dois, diferença mediana de 1 min.
   Sem o horário em nenhum dos dois o indicador fica "sem registro" e fora do percentual: nada é estimado.
   SOMENTE LEITURA no JMS. Só viagens principais: as secundárias que terminam no CGE vêm sem lacre, chegada e deslacre. */
(function (root) {
  const BASE = '53102', CANCELADA = 5, TOL_SAIDA = 10, MAX_DESCARGA = 180;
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
  function chegada(v) {
    const min = minutos(v.plano, v.chegada);
    return min === null ? { min: null, sit: 'sem' } : { min, sit: min <= 0 ? 'ok' : 'fora' };
  }
  function patio(v) {
    // check-in da planilha igual ao deslacre (ao segundo) é o deslacre copiado: serve de chegada, mas não mede a espera (seria um falso 0 min)
    if (v.chegPlanilha && v.chegada === v.deslacre) return { min: null, sit: 'sem' };
    const min = minutos(v.chegada, v.deslacre);
    return min === null ? { min: null, sit: 'sem' } : { min, sit: ms(v.deslacre) < ms(v.chegada) ? 'inv' : 'med' };
  }
  function descarga(v) {
    const min = minutos(v.deslacre, v.fim);
    if (min === null) return { min: null, sit: 'sem' };
    return { min, sit: ms(v.fim) < ms(v.deslacre) ? 'inv' : min <= MAX_DESCARGA ? 'ok' : 'fora' };
  }

  /** r = linha da lista; paradas = tmsShipmentStopVOList. Devolve null se a viagem sai do CGE ou não para nele */
  function montar(r, paradas) {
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
      if (!((des && patio(t).sit === 'inv') || descarga(t).sit === 'inv')) n = t;
    }
    if (!v.chegada && x.chegada) { // chegada tem de cair entre a saída da origem e o deslacre (já houve check-in da planilha que era o horário planejado, 11 h antes de o caminhão sair)
      const a = ms(x.chegada), sai = ms(n.saida || n.lacre), ate = ms(n.deslacre || n.fim);
      if (!(sai !== null && a < sai) && !(ate !== null && a > ate)) n = Object.assign({}, n, { chegada: x.chegada, chegPlanilha: true });
    }
    if (n === v) return v;
    n.dia = (n.chegada || n.deslacre).slice(0, 10); n.c = chegada(n); n.p = patio(n); n.d = descarga(n); return n;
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
    return montar(r, (d.shipmentDetail || {}).tmsShipmentStopVOList);
  }

  const API = { BASE, TOL_SAIDA, MAX_DESCARGA, agoraBR, minutos, somaDia, saida, chegada, patio, descarga, montar, dataPlanilha, horarios, comPlanilha, completa, resumo, porDia, listar, ler };
  if (typeof module === 'object' && module.exports) module.exports = API;
  root.ANREC = API;
})(typeof window !== 'undefined' ? window : globalThis);
