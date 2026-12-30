// Produtividade · CGE: motor. Roda fora da tela (Web Worker) enquanto a página estiver aberta: lê o JMS, calcula e guarda; a tela só desenha.
// Veio do background.js da extensão. Mudou o que uma página não pode fazer: a leitura passa pelo servidor da página, com o token do sistema.
// Os números do sorter também são do JMS (Sistema Polar Dia, em /api/sorter); a planilha que ele exporta ficou opcional.
importScripts('/rede.js', 'jms.js', 'guarda.js', 'calculo.js', 'planilha.js');
const JUNTOS = 6, LOTE = 120, DE_NOVO = 15000, RELER = 12000, VOLTAR = 30 * 60e3;   // blocos pedidos ao mesmo tempo; quantos vêm num pedido só, quando o servidor já os tem; de quanto em quanto roda; idade em que o bloco que ainda recebe bipes é perguntado de novo; e a do bloco fechado que o JMS não entregou inteiro
/** dia fechado com algum bloco que o JMS não entregou inteiro: é lido de novo de meia em meia hora, só esses blocos */
const furado = (d) => !!(d && d.completo && d.jms && (d.jms.regra !== REGRA || (d.jms.inexatos > 0 && Date.now() - d.at >= VOLTAR)) && d.dia > somaDia(diaAtualOp(), -DIAS_PISO));
const VALE_SJ = 2 * 60000;            // o oficial do sorter é perguntado de novo a cada 2 minutos, até o JMS fechar o dia
let token = '', recusado = false, lock = false, deNovo = false;
const SEM_TOKEN = 'Falta o token do JMS.', RECUSADO = 'O JMS recusou o token: cole um novo.';
/* O SERVIDOR JÁ CONTOU hoje, ontem, anteontem e o piso (29/12/2026: "quero abrir e já ter os dados prontos"): a página só recebe o resultado, uns 30 KB, em vez de 9 MB de bipes.
   Aqui só se lê bipe de dia mais antigo, de aparelho com horário de turno próprio, ou se o servidor não responder. SRV.dias = os dias que ele entregou inteiros */
const SRV = { marca: {}, dias: new Set(), piso: false, desde: 0 }, ESPERA_SRV = 10 * 60e3;
async function doServidor() {
  const nada = () => { SRV.dias.clear(); SRV.piso = false; SRV.marca = {}; return ''; }; if (chaveTurnos() !== '6-13-22') return nada();
  let j; try { j = await Jms.pronto(token, SRV.marca); } catch (e) { if (e instanceof SemSessao) { falha(e); return 'espera'; } return SRV.dias.size ? '' : nada(); }   // sem resposta agora: fica o que ele já entregou
  if (j.versao !== VERSAO || !j.lendo) return nada(); if (!j.pronta) { SRV.desde = SRV.desde || Date.now(); if (Date.now() - SRV.desde > ESPERA_SRV) return nada(); progresso({ fase: 'O servidor está lendo o dia no JMS', feito: j.lidas[0], total: j.lidas[1], comeco: Date.now(), lidos: 0 }); return 'espera'; }
  SRV.desde = 0; const o = {};
  for (const [k, v] of Object.entries(j.m)) {
    if (k === 'piso') { o.pisoAgora = v; SRV.piso = !v.faltamDias.length; continue; } if (!k.startsWith('dia:')) { o[k] = v; continue; }
    const dia = k.slice(4), t = await lerDia(dia); SRV.dias.delete(dia); if (v.jms.faltam) continue; if (v.rec.semAnterior && t && t.completo && !t.rec.semAnterior) continue;   // este aparelho já o tinha lido com a véspera
    if (!v.rec.semAnterior || !v.completo) SRV.dias.add(dia); const sc = await lerSor(dia); o[k] = sc ? aplicarSorter(v, sc, await lerSj(dia)) : v;
  }
  SRV.marca = { serie: j.serie, ate: j.ate }; o.srv = { em: Date.now() }; await Guarda.gravar(o); return 'ok';
}
const progresso = (prog) => Guarda.avisar({ prog });
const semProgresso = () => progresso({ fase: '', feito: 0, total: 0 });
function recusar() { if (!recusado) { recusado = true; postMessage({ t: 'recusado' }); } }

// ---------- JMS ----------
const falha = (e) => { if (e instanceof SemSessao) { recusar(); return { erro: RECUSADO }; } return { erro: String((e && e.message) || e).slice(0, 160) }; };
const msDe = (s) => { const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };
/** um bloco pelo servidor; total = o que já se tem dele */
const lerBloco = async (ty, t, total = -1) => { try { return await Jms.bloco(token, ty, t, diaTxt(t), total); } catch (e) { return falha(e); } };

async function carregarBloco(k) { if (cache.has(k)) return cache.get(k); const g = await Guarda.ler('b5:' + k); if (g) cache.set(k, g); return g; }

