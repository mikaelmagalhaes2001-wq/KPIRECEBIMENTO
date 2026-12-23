// Produtividade · CGE: motor. Roda fora da tela (Web Worker) enquanto a página estiver aberta: lê o JMS, calcula e guarda; a tela só desenha.
// Veio do background.js da extensão. Mudou o que uma página não pode fazer: o token chega da tela, a leitura passa pelo servidor
// da página e os números do sorter (rede interna da empresa) vêm da planilha que ele exporta.
importScripts('jms.js', 'guarda.js', 'calculo.js', 'planilha.js');
const DESCARGA = '卸车扫描', CARGA = '装车扫描', ENSAC = '建包扫描';
const TIPO = { d: DESCARGA, c: CARGA, e: ENSAC };
let token = '', recusado = false, lock = false, deNovo = false;
const SEM_TOKEN = 'Falta o token do JMS.', RECUSADO = 'O JMS recusou o token: cole um novo.';
const progresso = (prog) => Guarda.avisar({ prog });
const semProgresso = () => progresso({ fase: '', feito: 0, total: 0 });
function recusar() { if (!recusado) { recusado = true; postMessage({ t: 'recusado' }); } }

// ---------- JMS: leitura de uma faixa ----------
/** f em cada item, n por vez; f pode devolver mais itens para a fila. O primeiro erro para tudo */
const emParalelo = (itens, n, f) => new Promise((ok, no) => {
  const fila = [...itens]; let ativos = 0, parou = false;
  const anda = () => {
    if (!fila.length && !ativos) ok();
    while (!parou && ativos < n && fila.length) { ativos++; f(fila.pop()).then((mais) => { ativos--; if (mais) fila.push(...mais); anda(); }, (e) => { parou = true; no(e); }); }
  };
  anda();
});
const falha = (e) => { if (e instanceof SemSessao) { recusar(); return { erro: RECUSADO }; } return { erro: String((e && e.message) || e).slice(0, 160) }; };
const msDe = (s) => { const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };
async function lerFaixa(tipo, ini, fim) {
  const out = []; let exato = true, total = 0;
  const colher = (d, chaves) => { for (const x of d.records || []) {
    const k = [x.billNo, x.scanDate, x.inputDate, x.dataSource, x.baGunId, x.transferCode, x.belongNo].join('|');
    if (chaves.has(k)) continue; chaves.add(k);
    out.push([String(x.billNo || ''), msDe(x.scanDate), String(x.scanEmp || '').trim().toUpperCase(), String(x.belongNo || ''), String(x.dispatchNetworkName || '').trim().toUpperCase(), String(x.transferCode || '').trim(), String(x.upOrNextStation || '').trim()]);
  } };
  try {
    await emParalelo([[ini, fim]], 6, async ([a, b]) => {
      const pagina = (n) => Jms.pagina(token, Jms.corpo(tipo, diaTxt(a), diaTxt(b - 1000), { current: n }));
      const d = await pagina(1), n = Number(d.total) || 0, seg = Math.round((b - a) / 1000);
      if (n > PAGINA && seg > 1) {                           // não cabe em uma página: divide o tempo, em vez de pedir a página 2
        const passo = Math.ceil(seg / Math.min(seg, Math.max(2, Math.ceil(n / ALVO)))) * 1000, l = [];
        for (let t = a; t < b; t += passo) l.push([t, Math.min(b, t + passo)]);
        return l;
      }
      const chaves = new Set(); colher(d, chaves); total += n;
      for (let volta = 0; n > PAGINA && chaves.size < n && volta < 5; volta++) for (let p = 1; p <= Math.ceil(n / PAGINA); p++) colher(await pagina(p), chaves);   // mais de 100 bipes no mesmo segundo
      if (n > PAGINA ? chaves.size < n : (d.records || []).length < n) exato = false;
    });
    return { r: out, exato, total };
  } catch (e) { return falha(e); }
}

