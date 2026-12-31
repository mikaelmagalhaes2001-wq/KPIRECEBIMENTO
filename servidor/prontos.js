'use strict';
/* KPI RECEBIMENTO e EXPEDIDO E NÃO CHEGOU, lidos pelo servidor (somente leitura). As contas são as das páginas (public/analiserecebcore.js e public/expedido-n5qnad/core.js); aqui só muda quem lê:
   um lê, todos recebem pronto. Antes cada aparelho lia as mesmas viagens no JMS ao abrir a página.
   A página pede "o que mudou desde a última vez" e guarda; o que saiu do JMS (viagem cancelada) vem numa lista à parte. */
const { createHash } = require('node:crypto'), A = require('../public/analiserecebcore.js'), E = require('../public/expedido-n5qnad/core.js'), { linha } = require('./curva.js'), { parte, juntar } = require('./pedacos.js'), VIRGULA = parte(',');
const MIN = 60e3, JUNTAS = 5, IDS_TECHIS = 40, MESES = 3, SEMANA = 7;

const { solto, emPedacos } = require('./passagem.js'), { criarPeriodos } = require('./periodos.js');
/** f em cada item, n por vez. Token recusado para tudo; outro erro conta como falha e segue */
async function emFila(l, n, f) { let i = 0, falhas = 0; await Promise.all(Array.from({ length: Math.min(n, l.length) }, async () => { while (i < l.length) { const x = l[i++]; try { await f(x); } catch (e) { if (e.status === 401) { i = l.length; throw e; } falhas++; } } })); return falhas; }

/** o que as páginas guardam, com a hora em que cada coisa mudou. pesado = cada coisa já fica comprimida (pedacos.js) */
/** as listas de remessas do Expedido são 150 mil linhas, e saca, hora, próxima parada e destino se repetem: 600 mil textos, só 20 mil diferentes (29/12/2026). Cada um fica na memória uma vez só, por viagem */
function semRepetir(v) { if (v && Array.isArray(v.pernas)) { const m = new Map(), um = (t) => { const a = m.get(t); if (a !== undefined) return a; m.set(t, t); return t; }; for (const p of v.pernas) for (const g of p.grupos || []) for (const i of g.itens || []) for (let c = 1; c < i.length; c++) if (typeof i[c] === 'string') i[c] = um(i[c]); } return v; }
function criarBau(relogio, pesado = false) {
  const m = new Map(), idas = new Map(); let ult = 0; const hora = () => (ult = Math.max(relogio(), ult + 1));   // sempre crescente: duas gravações no mesmo instante não se confundem
  return {
    tem: (k) => m.has(k), ler: (k) => (m.get(k) || {}).v, por(k, v) { const t = JSON.stringify(v), s = createHash('sha1').update(t).digest('base64'), a = m.get(k); if (a && a.s === s) return false; m.set(k, { v: pesado ? semRepetir(v) : v, s, em: hora(), z: pesado ? parte(`[${JSON.stringify(k)},${t}]`) : null }); idas.delete(k); return true; },
    ultima: () => ult, tirar(k) { if (m.delete(k)) idas.set(k, hora()); }, chaves: () => [...m.keys()],
    /* passagem.js: tudo o que está guardado, com a hora de cada mudança: a página aberta continua recebendo só o que mudar */
    *sair() { yield { ult, idas }; for (const l of emPedacos(m, 60)) yield { m: l }; },
    entrar(x) { if (x.idas) { ult = x.ult; for (const [k, h] of x.idas) idas.set(k, h); } for (const [k, g] of x.m || []) { if (g.z) g.z.z = solto(g.z.z); if (pesado) semRepetir(g.v); m.set(k, g); } },
    /** as partes comprimidas do que mudou depois de desde, com as vírgulas */
    partes(desde) { const l = []; for (const x of m.values()) if (x.em > desde) { if (l.length) l.push(VIRGULA); l.push(x.z); } return l; },
    /** { agora, m: [[chave, valor]], fora: [chaves] } do que mudou depois de desde, já em texto */
    desde(desde, so = () => true) { let em = desde; const l = []; for (const [k, x] of m) { if (x.em > em) em = Math.max(em, x.em); if (x.em > desde && so(k, x.v)) l.push('[' + JSON.stringify(k) + ',' + JSON.stringify(x.v) + ']'); } const fora = []; for (const [k, h] of idas) if (h > desde) { fora.push(k); em = Math.max(em, h); } return { agora: em, m: '[' + l.join() + ']', fora }; }
  };
}

