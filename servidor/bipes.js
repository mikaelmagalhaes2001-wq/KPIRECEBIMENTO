'use strict';
/* BIPES DA PRODUTIVIDADE (somente leitura): relatório de bipagens do JMS, em blocos de 10 minutos. O servidor lê cada bloco uma vez e entrega a todos que estão com a página aberta.
   O JMS dá 100 linhas por página e embaralha as páginas (repete umas e some com outras): só vale a consulta que cabe em UMA página, então o tempo é dividido até caber. A ordenação que a tela do JMS oferece não muda isso (testada em 25/12/2026).
   Bloco que ainda recebe bipes: pergunta só o total; se mudou, lê só o que é novo e confere a soma. Uma hora depois do fim (coletor sem rede envia mais tarde) ele não muda mais. */
const zlib = require('node:zlib'), { BASE } = require('../public/analiserecebcore.js');
const { criarChegou } = require('./chegou.js'), { empate } = require('./empate.js'), { parte, juntar } = require('./pedacos.js'), { solto, emPedacos } = require('./passagem.js'), VIRGULA = parte(','), NULO = parte('null');
const LISTA = 'scanRecordQuery/listPage', TIPOS = { d: '卸车扫描', c: '装车扫描', e: '建包扫描', p: '问题件扫描' }, BLOCO = 600e3, PAGINA = 100, ALVO = 70, JUNTOS = 24, POUCOS = 3, LENTO = 250, VIVO = 15e3, CALMO = 300e3, POR_VOLTA = 24, DIAS_ANTES = 2, FOLGA = 3 * 60e3, RECENTE = [180, 60, 30], COMPLETA = 10 * 60e3, FECHA = 75 * 60e3, MAX_PESO = 40 * 1024 * 1024, VEZES = 3, TAMANHOS = [100, 83, 97, 71, 89, 61, 99, 79, 53, 93, 87, 67, 95, 73, 91, 81], VAZIAS = 6, INSISTE = 50, VALE_LISTA = 3 * 60e3, POR_VEZ = 5, POR_BIPE = 16, VALE_FICHA = 3600e3, RENOVA = 50 * 60e3, REFAZ = 20 * 60e3, FICHAS_VOLTA = 600, PASSAGEM = 10e3, MAX_FICHAS = 90e3;
const msBR = (s) => Date.parse(s.replace(' ', 'T') + 'Z'), hora = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' '), txt = (x) => String(x == null ? '' : x).trim(), up = (x) => txt(x).toUpperCase();

/* FICHA de uma remessa, tirada do histórico inteiro (o JMS responde em português: o servidor pede lang PT). Bipe de pacote problemático não prova onde ela está: outra base registra
   "expedida mas não chegou" sem ter a remessa. Saiu = depois do último bipe dela aqui há carregamento, expedição ou bipe em outra base.
   { r: [data, saca|dws|rej|sor, saca, conta] último processamento aqui; c: [data, veículo, parada anterior] chegada; f: [data, tipo, base] último bipe; s: [data, tipo, base] a saída; p: [motivo, data, base] */
const CGE = 'MG CGE', ENSACA = 'Encomenda inserida em lote', DESCARGA = 'Digitalização de descarga', SAIDAS = ['Digitalização de carregamento', 'bipe de expedição'], PROBLEMA = 'bipe de pacote problemático', REJ = [23, 24, 25, 31, 32, 33, 90];
/** a mesma regra de public/produtividade-um0sw3/calculo.js */
function processa(tipo, conta) {
  if (tipo === ENSACA) return 'saca'; if (tipo !== DESCARGA) return ''; if (/EQUIPAMENTO/.test(conta)) return 'sor';
  const n = /LAIANE/.test(conta) ? 90 : /BALAN[CÇ]A/.test(conta) ? Number((/(\d+)\s*$/.exec(conta) || [])[1]) || 0 : 0; return REJ.includes(n) ? 'rej' : n >= 1 && n <= 8 ? 'dws' : '';
}
function ficha(linhas) {
  const l = linhas.map((x) => ({ d: txt(x.scanDate), t: txt(x.scanType), b: txt(x.inputDept), conta: txt(x.scanEmp).toUpperCase(), saca: txt(x.belongNo), v: txt(x.transferCode), pa: txt(x.upOrNextStation), m: txt(x.difficultType), des: txt(x.dispatchNetworkName).toUpperCase() })), aqui = (x) => x.b === CGE && !SAIDAS.includes(x.t);
  l.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : aqui(b) - aqui(a) || empate(a.t, b.t, [a.b, a.v, a.saca, a.conta].join('|'), [b.b, b.v, b.saca, b.conta].join('|')))); const o = {}, p = l.filter((x) => x.m).pop(), fis = l.filter((x) => x.t !== PROBLEMA), u = l[l.length - 1]; if (u) o.f = [u.d, u.t, u.b]; if (p) o.p = [p.m, p.d, p.b]; const des = l.filter((x) => x.des).pop(); if (des) o.b = des.des;
  let i = fis.length - 1; while (i >= 0 && !aqui(fis[i])) i--; if (i < 0) return o; if (fis[i + 1]) o.s = [fis[i + 1].d, fis[i + 1].t, fis[i + 1].b];
  let k = i; while (k > 0 && aqui(fis[k - 1])) k--; const est = fis.slice(k, i + 1), ch = est.find((x) => x.t === DESCARGA && x.v) || est.find((x) => x.t === DESCARGA) || est[0]; o.c = [ch.d, ch.v, ch.pa];
  const pr = est.filter((x) => processa(x.t, x.conta)).pop(); if (pr) o.r = [pr.d, processa(pr.t, pr.conta), pr.saca, pr.conta]; return o;
}