// Lê os blocos que faltam da janela. Para no meio se o usuário escolher outro dia (abortar) ou se acabar o tempo (até).
async function lerBlocos(ini, fim, estado, { abortar, ate = Infinity, mostrar = '', parcial, primeiro = '', tipos = ['d', 'c', 'e'] } = {}) {
  const agora = Date.now(), lista = [];
  for (let t = Math.floor(ini / BLOCO) * BLOCO; t < Math.min(fim, agora); t += BLOCO) for (const ty of tipos) lista.push([ty, t]);
  let busca = [];
  for (const [ty, t] of lista) { const b = await carregarBloco(`${ty}:${t}`); if (!b || (!b.final && agora - b.em >= RELER) || (b.final && b.em < t + BLOCO + TARDE && agora > t + BLOCO + TARDE) || (b.final && !b.exato && agora - b.em >= VOLTAR)) busca.push([ty, t, !!b]); }
  estado.blocos = lista.length; estado.faltam = busca.filter((x) => !x[2]).length;
  if (!busca.length) return;
  if (!token || recusado) { estado.erro = token ? RECUSADO : SEM_TOKEN; return; }
  const vez = (t) => (primeiro && turno(t) === primeiro ? 1 : 0);
  const ordenar = () => busca.sort((a, b) => vez(b[1]) - vez(a[1]) || b[1] - a[1]); ordenar();   // primeiro o turno escolhido na tela; depois, do mais novo para o mais antigo
  let feito = 0, idx = 0, parar = false, ultimaParcial = 0;
  const comeco = Date.now(), jaTinha = lista.length - busca.length;
  const barra = () => mostrar && progresso({ fase: mostrar, feito: jaTinha + feito, total: lista.length, lidos: feito, comeco });
  barra();                                           // a barra aparece já no 0%
  /** guarda na memória o bloco que chegou; grava = o que vai para o aparelho */
  const aceitar = ([ty, t, tinha], r, pedido, grava) => {
    const k = `${ty}:${t}`, antes = cache.get(k); feito++;
    if (r.igual) { antes.em = Date.now(); antes.final = antes.final || pedido > t + BLOCO + ATRASO; if (antes.final) grava['b5:' + k] = antes; return; }   // nada novo
    // bloco que veio incompleto é relido (até 3 vezes) antes de fechar; se continuar, o dia mostra o aviso
    const tent = ((antes || {}).tent || 0) + (r.exato ? 0 : 1), b = { r: r.r, exato: r.exato, total: r.total, tent, final: pedido > t + BLOCO + ATRASO && (r.exato || tent >= 3), em: Date.now() };
    cache.set(k, b); if (b.final) grava['b5:' + k] = b; if (!tinha) estado.faltam = Math.max(0, estado.faltam - 1);
  };
  const sabido = (ty, t) => { const a = cache.get(`${ty}:${t}`); return a && a.exato ? a.total : -1; };
  const mostrarParcial = async (ja) => { if (parcial && (ja || Date.now() - ultimaParcial > 15000)) { ultimaParcial = Date.now(); await parcial(); } };   // números sobem na tela durante a leitura
  // primeiro, em pedidos grandes, o que o servidor já tem pronto; o que ainda recebe bipes fica para ser pedido um a um
  if (busca.length > 2 * JUNTOS) {
    const lotes = [], sobra = []; for (let i = 0; i < busca.length; i += LOTE) lotes.push(busca.slice(i, i + LOTE));
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (!parar && lotes.length && Date.now() < ate) {
        if (abortar && await abortar()) { parar = true; estado.interrompido = true; return; }
        const l = lotes.shift(), pedido = Date.now(), grava = {}; if (!l) return; let r; try { r = await Jms.blocos(token, l.map(([ty, t]) => [ty, t, diaTxt(t), sabido(ty, t)])); } catch (e) { estado.erro = falha(e).erro; parar = true; return; }
        l.forEach((x, i) => { if (r[i]) aceitar(x, r[i], pedido, grava); else sobra.push(x); }); if (Object.keys(grava).length) await Guarda.gravar(grava); barra(); await mostrarParcial(false);
      }
    }));
    busca = sobra.concat(...lotes); ordenar();
  }
  const trabalhador = async () => {
    while (!parar && idx < busca.length && Date.now() < ate) {
      if (abortar && await abortar()) { parar = true; estado.interrompido = true; return; }
      const item = busca[idx++]; if (!item) return;          // a outra leitura pode ter pegado o último enquanto esta esperava
      const [ty, t] = item, pedido = Date.now(), grava = {}, r = await lerBloco(ty, t, sabido(ty, t));
      if (r.erro) { estado.erro = r.erro; parar = true; return; }
      aceitar(item, r, pedido, grava); for (const k in grava) await Guarda.gravar({ [k]: grava[k] }); barra(); if (!r.igual) await mostrarParcial(feito === 3);
    }
  };
  await Promise.all(Array.from({ length: JUNTOS }, trabalhador));
}

// ---------- PISO AGORA: processado e sem carregamento depois disso ----------
/* Quem tira do piso: 1) os carregamentos do CGE (da remessa ou da saca em que ela está), já lidos dia a dia; 2) 12 h depois do processamento, o histórico da remessa em todas as bases, que
   mostra também a que saiu daqui sem bipe de carregamento. Além dos três dias lidos, entram as listas guardadas dos dias anteriores e as candidatas do backlog oficial do JMS, sempre conferidas no histórico. */
