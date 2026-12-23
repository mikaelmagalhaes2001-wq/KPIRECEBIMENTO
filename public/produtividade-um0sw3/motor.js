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
async function lerFaixa(tipo, ini, fim) {
  const msDe = (s) => { const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0; };
  const chaves = new Set(), out = [];
  const faixa = async (a, b) => {
    const de = diaTxt(a), ate = diaTxt(b - 1000), pagina = (n) => Jms.pagina(token, Jms.corpo(tipo, de, ate, { current: n }));
    const colher = (d) => { for (const x of d.records || []) {
      const k = [x.billNo, x.scanDate, x.inputDate, x.dataSource, x.baGunId, x.transferCode].join('|');
      if (chaves.has(k)) continue; chaves.add(k);
      out.push([String(x.billNo || ''), msDe(x.scanDate), String(x.scanEmp || '').trim().toUpperCase(), String(x.belongNo || ''), String(x.dispatchNetworkName || '').trim().toUpperCase(), String(x.transferCode || '').trim(), String(x.upOrNextStation || '').trim()]);
    } };
    const a1 = await pagina(1);
    // o JMS trava o total em 200.000 (2.000 páginas): faixa que bate no teto é dividida ao meio até o total ficar real
    if (Number(a1.total) >= 200000 && b - a > 2000) { const m = a + Math.floor((b - a) / 2000) * 1000; return (await faixa(a, m)) + (await faixa(m, b)); }
    colher(a1);
    const pags = Number(a1.pages) || 0; let n = 2;
    const um = async () => { while (n <= pags) { const k = n++; colher(await pagina(k)); } };
    await Promise.all(Array.from({ length: 6 }, um));
    return Number(a1.total) || 0;
  };
  try {
    const total = await faixa(ini, fim);
    let exato = chaves.size >= total;
    if (!exato) { const m = ini + (fim - ini) / 2; const t2 = (await faixa(ini, m)) + (await faixa(m, fim)); exato = chaves.size >= Math.min(total, t2) || chaves.size >= t2; }
    return { r: out, exato, total };
  } catch (e) { if (e instanceof SemSessao) { recusar(); return { erro: RECUSADO }; } return { erro: String((e && e.message) || e).slice(0, 160) }; }
}

/** só o total da faixa, para saber se chegou bipe depois da leitura */
async function totalFaixa(tipo, ini, fim) {
  try { return { total: Number((await Jms.pagina(token, Jms.corpo(tipo, diaTxt(ini), diaTxt(fim - 1000), { size: 1 }))).total) || 0 }; }
  catch (e) { if (e instanceof SemSessao) { recusar(); return { erro: RECUSADO }; } return { erro: String((e && e.message) || e).slice(0, 160) }; }
}

async function carregarBloco(k) { if (cache.has(k)) return cache.get(k); const g = await Guarda.ler('b3:' + k); if (g) cache.set(k, g); return g; }

// Lê os blocos que faltam da janela. Para no meio se o usuário escolher outro dia (abortar) ou se acabar o tempo (até).
async function lerBlocos(ini, fim, estado, { abortar, ate = Infinity, mostrar = '', parcial, primeiro = '' } = {}) {
  const agora = Date.now(), lista = [];
  for (let t = Math.floor(ini / BLOCO) * BLOCO; t < Math.min(fim, agora); t += BLOCO) for (const ty of ['d', 'c', 'e']) lista.push([ty, t]);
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
        if (c.total === antes.total) { antes.em = Date.now(); await Guarda.gravar({ [`b3:${ty}:${t}`]: antes }); feito++; barra(); continue; }
      }
      const r = await lerFaixa(TIPO[ty], t, t + BLOCO);
      if (r.erro) { estado.erro = r.erro; parar = true; return; }
      // bloco que veio incompleto é relido (até 3 vezes) antes de fechar; se continuar, o dia mostra o aviso
      const tent = ((cache.get(`${ty}:${t}`) || {}).tent || 0) + (r.exato ? 0 : 1);
      const b = { r: r.r, exato: r.exato, total: r.total, tent, final: Date.now() > t + BLOCO + ATRASO && (r.exato || tent >= 3), em: Date.now() };
      cache.set(`${ty}:${t}`, b);
      if (b.final) await Guarda.gravar({ [`b3:${ty}:${t}`]: b });
      if (!tinha) estado.faltam = Math.max(0, estado.faltam - 1);
      feito++;
      barra();
      if (parcial && (feito === 3 || Date.now() - ultimaParcial > 15000)) { ultimaParcial = Date.now(); await parcial(); }   // números sobem na tela durante a leitura
    }
  };
  await Promise.all([trabalhador(), trabalhador()]);
}