/** só o total da faixa, para saber se chegou bipe depois da leitura */
async function totalFaixa(tipo, ini, fim) {
  try { return { total: Number((await Jms.pagina(token, Jms.corpo(tipo, diaTxt(ini), diaTxt(fim - 1000), { size: 1 }))).total) || 0 }; }
  catch (e) { return falha(e); }
}

async function carregarBloco(k) { if (cache.has(k)) return cache.get(k); const g = await Guarda.ler('b4:' + k); if (g) cache.set(k, g); return g; }

// Lê os blocos que faltam da janela. Para no meio se o usuário escolher outro dia (abortar) ou se acabar o tempo (até).
async function lerBlocos(ini, fim, estado, { abortar, ate = Infinity, mostrar = '', parcial, primeiro = '', tipos = ['d', 'c', 'e'] } = {}) {
  const agora = Date.now(), lista = [];
  for (let t = Math.floor(ini / BLOCO) * BLOCO; t < Math.min(fim, agora); t += BLOCO) for (const ty of tipos) lista.push([ty, t]);
  const busca = [];
  for (const [ty, t] of lista) { const b = await carregarBloco(`${ty}:${t}`); if (!b || (!b.final && agora - b.em >= 20000) || (b.final && b.em < t + BLOCO + TARDE && agora > t + BLOCO + TARDE)) busca.push([ty, t, !!b]); }
  estado.blocos = lista.length; estado.faltam = busca.filter((x) => !x[2]).length;
  if (!busca.length) return;
  if (!token || recusado) { estado.erro = token ? RECUSADO : SEM_TOKEN; return; }
  const vez = (t) => (primeiro && turno(t) === primeiro ? 1 : 0);
  busca.sort((a, b) => vez(b[1]) - vez(a[1]) || b[1] - a[1]);   // primeiro o turno escolhido na tela; depois, do mais novo para o mais antigo
  let feito = 0, idx = 0, parar = false, ultimaParcial = 0;
  const comeco = Date.now(), jaTinha = lista.length - busca.length;
  const barra = () => mostrar && progresso({ fase: mostrar, feito: jaTinha + feito, total: lista.length, lidos: feito, comeco });
  barra();                                           // a barra aparece já no 0%
  const trabalhador = async () => {
    while (!parar && idx < busca.length && Date.now() < ate) {
      if (abortar && await abortar()) { parar = true; estado.interrompido = true; return; }
      const item = busca[idx++]; if (!item) return;          // a outra leitura pode ter pegado o último enquanto esta esperava
      const [ty, t, tinha] = item;
      const antes = cache.get(`${ty}:${t}`);
      if (antes && antes.final && antes.total !== undefined) {   // já lido: só relê se o total mudou
        const c = await totalFaixa(TIPO[ty], t, t + BLOCO);
        if (c.erro) { estado.erro = c.erro; parar = true; return; }
        if (c.total === antes.total) { antes.em = Date.now(); await Guarda.gravar({ [`b4:${ty}:${t}`]: antes }); feito++; barra(); continue; }
      }
      const r = await lerFaixa(TIPO[ty], t, t + BLOCO);
      if (r.erro) { estado.erro = r.erro; parar = true; return; }
      // bloco que veio incompleto é relido (até 3 vezes) antes de fechar; se continuar, o dia mostra o aviso
      const tent = ((cache.get(`${ty}:${t}`) || {}).tent || 0) + (r.exato ? 0 : 1);
      const b = { r: r.r, exato: r.exato, total: r.total, tent, final: Date.now() > t + BLOCO + ATRASO && (r.exato || tent >= 3), em: Date.now() };
      cache.set(`${ty}:${t}`, b);
      if (b.final) await Guarda.gravar({ [`b4:${ty}:${t}`]: b });
      if (!tinha) estado.faltam = Math.max(0, estado.faltam - 1);
      feito++;
      barra();
      if (parcial && (feito === 3 || Date.now() - ultimaParcial > 15000)) { ultimaParcial = Date.now(); await parcial(); }   // números sobem na tela durante a leitura
    }
  };
  await Promise.all([trabalhador(), trabalhador()]);
}