const saidas = new Map(), ANTIGAS = '1970-01-01';          // saidas: dia -> { b: Map(remessa -> último carregamento), completo }; ANTIGAS: lista das que não são de um dia guardado
const VALE_OFICIAL = 6 * HORA;
async function lerSaidas(dia) {
  if (!saidas.has(dia)) { const g = await Guarda.ler('car:' + dia); if (g) saidas.set(dia, { b: new Map(g.b), completo: true }); }
  return saidas.get(dia);
}
/** fora: [remessa, saída, tipo do bipe, base, processada em, tipo, saca, destino, conta] */
async function guardarPend(dia, pend) {
  const g = await Guarda.ler('pend:' + dia), v = g && g.v === PEND ? g : { b: [], fora: [] }, tinha = new Map(v.b.filter((x) => x[4]).map((x) => [x[0], x])), fora = new Map(v.fora.map((x) => [x[0], x[1]])), b = [];
  for (const x of pend) { if (fora.get(x[0]) >= x[6]) continue; const t = tinha.get(x[0]); if (t && t[6] === x[6]) { x[4] = t[4]; x[7] = t[7]; } b.push(x); }   // conferência feita vale até a remessa ser processada de novo
  await Guarda.gravar({ ['pend:' + dia]: { v: PEND, fora: v.fora, b } });
}
/** as listas guardadas; as de dia velho demais passam para ANTIGAS */
async function lerListas(hoje) {
  const listas = {}, apagar = [], limite = somaDia(hoje, -DIAS_GUARDA), velhas = [];
  for (const k of (await Guarda.chaves('pend:')).sort()) { const d = k.slice(5), l = await Guarda.ler(k); if (!l || l.v !== PEND || d > hoje) { apagar.push(k); continue; } if (d !== ANTIGAS && d <= limite) { velhas.push(...l.b.filter((x) => x[4])); apagar.push(k); } else listas[d] = l; }
  const a = listas[ANTIGAS] || (listas[ANTIGAS] = { v: PEND, b: [], fora: [] }), tem = new Set(a.b.map((x) => x[0])); a.b = a.b.concat(velhas.filter((x) => !tem.has(x[0]))).filter((x) => !x[6] || Date.now() - x[6] < LARGA);
  if (apagar.length) await Guarda.gravar({ ['pend:' + ANTIGAS]: a }), await Guarda.apagar(apagar); return listas;
}
/** o backlog oficial traz remessas paradas de antes dos dias lidos aqui: as que ainda não estão em lista nenhuma viram candidatas */
async function candidatas(listas) {
  const o = await Guarda.ler('oficial'); if (o && Date.now() - o.em < VALE_OFICIAL) return;
  try {
    const r = await Jms.backlog(token), tem = new Set(); for (const d in listas) for (const x of listas[d].b.concat(listas[d].fora)) tem.add(x[0]);
    for (const [b] of r.b) if (!tem.has(b) && ![...saidas.values()].some((s) => s.b.has(b))) listas[ANTIGAS].b.push([b, 0, 'des', '', 0, '', 0, {}]);
    await Guarda.gravar({ oficial: { em: Date.now(), dia: r.dia, total: r.total } });
  } catch (e) { if (e instanceof SemSessao) throw e; await Guarda.gravar({ oficial: { em: Date.now() - VALE_OFICIAL + 20 * 60000, erro: String(e.message || e).slice(0, 120) } }); }   // sem acesso a esse relatório: o piso segue com o que foi lido
}
/** o histórico mostrou a remessa: devolve true se ela já saiu daqui */
function aplicarFicha(x, f, l) {
  if (!f) { x[4] = Date.now(); return false; } if (!x[5] && f.b) x[5] = f.b;
  if (!x[6]) { const r = f.r || (f.c && [f.c[0], 'des', '', '']); if (!r) return true; Object.assign(x, { 1: msDe(r[0]), 2: r[1], 3: r[2], 6: msDe(r[0]) }); x[7].q = r[3]; }   // candidata do backlog oficial: tudo vem do histórico
  const t = f.s ? msDe(f.s[0]) : 0; if (t && t >= x[6]) { l.fora.push([x[0], t, f.s[1], f.s[2], x[6], x[2], x[3], x[5], (x[7] || {}).q || '']); return true; }
  x[4] = Math.min(f.em, Date.now()); x[7] = { ...x[7], c: f.c ? [msDe(f.c[0]), f.c[1], f.c[2]] : (x[7] || {}).c, f: f.f && [msDe(f.f[0]), f.f[1], f.f[2]], ...(f.p && { p: [f.p[0], msDe(f.p[1]), f.p[2]] }) }; return false;
}
async function conferirPiso(hoje, abortar) {
  const dias = Array.from({ length: DIAS_PISO }, (_, i) => somaDia(hoje, -i)), listas = await lerListas(hoje), faltam = [], sujas = new Set(); let ant = 0;
  for (const d of dias) { const sd = await lerSaidas(d); if (!listas[d] || !sd || !sd.completo) faltam.push(d); }
  const carregadas = () => { for (const d in listas) for (const depois of dias) if (depois > d && saidas.has(depois)) { const m = saidas.get(depois).b, n = listas[d].b.length; listas[d].b = listas[d].b.filter((x) => !x[6] || !(m.get(x[0]) >= x[6] || (x[3] && m.get(x[3]) >= x[6]))); if (listas[d].b.length < n) sujas.add(d); } };
  const salvar = async () => { const o = { pisoAgora: somarPiso(listas, dias, hoje, faltam) }; for (const d of sujas) o['pend:' + d] = listas[d]; sujas.clear(); await Guarda.gravar(o); };
  carregadas(); if (faltam.length) { await salvar(); return { erro: '' }; }   // sem os três dias lidos, a consulta por número gastaria tempo com o que a leitura resolve
  ant = listas[ANTIGAS].b.length; try { await candidatas(listas); } catch (e) { return falha(e); } if (listas[ANTIGAS].b.length > ant) sujas.add(ANTIGAS);
  await salvar(); const agora = Date.now(), l = []; for (const d in listas) for (const x of listas[d].b) if (!recenteDe(x, agora) && agora - x[4] > RECONFERIR) l.push([x, listas[d], d]);
  if (!l.length) return { erro: '' }; l.sort((a, b) => a[0][4] - b[0][4] || a[0][6] - b[0][6]);   // nunca conferidas primeiro, das mais antigas para as mais novas
  const lotes = []; for (let i = 0; i < l.length; i += LOTE_PISO) lotes.push(l.slice(i, i + LOTE_PISO));
  const ate = Date.now() + 45000, comeco = Date.now(), fora = new Set(); let feito = 0, idx = 0, erro = '';
  const barra = () => progresso({ fase: 'Conferindo cada remessa do piso no JMS', feito, total: lotes.length, lidos: feito, comeco });
  barra();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (idx < lotes.length && !erro && Date.now() < ate && !(await abortar())) {
      if (idx >= lotes.length) return;                       // outra consulta pegou o último enquanto esta esperava
      const lote = lotes[idx++]; let r; try { r = await Jms.remessas(token, lote.map(([x]) => x[0])); } catch (e) { erro = falha(e).erro; return; }
      for (const [x, lista, d] of lote) { sujas.add(d); if (aplicarFicha(x, r[x[0]], lista)) fora.add(x); }
      feito++; barra();
    }
  }));
  if (fora.size) for (const d in listas) listas[d].b = listas[d].b.filter((x) => !fora.has(x));
  await salvar(); semProgresso(); return { erro, resta: feito < lotes.length };
}