// ---------- PISO AGORA: processado nos últimos dias e ainda sem bipe de carregamento até este momento ----------
async function guardarPend(dia, pend) {
  const velho = await Guarda.ler('pend:' + dia);
  const visto = new Map(((velho && velho.b) || []).map((x) => [x[0], x[4] || 0]));     // mantém a hora da última conferência
  await Guarda.gravar({ ['pend:' + dia]: { v: 3, b: pend.map((x) => [x[0], x[1], x[2], x[3], visto.get(x[0]) || 0, x[4]]) } });
}
async function lerCarregados(lista, ini, fim) {
  const pagina = (n) => Jms.pagina(token, Jms.corpo(CARGA, diaTxt(ini), diaTxt(fim), { current: n, sortName: 'scanDate', sortOrder: 'asc', bilNos: lista, billType: 1 }), { vezes: 4, espera: 3000 });   // "sistema ocupado": espera e tenta de novo
  try {
    const achou = new Set(), colher = (d) => (d.records || []).forEach((x) => achou.add(String(x.billNo)));
    const a = await pagina(1); colher(a);
    const pags = Number(a.pages) || 0; let n = 2;
    await Promise.all(Array.from({ length: 4 }, async () => { while (n <= pags) colher(await pagina(n++)); }));
    return { achou: [...achou] };
  } catch (e) { if (e instanceof SemSessao) { recusar(); return { erro: RECUSADO }; } return { erro: String((e && e.message) || e).slice(0, 160) }; }
}
async function conferirPiso(hoje, abortar) {
  const dias = Array.from({ length: DIAS_PISO }, (_, i) => somaDia(hoje, -i));
  await Guarda.apagar((await Guarda.chaves('pend:')).filter((k) => !dias.includes(k.slice(5))));
  const listas = {}; for (const d of dias) { const l = await Guarda.ler('pend:' + d); if (l) listas[d] = l; }
  const salvar = async () => { const o = { pisoAgora: somarPiso(listas, dias, hoje) }; for (const d in listas) o['pend:' + d] = listas[d]; await Guarda.gravar(o); };
  const agora = Date.now(), fila = [];
  for (const d in listas) { const l = listas[d].b.filter((x) => agora - (x[4] || 0) > RECONFERIR); for (let i = 0; i < l.length; i += LOTE_PISO) fila.push([d, l.slice(i, i + LOTE_PISO)]); }
  fila.sort((a, b) => (a[1][0][4] || 0) - (b[1][0][4] || 0));                       // nunca conferidas primeiro
  await salvar();
  if (!fila.length) return { erro: '' };
  const ate = Date.now() + 45000, comeco = Date.now(); let feito = 0, erro = '';
  const barra = () => progresso({ fase: 'Conferindo o PISO AGORA no JMS', feito, total: fila.length, lidos: feito, comeco });
  barra();
  while (feito < fila.length && Date.now() < ate && !(await abortar())) {
    const [d, lote] = fila[feito], r = await lerCarregados(lote.map((x) => x[0]), janelaDia(d)[0], Date.now());
    if (r.erro) { erro = r.erro; break; }
    const saiu = new Set(r.achou), noLote = new Set(lote.map((x) => x[0])), hora = Date.now();
    listas[d].b = listas[d].b.filter((x) => !saiu.has(x[0])); listas[d].b.forEach((x) => { if (noLote.has(x[0])) x[4] = hora; });
    feito++; barra();
    if (feito % 5 === 0) await salvar();
  }
  await salvar();
  semProgresso();
  return { erro, resta: feito < fila.length };
}

// ---------- um dia operacional ----------
const lerDia = (dia) => Guarda.ler('dia:' + dia);
const escolhido = async () => { const c = (await Guarda.ler('cfgJanela')) || {}; return { dia: c.dia || '', turno: /^t[123]$/.test(c.sel) ? c.sel.toUpperCase() : '' }; };
/** números do sorter do dia (os de antes de mudar o início do T3 não servem: a janela do dia é outra) */
const lerSor = async (dia) => { const sc = await Guarda.ler('sor:' + dia); return sc && sc.t3 === TURNOS.t3 ? { de: janelaDia(dia)[0], ate: sc.em, ...sc } : undefined; };
let fila = Promise.resolve();                              // o motor e a planilha do sorter mexem no mesmo dia: um de cada vez
const naFila = (f) => { const r = fila.then(f); fila = r.catch(() => {}); return r; };
const gravarDia = (d) => naFila(async () => Guarda.gravar({ ['dia:' + d.dia]: aplicarSorter(d, await lerSor(d.dia)) }));