/** op = { api(consulta, dados) -> data do JMS, techis: { chegadas(ids) } | null, relogio? } */
function criarKpi(op) {
  const agora = op.relogio || Date.now, bau = criarBau(agora), lido = new Map(), meses = {}, tch = new Map(); let curto = { k: '', l: '[]' }, hojeEm = 0, faltas = 0, lidas = [0, 1], listou = false, tcErro = '', tcEm = 0, inteiro = '', semana = [0, 1], tentou = 0, serie = agora().toString(36);   // inteiro: deste dia até hoje está tudo lido; lido: id -> { s: assinatura da linha, em }; tch: id -> quando a Techis respondeu
  const hoje = () => A.diaOp(A.agoraBR(agora())), V = (id) => bau.ler('v:' + id);
  /** a viagem precisa do detalhe de novo? Mudou na lista, ou ainda corre e a última leitura já tem uns minutos */
  function vencida(r, h) {
    const g = lido.get(r.shipmentNo), v = V(r.shipmentNo); if (!g) return true; if (g.s !== linha(r).s) return true; if (v === null) return false; const idade = agora() - g.em;
    if (!v.dia) return idade > 2 * MIN; const dias = (n) => v.dia >= A.somaDia(h, -n);   // a operação corrige horário depois de lançado e a lista do JMS não acusa (28/12/2026: término mudado de 17:08 para 19:15): nenhuma viagem é dada por pronta para sempre
    return idade > (A.completa(v) ? (dias(1) ? 3 * MIN : dias(7) ? 60 * MIN : 24 * 60 * MIN) : dias(1) ? MIN : dias(4) ? 15 * MIN : 6 * 60 * MIN);
  }
  /** lê a faixa de dias de chegada; max = quantas viagens nesta volta. Volta quantas ainda faltam */
  async function faixa(de, ate, max = Infinity, conta = false) {
    const h = hoje(), lista = await A.listar(op.api, de, ate), tem = new Set(lista.map((r) => r.shipmentNo)), a = A.somaDia(de, 1 - A.ANTES), b = A.somaDia(ate, A.DEPOIS - 1);
    for (const k of bau.chaves()) if (k.startsWith('v:')) { const v = bau.ler(k), id = k.slice(2); if (v && v.partida && v.partida.slice(0, 10) >= a && v.partida.slice(0, 10) <= b && !tem.has(id)) { bau.tirar(k); bau.tirar('t:' + id); lido.delete(id); } }   // cancelada no JMS
    const fila = lista.filter((r) => vencida(r, h)), agr = fila.slice(0, max); if (conta) { listou = true; lidas = [0, Math.max(1, agr.length)]; }
    const falhas = await emFila(agr, JUNTAS, async (r) => { const v = await A.ler(op.api, r); if (v) v.em = agora(); const antes = V(r.shipmentNo); if (v && antes && JSON.stringify(Object.assign({}, antes, { em: 0 })) === JSON.stringify(Object.assign({}, v, { em: 0 }))) antes.em = v.em; else bau.por('v:' + r.shipmentNo, v); lido.set(r.shipmentNo, { s: linha(r).s, em: agora() }); if (conta) lidas[0]++; });
    return { faltam: fila.length - agr.length, falhas };
  }
  /** a hora em que o caminhão chegou, pela Techis: de quem chegou de ontem para cá (e quem ainda vem) a cada volta; de quem já terminou, uma vez */
  async function techis(serve) {
    if (!op.techis) return; const t = agora(), ids = []; for (const k of bau.chaves()) if (k.startsWith('v:')) { const v = bau.ler(k); if (!v || !serve(v)) continue; const x = bau.ler('t:' + v.id), em = tch.get(v.id) || 0, novo = !v.dia || v.dia >= A.somaDia(hoje(), -1), velha = !!v.dia && v.dia < A.somaDia(hoje(), -4); if (!x || t - em > (x.fim && x.chegadas.length ? (novo ? 10 : 6 * 60) * MIN : novo ? 45e3 : (velha ? 6 * 60 : 60) * MIN)) ids.push(v.id); }
    try { for (let i = 0; i < ids.length; i += IDS_TECHIS) for (const [id, x] of Object.entries(await op.techis.chegadas(ids.slice(i, i + IDS_TECHIS)))) { const n = { chegadas: x.chegadas, fim: x.fim, achou: x.achou, pos: x.pos }, g = bau.ler('t:' + id); tch.set(id, agora()); if (g && JSON.stringify(Object.assign({}, g, { em: 0 })) === JSON.stringify(Object.assign({}, n, { em: 0 }))) continue; bau.por('t:' + id, Object.assign(n, { em: agora() })); } tcErro = ''; tcEm = agora(); } catch (e) { tcErro = String((e && e.message) || e); }
  }
  const correndo = (v) => { const ontem = A.somaDia(hoje(), -1); return v.dia ? v.dia >= ontem : (v.saida || v.lacre) && (v.saida || v.lacre).slice(0, 10) >= A.somaDia(ontem, 1 - A.ANTES); };
  return {
    /** hoje: a cada volta */
    async volta() { const h = hoje(), r = await faixa(h, h, Infinity, !hojeEm); await techis(correndo); faltas = r.falhas; hojeEm = agora(); return !r.falhas; },
    /** só a semana: é ela que o KPI precisa para abrir */
    async semana() { if (!inteiro) await this.mes(); return !!inteiro; },
    /** aos poucos, do mais novo ao mais velho: a semana (é como o KPI abre) e os três últimos meses. Mês fechado há mais de 10 dias é conferido uma vez por dia */
    async mes() {
      const h = hoje(); if (!inteiro) { const de = A.somaDia(h, -SEMANA), r = await faixa(de, h, 30), l = [...lido.keys()].length; semana = [l, l + r.faltam]; if (r.faltam || (r.falhas && ++tentou < 4)) return false; await techis((v) => v.dia && v.dia >= de); inteiro = de; return false; }
      const ms = Array.from({ length: MESES }, (_, i) => A.somaMes(h.slice(0, 7), -i)); for (const m of Object.keys(meses)) if (!ms.includes(m)) delete meses[m];
      const vence = (m) => { const x = meses[m]; if (!x) return true; const idade = agora() - x.em; return x.falhas ? idade > 5 * MIN : idade > (A.agoraBR(x.em).slice(0, 10) > A.somaDia(A.fimMes(m), 10) ? 24 * 60 : m === ms[0] ? 10 : 6 * 60) * MIN; }, m = ms.find(vence); if (!m) return true;
      const r = await faixa(m + '-01', A.fimMes(m) < h ? A.fimMes(m) : h, 30); if (r.faltam) return false; await techis((v) => v.dia && v.dia.slice(0, 7) === m); meses[m] = { em: agora(), falhas: r.falhas }; if (!r.falhas && m + '-01' < inteiro && A.fimMes(m) >= A.somaDia(inteiro, -1)) inteiro = m + '-01'; return false;
    },
    /** texto JSON para a página: o que mudou depois da marca dela. Marca de antes de o servidor reiniciar não vale: vai tudo */
    ver(marca = {}) { const cheio = marca.serie !== serie || !marca.ate, d = bau.desde(cheio ? 0 : marca.ate), pronta = hojeEm > 0; return `{"serie":"${serie}","cheio":${cheio},"versao":${A.VERSAO},"pronta":${pronta},"em":${hojeEm},"faltas":${faltas},"listou":${listou},"lidas":${JSON.stringify(pronta ? [1, 1] : lidas)},"inteiro":${JSON.stringify(inteiro)},"semana":${JSON.stringify(semana)},"techis":${JSON.stringify({ em: tcEm, erro: op.techis ? tcErro : 'Techis desligada no servidor' })},"meses":${JSON.stringify(meses)},"ate":${d.agora},"m":${pronta ? d.m : '[]'},"fora":${JSON.stringify(d.fora)}}`; },
    /** só o que o Início usa: as viagens de hoje e dos dois dias antes (a chegada da Techis pode mudar o dia) e as que ainda correm. Uns 10 KB em vez dos três meses inteiros */
    leve() {
      const h = hoje(), pronta = hojeEm > 0, k = `${h}|${hojeEm}|${bau.ultima()}`; if (pronta && curto.k !== k) {
        const l = [], de = A.somaDia(h, -2), velha = A.somaDia(h, -A.ANTES - 2); for (const c of bau.chaves()) if (c.startsWith('v:')) { const v = bau.ler(c); if (!v || (v.dia && (v.dia < velha || (v.dia < de && A.completa(v))))) continue; l.push([c, v]); const t = bau.ler('t:' + v.id); if (t) l.push(['t:' + v.id, t]); }
        curto = { k, l: JSON.stringify(l) };
      }
      return `{"versao":${A.VERSAO},"pronta":${pronta},"em":${hojeEm},"faltas":${faltas},"listou":${listou},"lidas":${JSON.stringify(pronta ? [1, 1] : lidas)},"techis":${JSON.stringify({ em: tcEm, erro: op.techis ? tcErro : 'Techis desligada no servidor' })},"leve":${pronta ? curto.l : '[]'}}`;
    },
    *sair() { if (!hojeEm) return; for (const bauX of bau.sair()) yield { bau: bauX }; yield { lido, meses, tch, hojeEm, faltas, listou, tcErro, tcEm, inteiro, semana, tentou, serie }; },   // passagem.js
    entrar(x) { if (x.bau) return bau.entrar(x.bau); for (const [k, v] of x.lido) lido.set(k, v); for (const [k, v] of x.tch) tch.set(k, v); Object.assign(meses, x.meses); ({ hojeEm, faltas, listou, tcErro, tcEm, inteiro, semana, tentou, serie } = x); },
    /** a hora de saída da origem e a resposta da Techis de uma viagem, para a Curva usar a mesma chegada */
    rastro(id) { const v = V(id), t = bau.ler('t:' + id); return { saiu: (v && v.saida) || '', t: t ? { chegadas: t.chegadas, fim: t.fim, pos: t.pos || null } : null }; },
    pronta: () => hojeEm > 0, estado: () => `${hojeEm}|${bau.ultima()}|${JSON.stringify(meses).length}|${inteiro}|${semana}`
  };
}