// ---------- remessas com descarga no dia: não contam de novo como recebidas no dia seguinte ----------
const lerVeio = async (dia) => { const l = await Guarda.ler('veio:' + dia); return l && l.k === chaveTurnos() ? l : null; };
const ANTES = { dia: '', em: 0, set: null };               // a do último dia usado, para não reler a cada ciclo
/** o que já estava no CGE = a lista do servidor (guardada: ele a esquece ao reiniciar) + a descarga do dia anterior, se este aparelho já a leu. Uma das duas basta para contar */
async function antesDe(dia) {
  const v = await daVespera(dia), a = await Guarda.ler('aqui:' + dia), s = a && a.k === chaveTurnos() ? new Set(a.l) : null; if (!v && !s) return undefined;
  return { semAqui: !s, has: (b) => (!!s && s.has(b)) || (!!v && v.has(b)), get: (b) => (v ? v.get(b) : undefined) };
}
async function buscarAqui(dia) {
  if (dia < somaDia(diaAtualOp(), -1) || dia > diaAtualOp()) return;
  try { const r = await Jms.jaEstavam(token, dia); if (r.pronto) await Guarda.gravar({ ['aqui:' + dia]: { k: chaveTurnos(), l: r.l } }); if (r.nomes && Object.keys(r.nomes).length && JSON.stringify(r.nomes) !== JSON.stringify(await Guarda.ler('nomes:' + dia))) await Guarda.gravar({ ['nomes:' + dia]: r.nomes }); } catch (_) { /* fica a última lista */ }
}
async function daVespera(dia) {
  const d = somaDia(dia, -1); if (ANTES.dia === d + chaveTurnos()) return ANTES.set;
  const l = await lerVeio(d); if (!l || !(l.completo || l.lido)) return undefined;   // lido = tudo o que o JMS tem até agora; fecha 1h04 depois das 22h, com os bipes atrasados
  const s = new Map(), um = (t) => { if (!t) return ''; if (!s.has(t)) s.set(t, t); return s.get(t); };   // um texto só para cada veículo e parada: são 200 mil linhas
  Object.assign(ANTES, { dia: d + chaveTurnos(), set: new Map(l.b.map((x) => [x[0], [x[5], um(x[3]), um(x[4])]])) }); return ANTES.set;
}
/** o dia anterior acabou de ser lido: tira do recebido deste dia o que já tinha chegado nele */
async function ajustarRecebido(dia) {
  const l = await lerVeio(dia), antes = await antesDe(dia); if (!l || !antes) return;
  await naFila(async () => { const d = await lerDia(dia); if (!d || d.v !== VERSAO || d.turnosKey !== chaveTurnos() || !d.rec.semAnterior) return; d.rec = recebido(l.b, antes, d.horas, d.rec.conf.bipes); await Guarda.gravar({ ['dia:' + dia]: d }); });
}
/** lê só a descarga do dia anterior ao escolhido: é o que falta para não contar a mesma remessa duas vezes. inteiro = o resto dele ainda vai ser lido (dias do piso): os blocos ficam */
async function lerAnterior(dia, opcoes, inteiro) {
  const [ini, fim] = janelaDia(dia), estado = { erro: '', faltam: 0, blocos: 0 };
  await lerBlocos(ini, fim, estado, { ...opcoes, tipos: ['d'] });
  if (estado.erro || estado.faltam || estado.interrompido) return { erro: estado.erro };
  await Guarda.gravar({ ['veio:' + dia]: { k: chaveTurnos(), completo: !inteiro, lido: true, b: resumir(ini, fim, [], null, '').veio } }); ANTES.dia = '';
  if (inteiro) { await ajustarRecebido(somaDia(dia, 1)); return { erro: '' }; }
  const chaves = []; for (let t = ini; t < fim; t += BLOCO) { cache.delete('d:' + t); chaves.push('b5:d:' + t); }
  await Guarda.apagar(chaves); await ajustarRecebido(somaDia(dia, 1));
  return { erro: '' };
}