/* BACKLOG OFICIAL (JMS, Monitoramento de backlog): foto das 00h com o que já estava parado aqui há mais de 24 h. Serve de lista de candidatas às mais antigas; cada uma é conferida no histórico */
const BACKLOG = 'bus_warehousemonitor_detail', VALE_BACKLOG = 30 * 60e3;
function criarBacklog(agoraBR, relogio = Date.now) {
  let g = null, indo = null;
  const ler = async (api) => {
    for (let n = 1; n <= 3; n++) {
      const dia = hora(msBR(agoraBR()) - n * 864e5).slice(0, 10), pag = (p) => api(BACKLOG, { current: p, size: PAGINA, countryId: '1', startTime: dia + ' 00:00:00', endTime: dia + ' 23:59:59', warehousestarttime: 0, if_center: 1, distributeCode: BASE }), a = (await pag(1)) || {}, tot = Number(a.total) || 0; if (!tot) continue;
      const m = new Map(), por = (l) => { for (const x of l || []) m.set(txt(x.billcode), Number(x.warehouse_days) || 0); }, fila = Array.from({ length: Math.ceil(tot / PAGINA) - 1 }, (_, i) => i + 2); por(a.records); await Promise.all(Array.from({ length: 3 }, async () => { while (fila.length) por((await pag(fila.shift())).records); }));
      return { dia, total: tot, b: [...m] };
    }
    return { dia: '', total: 0, b: [] };
  };
  return (api) => { if (g && relogio() - g.em < VALE_BACKLOG) return Promise.resolve(g.v); return indo || (indo = ler(api).then((v) => { g = { em: relogio(), v }; return v; }).finally(() => { indo = null; })); };
}