// ---------- PISO AGORA: processado nos últimos dias e sem carregamento depois disso ----------
/* Quem tira do piso: 1) os carregamentos do CGE, já lidos dia a dia; 2) para o que está parado há mais de 3 h, uma consulta por número, que mostra se a
   remessa já foi carregada em outra base (saiu daqui sem bipe). Essa consulta ignora data e base: vem também o carregamento da ORIGEM, antes de a remessa
   chegar aqui. Por isso só vale o que aconteceu depois do processamento. */
const saidas = new Map();                                  // dia -> { b: Map(remessa -> último carregamento), completo }
async function lerSaidas(dia) {
  if (!saidas.has(dia)) { const g = await Guarda.ler('car:' + dia); if (g) saidas.set(dia, { b: new Map(g.b), completo: true }); }
  return saidas.get(dia);
}
async function guardarPend(dia, pend) {
  const velho = await Guarda.ler('pend:' + dia), v4 = velho && velho.v === 4 ? velho : { b: [], fora: [] };
  const visto = new Map(v4.b.map((x) => [x[0], x[4] || 0])), fora = new Map(v4.fora);     // mantém a hora da última conferência e o que já se viu que saiu
  await Guarda.gravar({ ['pend:' + dia]: { v: 4, fora: v4.fora, b: pend.filter((x) => !(fora.get(x[0]) >= x[5])).map((x) => [x[0], x[1], x[2], x[3], visto.get(x[0]) || 0, x[4], x[5]]) } });
}
/** remessa -> último carregamento, em qualquer base */
async function lerCarregados(lista) {
  const ult = new Map(), agora = diaTxt(Date.now());
  try {
    await emParalelo([lista], 1, async (l) => {
      const d = await Jms.pagina(token, Jms.corpo(CARGA, agora.slice(0, 10) + ' 00:00:00', agora, { bilNos: l, billType: 1 }), { vezes: 4, espera: 3000 });   // "sistema ocupado": espera e tenta de novo
      if (Number(d.total) > PAGINA && l.length > 1) { const m = l.length >> 1; return [l.slice(0, m), l.slice(m)]; }
      for (const x of d.records || []) { const b = String(x.billNo), t = msDe(x.scanDate); if (!(ult.get(b) >= t)) ult.set(b, t); }
    });
    return { ult };
  } catch (e) { return falha(e); }
}
async function conferirPiso(hoje, abortar) {
  const dias = Array.from({ length: DIAS_PISO }, (_, i) => somaDia(hoje, -i));
  await Guarda.apagar((await Guarda.chaves('pend:')).filter((k) => !dias.includes(k.slice(5))));
  const listas = {}, faltam = [];
  for (const d of dias) {
    const l = await Guarda.ler('pend:' + d), sd = await lerSaidas(d);
    if (l && l.v === 4) listas[d] = l; if (!listas[d] || !sd || !sd.completo) faltam.push(d);
  }
  for (const d in listas) for (const depois of dias) if (depois > d && saidas.has(depois)) { const m = saidas.get(depois).b; listas[d].b = listas[d].b.filter((x) => !(m.get(x[0]) >= x[6])); }
  const salvar = async () => { const o = { pisoAgora: somarPiso(listas, dias, hoje, faltam) }; for (const d in listas) o['pend:' + d] = listas[d]; await Guarda.gravar(o); };
  await salvar();
  if (faltam.length) return { erro: '' };                  // sem os três dias lidos, a consulta por número gastaria tempo com o que a leitura resolve
  const agora = Date.now(), lotes = [];
  for (const d in listas) { const l = listas[d].b.filter((x) => agora - x[6] > ESPERA_FORA && agora - (x[4] || 0) > RECONFERIR); for (let i = 0; i < l.length; i += LOTE_PISO) lotes.push([d, l.slice(i, i + LOTE_PISO)]); }
  if (!lotes.length) return { erro: '' };
  lotes.sort((a, b) => (a[1][0][4] || 0) - (b[1][0][4] || 0));                       // nunca conferidas primeiro
  const ate = Date.now() + 45000, comeco = Date.now(), fora = new Map(); let feito = 0, idx = 0, erro = '';
  const barra = () => progresso({ fase: 'Conferindo o PISO AGORA no JMS', feito, total: lotes.length, lidos: feito, comeco });
  barra();
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (idx < lotes.length && !erro && Date.now() < ate && !(await abortar())) {
      if (idx >= lotes.length) return;                       // outra consulta pegou o último enquanto esta esperava
      const [, lote] = lotes[idx++], r = await lerCarregados(lote.map((x) => x[0]));
      if (r.erro) { erro = r.erro; return; }
      for (const x of lote) { const t = r.ult.get(x[0]); if (t >= x[6]) fora.set(x[0], t); else x[4] = Date.now(); }
      feito++; barra();
    }
  }));
  for (const d in listas) { const l = listas[d], saiu = l.b.filter((x) => fora.get(x[0]) >= x[6]); if (saiu.length) { l.fora = l.fora.concat(saiu.map((x) => [x[0], fora.get(x[0])])); l.b = l.b.filter((x) => !(fora.get(x[0]) >= x[6])); } }
  await salvar();
  semProgresso();
  return { erro, resta: feito < lotes.length };
}