// ---------- um dia operacional ----------
const lerDia = (dia) => Guarda.ler('dia:' + dia);
let soHoje = false;   // no Início: a data escolhida outro dia na Produtividade fica guardada, e ele lia aquele dia inteiro antes de hoje (28/12/2026)
const escolhido = async () => { if (soHoje) return { dia: diaAtualOp(), turno: '' }; const c = (await Guarda.ler('cfgJanela')) || {}; return { dia: c.dia || '', turno: /^t[123]$/.test(c.sel) ? c.sel.toUpperCase() : '' }; };
/** números do sorter do dia (os de antes de mudar o início do T3 não servem: a janela do dia é outra) */
const lerSor = async (dia) => { const sc = await Guarda.ler('sor:' + dia); return sc && sc.t3 === TURNOS.t3 ? { de: janelaDia(dia)[0], ate: sc.em, ...sc } : undefined; };
let fila = Promise.resolve();                              // o motor e a planilha do sorter mexem no mesmo dia: um de cada vez
const naFila = (f) => { const r = fila.then(f); fila = r.catch(() => {}); return r; };
const gravarDia = (d) => naFila(async () => Guarda.gravar({ ['dia:' + d.dia]: aplicarSorter(d, await lerSor(d.dia), await lerSj(d.dia)) }));
/** oficial do sorter no JMS, guardado por dia operacional */
const lerSj = async (dia) => { const s = await Guarda.ler('sj:' + dia); return s && s.t3 === TURNOS.t3 ? s : undefined; };
async function buscarSorter(dia) {
  const velho = await lerSj(dia), [ini, fim] = janelaDia(dia); if ((velho && (velho.fechado || Date.now() - velho.lido < (velho.faltaVivo || dia === diaAtualOp() ? 15e3 : VALE_SJ))) || ini > Date.now()) return { erro: '' };
  try {
    const hoje = isoDia(Date.now()), novo = sorterDoJms(dia, await Jms.sorter(token, [...new Set([isoDia(ini), isoDia(fim - 1)])].filter((d) => d <= hoje))); novo.lido = Date.now(); if (velho && velho.v) for (const h in velho.v) if (!novo.v[h] && !novo.h[h]) novo.v[h] = velho.v[h];   // servidor reiniciado: vale o que já se sabia até ele contar de novo
    await Guarda.gravar({ ['sj:' + dia]: novo });
    if (velho && velho.fechado === novo.fechado && JSON.stringify([velho.h, velho.v]) === JSON.stringify([novo.h, novo.v])) return { erro: '' };
    await naFila(async () => { const d = await lerDia(dia); if (d && d.turnosKey === chaveTurnos()) await Guarda.gravar({ ['dia:' + dia]: aplicarSorter(d, await lerSor(dia), novo) }); }); return { erro: '' };
  } catch (e) { return falha(e); }
}

/** faltam as listas de um dia recente? (pend e car: PISO AGORA; veio: recebido do dia seguinte) */
const semLista = async (dia) => { const [p, c, v] = [await Guarda.ler('pend:' + dia), await lerSaidas(dia), await lerVeio(dia)]; return !p || p.v !== PEND || !c || !c.completo || (Date.now() > janelaDia(dia)[1] + TARDE + ATRASO && !(v && v.completo)); };