/** op = { api, chegou(base, lista), bipou(remessa, desde)? -> hora do bipe de descarga no CGE (recebidos.js), planilha() -> Map ID -> { deslacre, fim, chegada, feito }, daTv()? -> Map ID -> [dia, turno] em que a TV conta o veículo (hoje ou ontem), doDia()? -> a conta do dia e os veículos dela (tv.js: diaInteiro), bipesDe()? -> { ID: bipes de descarga da viagem agora }, descendo()? -> IDs dos finalizados no PDA com a descarga em curso, lancados? (lancados.js), relogio? } */
function criarExp(op) {
  const agora = op.relogio || Date.now, bau = criarBau(agora, true), sabe = new Map(), prazo = {}; let ids = [], em = 0, faltas = 0, lidas = [0, 1], listou = false, confere = [0, 0], tv = {}, serie = agora().toString(36), procura = null, ruins = 0, orfas = null, posto = '', tvDe = '', paraTv = () => tv; const curtos = new Map();
  const br = () => E.agoraBR(agora()), api = (c, rota, { q, corpo } = {}) => op.api(c, corpo || q), V = (id) => bau.ler('v:' + id);
  const com = (t, m) => E.comPlanilha(E.daPlanilha(Object.assign({}, t, { enc: 0 }), m.get(t.id.toUpperCase())), br());
  /** c.l = { remessa: hora em que o CGE a lançou como "expedida mas não chegou" } de cada veículo (lancados.js). Refeito quando chega lançamento novo ou uma lista muda */
  function marcar(m) {
    const L = op.lancados; if (!L || !L.versao() || posto === `${L.versao()}|${L.orfas()}|${bau.ultima()}`) return; const vs = ids.filter((id) => V(id)), cargas = new Map(), tinha = new Map(), todos = new Set(ids), CG = E.norm('MG CGE');
    for (const id of vs) {
      const t = com(V(id), m), c = sabe.get(id), r = (c && c.b[CG]) || {}; if (c && c.l) for (const b in c.l) (tinha.get(b) || tinha.set(b, []).get(b)).push([id, c.l[b]]);
      for (const p of t.pernas) if (p.dir === 'chega') for (const g of p.grupos) if (g.deslacre && E.ehCGE(g.destino)) for (const i of g.itens) if (i[2] && L.tem(i[0])) (cargas.get(i[0]) || cargas.set(i[0], []).get(i[0])).push([id, i[2], !(r[i[0]] && r[i[0]][0] === 'c')]);
    }
    const novo = L.donos(cargas, (b, h) => (tinha.get(b) || []).filter((x) => x[1] === h).map((x) => x[0]), todos), desde = L.desde();
    for (const id of vs) {
      let c = sabe.get(id); const antes = (c && c.l) || {}, l = novo.get(id) || {}; for (const b in antes) if (!l[b] && antes[b] < desde) l[b] = antes[b];   // de antes do que a leitura alcança: fica
      const k = Object.keys(l); if (k.length === Object.keys(antes).length && k.every((b) => antes[b] === l[b])) continue; if (!c) { c = { b: {}, em: {} }; sabe.set(id, c); } c.l = l; c.n = (c.n || 0) + 1; bau.por('c:' + id, c);
    }
    posto = `${L.versao()}|${L.orfas()}|${bau.ultima()}`;
  }
  /* os outros dias: periodos.js */
  const outros = criarPeriodos({ api, planilha: op.planilha, chegou: op.chegou, relogio: agora, calma: op.calma, fora: op.fora, com, hoje: { ler: V, sabe, por(id, t, c) { if (t) bau.por('v:' + id, t); if (c) bau.por('c:' + id, c); } } });
  const lanc = () => JSON.stringify(op.lancados ? op.lancados.andamento() : null);
  return {
    async volta() {
      if (!em && procura) return false; const cal = br().slice(0, 10), h = E.diaOp(br()), daTv = new Map(op.daTv ? op.daTv() : []), bipes = op.bipesDe ? op.bipesDe() : {}, desce = new Set(op.descendo ? op.descendo() : []), m = await op.planilha(), lista = await E.listar(api, E.somaDia(cal, -6), cal); for (const v of lista) v.deslPlan = E.deslDaPlanilha(m.get(v.id.toUpperCase()));
      const peso = new Map(lista.map((v) => [v.id, E.prioridade(v, h, h, h) ?? (daTv.has(v.id) ? 3 : null)])), fila = lista.filter((v) => { const t = V(v.id); return peso.get(v.id) !== null && E.precisaReler(t && com(t, m), v, br()); }).sort((a, b) => peso.get(a.id) - peso.get(b.id)), primeiras = fila.filter((v) => peso.get(v.id) < 3).length; ids = lista.map((v) => v.id);
      if (!em) { listou = true; lidas = [0, Math.max(1, primeiras)]; }
      const vivos = new Set(ids); for (const k of bau.chaves()) if (!vivos.has(k.slice(2))) { bau.tirar(k); sabe.delete(k.slice(2)); } for (const k in prazo) if (!vivos.has(k.split('|')[0]) && prazo[k].em < E.somaDia(cal, -8)) delete prazo[k];
      const falhas = await emFila(fila, 3, async (v) => { const t = await E.ler(api, v, V(v.id), br()); if (desce.has(v.id)) t.descendo = true; if (daTv.has(v.id)) { [t.diaTv, t.turnoTv] = daTv.get(v.id); t.q0 = bipes[v.id] || 0; } bau.por('v:' + v.id, t); for (const x of E.linhas([com(t, m)], br())) if (x.sit.fase === 'vencido' && !prazo[x.chave]) prazo[x.chave] = { em: t.lidoEm, itens: x.g.itens }; if (peso.get(v.id) < 3 && !em) lidas[0]++; });
      for (const id of ids) { const t = V(id), [dia, turno] = daTv.get(id) || ['', '']; if (t && (!!t.descendo !== desce.has(id) || (t.diaTv || '') !== dia || (t.turnoTv || '') !== turno)) { const { descendo, diaTv, turnoTv, ...r } = t; bau.por('v:' + id, { ...r, ...(desce.has(id) && { descendo: true }), ...(dia && { diaTv: dia, turnoTv: turno }) }); } }   // finalizada no PDA com os bipes ainda entrando; e o dia dela na TV
      const viagens = ids.map(V).filter(Boolean).map((t) => com(t, m)).map((t) => E.recorte(t, h, h, h)).filter(Boolean);
      // os que a TV conta ontem também são conferidos, depois dos de hoje: ela volta um dia, e o número é o mesmo
      const outras = ids.filter((id) => daTv.has(id)).map(V).filter(Boolean).map((t) => com(t, m)).map((t) => Object.assign(t, { pernas: t.pernas.filter((p) => p.dir === 'chega') }));
      if (op.bipou) for (const t of [...viagens, ...outras]) { const c = sabe.get(t.id); if (c && E.apareceu(t, c, op.bipou)) bau.por('c:' + t.id, c); }
      marcar(m); if (op.lancados && em && !orfas && op.lancados.orfas()) orfas = op.lancados.procurar(op.api).catch(() => {}).finally(() => { orfas = null; });   // as que não estão na lista de nenhum veículo
      const conferir = (l) => E.conferir({ relogio: agora, viagens: l, sabe, vale: () => true, gravar: async (id, c) => { bau.por('c:' + id, c); }, pedir: (base, x) => op.chegou(base, x, em > 0), avancou: (n) => { confere = [n, Math.max(confere[1], n)]; } });   // [quantas faltam procurar, de quantas], como as telas leem
      paraTv = () => { const tira = op.fora ? op.fora() : [], k = em + '|' + bau.ultima() + '|' + tira.join(); if (tvDe === k) return tv; const tirados = new Set(tira.map((x) => String(x).trim().toUpperCase())); const r = {}; for (const id of daTv.keys()) { const v = V(id); if (!v || !vivos.has(id)) continue; const t = E.semExpurgo(E.comConferencia(com(v, m), sabe.get(id)), (x) => tirados.has(x)); if (!t) continue; const p = t.pernas.find((y) => y.dir === 'chega'), c = p && E.conta(t, p, br()); if (c && c.desl && !c.sem) r[id] = [c.falta - c.semVer, c.achadas, c.semVer, c.aberto, v.q0 || 0]; } tv = r; tvDe = k; return tv; };
      // a procura de cada pacote pode levar minutos (veículo que fecha com milhares sem bipe) e anda por trás: a lista de veículos, o KPI e os bipes de hoje seguem no ritmo deles. Numa partida do zero eram 10 mil, e tudo esperava (29/12/2026).
      // Até a primeira acabar, nada é entregue; ela entra na fila do dia de hoje, e as seguintes na de trás
      const procurar = async () => { try { const a = await conferir(viagens); if (!em) em = agora(); confere = [0, 0]; ruins = a + await conferir(outras); } finally { confere = [0, 0]; } };
      if (em) em = agora(); if (!procura) procura = procurar().catch(() => { ruins = 1; }).finally(() => { procura = null; });
      faltas = falhas + ruins; if (!em) { await Promise.race([procura, new Promise((ok) => setImmediate(ok))]); if (!em) return false; } if (!faltas) outros.adiantar(); return !faltas;
    },
    /** dos veículos deslacrados que a TV conta, remessa a remessa: { ID: [expedidos e não chegaram, chegaram por outro bipe, ainda sem resposta do JMS, em descarga, bipes de descarga do veículo quando ele foi lido] }.
        É a mesma conta que esta página mostra, da mesma leitura: a carga de cada veículo se reparte igual em todos os módulos. Quem não está aqui ainda não foi lido */
    paraTv: () => (em ? paraTv() : tv),
    /** os mesmos veículos com as remessas só contadas: a primeira tela, em poucos KB. O que já foi desconsiderado na planilha (op.fora) sai aqui */
    leve(meus = [], de = '', ate = '') {   // meus = os pacotes desconsiderados só naquele aparelho; de, ate = outros dias: vêm os veículos deles e os de hoje, por causa dos alertas
      const p = de && em ? outros.olhar(de, ate) : null; if (de && em && !p) return null;
      const fora = (op.fora ? op.fora() : []).concat(meus), pronta = em > 0, k = `${em}|${bau.ultima()}|${fora.join()}`, qual = meus.join(); let curto = curtos.get(qual) || {}; if (pronta && curto.k !== k) { const s = new Set(fora.map((x) => String(x).trim().toUpperCase())); curto = { k }; curtos.delete(qual); curtos.set(qual, curto); if (curtos.size > 5) curtos.delete(curtos.keys().next().value); curto.l = JSON.stringify(ids.map((id) => V(id) && E.leve(V(id), sabe.get(id), (x) => s.has(x))).filter(Boolean)); }
      const veio = pronta && (!p || p.em > 0), so = p && veio ? outros.leves(p, fora) : [], l = !veio ? '[]' : so.length ? curto.l.slice(0, -1) + (curto.l.length > 2 ? ',' : '') + so.join() + ']' : curto.l, todos = p ? [...new Set([...ids, ...p.ids])] : ids, x = p || { em, faltas, listou, lidas, confere };
      return `{"serie":"${serie}","versao":${E.VERSAO},"pronta":${veio},"em":${p && ate >= E.diaOp(br()) && !p.velho() ? em : x.em},"faltas":${x.faltas},"listou":${x.listou},"lidas":${JSON.stringify(veio ? [1, 1] : x.lidas)},"confere":${JSON.stringify(x.confere)},"lanc":${lanc()},"vivo":${JSON.stringify(veio && op.bipesDe ? op.bipesDe() : {})},"dia":${JSON.stringify((veio && op.doDia && op.doDia()) || null)},"ids":${JSON.stringify(todos)},"leve":${l}}`;
    },
    /** as remessas de um veículo só, para quem abre a lista dele ou o exporta: { m, prazo } */
    um(id) { if (!em) return null; if (!V(id)) { const g = outros.um(id); return g && JSON.stringify({ m: [['v:' + id, g[0]], ...(g[1] ? [['c:' + id, g[1]]] : [])], prazo: {} }); } const c = bau.ler('c:' + id); return JSON.stringify({ m: [['v:' + id, V(id)], ...(c ? [['c:' + id, c]] : [])], prazo: Object.fromEntries(Object.entries(prazo).filter(([k]) => k.split('|')[0] === id)) }); },
    /** em que viagens está esta remessa ou este lote */
    acha(q, de = '', ate = '') { const t = q.toUpperCase(); return JSON.stringify({ ids: em ? ids.filter((id) => { const v = V(id); return v && v.pernas.some((p) => p.grupos.some((g) => g.itens.some((i) => i[0].includes(t) || i[1].includes(t)))); }).concat(de ? outros.acha(t, de, ate).filter((id) => !V(id)) : []) : [] }); },
    /** gzip da resposta, montado com as partes que já estavam comprimidas */
    gz(marca = {}) { const cheio = marca.serie !== serie || !marca.ate, desde = cheio ? 0 : marca.ate, pronta = em > 0, d = bau.desde(desde, () => false); return juntar([parte(`{"serie":"${serie}","cheio":${cheio},"versao":${E.VERSAO},"pronta":${pronta},"em":${em},"faltas":${faltas},"listou":${listou},"lidas":${JSON.stringify(pronta ? [1, 1] : lidas)},"confere":${JSON.stringify(confere)},"lanc":${lanc()},"ids":${JSON.stringify(ids)},"prazo":${pronta ? JSON.stringify(prazo) : '{}'},"ate":${d.agora},"m":[`), ...(pronta ? bau.partes(desde) : []), parte(`],"fora":${JSON.stringify(d.fora)}}`)]); },
    /* passagem.js. sabe e o baú guardam o mesmo objeto da conferência: vai uma vez só */
    *sair() { if (!em) return; for (const x of bau.sair()) yield { bau: x }; yield { sabe: [...sabe.keys()], prazo, ids, em, faltas, listou, tv, serie }; for (const x of outros.sair()) yield { outros: x }; },
    entrar(x) { if (x.bau) return bau.entrar(x.bau); if (x.outros) return outros.entrar(x.outros); for (const id of x.sabe) { const c = bau.ler('c:' + id); if (c) sabe.set(id, c); } Object.assign(prazo, x.prazo); ({ ids, em, faltas, listou, tv, serie } = x); },
    pronta: () => em > 0, estado: () => `${em}|${bau.ultima()}`, periodos: outros.medida
  };
}
module.exports = { criarKpi, criarExp, criarBau };