// ---------- remessas com descarga no dia: não contam de novo como recebidas no dia seguinte ----------
const lerVeio = async (dia) => { const l = await Guarda.ler('veio:' + dia); return l && l.k === chaveTurnos() ? l : null; };
const ANTES = { dia: '', em: 0, set: null };               // a do último dia usado, para não reler a cada ciclo
async function antesDe(dia) {
  const d = somaDia(dia, -1); if (ANTES.dia === d + chaveTurnos()) return ANTES.set;
  const l = await lerVeio(d); if (!l || !l.completo) return undefined;
  Object.assign(ANTES, { dia: d + chaveTurnos(), set: new Set(l.b.map((x) => x[0])) }); return ANTES.set;
}
/** o dia anterior acabou de ser lido: tira do recebido deste dia o que já tinha chegado nele */
async function ajustarRecebido(dia) {
  const l = await lerVeio(dia), antes = await antesDe(dia); if (!l || !antes) return;
  await naFila(async () => { const d = await lerDia(dia); if (!d || d.v !== VERSAO || d.turnosKey !== chaveTurnos() || !d.rec.semAnterior) return; d.rec = recebido(l.b, antes, d.horas, d.rec.conf.bipes); await Guarda.gravar({ ['dia:' + dia]: d }); });
}
/** lê só a descarga do dia anterior ao escolhido, quando ele não vai ser lido inteiro */
async function lerAnterior(dia, opcoes) {
  const [ini, fim] = janelaDia(dia), estado = { erro: '', faltam: 0, blocos: 0 };
  await lerBlocos(ini, fim, estado, { ...opcoes, tipos: ['d'] });
  if (estado.erro || estado.faltam || estado.interrompido) return { erro: estado.erro };
  await Guarda.gravar({ ['veio:' + dia]: { k: chaveTurnos(), completo: true, b: resumir(ini, fim, [], null, '').veio } }); ANTES.dia = '';
  const chaves = []; for (let t = ini; t < fim; t += BLOCO) { cache.delete('d:' + t); chaves.push('b4:d:' + t); }
  await Guarda.apagar(chaves); await ajustarRecebido(somaDia(dia, 1));
  return { erro: '' };
}