/** relogio = agora em ms; agoraBR() = 'AAAA-MM-DD HH:MM:SS' de Brasília */
function criarBipes(agoraBR, relogio = Date.now, espera = 1500) {
  const blocos = new Map(), indo = new Map(), frente = [], fila = [], fundo = [];   // frente: o bloco de agora, antes de tudo (29/12/2026: ele ficou mais de 2 min atrás de releituras). fundo: os dias anteriores e os históricos, que só andam quando nada do dia ao vivo espera. Numa fila só, o KPI, o Expedido e o dia de hoje ficavam atrás de milhares de páginas antigas (29/12/2026)
  let ativos = 0, feitos = 0, peso = 0, limite = 12, relogioLento = null;
  /** o servidor é pequeno e as TVs vêm primeiro: se ele começa a atrasar, a Produtividade pede menos de uma vez; com folga, volta a pedir mais */
  function medir() {
    if (relogioLento) return; let antes = Date.now();
    relogioLento = setInterval(() => { const atraso = Date.now() - antes - 500; antes = Date.now(); limite = atraso > LENTO ? Math.max(POUCOS, limite >> 1) : atraso < LENTO / 4 ? Math.min(JUNTOS, limite + 2) : limite; soltar(); if (!ativos && !frente.length && !fila.length && !fundo.length) { clearInterval(relogioLento); relogioLento = null; } }, 500); relogioLento.unref();
  }
  /* alguém abriu uma página: por 10 s nada novo sai da fila de trás (num celular lento os dados só são pedidos aos 5 s), e o processador fica para quem está esperando. No máximo metade do tempo, para a leitura não parar se muita gente abrir junto.
     (29/12/2026: na hospedagem grátis, os dias antigos tomavam o processador e o Início passava de 14 s num celular) */
  let parada = 0; const darPassagem = () => { if (relogio() >= parada + PASSAGEM) parada = relogio() + PASSAGEM; }, anda = () => relogio() >= parada;
  const soltar = () => { while ((frente.length || fila.length || (fundo.length && anda())) && ativos < limite) { ativos++; (frente.length ? frente : fila.length ? fila : fundo).shift()(); } }, semPressa = (api) => Object.assign((...x) => api(...x), { fundo: true }), jaJa = (api) => Object.assign((...x) => api(...x), { ja: true });
  const vez = async (f, baixa, ja) => { medir(); if (ativos >= limite || (baixa && !anda())) await new Promise((ok) => (ja ? frente : baixa ? fundo : fila).push(ok)); else ativos++; try { return await f(); } finally { ativos--; feitos++; soltar(); } };
  const corpoDe = (scanType, a, b, n = 1, size = PAGINA) => ({ current: n, size, startDates: hora(a), endDates: hora(b - 1000), scanSite: BASE, scanType, bilNos: [], sendSites: [], reachAddressList: [], querySub: '', countryId: '1' });
  const pagina = (api, tipo, a, b, n, size, mais) => pedirPagina(api, { ...corpoDe(TIPOS[tipo], a, b, n, size), ...mais });
  async function pedirPagina(api, d) {
    for (let t = 1; ; t++) try { return (await vez(() => api(LISTA, d), api.fundo, api.ja)) || {}; } catch (e) { if (e.status === 401 || t >= VEZES) throw e; await new Promise((ok) => setTimeout(ok, espera * t)); }
  }
  /** todas as linhas de uma faixa: [remessa, segundo do bloco, conta, saca, destino, veículo, parada]. O pacote problemático (p) não traz veículo, e no lugar da parada vai o motivo (lancados.js) */
  async function faixa(api, tipo, ini, a, b, r, lido = b) {
    const d = await pagina(api, tipo, a, b), n = Number(d.total) || 0, seg = Math.round((b - a) / 1000);
    if (n > PAGINA && seg > 1) {   // lido = agora: o que ainda não aconteceu vira um pedaço só. Dividido junto, metade dos pedaços vinha vazia e a outra metade cheia demais
      const c = Math.min(b, Math.max(a + 1000, lido + 1000)), ate = Math.round((c - a) / 1000), passo = Math.ceil(ate / Math.min(ate, Math.max(2, Math.ceil(n / ALVO)))) * 1000, l = c < b ? [faixa(api, tipo, ini, c, b, r)] : []; for (let t = a; t < c; t += passo) l.push(faixa(api, tipo, ini, t, Math.min(c, t + passo), r));
      return void await Promise.all(l);
    }
    const repete = []; const vistas = new Set(), colher = (l) => { for (const x of l || []) { const k = [x.billNo, x.scanDate, x.inputDate, x.dataSource, x.baGunId, x.transferCode, x.belongNo].join('|'); const s = Math.round((msBR(txt(x.scanDate)) - ini) / 1000); if (vistas.has(k)) { repete.push(s); continue; } vistas.add(k); r.l.push(tipo === 'p' ? [txt(x.billNo), s, '', '', '-', '', txt(x.difficultType)] : [txt(x.billNo), s, txt(x.scanEmp).toUpperCase(), txt(x.belongNo), txt(x.dispatchNetworkName).toUpperCase(), txt(x.transferCode), txt(x.upOrNextStation)]); } };
    colher(d.records); r.total += n;
    /* mais de 100 bipes no mesmo segundo: a consulta aceita o ID do veículo (transferCode), e o de cada um cabe inteiro numa página. Todas as páginas uma vez mostram quais veículos são.
       (medido em 28/12/2026, 00:02:48: 111 linhas de 2 veículos; só pelas páginas, 109 ou 111 conforme a sorte; por veículo, 60 + 51) */
    if (n > PAGINA && tipo !== 'e' && tipo !== 'p') { const s = Math.round((a - ini) / 1000), feitos = new Set(); for (let p = 2; p <= Math.ceil(n / PAGINA); p++) colher((await pagina(api, tipo, a, b, p)).records);
      for (let novo = true; novo && vistas.size < n;) { novo = false; for (const v of new Set(r.l.filter((x) => x[1] === s && x[5]).map((x) => x[5]))) { if (feitos.has(v) || vistas.size >= n) continue; feitos.add(v); novo = true; colher((await pagina(api, tipo, a, b, 1, PAGINA, { transferCode: v })).records); } } }
    /* um veículo só com mais de 100 no segundo (uma saca inteira carregada): as páginas vêm embaralhadas, repetem umas linhas e escondem outras. Páginas de outro tamanho às vezes mudam a ordem.
       Se nem assim a soma bate, a lista do próprio veículo, que o JMS entrega inteira numa página só, diz quais faltam.
       (medido em 23/12/2026, 20:55:38: 157 linhas; só pelas páginas, 105 remessas; com a lista do veículo, 156) */
    let vazias = 0; for (let v = 0; n > PAGINA && vistas.size < n && vazias < VAZIAS && v < TAMANHOS.length; v++) { const antes = vistas.size, t = TAMANHOS[v]; for (let p = 1; p <= Math.ceil(n / t); p++) colher((await pagina(api, tipo, a, b, p, t)).records); vazias = vistas.size === antes ? vazias + 1 : 0; }
    if (n > PAGINA && vistas.size < n) {
      /* e se a lista do veículo também não fecha a conta, páginas de 100, 99, 98… linhas: em 28/12/2026, dos 16 segundos cheios de dois blocos, todos fecharam assim (nenhuma linha era repetida; a que mais se escondia era o código da própria saca) */
      const s = Math.round((a - ini) / 1000), noSegundo = () => r.l.filter((x) => x[1] === s); if (!(await completar(api, tipo, a, ini, r, n))) r.exato = false;
      else for (let v = 0; v < INSISTE && noSegundo().length < n; v++) for (let p = 1; p <= Math.ceil(n / (PAGINA - v)) && noSegundo().length < n; p++) { const l = (await pagina(api, tipo, a, b, p, PAGINA - v)).records || [], tem = new Set(noSegundo().map((x) => x[0])); colher(l.filter((x) => !tem.has(txt(x.billNo)))); }
    }
    if (n <= PAGINA && (d.records || []).length < n) r.exato = false;
    if (n <= PAGINA) for (const s of repete) r.d.push([s, 1]); else { const s = Math.round((a - ini) / 1000), tenho = r.l.reduce((q, x) => q + (x[1] === s), 0); if (tenho !== n) r.d.push([s, n - tenho]); }
  }
  const listas = new Map(); let fileira = Promise.resolve();   // carregamento ou descarga de um veículo inteiro, por 3 min (um segundo cheio puxa o outro). São até 30 mil linhas: uma lista de cada vez
  function doVeiculo(api, tipo, v) {
    const k = tipo + v, g = listas.get(k); if (g && relogio() - g.em < VALE_LISTA) return g.p;
    const pedir = () => vez(() => api((/^S[ER]TR/i.test(v) ? 'tmsBranchTrackingDetail/' : 'trackingDeatil/') + (tipo === 'c' ? 'loading' : 'unloading') + '/scan/page', { current: 1, size: 60000, shipmentNo: v, scanNetworkCode: BASE })).then((d) => ((d && d.records) || []).map((x) => [txt(x.billCode), txt(x.scanTime), txt(x.packageCode), txt(x.destsite).toUpperCase(), txt(x.nextStation), up(x.scanUser)])), p = fileira.then(() => pedir().catch((e) => { if (e.status === 401) throw e; return pedir(); })); fileira = p.then(() => {}, () => {});
    listas.delete(k); listas.set(k, { em: relogio(), p }); p.catch(() => listas.delete(k)); while (listas.size > 3) listas.delete(listas.keys().next().value); return p;
  }
  /** põe em r as remessas daquele segundo que a consulta de bipes escondeu. false = a lista do veículo não veio: o bloco é lido de novo depois */
  async function completar(api, tipo, a, ini, r, n) {
    if (tipo === 'e' || tipo === 'p') return true; const s = Math.round((a - ini) / 1000), q = hora(a), aqui = r.l.filter((x) => x[1] === s), tem = new Set(aqui.map((x) => x[0])), modelo = new Map(), conta = new Map(); for (const x of aqui) if (x[5]) { modelo.set(x[5], x); conta.set(x[5], (conta.get(x[5]) || 0) + 1); }
    try { let falta = n - aqui.length; for (const [v, m] of [...modelo].sort((x, y) => conta.get(y[0]) - conta.get(x[0]))) { if (falta <= 0) break; for (const [b, t, saca, destino, parada, conta] of await doVeiculo(api, tipo, v)) if (t === q && b && !tem.has(b)) { tem.add(b); falta--; r.l.push([b, s, conta || m[2], saca || m[3], destino, v, tipo === 'c' ? parada || m[6] : m[6]]); } } return true; } catch (e) { if (e.status === 401) throw e; return false; }
  }
  /** r.d = [segundo, soma do JMS menos linhas guardadas] onde as duas não são iguais (linha repetida do JMS). O segundo tem de ser o exato: anotada no começo do pedaço, a repetida compensava um bipe atrasado do trecho vizinho e o escondia */
  const vazio = () => ({ l: [], d: [], total: 0, exato: true });
  const inteiro = async (api, tipo, ini, lido) => { const r = vazio(); await faixa(api, tipo, ini, ini, ini + BLOCO, r, lido); return r; };
  /* A SOMA MUDOU: relê só onde mudou. Pergunta quantos bipes há em cada pedaço (uma linha só, resposta pequena); o que bate com o já lido fica como está, o que não bate é partido ao meio, até caber numa página.
     (medido em 29/12/2026: o bloco que enche relia os 3 últimos minutos inteiros a cada volta, e um bipe atrasado num bloco fechado relia de 60 a 130 páginas: 7 pedidos por segundo, dos 10 que a hospedagem aguenta) */
  async function remendar(api, tipo, ini, a, b, velhas, r) {
    if (a >= b) return; const x = (a - ini) / 1000, y = (b - ini) / 1000, dentro = (s) => s >= x && s < y, l = velhas.l.filter((v) => dentro(v[1])), d = velhas.d.filter((v) => dentro(v[0])), espero = d.reduce((q, v) => q + v[1], l.length);
    if (espero <= ALVO || y - x <= 1) return faixa(api, tipo, ini, a, b, r); const n = Number((await pagina(api, tipo, a, b, 1, 1)).total) || 0;
    if (n === espero) { for (const v of l) r.l.push(v); r.d.push(...d); r.total += n; return; } if (n > 2 * espero + ALVO) return faixa(api, tipo, ini, a, b, r);
    const m = a + ((y - x) >> 1) * 1000; await Promise.all([remendar(api, tipo, ini, a, m, l.length ? { l, d } : velhas, r), remendar(api, tipo, ini, m, b, { l, d }, r)]);
  }
  /** as linhas de um bloco guardado, como vieram */
  const linhasDe = (g) => { if (g.r) return g.r.l; const j = JSON.parse(zlib.gunzipSync(g.gz).toString()), t = j.t; return j.b.map((b, i) => [b, j.s[i], t[j.e[i]], t[j.c[i]], t[j.d[i]], t[j.v[i]], t[j.p[i]]]); };
  async function atualizar(api, tipo, ini, fim, g, lido) {
    const velhas = { l: linhasDe(g), d: g.d || [] }, r = vazio(), ate = ini + velhas.l.reduce((q, x) => Math.max(q, x[1] + 1), 0) * 1000, l = [];
    if (g.r) for (const s of RECENTE) l.push(Math.max(ini, ate - s * 1000)); else for (let t = ini + BLOCO / 4; t < ate; t += BLOCO / 4) l.push(t);   // o bipe chega ao JMS em até 35 s, e 1% deles em até 2 min
    const fica = g.r ? l[l.length - 1] : ate; if (!g.r) l.push(ate); let a = ini; await Promise.all([...l.map((b) => { const x = a; a = b; return remendar(api, tipo, ini, x, b, velhas, r); }), fica < fim && faixa(api, tipo, ini, fica, fim, r, lido)]); return r;
  }
  /** por colunas, com os nomes repetidos numa lista só: um bloco cheio cabe em poucos KB */
  function pacote(r) { const t = [], m = new Map(), i = (s) => { let k = m.get(s); if (k === undefined) { m.set(s, (k = t.length)); t.push(s); } return k; }; return parte(JSON.stringify({ total: r.total, exato: r.exato, b: r.l.map((x) => x[0]), s: r.l.map((x) => x[1]), e: r.l.map((x) => i(x[2])), c: r.l.map((x) => i(x[3])), d: r.l.map((x) => i(x[4])), v: r.l.map((x) => i(x[5])), p: r.l.map((x) => i(x[6])), t }), 6); }
  function guardar(k, r, lido, fim) {
    const p = pacote(r), gz = juntar([p]), g = { gz, p: { z: gz.subarray(10, gz.length - 10), n: p.n, c: p.c }, total: r.total, exato: r.exato, visto: relogio(), final: r.exato && lido >= fim + FECHA, d: r.d, sd: lido < fim + COMPLETA ? semDestino(r.l) : null, r: lido < fim + FOLGA ? r : null }, v = blocos.get(k); if (v) peso -= v.gz.length;
    blocos.delete(k); blocos.set(k, g); peso += g.gz.length; for (const [x, y] of blocos) { if (peso <= MAX_PESO) break; peso -= y.gz.length; blocos.delete(x); } return g;
  }
  /* em 1 de cada 1.000 bipes o JMS registra o pacote sem destino e o completa minutos depois, sem mudar a soma (medido em 29/12/2026: todos completos em 7 min; a saca nunca tem). Uma vez, 10 min depois do fim do bloco, só esses segundos são lidos de novo */
  const semDestino = (l) => [...new Set(l.filter((x) => !x[4] && /^\d/.test(x[0])).map((x) => x[1]))];
  async function destinos(api, tipo, ini, g) {
    const s = new Set(g.sd), r = vazio(), l = linhasDe(g); r.l = l.filter((x) => !s.has(x[1])); r.d = (g.d || []).filter((x) => !s.has(x[0])); r.total = r.d.reduce((q, x) => q + x[1], r.l.length);
    await Promise.all(g.sd.map((x) => faixa(api, tipo, ini, ini + x * 1000, ini + (x + 1) * 1000, r))); return r;
  }
  async function buscar(api, tipo, de, k, sabe) {
    const ini = msBR(de), fim = ini + BLOCO, lido = msBR(agoraBR()), g = blocos.get(k);
    if (g || sabe >= 0) {
      const total = Number((await pagina(api, tipo, ini, fim, 1, 1)).total) || 0; if (!g && total === sabe) return { igual: true, total };
      if (g && g.exato && total === g.total && g.sd && g.sd.length && lido >= fim + COMPLETA) { const r = await destinos(api, tipo, ini, g); if (r.exato && r.total === total) return guardar(k, r, lido, fim); }
      if (g && g.exato && total === g.total) { g.visto = relogio(); g.final = lido >= fim + FECHA; if (lido >= fim + FOLGA) g.r = null; return g; }
      if (g && g.exato) { const r = await atualizar(api, tipo, ini, fim, g, lido); if (r.exato && r.total >= total) return guardar(k, r, lido, fim); }
    }
    return guardar(k, await inteiro(api, tipo, ini, lido), lido, fim);
  }
  // ---------- histórico de cada remessa: todos os bipes dela, em qualquer base. É a prova de que ela ainda está aqui ----------
  const fichas = new Map(), pedindo = new Map(), lida = (b) => { const f = fichas.get(b); return f ? JSON.parse(f) : null; };   // remessa -> { em, ...ficha } em texto: aberta ocupa bem mais, e são até 90 mil
  async function trazer(api, l, r, tipo = '') {
    const d = { ...corpoDe(tipo, msBR(agoraBR().slice(0, 10) + ' 00:00:00'), msBR(agoraBR()) + 1000), bilNos: l, billType: 1 }, a = await pedirPagina(api, d), n = Number(a.total) || 0;
    if (n > PAGINA && l.length > 1) { const m = l.length >> 1; return void await Promise.all([trazer(api, l.slice(0, m), r, tipo), trazer(api, l.slice(m), r, tipo)]); }
    const todas = [...(a.records || [])]; for (let p = 2; p <= Math.ceil(n / PAGINA); p++) todas.push(...((await pedirPagina(api, { ...d, current: p })).records || []));
    for (const x of todas) (r.get(txt(x.billNo)) || r.set(txt(x.billNo), []).get(txt(x.billNo))).push(x);
  }
  async function remessas(api, ids, vale = VALE_FICHA, sempre = false) {
    const falta = ids.filter((b) => { const f = lida(b); return !(f && ((f.s && !sempre) || relogio() - f.em < vale)) && !pedindo.has(b); }), lotes = []; for (let i = 0; i < falta.length; i += POR_VEZ) lotes.push(falta.slice(i, i + POR_VEZ));
    const espera = new Set(ids.map((b) => pedindo.get(b)).filter(Boolean));
    for (const l of lotes) { const p = (async () => { const r = new Map(), em = relogio(); await trazer(api, l, r); for (const b of l) { fichas.delete(b); fichas.set(b, JSON.stringify({ em, ...ficha(r.get(b) || []) })); } while (fichas.size > MAX_FICHAS) fichas.delete(fichas.keys().next().value); })().finally(() => { for (const b of l) pedindo.delete(b); }); for (const b of l) pedindo.set(b, p); espera.add(p); }
    await Promise.all(espera); return Object.fromEntries(ids.map((b) => [b, lida(b)]).filter((x) => x[1]));
  }
  let piso = { em: 0, l: [], i: 0 };
  /** de onde veio cada um destes pacotes, bipados na descarga do CGE a partir de `desde` sem um caminhão conhecido (26/12/2026: "sem ID? tem que ter os dados").
      Primeiro os bipes de descarga dele em todas as bases: se o que vem antes de `desde` também é do CGE, ele não chegou agora, só passou de novo ('aqui'); se é de outra base, foi e voltou: é chegada.
      Depois os de carregamento: o último antes do 1º bipe daqui diz em qual viagem ele foi carregado (medido em 240 pacotes: 96% têm). Se depois dele houve descarga em outra base, ele saiu de lá sem bipe de carregamento: sabe-se só a base.
      quando(pacote) = hora do 1º bipe dele aqui. Map pacote -> 'aqui' | { v: viagem, de: base, cge: carregado para o CGE } | { de: base ou '' }. (cabem uns 4 bipes por pacote: 16 pacotes por pergunta) */
  async function deOnde(api, ids, desde, quando) {
    const lotes = (l) => { const o = []; for (let i = 0; i < l.length; i += POR_BIPE) o.push(l.slice(i, i + POR_BIPE)); return o; }, historico = async (l, tipo) => { const r = new Map(); await Promise.all(lotes(l).map((x) => trazer(api, x, r, tipo))); return r; };
    const ultimo = (l, ate) => { let u = null; for (const x of l || []) { const d = txt(x.scanDate); if (d && d < ate && (!u || d > u.d || (d === u.d && [txt(x.inputDept), up(x.transferCode)].join('|') > [u.b, u.v].join('|')))) u = { d, b: txt(x.inputDept), v: up(x.transferCode), p: txt(x.upOrNextStation) }; } return u; }, out = new Map(), des = await historico(ids, TIPOS.d), antes = new Map();
    for (const b of ids) { const u = ultimo(des.get(b), desde); if (u && u.b === CGE) out.set(b, 'aqui'); else antes.set(b, u); }
    const car = await historico([...antes.keys()], TIPOS.c); for (const [b, u] of antes) { const c = ultimo(car.get(b), quando(b)); out.set(b, c && c.b !== CGE && !(u && u.d >= c.d) ? (c.v ? { v: c.v, de: c.b, cge: /\bCGE\b/.test(c.p) } : { de: c.b }) : { de: u ? u.b : '' }); } return out;
  }
  /** os bipes de carregamento de cada pacote, em todas as bases: Map remessa -> [{ d: hora, b: base, v: viagem }] */
  async function carregamentos(api, ids) { const r = new Map(), o = new Map(), l = []; for (let i = 0; i < ids.length; i += POR_BIPE) l.push(ids.slice(i, i + POR_BIPE)); await Promise.all(l.map((x) => trazer(api, x, r, TIPOS.c))); for (const [b, x] of r) o.set(b, x.map((y) => ({ d: txt(y.scanDate), b: txt(y.inputDept), v: up(y.transferCode) }))); return o; }
  const conferir = criarChegou(relogio);
  return {
    remessas, deOnde, carregamentos, darPassagem,
    /** deixa lido o dia operacional de agora (começa às 22h, no T3), do bloco mais novo para o mais antigo: quem abre a Produtividade recebe tudo da memória. O bloco que ainda enche é perguntado a cada volta; o que acabou há pouco, a cada 5 minutos */
    async manter(api) {
      const agora = msBR(agoraBR()), d0 = msBR(agoraBR().slice(0, 10) + ' 22:00:00'), ini = d0 <= agora ? d0 : d0 - 864e5, l = [];
      for (let t = ini; t < agora; t += BLOCO) for (const tipo of ['d', 'c', 'e']) { const g = blocos.get(tipo + hora(t)); if (!g || (!g.final && relogio() - g.visto > (agora - t - BLOCO < FOLGA ? VIVO : CALMO))) l.push([tipo, hora(t), g ? g.total : -1]); }
      l.reverse(); const vai = l.splice(0, POR_VOLTA); await Promise.all(Array.from({ length: 4 }, async () => { while (vai.length) await this.ler(api, ...vai.shift()); })); return !l.length;   // em pedaços: o KPI e o Expedido passam no meio
    },
    /** o bloco que enche agora, e o que acabou há menos de 3 min: em ler(), quem quer que os peça, eles entram na frente da fila */
    async agora(api) { const ag = msBR(agoraBR()), t = Math.floor(ag / BLOCO) * BLOCO, l = [t]; if (ag - t < FOLGA) l.push(t - BLOCO); for (const x of l) await Promise.all(['d', 'c', 'e'].map((tipo) => { const g = blocos.get(tipo + hora(x)); return this.ler(api, tipo, hora(x), g ? g.total : -1); })); return true; },
    /** os dois dias operacionais anteriores, que o piso também usa: sem isto, cada aparelho novo esperava o JMS por eles (5 min em 28/12/2026; prontos, 0,1 s e 6 MB). Bloco fechado não é perguntado de novo; o que o JMS não entregou inteiro, de meia em meia hora */
    async anteriores(api) {
      api = semPressa(api); const agora = msBR(agoraBR()), d0 = msBR(agoraBR().slice(0, 10) + ' 22:00:00'), fim = d0 <= agora ? d0 : d0 - 864e5, l = [];
      for (let t = fim - BLOCO; t >= fim - DIAS_ANTES * 864e5; t -= BLOCO) for (const tipo of ['d', 'c', 'e']) { const g = blocos.get(tipo + hora(t)); if (!g || (!g.final && relogio() - g.visto > (agora >= t + BLOCO + FECHA && !g.exato ? 6 * CALMO : CALMO))) l.push([tipo, hora(t), g ? g.total : -1]); }
      const vai = l.splice(0, POR_VOLTA); await Promise.all(Array.from({ length: 6 }, async () => { while (vai.length) await this.ler(api, ...vai.shift()); })); return !l.length;
    },
    /** deixa pronta a ficha de cada remessa parada: sem isto, o primeiro aparelho a abrir o piso esperava 3 minutos (28/12/2026). quem() = [remessa, processada em] de cada uma (producao.js, paraConferir). true = todas em dia.
        A que já saiu daqui não é perguntada de novo, a não ser que tenha voltado: processada depois da saída que o histórico mostrou */
    async fichas(api, quem) {
      if (relogio() - piso.em > REFAZ) piso = { em: relogio(), l: await quem(), i: 0 };
      const vai = []; while (piso.i < piso.l.length && vai.length < FICHAS_VOLTA) { const [b, desde] = piso.l[piso.i++], f = lida(b); if (!f || (!(f.s && f.s[0] >= desde) && relogio() - f.em > RENOVA)) vai.push(b); }
      if (vai.length) try { await remessas(semPressa(api), vai, RENOVA, true); } catch (e) { piso.i = 0; throw e; } return piso.i >= piso.l.length;
    },
    /** para a conta pronta do servidor (producao.js): o bloco como está na memória, a ficha como está guardada, em texto, e quantas leituras do dia operacional de agora já existem */
    /* passagem.js: o que este servidor já leu, para o próximo. O bloco vai comprimido, como está; as linhas soltas do que ainda enche ficam (o próximo relê esse bloco) */
    *sair() { for (const l of emPedacos(blocos, 40, ([k, g]) => [k, { gz: g.gz, n: g.p.n, c: g.p.c, total: g.total, exato: g.exato, visto: g.visto, final: g.final, d: g.d, sd: g.sd }])) yield { blocos: l }; for (const l of emPedacos(fichas, 5000)) yield { fichas: l }; for (const l of conferir.sair()) yield { chegou: l }; },
    entrar(x) {
      for (const [k, g] of x.blocos || []) { const gz = solto(g.gz), a = blocos.get(k); if (a) peso -= a.gz.length; blocos.set(k, { gz, p: { z: gz.subarray(10, gz.length - 10), n: g.n, c: g.c }, total: g.total, exato: g.exato, visto: g.visto, final: g.final, d: g.d || [], sd: g.sd, r: null }); peso += gz.length; }
      for (const [k, f] of x.fichas || []) fichas.set(k, f); if (x.chegou) conferir.entrar(x.chegou);
    },
    guardado: (tipo, de) => blocos.get(tipo + de), fichaCrua: (b) => fichas.get(b),
    andamento(antes = 0) { const agora = msBR(agoraBR()), d0 = msBR(agoraBR().slice(0, 10) + ' 22:00:00'), ini = (d0 <= agora ? d0 : d0 - 864e5) - antes * 864e5; let n = 0, tem = 0; for (let t = ini; t < agora; t += BLOCO) for (const tipo of ['d', 'c', 'e']) { n++; if (blocos.has(tipo + hora(t))) tem++; } return [tem, n]; },
    /** a fila de pedidos agora, só em quantidades: em andamento, de quantos, esperando do dia ao vivo, esperando por trás, quantos já saíram, parados do piso já olhados nesta volta, de quantos, e fichas guardadas */
    ritmo: () => [ativos, limite, frente.length + fila.length, fundo.length, feitos, piso.i, piso.l.length, fichas.size],
    /** os pacotes que a viagem mostra sem descarga chegaram mesmo assim? (chegou.js). porTras = a procura do próprio servidor: são centenas de pedidos, e o bloco de bipes de agora ficou 5 min atrás deles (29/12/2026) */
    chegou: (api, base, lista, porTras) => conferir((tipo, l, p) => pedirPagina(porTras ? semPressa(api) : api, { ...corpoDe(tipo, msBR(agoraBR().slice(0, 10) + ' 00:00:00'), msBR(agoraBR()) + 1000, p), bilNos: l, billType: 1 }), base, lista),
    /** muitos blocos numa resposta só, do que já está na memória (28/12/2026: um aparelho novo fazia 1.095 pedidos). pede = [[tipo, início, total que a página já tem ou -1]]. Cada um sai como sairia sozinho em ler();
        Bloco lido inteiro mais de 3 min depois de acabar sai da memória: o servidor o confere a cada 5 min, e o bipe chega ao JMS em até 2 min (7.166 bipes de 27/12/2026: o mais atrasado, 2,1 min).
        null = não está aqui ou ainda pode ter mudado: a página pede esse sozinho, e aí o JMS é perguntado */
    lote(pede) {
      const serve = (g) => { const idade = relogio() - g.visto; return g.final || idade < VIVO || (g.exato && !g.r && idade < 2 * CALMO); };
      const l = [parte('[')]; pede.forEach(([tipo, de, sabe], i) => { const g = blocos.get(tipo + de); if (i) l.push(VIRGULA); l.push(!g || !serve(g) ? NULO : g.exato && g.total === sabe ? parte(JSON.stringify({ igual: true, total: g.total })) : g.p); });
      l.push(parte(']')); return juntar(l);
    },
    /** de = início do bloco; sabe = total que a página já tem (ou -1). Devolve { igual: true, total } ou { gz, total } */
    async ler(api, tipo, de, sabe = -1) {
      const k = tipo + de; let g = blocos.get(k);
      if (!g || !(g.final || relogio() - g.visto < VIVO)) { if (!indo.has(k)) indo.set(k, buscar(msBR(de) + BLOCO + FOLGA > msBR(agoraBR()) ? jaJa(api) : api, tipo, de, k, sabe).finally(() => indo.delete(k))); g = await indo.get(k); if (g.igual && g.total !== sabe) return this.ler(api, tipo, de, sabe); }
      return g.igual || (g.exato && g.total === sabe) ? { igual: true, total: g.total } : g;
    }
  };
}
/** muda quando muda o que se guarda de cada bloco ou ficha: aí o que veio do servidor anterior (passagem.js) é lido de novo */
const VERSAO = 1;
module.exports = { VERSAO, criarBipes, criarBacklog, ficha, BACKLOG, BLOCO, TIPOS };