async function processarDia(dia, opcoes) {
  const [ini, fimDia] = janelaDia(dia), agora = Date.now(), fim = Math.min(fimDia, agora);
  if (!(fim > ini)) return { erro: '' };
  const velho = await lerDia(dia);
  const valido = velho && velho.turnosKey === chaveTurnos();
  // dia recente sem a lista de candidatas ao "piso agora" precisa ser lido (uma vez)
  const faltaPend = dia >= somaDia(diaAtualOp(), -(DIAS_PISO - 1)) && ((await Guarda.ler('pend:' + dia)) || {}).v !== 3;
  const antigo = opcoes.escolhido && valido && velho.v !== VERSAO;           // dia escolhido que foi lido com a conta antiga
  if (valido && velho.completo && !faltaPend && !antigo) return { erro: '' };
  const horas = []; for (let h = hCheia(ini); h < fim; h += HORA) horas.push(h);
  const estado = { erro: '', faltam: 0, blocos: 0 };
  const parcial = async () => {
    if (valido && velho.completo) return;                  // não troca um dia fechado por números pela metade
    const p = resumir(ini, fim, horas, null, '');
    await guardarPend(dia, p.pend); delete p.pend;
    Object.assign(p, { v: VERSAO, falta: faltaPorHora(horas, fim), dia, at: Date.now(), completo: false, turnosKey: chaveTurnos(), aoVivo: fimDia > Date.now(), jms: { erro: estado.erro, faltam: estado.faltam, blocos: estado.blocos, inexatos: p.inexatos } });
    await gravarDia(p);
  };
  if (opcoes.mostrar) progresso({ fase: opcoes.mostrar + ': conectando ao JMS', feito: 0, total: 0 });
  await lerBlocos(ini, fim, estado, { ...opcoes, parcial });
  const r = resumir(ini, fim, horas, null, '');
  const pend = r.pend; delete r.pend;
  let fechado = !estado.erro && !estado.faltam && !estado.interrompido && Date.now() > fimDia + TARDE + ATRASO;
  for (let t = ini; fechado && t < fimDia; t += BLOCO) for (const ty of ['d', 'c', 'e']) { const b = cache.get(`${ty}:${t}`); if (!b || !b.final || b.em < t + BLOCO + TARDE) fechado = false; }
  Object.assign(r, { v: VERSAO, falta: faltaPorHora(horas, fim), dia, at: Date.now(), completo: fechado, turnosKey: chaveTurnos(), aoVivo: fimDia > Date.now(), jms: { erro: estado.erro, faltam: estado.faltam, blocos: estado.blocos, inexatos: r.inexatos } });
  // um dia fechado só é trocado por outra leitura completa
  if (!(valido && velho.completo && !fechado)) {
    await gravarDia(r);
    if (dia >= somaDia(diaAtualOp(), -(DIAS_PISO - 1))) await guardarPend(dia, pend);
  }
  if (fechado) {                                           // dia fechado: fica o resumo, os bipes brutos saem (senão 30 dias não cabem)
    const chaves = [];
    for (let t = ini; t < fimDia; t += BLOCO) for (const ty of ['d', 'c', 'e']) { cache.delete(`${ty}:${t}`); chaves.push(`b3:${ty}:${t}`); }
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
async function rodada() {
  TURNOS = (await Guarda.ler('cfgTurnos')) || TURNOS;
  if (!token || recusado) { semProgresso(); return false; }
  const { dia: sel, turno: primeiro } = await escolhido(), hoje = diaAtualOp(), mudou = async () => { const e = await escolhido(); return e.dia !== sel || e.turno !== primeiro; };
  const comHist = !!(await Guarda.ler('cfgHist'));
  let erro = '', continuar = false;
  for (const [dia, rotulo] of [[sel, 'Lendo o dia escolhido'], [hoje === sel ? '' : hoje, sel ? '' : 'Lendo o dia de hoje']]) {
    if (!dia || await mudou()) continue;
    const r = await processarDia(dia, { abortar: mudou, mostrar: rotulo, escolhido: dia === sel, primeiro });
    erro = erro || r.erro;
  }
  semProgresso();
  // histórico
  let prontos = 0, pendente = '';
  for (let n = 1; n <= DIAS_HIST; n++) {
    const d = somaDia(hoje, -n), v = await lerDia(d);
    const semLista = n < DIAS_PISO && ((await Guarda.ler('pend:' + d)) || {}).v !== 3;
    if (v && v.completo && v.turnosKey === chaveTurnos() && !semLista) prontos++;
    else if (!pendente && (comHist || n < DIAS_PISO) && (semLista || Date.now() > janelaDia(d)[1] + TARDE + ATRASO)) pendente = d;   // o dia que acabou agora espera os bipes atrasados
  }
  await Guarda.gravar({ hist: { prontos, total: DIAS_HIST, lendo: pendente, erro } });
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
// limpeza: bipes de dias que ficaram pela metade e detalhe do sorter que já saíram dos 30 dias (o resumo do dia fica)
(async () => {
  const limite = Date.now() - (DIAS_HIST + 2) * 24 * HORA;
  await Guarda.apagar((await Guarda.chaves('b3:')).filter((k) => Number(k.slice(5)) < limite).concat((await Guarda.chaves('sor:')).filter((k) => k.slice(4) < isoDia(limite))));
})().catch(() => {});
setInterval(ciclo, 30000);