// ---------- um dia operacional ----------
const lerDia = (dia) => Guarda.ler('dia:' + dia);
const escolhido = async () => { const c = (await Guarda.ler('cfgJanela')) || {}; return { dia: c.dia || '', turno: /^t[123]$/.test(c.sel) ? c.sel.toUpperCase() : '' }; };
/** números do sorter do dia (os de antes de mudar o início do T3 não servem: a janela do dia é outra) */
const lerSor = async (dia) => { const sc = await Guarda.ler('sor:' + dia); return sc && sc.t3 === TURNOS.t3 ? { de: janelaDia(dia)[0], ate: sc.em, ...sc } : undefined; };
let fila = Promise.resolve();                              // o motor e a planilha do sorter mexem no mesmo dia: um de cada vez
const naFila = (f) => { const r = fila.then(f); fila = r.catch(() => {}); return r; };
const gravarDia = (d) => naFila(async () => Guarda.gravar({ ['dia:' + d.dia]: aplicarSorter(d, await lerSor(d.dia)) }));

/** faltam as listas de um dia recente? (pend e car: PISO AGORA; veio: recebido do dia seguinte) */
const semLista = async (dia) => { const [p, c, v] = [await Guarda.ler('pend:' + dia), await lerSaidas(dia), await lerVeio(dia)]; return !p || p.v !== 4 || !c || !c.completo || (Date.now() > janelaDia(dia)[1] + TARDE + ATRASO && !(v && v.completo)); };