async function processarDia(dia, opcoes) {
  const [ini, fimDia] = janelaDia(dia), agora = Date.now(), fim = Math.min(fimDia, agora);
  if (!(fim > ini)) return { erro: '' };
  const velho = await lerDia(dia);
  const valido = velho && velho.turnosKey === chaveTurnos();
  // dia recente sem as listas que o PISO AGORA usa precisa ser lido (uma vez)
  const recente = dia >= somaDia(diaAtualOp(), -(DIAS_PISO - 1)), faltaPend = recente && await semLista(dia), guarda = dia > somaDia(diaAtualOp(), -DIAS_GUARDA);
  const antigo = valido && velho.v !== VERSAO;             // foi lido com a conta antiga
  if (valido && velho.completo && !faltaPend && !antigo && !furado(velho)) return { erro: '' };
  const horas = []; for (let h = hCheia(ini); h < fim; h += HORA) horas.push(h);
  const estado = { erro: '', faltam: 0, blocos: 0 }; let antes = await antesDe(dia);
  const parcial = async () => {
    if (valido && velho.completo && !antigo) return;       // não troca um dia fechado por números pela metade, a não ser que ele tenha a conta antiga
    const p = resumir(ini, fim, horas, null, '', antes);
    if (guarda) await guardarPend(dia, p.pend); delete p.pend; delete p.veio; delete p.saiu;
    Object.assign(p, { v: VERSAO, falta: faltaPorHora(horas, fim), dia, at: Date.now(), completo: false, turnosKey: chaveTurnos(), aoVivo: fimDia > Date.now(), jms: { erro: estado.erro, faltam: estado.faltam, blocos: estado.blocos, inexatos: p.inexatos, regra: REGRA } });
    await gravarDia(p);
  };
  if (opcoes.mostrar) progresso({ fase: opcoes.mostrar + ': conectando ao JMS', feito: 0, total: 0 });
  await lerBlocos(ini, fim, estado, { ...opcoes, parcial });
  antes = await antesDe(dia);
  const r = resumir(ini, fim, horas, null, '', antes), { pend, veio, saiu } = r; delete r.pend; delete r.veio; delete r.saiu;
  let fechado = !estado.erro && !estado.faltam && !estado.interrompido && Date.now() > fimDia + TARDE + ATRASO;
  for (let t = ini; fechado && t < fimDia; t += BLOCO) for (const ty of ['d', 'c', 'e']) { const b = cache.get(`${ty}:${t}`); if (!b || !b.final || b.em < t + BLOCO + TARDE) fechado = false; }
  Object.assign(r, { v: VERSAO, falta: faltaPorHora(horas, fim), dia, at: Date.now(), completo: fechado, turnosKey: chaveTurnos(), aoVivo: fimDia > Date.now(), jms: { erro: estado.erro, faltam: estado.faltam, blocos: estado.blocos, inexatos: r.inexatos, regra: REGRA } });
  // um dia fechado só é trocado por outra leitura completa
  if (!(valido && velho.completo && !fechado) || (antigo && estado.faltam < estado.blocos)) {
    await gravarDia(r);
    if (guarda) await guardarPend(dia, pend);
    if (recente) { saidas.set(dia, { b: saiu, completo: !estado.erro && !estado.faltam && !estado.interrompido }); }
    if (Date.now() > fimDia) { if (ANTES.dia === dia + chaveTurnos()) ANTES.dia = ''; await Guarda.gravar({ ['veio:' + dia]: { k: chaveTurnos(), completo: fechado, lido: !estado.erro && !estado.faltam && !estado.interrompido, b: veio } }); }
  }
  if (fechado) {
    if (recente) await Guarda.gravar({ ['car:' + dia]: { b: [...saiu] } });
    await ajustarRecebido(somaDia(dia, 1));
    // dia fechado: fica o resumo, os bipes brutos saem (senão 30 dias não cabem). Só ficam enquanto houver bloco incompleto para ler de novo
    const chaves = []; if (!(r.inexatos && recente))
    for (let t = ini; t < fimDia; t += BLOCO) for (const ty of ['d', 'c', 'e']) { cache.delete(`${ty}:${t}`); chaves.push(`b5:${ty}:${t}`); }
    await Guarda.apagar(chaves);
  }
  return { erro: estado.erro };
}