async function processarDia(dia, opcoes) {
  const [ini, fimDia] = janelaDia(dia), agora = Date.now(), fim = Math.min(fimDia, agora);
  if (!(fim > ini)) return { erro: '' };
  const velho = await lerDia(dia);
  const valido = velho && velho.turnosKey === chaveTurnos();
  // dia recente sem as listas que o PISO AGORA usa precisa ser lido (uma vez)
  const recente = dia >= somaDia(diaAtualOp(), -(DIAS_PISO - 1)), faltaPend = recente && await semLista(dia);
  const antigo = valido && velho.v !== VERSAO;             // foi lido com a conta antiga
  if (valido && velho.completo && !faltaPend && !antigo) return { erro: '' };
  const horas = []; for (let h = hCheia(ini); h < fim; h += HORA) horas.push(h);
  const estado = { erro: '', faltam: 0, blocos: 0 }; let antes = await antesDe(dia);
  const parcial = async () => {
    if (valido && velho.completo && !antigo) return;       // não troca um dia fechado por números pela metade, a não ser que ele tenha a conta antiga
    const p = resumir(ini, fim, horas, null, '', antes);
    if (recente) await guardarPend(dia, p.pend); delete p.pend; delete p.veio; delete p.saiu;
    Object.assign(p, { v: VERSAO, falta: faltaPorHora(horas, fim), dia, at: Date.now(), completo: false, turnosKey: chaveTurnos(), aoVivo: fimDia > Date.now(), jms: { erro: estado.erro, faltam: estado.faltam, blocos: estado.blocos, inexatos: p.inexatos } });
    await gravarDia(p);
  };
  if (opcoes.mostrar) progresso({ fase: opcoes.mostrar + ': conectando ao JMS', feito: 0, total: 0 });
  await lerBlocos(ini, fim, estado, { ...opcoes, parcial });
  antes = await antesDe(dia);
  const r = resumir(ini, fim, horas, null, '', antes), { pend, veio, saiu } = r; delete r.pend; delete r.veio; delete r.saiu;
  let fechado = !estado.erro && !estado.faltam && !estado.interrompido && Date.now() > fimDia + TARDE + ATRASO;
  for (let t = ini; fechado && t < fimDia; t += BLOCO) for (const ty of ['d', 'c', 'e']) { const b = cache.get(`${ty}:${t}`); if (!b || !b.final || b.em < t + BLOCO + TARDE) fechado = false; }
  Object.assign(r, { v: VERSAO, falta: faltaPorHora(horas, fim), dia, at: Date.now(), completo: fechado, turnosKey: chaveTurnos(), aoVivo: fimDia > Date.now(), jms: { erro: estado.erro, faltam: estado.faltam, blocos: estado.blocos, inexatos: r.inexatos } });
  // um dia fechado só é trocado por outra leitura completa
  if (!(valido && velho.completo && !fechado) || (antigo && estado.faltam < estado.blocos)) {
    await gravarDia(r);
    if (recente) { await guardarPend(dia, pend); saidas.set(dia, { b: saiu, completo: !estado.erro && !estado.faltam && !estado.interrompido }); }
    if (Date.now() > fimDia) { if (ANTES.dia === dia + chaveTurnos()) ANTES.dia = ''; await Guarda.gravar({ ['veio:' + dia]: { k: chaveTurnos(), completo: fechado, b: veio } }); }
  }
  if (fechado) {
    if (recente) await Guarda.gravar({ ['car:' + dia]: { b: [...saiu] } });
    await ajustarRecebido(somaDia(dia, 1));
    // dia fechado: fica o resumo, os bipes brutos saem (senão 30 dias não cabem)
    const chaves = [];
    for (let t = ini; t < fimDia; t += BLOCO) for (const ty of ['d', 'c', 'e']) { cache.delete(`${ty}:${t}`); chaves.push(`b4:${ty}:${t}`); }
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
  const comHist = !!(await Guarda.ler('cfgHist'));
  let erro = '', continuar = false;
  for (const [dia, rotulo] of [[sel, 'Lendo o dia escolhido'], [hoje === sel ? '' : hoje, sel ? '' : 'Lendo o dia de hoje']]) {
    if (!dia || await mudou()) continue;
    const r = await processarDia(dia, { abortar: mudou, mostrar: rotulo, primeiro });
    erro = erro || r.erro;
  }
  await limpar(hoje, sel);
  semProgresso();
  // histórico
  let prontos = 0, pendente = '';
  for (let n = 1; n <= DIAS_HIST; n++) {
    const d = somaDia(hoje, -n), v = await lerDia(d);
    const lista = n < DIAS_PISO && await semLista(d);
    if (v && v.completo && v.v === VERSAO && v.turnosKey === chaveTurnos() && !lista) prontos++;
    else if (!pendente && (comHist || n < DIAS_PISO) && (lista || Date.now() > janelaDia(d)[1] + TARDE + ATRASO)) pendente = d;   // o dia que acabou agora espera os bipes atrasados
  }
  await Guarda.gravar({ hist: { prontos, total: DIAS_HIST, lendo: pendente, erro } });
  // recebido sem repetição precisa da descarga do dia anterior; os dias recentes já são lidos inteiros
  if (!pendente && !erro) {
    const dia = sel && await lerDia(sel), antes = sel && somaDia(sel, -1);
    if (dia && dia.v === VERSAO && dia.rec.semAnterior && antes <= somaDia(hoje, -DIAS_PISO) && !(await lerVeio(antes) || {}).completo && !(await mudou())) {
    const r = await lerAnterior(antes, { abortar: mudou, mostrar: `Vendo o que já tinha chegado em ${antes.split('-').reverse().join('/')}` }); erro = erro || r.erro; }
  }
  if (!erro) { const r = await conferirPiso(hoje, mudou); erro = r.erro; if (r.resta) continuar = true; }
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
  token({ valor }) { token = valor; recusado = false; ciclo(); },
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
          if (d && d.turnosKey === chaveTurnos()) o['dia:' + dia] = aplicarSorter(d, sc);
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
      o['dia:' + d.dia] = aplicarSorter(d, sc); dias++;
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
  await Guarda.apagar((await Guarda.chaves('b3:')).concat((await Guarda.chaves('b4:')).filter((k) => Number(k.slice(5)) < limite)).concat((await Guarda.chaves('sor:')).filter((k) => k.slice(4) < isoDia(limite))));
})().catch(() => {});
setInterval(ciclo, 30000);