// Ordem: 1º o dia que o usuário escolheu, 2º o dia de hoje, 3º os 2 dias anteriores (para o PISO AGORA) e, se ligado em Configuração, os últimos 30.
// Só uma aba lê por vez: com a página aberta em duas, a segunda espera a vez e mostra o que a primeira gravou.
async function ciclo() {
  if (lock) { deNovo = true; return; } lock = true; deNovo = false;
  let continuar = false;
  try { await navigator.locks.request('produtividade-cge-motor', { ifAvailable: true }, async (vez) => { if (vez) continuar = await rodada(); }); }
  catch (e) { const erro = String((e && e.message) || e).slice(0, 200); await Guarda.gravar({ hist: { erro } }).catch(() => {}); progresso({ fase: 'Erro: ' + erro, feito: 0, total: 0 }); }
  finally { lock = false; if (continuar || deNovo) setTimeout(ciclo, 1500); }
}
/** listas grandes de dias que não servem mais */
async function limpar(hoje, sel) {
  const velho = somaDia(hoje, -DIAS_PISO), fica = new Set([sel, sel && somaDia(sel, -1)]);
  const sobra = (await Guarda.chaves('car:')).filter((k) => k.slice(4) <= velho);
  for (const k of await Guarda.chaves('veio:')) {
    const d = k.slice(5); if (d >= velho || fica.has(d)) continue;
    const espera = async (x) => { const v = await lerDia(x); return !!(v && v.v === VERSAO && v.rec.semAnterior); };
    if (d < isoDia(Date.now() - (DIAS_HIST + 2) * 24 * HORA) || !(await espera(d) || await espera(somaDia(d, 1)))) sobra.push(k);
  }
  for (const d of saidas.keys()) if (d <= velho) saidas.delete(d);
  await Guarda.apagar(sobra);
}
async function rodada() {
  TURNOS = (await Guarda.ler('cfgTurnos')) || TURNOS;
  if (!token || recusado) { semProgresso(); return false; }
  const { dia: sel, turno: primeiro } = await escolhido(), hoje = diaAtualOp(), mudou = async () => { const e = await escolhido(); return e.dia !== sel || e.turno !== primeiro; };
  const comHist = !!(await Guarda.ler('cfgHist')), srv = await doServidor(); if (srv === 'espera' && (!sel || idadeDe(sel, hoje) < DIAS_PISO)) return false;   // o ciclo volta em instantes: o servidor está lendo
  let erro = '', continuar = false;
  for (const [dia, rotulo] of [[sel, 'Lendo o dia escolhido'], [hoje === sel ? '' : hoje, sel ? '' : 'Lendo o dia de hoje']]) {
    if (!dia || SRV.dias.has(dia) || await mudou()) continue;
    await Promise.all([buscarSorter(dia), buscarAqui(dia)]); const r = await processarDia(dia, { abortar: mudou, mostrar: rotulo, primeiro });
    erro = erro || r.erro;
  }
  await limpar(hoje, sel);
  semProgresso();
  // os dias já lidos recebem o oficial do sorter assim que o JMS fecha
  let pedir = 6; for (const k of (await Guarda.chaves('dia:')).sort().reverse()) { const d = k.slice(4), s = await lerSj(d); if (SRV.dias.has(d) || d === sel || d === hoje || (s && s.fechado)) continue; if (!pedir-- || recusado) break; await buscarSorter(d); }
  // histórico
  let prontos = 0, pendente = '';
  for (let n = 1; n <= DIAS_HIST; n++) {
    const d = somaDia(hoje, -n), v = await lerDia(d);
    const lista = n < DIAS_PISO && !SRV.piso && await semLista(d);
    if (SRV.piso && n < DIAS_PISO) { prontos++; continue; }
    if (v && v.completo && v.v === VERSAO && v.turnosKey === chaveTurnos() && !lista && !furado(v)) prontos++;
    else if (!pendente && (comHist || n < DIAS_PISO) && (lista || Date.now() > janelaDia(d)[1] + TARDE + ATRASO)) pendente = d;   // o dia que acabou agora espera os bipes atrasados
  }
  await Guarda.gravar({ hist: { prontos, total: DIAS_HIST, lendo: pendente, erro } });
  // recebido sem repetição precisa da descarga do dia anterior; os dias recentes já são lidos inteiros
  if (!pendente && !erro) {
    const dia = sel && await lerDia(sel), antes = sel && somaDia(sel, -1);
    if (dia && !SRV.dias.has(sel) && dia.v === VERSAO && dia.rec.semAnterior && antes <= somaDia(hoje, -DIAS_PISO) && !(await lerVeio(antes) || {}).completo && !(await mudou())) {
    const r = await lerAnterior(antes, { abortar: mudou, mostrar: `Vendo o que já tinha chegado em ${antes.split('-').reverse().join('/')}` }); erro = erro || r.erro; }
  }
  // o número do dia na tela só está certo com a descarga da véspera: ela vem antes da conferência do piso e do resto da véspera
  if (!erro && sel && !SRV.dias.has(sel) && !(await mudou())) {
    const d = await lerDia(sel), v = somaDia(sel, -1);
    if (d && d.v === VERSAO && d.rec.semAnterior && v > somaDia(hoje, -DIAS_PISO) && !d.jms.faltam) {
      const r = await lerAnterior(v, { abortar: mudou, ate: Date.now() + 40000, mostrar: `Vendo o que já tinha chegado em ${v.split('-').reverse().join('/')}` }, true); erro = r.erro; if (erro || (await lerDia(sel)).rec.semAnterior) { semProgresso(); return !erro; }
    }
  }
  if (!erro && !SRV.piso) { const r = await conferirPiso(hoje, mudou); erro = r.erro; if (r.resta) continuar = true; }
  if (pendente && !erro && !(await mudou())) {
    const r = await processarDia(pendente, { abortar: mudou, ate: Date.now() + 40000, mostrar: (comHist ? `Histórico (${prontos}/${DIAS_HIST} dias prontos), lendo ` : 'Para o PISO AGORA, lendo ') + pendente.split('-').reverse().join('/') });
    erro = r.erro;
    if (erro) await Guarda.gravar({ hist: { prontos, total: DIAS_HIST, lendo: pendente, erro } });
  }
  if (!pendente || erro) semProgresso();
  return !erro && (continuar || !!pendente || (await mudou()));
}

// ---------- recados da tela ----------
const pedidos = {
  token({ valor, hoje }) { token = valor; soHoje = !!hoje; recusado = false; ciclo(); },
  tick() { ciclo(); },
  /** planilhas do sorter: cada peça vai para o dia operacional dela e entra na hora, sem esperar a leitura do JMS */
  async sorter({ arquivos }) {
    TURNOS = (await Guarda.ler('cfgTurnos')) || TURNOS;
    const dias = new Map(), erros = [];
    for (const arq of arquivos) {
      try {
        const soma = somadorTrace(); if (!(await lerTrace(arq, soma.peca))) throw new Error('a planilha está vazia');
        const n = /(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?!\d)/.exec(arq.name), feito = n ? new Date(+n[1], +n[2] - 1, +n[3], +n[4], +n[5], +n[6]).getTime() : arq.lastModified;
        for (const [dia, novo] of soma.fim(Math.min(feito || Infinity, Date.now()))) await naFila(async () => {
          const sc = juntarSorter(await lerSor(dia), novo), d = await lerDia(dia), o = { ['sor:' + dia]: sc };
          if (d && d.turnosKey === chaveTurnos()) o['dia:' + dia] = aplicarSorter(d, sc, await lerSj(dia));
          await Guarda.gravar(o); const l = Object.values(sc.h), [ini, fim] = janelaDia(dia);
          dias.set(dia, { dia, de: Math.max(ini, sc.de), ate: Math.min(fim, sc.ate), tot: l.reduce((x, y) => x + y.tot, 0), abn: l.reduce((x, y) => x + y.abn, 0) });
        });
      } catch (e) { erros.push(arq.name + ': ' + ((e && e.message) || e)); }
    }
    return { dias: [...dias.values()].sort((a, b) => (a.dia < b.dia ? -1 : 1)), erros };
  },
  /** histórico gravado pela extensão (historico-produtividade.json) ou baixado aqui */
  async importar({ texto }) {
    TURNOS = (await Guarda.ler('cfgTurnos')) || TURNOS;
    let l = null; try { l = JSON.parse(texto); } catch (_) { /* cai na conferência abaixo */ }
    const serve = (d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.dia) && Array.isArray(d.horas) && ['rec', 'car', 'piso', 'prod'].every((c) => d[c] && d[c].horas && d[c].turnos);
    if (!Array.isArray(l) || !l.some(serve)) throw new Error('esse arquivo não é o historico-produtividade.json');
    const o = {}; let dias = 0, outroTurno = 0;
    for (const d of l) {
      if (!serve(d) || !d.completo) continue;                 // dia pela metade não entra
      if (d.turnosKey !== chaveTurnos()) { outroTurno++; continue; }
      const v = await lerDia(d.dia); if (v && v.completo && v.turnosKey === d.turnosKey && (v.sorterOk || !d.sorterOk)) continue;
      const sc = d.sorterOk ? (o['sor:' + d.dia] = sorterDoDia(d)) : await lerSor(d.dia);
      o['dia:' + d.dia] = aplicarSorter(d, sc, await lerSj(d.dia)); dias++;
    }
    if (dias) { await Guarda.gravar(o); ciclo(); }
    return { dias, outroTurno };
  },
  async csv() { const l = await Guarda.varios('dia:'); return { dias: l.length, csv: arqCsv(l), json: JSON.stringify(l) }; }
};
self.onmessage = async ({ data: m }) => {
  try { const r = await pedidos[m.t](m); if (m.id) postMessage({ id: m.id, r }); }
  catch (e) { if (m.id) postMessage({ id: m.id, erro: String((e && e.message) || e) }); else throw e; }
};
// limpeza: blocos lidos por páginas (b3, versão antiga: podem ter perdido bipes), bipes de dias que ficaram pela metade e detalhe do sorter que já saíram dos 30 dias (o resumo do dia fica)
(async () => {
  const limite = Date.now() - (DIAS_HIST + 2) * 24 * HORA;
  await Guarda.apagar((await Guarda.chaves('b3:')).concat(await Guarda.chaves('b4:')).concat((await Guarda.chaves('b5:')).filter((k) => Number(k.slice(5)) < limite)).concat((await Guarda.chaves('sor:')).filter((k) => k.slice(4) < isoDia(limite))).concat((await Guarda.chaves('sj:')).filter((k) => k.slice(3) < isoDia(limite))).concat((await Guarda.chaves('aqui:')).filter((k) => k.slice(5) < isoDia(limite))).concat((await Guarda.chaves('nomes:')).filter((k) => k.slice(6) < somaDia(diaAtualOp(), -DIAS_HIST))));
})().catch(() => {});
setInterval(ciclo, DE_NOVO);
