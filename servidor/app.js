'use strict';
/* Servidor da página KPI Recebimento. Faz nove coisas:
   1) entrega os arquivos de public/
   2) /api/token      diz se o sistema tem um token do JMS que vale e recebe o que alguém colar: ele serve a todos (servidor/cofre.js)
   3) /api/jms/...    repassa ao JMS só as consultas das telas (somente leitura)
   4) /api/planilha   lê a planilha do Feishu com o App Secret guardado no servidor, e /api/techis a chegada no CGE pelo rastreamento da Techis
   5) /api/tv/...     junta planilha, Techis e JMS para a TV de Recebimento e a Composição do recebimento (servidor/tv.js)
   6) /api/sorter     os números do sorter por hora, lidos no JMS (servidor/sorter.js)
   7) /api/bipes      os bipes do CGE em blocos de 10 minutos, para a Produtividade: um lê, todos aproveitam (servidor/bipes.js)
   8) /api/curva      viagens, cargas e descargas da Curva de chegada (servidor/curva.js)
   9) /api/m/<nome>   os módulos de indicadores, com a tela já montada (servidor/modulos.js e servidor/mod/)
   Tudo isso só anda enquanto o sistema tiver um token do JMS que vale. As telas mandam authToken: sistema e o servidor põe o verdadeiro, que nunca vai para a página.
   O navegador não consegue fazer isso sozinho: o JMS só aceita pedidos com a origem do site dele, e o App Secret e a senha da Techis não podem ir para a página. */
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), { createHash } = require('node:crypto');
const { criarPassagem, selo, ROTA } = require('./passagem.js'), R = require('../public/tv-q7m4xk/regras.js'), AN = require('../public/analiserecebcore.js'), EN = require('../public/expedido-n5qnad/core.js');
const { criarLeitor, limpaValor, COLUNAS_TV } = require('./feishu.js'), { criarFonte } = require('./fonte.js'), { criarGasto, medir } = require('./gasto.js'), { criarAperto } = require('./aperto.js'), { criarDif } = require('./dif.js'), { criarPresenca } = require('./presenca.js'), { criarAntigas } = require('./antigas.js'), { criarTechis, ID } = require('./techis.js'), { criarTv } = require('./tv.js'), { criarLancados } = require('./lancados.js'), { escapados } = require('./escapou.js'), { pedir } = require('./pedir.js'), { PRIMARIA, SECUNDARIA } = require('./descargas.js'), { LINHAS_SEC, LINHAS_PRI } = require('./saidas.js'), { PRAZOS } = require('./prazos.js'), { criarRegras } = require('./expedir.js'), { criarDocas, plano: planoDeDocas } = require('./docas.js'), unidades = require('./unidades.js'), { criarConsulta } = require('./consulta.js'), { criarSorter, TOTAIS, ERROS, RESULTADO } = require('./sorter.js'), { criarBipes, criarBacklog, BACKLOG, VERSAO: VERSAO_BIPES } = require('./bipes.js'), { criarCofre, SISTEMA } = require('./cofre.js'), { criarCurva } = require('./curva.js'), { criarKpi, criarExp } = require('./prontos.js'), { criarProducao } = require('./producao.js'), { criarVigia } = require('./vigia.js'), { RELATORIOS, insistir } = require('./relatorios.js'), { criarModulos } = require('./modulos.js'), LISTA_MOD = require('./mod/lista.js');
const { BASE, agoraBR, somaDia, horarios } = require('../public/analiserecebcore.js');

const PUBLICO = path.join(__dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const SEGURANCA = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex'
};
// nada além do que as telas usam. corpo: consulta que o JMS recebe por POST (continua sendo só leitura); campos: só o que a tela usa de cada linha
const REMESSAS = ['billCode', 'packageCode', 'scanTime', 'nextStation', 'destsite', 'scanUser'];
const CONSULTAS = new Map(Object.entries({
  'tmsShipment/page': { url: '/transportation/tmsShipment/page', rota: 'monitoringSearch' },
  'tmsShipment/traceDetail': { url: '/transportation/tmsShipment/traceDetail', rota: 'monitoringSearch' },
  'scanRecordQuery/listPage': { url: '/operatingplatform/scanRecordQuery/listPage', rota: 'scanQueryConstantlyNew', corpo: true, prazo: 40,
    campos: ['billNo', 'scanDate', 'inputDate', 'dataSource', 'baGunId', 'transferCode', 'scanEmp', 'belongNo', 'dispatchNetworkName', 'upOrNextStation'] },
  // cadastro de segmentos do JMS: telas Primeiro Segmento (dos centros) e Segundo Segmento (das bases). Sem os nomes de quem criou ou alterou
  'firstCode/page': { url: '/smartdevice/firstCode/page', rota: 'oneSegmentCode', corpo: true, campos: ['expressOrgName', 'expressOrgCode', 'consolidationName', 'expressCenterShortCode', 'name', 'typeName', 'attributesName', 'destinationProvinceName', 'destinationCityName', 'updateTime'] },
  'secondCode/page': { url: '/smartdevice/secondCode/page', rota: 'TwoSegmentCode', corpo: true, campos: ['networkName', 'networkCode', 'code', 'centerName', 'centerCode', 'provinceName', 'cityName', 'isEnable', 'updateTime'] },
  // carga e descarga de cada viagem, principal ("trackingDeatil" é assim mesmo no JMS) e secundária
  'tmsBranchTrackingDetail/page': { url: '/transportation/tmsBranchTrackingDetail/page', rota: 'brancTaskTrackSearch', corpo: true, prazo: 90,
    campos: ['shipmentNo', 'shipmentState', 'startCode', 'endCode', 'endName', 'actualUnlockTime', 'unlockTime', 'actualArrivalTime', 'appTrackArrivalTime', 'appArrivalTime', 'shipmentName', 'lineName', 'plateNumber', 'carrierName', 'actualDepartureTime', 'plannedDepartureTime', 'plannedArrivalTime'] },
  'trackingDeatil/loading/scan/list': { url: '/transportation/trackingDeatil/loading/scan/list', rota: 'monitoringSearchView' },
  'trackingDeatil/loading/scan/page': { url: '/transportation/trackingDeatil/loading/scan/page', rota: 'monitoringSearchLoading', prazo: 90, campos: REMESSAS },
  'tmsBranchTrackingDetail/loading/scan/list': { url: '/transportation/tmsBranchTrackingDetail/loading/scan/list', rota: 'monitoringSearchView' },
  'tmsBranchTrackingDetail/loading/scan/page': { url: '/transportation/tmsBranchTrackingDetail/loading/scan/page', rota: 'brancTaskTrackSearchLoading', prazo: 90, campos: REMESSAS }
}));
// bipes de descarga de uma viagem, cadastro de linhas, horário ideal de saída e sorter: só o servidor usa; não saem em /api/jms/
const SO_TV = new Map(Object.entries({
  ...RELATORIOS, 'operate/record/list': { url: '/transportation/tmsBranchTrackingDetail/operate/record/list', rota: 'brancTaskTrackSearchView' },
  [TOTAIS]: { url: '/businessindicator/bigdataReport/detail/' + TOTAIS, rota: 'CenterEquipmentSortingVolume', corpo: true, prazo: 60 }, [ERROS]: { url: '/businessindicator/bigdataReport/detail/' + ERROS, rota: 'CenterAnomalyStatistics', corpo: true, prazo: 60 },
  [RESULTADO]: { url: '/businessindicator/bigdataReport/detail/' + RESULTADO, rota: 'SortingResultsInfo', corpo: true, prazo: 60 },
  [BACKLOG]: { url: '/businessindicator/bigdataReport/detail/' + BACKLOG, rota: 'WarehouseMonitor', corpo: true, prazo: 60 },
  [PRAZOS]: { url: '/transportation/' + PRAZOS, rota: 'goodsDisperseNew', corpo: true, prazo: 60 },
  [LINHAS_SEC]: { url: '/transportation/' + LINHAS_SEC, rota: 'lineBranchNew', prazo: 60 }, [LINHAS_PRI]: { url: '/transportation/' + LINHAS_PRI, rota: 'lineMainNew', prazo: 90 },
  [PRIMARIA]: { url: '/transportation/' + PRIMARIA, rota: 'monitoringSearchUnLoading', prazo: 90 }, [SECUNDARIA]: { url: '/transportation/' + SECUNDARIA, rota: 'brancTaskTrackSearchView', prazo: 90 }
}));
const LISTA = CONSULTAS.get('tmsShipment/page'), MAX_CORPO = 64 * 1024;
const MAX_IDS = 40, MAX_REMESSAS = 100, MAX_LOTE = 120, MAX_CHEGOU = 240, CURVA_DIAS = 62, CURVA_VIAGENS = 60, VALE_GRUPOS = 2 * 60e3, VALE_TOKEN = 10 * 60e3, VALE_PLANILHA = 25e3, VALE_PRONTA = 90e3, ESPERA_PLANILHA = 2 * 60e3, VALE_BOA = 30 * 60e3, RITMO = 30e3, ACORDADO = 10 * 60e3;
const TOKEN_RUIM = /token|login|expir|登录/i;

const resumoDe = (token) => createHash('sha256').update(token).digest('hex');
/** a tela não está no usuário de quem colou o token: o de outra pessoa pode ter */
const semAcesso = (json) => !!json && json.code === 403;
const recusou = (status, json, msg) => status === 401 || status === 403 || (json && json.code === 401) || TOKEN_RUIM.test(msg);
class Falha extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/** arquivos de public/ na memória: só existe o que foi achado aqui, então nenhum caminho escapa da pasta.
    O endereço de cada .js e .css numa página leva a versão do conteúdo (?v=): o aparelho guarda o arquivo de vez, e quem abre todo dia só pede a página e os dados. Mudou o arquivo, muda o endereço */
function carregarArquivos() {
  const m = new Map(), paginas = [], selo = (corpo) => createHash('sha256').update(corpo).digest('hex').slice(0, 20);
  for (const e of fs.readdirSync(PUBLICO, { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !TIPOS[path.extname(e.name)]) continue;
    const arq = path.join(e.parentPath, e.name), corpo = fs.readFileSync(arq), tipo = TIPOS[path.extname(e.name)];
    m.set('/' + path.relative(PUBLICO, arq).split(path.sep).join('/'), { corpo, tipo, gz: tipo === 'image/png' ? null : zlib.gzipSync(corpo), etag: '"' + selo(corpo) + '"' });
  }
  for (const [c, a] of m) if (c.endsWith('.html')) {
    const x = a.corpo.toString('utf8').replace(/\b(src|href)="([^"?#:]+\.(?:js|css))"/g, (tudo, k, ref) => { const f = m.get(path.posix.resolve(path.posix.dirname(c), ref)); return f ? `${k}="${ref}?v=${f.etag.slice(1, -1)}"` : tudo; }); paginas.push([a, x]);
  }
  // a versão publicada: cada página leva a sua, as respostas dizem a que está no ar, e rede.js recarrega a página quando muda. Vale o envio (Render) e o conteúdo das páginas
  const versao = selo([process.env.RENDER_GIT_COMMIT || '', ...[...m].map(([c, a]) => c + a.etag)].join()).slice(0, 12); for (const [a, x] of paginas) { a.corpo = Buffer.from(x.replace('<meta charset="utf-8">', `$&<meta name="versao" content="${versao}">`)); a.gz = zlib.gzipSync(a.corpo); a.etag = '"' + selo(a.corpo) + '"'; }
  for (const [c, a] of [...m]) if (c.endsWith('/index.html')) m.set(c.slice(0, -'index.html'.length), a);
  m.versao = versao; return m;
}

async function lerCorpo(req) {
  const partes = []; let n = 0;
  for await (const p of req) { n += p.length; if (n > MAX_CORPO) throw new Falha(413, 'pedido grande demais'); partes.push(p); }
  let j = null; try { j = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch (_) { /* cai na conferência abaixo */ }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Falha(400, 'pedido inválido');
  return j;
}

/** op = { appId, secret, planilha, usuarioTechis?, senhaTechis?, chaveTv?, mapbox?, docas?, aquecer?, jms?, feishu?, techis?, mapa?, relogio? } (aquecer lê a planilha já ao iniciar; jms, feishu, techis, mapa e relogio só mudam nos testes) */
function criarServidor(op = {}) {
  const JMS = op.jms || 'https://gw.jtjms-br.com';
  const arquivos = carregarArquivos();
  const [appId, secret, link] = [op.appId, op.secret, op.planilha].map(limpaValor);
  const vista = {}, lerREC = appId && secret && link ? criarLeitor({ appId, secret, planilha: link, base: op.feishu, memoria: vista, relogio: op.relogio }) : null;   // vista: onde estava cada coluna da planilha na última leitura
  const [usuario, senha] = [op.usuarioTechis, op.senhaTechis].map(limpaValor), antigas = criarAntigas({ ligada: !!op.publico }), aperto = criarAperto({ ligada: !!op.publico }), gasto = criarGasto({ ligada: !!op.publico, relogio: op.relogio, segredo: secret }), presenca = criarPresenca({ ligada: !!op.publico, relogio: op.relogio, calma: () => gasto.calma(), acordar: () => { tv.acordar(); vigia.acordar(); } }), calma = () => gasto.calma() * presenca.fator(), calmaPaginas = () => gasto.calma() * presenca.fator(true), lerTechis = usuario && senha ? criarTechis({ usuario, senha, base: op.techis, calma }) : null;   // calma: quantas vezes mais devagar ler, para a hospedagem não passar dos 5 GB do mês (gasto.js)
  const lerTV = lerREC ? criarLeitor({ appId, secret, planilha: link, base: op.feishu, colunas: COLUNAS_TV, memoria: vista, relogio: op.relogio }) : null;
  const tokensBons = new Map(); // resumo do token -> até quando vale sem perguntar de novo ao JMS
  const cofre = criarCofre({ segredo: limpaValor(op.chaveTv) || secret, relogio: op.relogio, conferir: (t, denovo) => { if (denovo) tokensBons.delete(resumoDe(t)); return exigirToken(t); }, aoTrocar: () => { fonte.esquecer(); tv.recomecar(); modulos.recomecar(); vigia.recomecar(); } }, Falha);
  const lerGrupos = appId && secret ? criarDocas({ appId, secret, planilha: limpaValor(op.docas), base: op.feishu }) : null; let grupos = { em: 0, p: null };   // regra dos grupos de embarque, para a Ordem e para a Produtividade
  const lerDocas = lerGrupos && (() => { const agora = (op.relogio || Date.now)(); if (!grupos.p || agora - grupos.em > VALE_GRUPOS) { const p = lerGrupos(); grupos = { em: agora, p }; p.catch(() => { if (grupos.p === p) grupos.p = null; }); } return grupos.p; });
  const agoraDe = () => agoraBR((op.relogio || Date.now)()), bipes = criarBipes(agoraDe, op.relogio, undefined, calma);
  const fonte = criarFonte({ agora: agoraDe, relogio: op.relogio, calma });   // a mesma viagem é perguntada ao JMS uma vez só, para todos os módulos (fonte.js)
  const tv = criarTv({ fonte, calma, chave: limpaValor(op.chaveTv), cofre, bipes, naoChegou: () => exp.paraTv(), mapbox: limpaValor(op.mapbox), mapa: op.mapa, relogio: op.relogio, techis: lerTechis, versaoApp: createHash('sha256').update([...arquivos].filter(([c]) => /^\/(tv-|menu|tokenjms|ordem|chegada|carga)/.test(c)).map(([, a]) => a.etag).join()).digest('hex').slice(0, 12),
    lerPlanilha: lerTV, lerDocas,
    api: async (c, d, t) => { const k = CONSULTAS.get(c) || SO_TV.get(c), { status, json } = await jms(k, k.corpo ? d : new URLSearchParams(d), t), msg = String((json && json.msg) || ''); if (json && json.code === 1) return json.data; const ruim = recusou(status, json, msg) || semAcesso(json); if (ruim) tokensBons.delete(resumoDe(t));   // venceu: o mesmo token não volta sem o JMS aceitar
      throw ruim ? new Falha(401, 'o JMS recusou o token') : new Falha(502, 'o JMS recusou a consulta: ' + (msg.slice(0, 120) || status)); } }, Falha);
  const sorter = criarSorter(op.relogio), backlog = criarBacklog(agoraDe, op.relogio), curva = criarCurva(agoraDe, op.relogio, { rastro: (id) => rastroDe(id), techis: lerTechis && ((ids) => lerTechis.chegadas(ids)), fonte: () => tv.fonteTechis() });
  /** a chegada de uma viagem, do que a TV e o KPI já leram: a posição e o GPS são os da TV; a hora da Techis, a de quem a tiver */
  function rastroDe(id) { const a = tv.rastro(id), k = kpi.rastro(id), hora = (t) => !!t && t.chegadas.length > 0; return { x: a.x, j: a.j, tv: tv.veredito(id), saiu: (a.j && a.j.saiu) || k.saiu, t: !a.t ? k.t : !hora(a.t) && hora(k.t) ? Object.assign({}, a.t, { chegadas: k.t.chegadas }) : a.t }; }
  /** consulta de SO_TV com o token do sistema (ou o que veio no pedido): devolve os dados ou estoura o motivo */
  const lerCom = (token) => async (c, o) => { const k = SO_TV.get(c) || CONSULTAS.get(c), d = k.corpo ? o : new URLSearchParams(o), foi = (x) => recusou(x.status, x.json, x.json && x.json.code !== 1 ? String(x.json.msg || '') : '') || semAcesso(x.json), r = token === SISTEMA ? await cofre.usar((t) => jms(k, d, t), foi, k.url) : await jms(k, d, token); if (token !== SISTEMA && foi(r)) throw new Falha(401, 'o JMS recusou o token'); if (!r.json || r.json.code !== 1) throw new Falha(502, 'o JMS recusou a consulta: ' + (String((r.json && r.json.msg) || '').slice(0, 120) || r.status)); return r.json.data; };
  // KPI e Expedido, lidos aqui para todos (prontos.js), e o vigia, que mantém tudo lido sem ninguém com a página aberta (vigia.js)
  const doSistema = fonte.envolver(lerCom(SISTEMA)), comToken = (t) => (t === SISTEMA ? doSistema : lerCom(t)), daPlanilha = async () => (lerREC ? horarios(await linhasDoPatio()) : new Map()), lancados = criarLancados(bipes, agoraDe, op.relogio), kpi = criarKpi({ api: doSistema, techis: lerTechis, relogio: op.relogio }), exp = criarExp({ api: doSistema, planilha: () => daPlanilha().catch(() => new Map()), chegou: (base, l, porTras, antigo) => bipes.chegou(doSistema, base, l, porTras, antigo), bipou: tv.bipou, daTv: tv.descarregados, bipesDe: tv.bipesAgora, doDia: tv.diaInteiro, descendo: tv.descendo, lancados, calma, fora: () => ((boa && boa.l.expurgo) || []).map((x) => x.item), relogio: op.relogio });
  /** números do sorter de cada dia do calendário, como em /api/sorter: o oficial do JMS e, nas horas que ele ainda não tem, o resultado de cada pacote lido agora */
  const sorterDe = async (token, dias, agora) => (await Promise.all(dias.map((d) => sorter.ler(comToken(token), d, agora)))).map((x) => (x.fechado ? x : { ...x, vivo: sorter.vivo(comToken(token), bipes, x.dia, agora, x.h) }));
  let regrasLidas = { v: '', r: null }; const regrasDeSaida = () => { const o = tv.ordemDeAgora(); if (!o.completa) return null; if (regrasLidas.v !== o.versao) regrasLidas = { v: o.versao, r: criarRegras(o.dados, (op.relogio || Date.now)()) }; return regrasLidas.r; };   // o horário ideal e por onde cada base sai, da leitura da Composição do recebimento
  const producao = criarProducao({ pode: () => !!cofre.atual() && !gasto.parado(), bipes, recebidos: tv.velhasDe, nomes: tv.nomesDoDia, regras: regrasDeSaida, viagem: (id) => curva.chegada(id), sorter: async (dias, agora) => Object.fromEntries((await sorterDe(SISTEMA, dias, agora)).map((x) => [x.dia, x])), relogio: op.relogio });
  const firme = insistir(doSistema), emMassa = criarConsulta(firme, Falha);
  const modulos = criarModulos({ calma: calmaPaginas, api: firme, agora: agoraDe, relogio: op.relogio, lista: op.modulos || LISTA_MOD, ctx: { folga: () => { const [tem, n] = bipes.andamento(2); return tem >= n - 6; }, tv, plano: planoDeDocas(secret), docas: lerDocas, unidades: unidades.abrir(op.secret), techis: lerTechis && ((ids) => lerTechis.veiculos(ids)), piso: () => ({ p: producao.agora(), lidos: bipes.andamento(2) }), expedicao: () => ({ e: producao.expedicao(), lidos: bipes.andamento(2), viagens: vigia.lidas().includes('curva') }) } }, Falha);
  const TELAS = ['produtividade', 'semana'];   // depois de reiniciar, primeiro o que o Início e o KPI precisam para abrir
  let todosEm = 0; const vigia = criarVigia([
    { nome: 'tv', cada: 5e3, daTv: true, volta: async () => tv.vigiar() },
    { nome: 'curva', cada: RITMO, depoisDe: 'tv', volta: async () => { const h = agoraDe().slice(0, 10); return (await curva.viagens(doSistema, { de: somaDia(h, -29), ate: h, fins: await lerFins() })).pronta; } },   // os 30 dias que a página abre
    { nome: 'kpi', cada: RITMO, pesada: true, volta: () => kpi.volta() }, { nome: 'expedido', cada: RITMO, daTv: true, pesada: true, depoisDe: ['kpi', 'tv'], volta: async () => { const ok = await exp.volta(); tv.atualizar(); return ok; } },
    { nome: 'lancados', cada: RITMO, depoisDe: 'tv', volta: () => lancados.ler(doSistema) },   // os "expedida mas não chegou" que o CGE lança, para o Expedido
    { nome: 'agora', cada: RITMO, depoisDe: 'tv', daTv: true, volta: () => { const t = (op.relogio || Date.now)(), todos = t - todosEm >= 3 * RITMO * gasto.calma() - 5e3; if (todos) todosEm = t; return bipes.agora(doSistema, todos ? undefined : ['d']); } },   // o bloco de bipes que enche agora: não espera a vez das pesadas. A descarga a cada volta, que é o que a TV mostra e o que muda os números do recebimento; carregamento, ensacamento e problema a cada três (90 s): eram 18 MB por dia dos 5 GB do mês
    { nome: 'produtividade', cada: RITMO, pesada: true, depoisDe: ['kpi', 'tv'], volta: () => bipes.manter(doSistema) },
    { nome: 'semana', cada: 60e3, pesada: true, depoisDe: 'expedido', volta: () => kpi.semana() }, { nome: 'meses', cada: 60e3, pesada: true, depoisDe: 'semana', volta: () => kpi.mes() },
    { nome: 'piso', cada: 60e3, depoisDe: TELAS, volta: () => bipes.anteriores(doSistema) }, { nome: 'contas', cada: RITMO, depoisDe: 'produtividade', volta: () => producao.volta() },   // a Produtividade e o piso, contados aqui
    { nome: 'fichas', cada: 60e3, depoisDe: ['piso', 'contas'], volta: () => (producao.medida().dias < 3 ? false : bipes.fichas(doSistema, () => producao.paraConferir(async () => (await backlog(doSistema)).b))) },
    { nome: 'modulos', cada: RITMO, depoisDe: TELAS, volta: async () => modulos.volta() }
  ], { pode: () => !!cofre.atual() && !gasto.parado(), relogio: op.relogio, calma: (t) => gasto.calma() * presenca.fator(!t.daTv), apertado: aperto.apertado, dentro: gasto.dentro, ...op.ritmoVigia });
  /* o que passa deste servidor para o próximo (passagem.js). A regra do dia e dos turnos entra no selo pelo resultado dela, e não pelo arquivo, que muda por causa da tela */
  const prova = JSON.stringify(Array.from({ length: 24 }, (_, i) => { const h = `2026-01-10 ${String(i).padStart(2, '0')}:00:00`; return [R.turno(h), R.diaOp(h)]; })), so = (...l) => selo(l, { so: true, prova }), doTipo = (m, s) => ({ selo: s, sair: () => m.sair(), entrar: (x) => m.entrar(x) }), S = 'servidor/';
  const seloMod = new Map(), seloDoModulo = (m) => { if (!seloMod.has(m)) { const a = Object.values(require.cache).find((x) => x.filename.startsWith(path.join(__dirname, 'mod') + path.sep) && !/lista\.js$/.test(x.filename) && x.exports && (x.exports === m || Object.values(x.exports).includes(m) || x.exports[m.nome] === m)); seloMod.set(m, a ? selo(path.relative(path.join(__dirname, '..'), a.filename)) : 'sem arquivo ' + Math.random()); } return seloMod.get(m); };
  // versão anterior destas partes que guardava os dados do mesmo jeito (29/12/2026, avisos de finalizado cedo e chegada da Techis na Curva): vale como está. Um selo por versão do Node
  const ANTES = { descargas: ['8543052da2bbbe61', '94918124ec2f114b', '38149bc6a501d8f1', '930fd3c775ce460c', '498a43b5f0453642', 'db313e51119a6211'], tv: ['e1fa18a8c3688290', '6604cf46a68bc3e2', 'c9cb2e9a493fc8a1', '7e62d6201b24e461', '3a2b3f0fcbba1313', '5dd4c396481da6bf', 'f1befbf68abf62cd', '85bd4152c042366a', 'cd9fcf808aae1cc4', '8e30d01aace68502', '99299c40ded06fa5', '00c0ae8b55a8cc34', '7b1c6a9cbc48c34f', '506bd8a9501e7195', '9d8b35479537fdec', 'a50984f8b2346620', '722a6ffa66a565ba', '1a2e5e7ce5cee473', 'e83cb1b65546a332', 'dacb42c14da74bc6', 'b2b9a80580e07c34', '67197025966f01e4', '5d38df4bf0d7d108', '4216f68d39389f45'], recebidos: ['fe0a3def7048e3fe', '134713f10d626d0d', '5ae8cff2e2a8268c', '874fcd831233ddf0', 'c15eb7e77250ab01', '2a63126cfadef651'],
    curva: ['4a0dd992abf5f4f7', '789e373f2b174af2', '6bb8f5ed0bfc48b1', '11472670ff5154a2', '4c8930a5d01d9fa4', '61ea623ebc90d860', 'def1bdf16e7cf944', '8e0341221e9342f7', '0a1665b908d3ee8c', 'a617b49e8e6f19ba', '73eda7a38fa8c5e8', '25d74f6c9ee54070', 'a6d8aff4b21db304', 'a6f566ffd58cc4c8', 'bd4f88d638d4e456'], mod: { faltarec: ['ec9287b4508bfdac', '8873302dcb7f3773', '406f821f679a16ef', '2ee35c643967bc5e', 'd8c412fd51237452', '5fd7eca36eae1205'], faltaexp: ['ec9287b4508bfdac', '8873302dcb7f3773', '406f821f679a16ef', '2ee35c643967bc5e', 'd8c412fd51237452', '5fd7eca36eae1205'], sacas: ['7b4d3954210694f4', 'a175665a386d1392', '1f896a685b9c03d3', '2b6523241e981020', 'f56a6f952abaf1b0', 'caf4f61802e85c36'] } };
  const passagem = criarPassagem({ segredo: secret, relogio: op.relogio, partes: {
    cofre: { selo: '1', sair: () => [cofre.copia()].filter(Boolean), entrar: (c) => cofre.receber(c) }, lancadas: { selo: '1', sair: tv.passagem.sairLancadas, entrar: tv.passagem.entrarLancadas },
    // bipes, KPI e Expedido valem pela VERSAO do que guardam (a do KPI e a do Expedido são as mesmas que decidem se o que está num aparelho serve): mudar a tela ou o ritmo não faz ler tudo de novo
    bipes: { ...doTipo(bipes, 'bipes ' + VERSAO_BIPES), serve: ['59b9ea8d6eafa214', '5a4eb11cf9395e0f', 'f23aa7c259c057de', '3cb0fe7fac0fab5e', '38c3c1be356750a8', '0cced251d8859fe7'] }, sorter: { ...doTipo(sorter, so(S + 'sorter.js')), serve: ['9f03f0b77b85d496', '06a5e2d1e28e6882', '2b0ed3d14f3e33b4'] },
    kpi: { ...doTipo(kpi, 'kpi ' + AN.VERSAO), serve: ['6dd41692356000ee', '957a5a2f973c01f4', '61e11222166cb661', '384957897eaf6894', '0d2f299d3f48d71e', '20867cf728591581'] },
    lancados: doTipo(lancados, '1'),
    exp: { ...doTipo(exp, 'exp ' + EN.VERSAO), serve: ['8f19253a66ebdb22', '4ad2d49995f9f3b4', '5392a55521e4ecad', '712bb2fabfb0ee0b', 'a3da0a28ecd5ef51', '2f7513dd2349321e'] },
    ...Object.fromEntries(Object.entries(tv.passagem.deles).map(([n, m]) => [n, { ...doTipo(m, so(S + n + '.js')), serve: ANTES[n] }])), tv: { ...doTipo(tv.passagem, selo(S + 'tv.js')), fim: tv.passagem.fim, serve: ANTES.tv }, curva: { ...doTipo(curva, selo(S + 'curva.js')), serve: ANTES.curva }, modulos: { selo: '1', sair: () => modulos.sair(seloDoModulo), entrar: (x) => modulos.entrar(x, (m) => ((ANTES.mod[m.nome] || []).includes(x.s) ? x.s : seloDoModulo(m))) },
    gasto: { selo: '1', sair: () => [gasto.copia()], entrar: (x) => gasto.receber(x) }   // por último: assim a conta já tem o que a própria passagem gastou
  } }), DEPENDE = { tv: 'tv', curva: 'curva', kpi: 'kpi', semana: 'kpi', meses: 'kpi', expedido: 'exp', produtividade: 'bipes', piso: 'bipes', modulos: 'modulos' }, INTEIRA = { kpi: kpi.pronta, semana: kpi.pronta, meses: kpi.pronta, expedido: exp.pronta, produtividade: () => { const [tem, n] = bipes.andamento(); return tem >= n - 6; } }; let recebida = null;   // INTEIRA: o servidor anterior podia estar ainda na primeira leitura, e aí esta também é a primeira
  const nasceu = Date.now(); let rec = { em: 0, pedido: null }, boa = null;   // boa: a última leitura que deu certo. Uma falha passageira não pode reabrir o que a planilha já tinha encerrado
  let estado = { planilha: lerREC ? 'ainda não lida' : 'desligada' }; // última leitura, para /saude: sem dados e sem a mensagem de erro

  /** consulta o JMS (consulta = item de CONSULTAS; dados = busca do endereço ou corpo). Devolve { status, texto, json } ou estoura Falha */
  async function jms(consulta, dados, token, agente) {
    const { url, rota, corpo, prazo = 55 } = consulta; let r, texto;
    try {
      r = await pedir(JMS + url + (corpo ? '' : '?' + dados), { method: corpo ? 'POST' : 'GET', body: corpo ? JSON.stringify(dados) : undefined, prazo: prazo * 1000, headers: { authToken: token, lang: 'PT', langType: 'PT', timezone: 'GMT-0300', routeName: rota, 'Content-Type': 'application/json;charset=UTF-8',
        Origin: 'https://jmsbr.jtjms-br.com', Referer: 'https://jmsbr.jtjms-br.com/', 'User-Agent': agente || 'Mozilla/5.0' } });
      texto = r.texto;
    } catch (e) { throw e.name === 'TimeoutError' ? new Falha(504, 'o JMS não respondeu em ' + prazo + ' s') : new Falha(502, 'o servidor da página não alcançou o JMS'); }
    try { return { status: r.status, texto, json: JSON.parse(texto) }; } catch (_) { throw new Falha(502, 'o JMS respondeu ' + r.status + ' sem dados: pode estar bloqueando o endereço deste servidor'); }
  }

  /** a planilha só sai para quem tem token que o JMS aceita agora */
  async function exigirToken(token, agente) {
    if (!token) throw new Falha(401, 'falta o token do JMS');
    const h = resumoDe(token), agora = Date.now();
    if (tokensBons.get(h) > agora) return;
    const hoje = agoraBR().slice(0, 10), q = new URLSearchParams({ current: 1, size: 1, searchType: 'manage', pointNetworkCode: BASE, startDateTime: hoje + ' 00:00:00', endDateTime: hoje + ' 23:59:59' });
    const { status, json } = await jms(LISTA, q, token, agente), msg = String((json && json.msg) || '');
    if (!json || json.code !== 1) { tokensBons.delete(h); throw recusou(status, json, msg) ? new Falha(401, 'o JMS recusou o token') : new Falha(502, 'o JMS não confirmou o token: ' + (msg.slice(0, 120) || 'sem mensagem')); }
    for (const [k, ate] of tokensBons) if (ate <= agora) tokensBons.delete(k);
    tokensBons.set(h, agora + VALE_TOKEN);
  }
  /** uma leitura a cada 20 s, dividida entre todos que estão com a página aberta */
  function planilha() {
    if (rec.pedido && Date.now() - rec.em < VALE_PLANILHA) return rec.pedido;
    const novo = { em: Date.now(), pedido: null };
    novo.pedido = lerREC().then(({ linhas, expurgo, aviso }) => { estado = { planilha: 'lida', ...(aviso && { aviso }) }; boa = { em: Date.now(), l: { configurada: true, linhas, expurgo, ...(aviso && { aviso }) } }; return boa.l; }).catch((e) => { estado = { planilha: 'erro', codigo: e.codigo }; if (rec === novo) rec = { em: 0, pedido: null }; if (boa && Date.now() - boa.em < VALE_BOA) return { ...boa.l, aviso: e.message }; throw new Falha(502, e.message); });
    return (rec = novo).pedido;
  }

  /** para quem abre uma página: a última leitura, na hora, e a próxima já pedida. As leituras do servidor a renovam o tempo todo; esperar uma nova do Feishu segurava o Início 12 s (29/12/2026) */
  function planilhaPronta() { const p = planilha(); if (!boa || Date.now() - boa.em >= VALE_PRONTA) return p; p.catch(() => {}); return Promise.resolve(boa.l); }

  /** a planilha só completa o que o JMS não tem. Nunca abriu desde a partida, e já faz 2 minutos? O sistema segue só com o JMS, em vez de parar tudo (29/12/2026); quando ela abrir, entra na volta seguinte */
  const linhasDoPatio = (ler = planilha) => ler().then((x) => x.linhas, (e) => { if (!boa && Date.now() - nasceu > ESPERA_PLANILHA) return []; throw e; });

  /** término da descarga de cada viagem no controle de pátio: só completa o que o JMS não tem. A planilha falhou? Vale a última leitura */
  let fins = null; const lerFins = async (ler = planilha) => { if (!lerREC) return new Map(); try { fins = new Map([...horarios(await linhasDoPatio(ler))].filter(([, x]) => x.fim || x.feito).map(([id, x]) => [id, x.fim + (x.feito ? '|F' : '')])); } catch (e) { if (!fins) throw e; } return fins; };

  /** relatório de bipes: 100 linhas por página e milhares de páginas por dia, então só segue o que a tela usa */
  function enxugar({ json, texto }, campos) {
    if (!campos || json.code !== 1 || !json.data || !Array.isArray(json.data.records)) return texto;
    const { total, pages, records } = json.data;
    return JSON.stringify({ code: 1, data: { total, pages, records: records.map((x) => Object.fromEntries(campos.map((c) => [c, x[c]]))) } });
  }

  const prontas = new Map(), difs = criarDif();
  /** o que toda página precisa saber, junto com o que ela pediu: a versão que está no ar (rede.js recarrega quando muda) e a conta do dia, se mudou desde a que ela mostra (conta.js) */
  function daPagina(req) { if (!req.headers['x-rede']) return null; const h = { 'x-versao': arquivos.versao }, tem = req.headers['x-conta']; if (tem) { const c = tv.contaAgora(); if (c && c.k !== tem) h['x-conta'] = JSON.stringify(c); } return h; }
  /** texto, ou { texto } para guardar a versão comprimida e usar de novo (o texto aberto sai da memória) */
  function responder(req, res, status, dado, mais) {
    const g = typeof dado === 'string' ? { texto: dado } : dado, aceita = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, status === 200 && gasto.calma() > 1.2 && { 'x-calma': Math.round(gasto.calma() * 10) / 10 }, status === 200 && daPagina(req), mais), tenho = status === 200 && aceita && !(mais && mais['Content-Type']) && req.headers['x-tenho'];   // resposta de dados: só os cabeçalhos que valem para ela, que cada um vai de novo a cada pergunta
    if (tenho) return (async () => { const gz = g.gz ? await g.gz : null, x = g.gz && !gz ? null : difs.para(g, gz, tenho); if (!x) return responder({ headers: { 'accept-encoding': 'gzip' } }, res, status, g, mais); res.writeHead(status, Object.assign(h, { 'Content-Encoding': 'gzip', 'Content-Length': x.gz.length }, x.dif && { 'x-dif': x.dif })).end(x.gz); })();
    if (!g.gz && (!aceita || g.texto.length <= 1024)) return void res.writeHead(status, h).end(g.texto);
    if (!g.gz) { const t = g.texto; g.gz = new Promise((ok) => zlib.gzip(t, { level: t.length > 1e6 ? 3 : 6 }, (e, gz) => { if (!e) g.texto = null; ok(e ? null : gz); })); }
    return g.gz.then((gz) => { if (!gz) return res.writeHead(500).end(); if (!aceita) return res.writeHead(status, h).end(zlib.gunzipSync(gz)); res.writeHead(status, Object.assign(h, { 'Content-Encoding': 'gzip' })).end(gz); });
  }
  /** só tempos e consumo, para saber quanto a hospedagem aguenta: em /saude, sem dado nenhum da operação */
  let cpu = { em: Date.now(), uso: process.cpuUsage(), pc: 0 }; const medida = () => { const t = Date.now(); if (t - cpu.em > 5e3) { const u = process.cpuUsage(cpu.uso); cpu = { em: t, uso: process.cpuUsage(), pc: Math.round((u.user + u.system) / (t - cpu.em)) / 10 }; } const m = process.memoryUsage(); return { ligado: Math.round(process.uptime()), memoria: Math.round(m.rss / 1048576), heap: Math.round(m.heapUsed / 1048576), viva: aperto.viva(), aperto: aperto.apertado(), cpu: cpu.pc, tarefas: Object.fromEntries(Object.entries(vigia.ver()).map(([k, { erro, em, ...x }]) => [k, Object.assign(x, { ha: em ? Math.round((Date.now() - em) / 1000) : null })])) }; };
  /** v = a versão pedida: só o endereço com a versão certa pode ser guardado de vez. Na troca de servidor, um pode receber o endereço do outro */
  function arquivo(req, res, caminho, v) {
    const a = arquivos.get(caminho);
    if (!a && arquivos.has(caminho + '/')) return res.writeHead(308, Object.assign({ Location: caminho + '/' }, SEGURANCA)).end();
    if (!a) return res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, SEGURANCA)).end('Página não encontrada');
    if (a.tipo.startsWith('text/html')) bipes.darPassagem();
    const h = Object.assign({ 'Content-Type': a.tipo, 'Cache-Control': v && v === a.etag.slice(1, -1) ? 'public, max-age=31536000, immutable' : /^\/(lib|icons)\//.test(caminho) ? 'public, max-age=604800' : 'no-cache', ETag: a.etag, Vary: 'Accept-Encoding' }, SEGURANCA);
    if (req.headers['if-none-match'] === a.etag) return res.writeHead(304, h).end();
    const gz = a.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); if (gz) h['Content-Encoding'] = 'gzip';
    const corpo = gz ? a.gz : a.corpo; h['Content-Length'] = corpo.length;
    res.writeHead(200, h).end(req.method === 'HEAD' ? undefined : corpo);
  }

  const ligar = () => { if (op.vigiar) vigia.ligar(); };
  const ESPERA_LER = op.esperaLer ?? 3 * 60e3;
  /** antes de atender: traz do servidor que está no ar o que ele já leu, e só então começa a ler */
  async function passar(url) {
    recebida = await passagem.receber(url).catch((e) => { console.log('Passagem: ' + e.message); return null; }); if (recebida) { gasto.pagina('passagem', recebida.bytes);   // saiu do servidor anterior, que fecha antes de contar: entra na conta deste
      // sem token, o anterior não tinha lido nada (31/12/2026, na volta da suspensão): as partes vieram vazias, e nenhuma vale como lida
      if (cofre.atual()) vigia.jaLidas(Object.keys(DEPENDE).filter((t) => recebida.partes.includes(DEPENDE[t]) && (!INTEIRA[t] || INTEIRA[t]()))); if (cofre.atual() && recebida.partes.includes('bipes')) await producao.volta().then(() => vigia.jaLidas(['contas'])).catch((e) => console.log('Contas: ' + e.message)); console.log(`Passagem: ${recebida.partes.length} partes, ${Math.round(recebida.bytes / 2 ** 20)} MB em ${recebida.ms} ms`); } ligar();
    // regra que mudou nesta versão é lida de novo: enquanto o servidor antigo ainda atende, espera a primeira volta do que abre as telas. A parte que veio, mesmo pela metade, não se espera: o antigo também não a tinha pronta
    const veio = (n) => recebida.partes.includes(DEPENDE[n === 'contas' ? 'produtividade' : n]);
    for (const t0 = Date.now(); recebida && recebida.partes.includes('cofre') && op.vigiar && Date.now() - t0 < ESPERA_LER && !['curva', 'kpi', 'expedido', 'produtividade', 'contas'].every((n) => veio(n) || vigia.lidas().includes(n));) await new Promise((ok) => setTimeout(ok, 250)); return recebida;
  }
  if (op.vigiar) { if (!op.passar) ligar(); if (op.publico) setInterval(() => { if (cofre.atual()) fetch(op.publico + '/saude', { signal: AbortSignal.timeout(60e3) }).catch(() => {}); }, ACORDADO).unref(); }   // a hospedagem grátis dorme depois de 15 min sem visita e perde tudo o que leu: enquanto houver token, o servidor visita a si mesmo
  if (op.aquecer && lerREC) planilha().catch((e) => console.log('Planilha do Feishu não lida: ' + e.message));

  const srv = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x'); if (gasto.parado() && u.pathname !== '/saude' && u.pathname !== ROTA) return void res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '3600' }).end('<!doctype html><meta charset=utf-8><title>Em pausa · CGE</title><p>O sistema chegou ao limite de dados da hospedagem neste mês e volta sozinho no dia 1.');   // gasto.js: nunca passa do limite
      if (!(await antigas.pode(req))) throw new Falha(503, antigas.AVISO);
      if (u.pathname.startsWith('/api/')) { if (!/\/(token|passagem)$/.test(u.pathname)) presenca.veio(u.pathname); await cofre.abrir(req); cofre.levar(req, res); gasto.abrir(req); const g = gasto.levar(req); if (g) res.appendHeader('Set-Cookie', g); }
      if (u.pathname === '/api/token' || u.pathname === '/api/tv/token') { if (req.method === 'POST') { await cofre.guardar((await lerCorpo(req)).token); cofre.levar(req, res); } else if (req.method !== 'GET') throw new Falha(405, 'só consulta'); return responder(req, res, 200, JSON.stringify(cofre.estado())); }
      const consulta = u.pathname.startsWith('/api/jms/') ? CONSULTAS.get(u.pathname.slice('/api/jms/'.length)) : null;
      if (u.pathname.startsWith('/api/tv/')) return await tv.tratar(req, u, { json: (st, t, h) => responder(req, res, st, t, h), corpo: () => lerCorpo(req), bruto: (st, h, c) => res.writeHead(st, Object.assign({}, SEGURANCA, h, { 'Content-Length': c.length })).end(c) });
      const post = !!(consulta && consulta.corpo) || ['/api/bipes-lote', '/api/remessas', '/api/chegou', '/api/curva', '/api/curva/cargas', '/api/consulta'].includes(u.pathname);
      if (post ? req.method !== 'POST' : req.method !== 'GET' && req.method !== 'HEAD') throw new Falha(405, 'só consulta');
      const token = String(req.headers.authtoken || '').trim() || (/^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '') || [])[1] || '', agente = req.headers['user-agent'], entrar = () => (token === SISTEMA ? cofre.usar((t) => exigirToken(t, agente)) : exigirToken(token, agente));
      if (u.pathname === ROTA) { if (await passagem.entregar(req, res)) return; throw new Falha(404, 'não encontrado'); }
      if (u.pathname === '/saude' && (/^Render\//i.test(req.headers['user-agent'] || '') || (!req.headers['x-forwarded-for'] && !/^(127\.|localhost)/.test(req.headers.host || '')))) return responder(req, res, 200, '{"ok":true}');   // a hospedagem confere a cada 5 s se o site está vivo: o relatório inteiro gastaria 45 MB por dia
      if (u.pathname === '/saude') return responder(req, res, 200, JSON.stringify({ ok: true, ...estado, techis: lerTechis ? 'ligado' : 'desligado', token: cofre.estado().estado, ...medida(), modulos: modulos.estado(), bipes: bipes.ritmo(), piso: producao.medida(), passagem: recebida, gasto: gasto.ver(), fonte: fonte.medida(), difs: difs.medida(), ...(exp.periodos()[0] && { periodos: exp.periodos() }), ...(antigas.recusadas() && { abasAntigas: antigas.recusadas() }), ...escapados() }));
      if (u.pathname === '/api/pronto/piso') { await entrar(); vigia.olhar(); if (!producao.pronta()) throw new Falha(503, 'o servidor ainda está lendo o dia'); return responder(req, res, 200, { gz: producao.lista() }); }   // o piso remessa por remessa
      if (['/api/pronto/kpi', '/api/pronto/exp', '/api/pronto/prod'].includes(u.pathname)) {   // o que mudou desde a última vez que este aparelho perguntou
        await entrar(); const ate = Number(u.searchParams.get('desde') || 0), serie = u.searchParams.get('serie') || '', nome = u.pathname.slice(12), o = { kpi, exp, prod: producao }[nome]; if (!Number.isFinite(ate) || ate < 0) throw new Falha(400, 'pedido inválido'); vigia.olhar();
        if (nome === 'exp' && u.searchParams.has('so')) { const t = exp.um((u.searchParams.get('so') || '').slice(0, 40)); if (!t) throw new Falha(404, 'este veículo não está na lista de agora'); return responder(req, res, 200, t); }   // as remessas de um veículo só
        if (nome === 'exp' && u.searchParams.has('acha')) { const q = u.searchParams.get('acha') || ''; if (!/^(BR)?\d{7,20}$/i.test(q)) throw new Falha(400, 'remessa inválida'); return responder(req, res, 200, exp.acha(q, u.searchParams.get('de') || '', u.searchParams.get('ate') || '')); }   // em que veículos está uma remessa ou um lote
        if (nome !== 'prod' && u.searchParams.has('leve')) { const meus = (u.searchParams.get('meus') || '').split(',').filter((x) => /^[A-Z0-9-]{6,30}$/i.test(x)).slice(0, 200); const de = u.searchParams.get('de') || '', t = o.leve(meus, de, u.searchParams.get('ate') || ''); if (!t) throw new Falha(400, 'período longo demais'); return responder(req, res, 200, t); } const chave = [nome, ate, serie, o.estado()].join('|'), feito = prontas.get(chave); if (feito && o.pronta()) return responder(req, res, 200, feito);   // muita gente abrindo junto: o mesmo texto, comprimido uma vez só
        const j = o.gz ? { gz: Promise.resolve(o.gz({ ate, serie })) } : { texto: o.ver({ ate, serie }) }; if (o.pronta() && (o.gz || j.texto.length > 50e3)) { prontas.set(chave, j); if (prontas.size > 4) prontas.delete(prontas.keys().next().value); } return responder(req, res, 200, j);
      }
      if (u.pathname === '/api/resumos') {   // a frase e os números de cima de vários módulos num pedido só, para a página principal
        await entrar(); vigia.olhar(); const o = {}; for (const n of new Set((u.searchParams.get('de') || '').split(',').slice(0, 30))) try { o[n] = modulos.ver(n, { resumo: true }); } catch (e) { o[n] = { pronta: false, erro: e.message }; } return responder(req, res, 200, JSON.stringify(o));
      }
      if (u.pathname.startsWith('/api/m/')) {   // a tela pronta de um módulo de indicadores (sempre com a leitura do sistema, a mesma para todos)
        await entrar(); vigia.olhar(); const q = u.searchParams, f = {}; for (const [k, v] of q) if (/^f\.[a-z]{1,12}$/.test(k) && v.length <= 80) f[k.slice(2)] = v;
        const r = modulos.ver(u.pathname.slice(7), { de: q.get('de') || '', ate: q.get('ate') || '', aba: (q.get('aba') || '').slice(0, 20), f, v: q.get('v') || '', resumo: q.has('resumo'), quieto: q.has('adianta') }); return responder(req, res, 200, r.texto !== undefined ? r : JSON.stringify(r));
      }
      if (u.pathname === '/api/consulta') {   // Consulta em massa (POST só porque a lista é grande)
        await entrar(); return responder(req, res, 200, JSON.stringify(await emMassa((await lerCorpo(req)).ids)));
      }
      if (u.pathname === '/api/planilha') {
        await entrar();
        return responder(req, res, 200, JSON.stringify(lerREC ? await planilhaPronta() : { configurada: false, linhas: [] }));
      }
      if (u.pathname === '/api/techis') {
        await entrar(); if (!lerTechis) return responder(req, res, 200, '{"configurada":false,"viagens":{}}');
        const ids = [...new Set((u.searchParams.get('ids') || '').toUpperCase().split(',').filter(Boolean))]; if (!ids.length || ids.length > MAX_IDS || !ids.every((x) => ID.test(x))) throw new Falha(400, 'pedido inválido');
        const viagens = await lerTechis.chegadas(ids).catch((e) => { throw new Falha(502, e.message); }); return responder(req, res, 200, JSON.stringify({ configurada: true, viagens }));
      }
      if (u.pathname === '/api/sorter') {
        await entrar(); const dias = (u.searchParams.get('dias') || '').split(','), agora = agoraDe(); if (!dias.length || dias.length > 3 || !dias.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= agora.slice(0, 10))) throw new Falha(400, 'pedido inválido');
        const l = await sorterDe(token, dias, agora).catch((e) => { throw e instanceof Falha ? e : new Falha(502, e.message); }); return responder(req, res, 200, JSON.stringify({ dias: Object.fromEntries(l.map((x) => [x.dia, x])) }));
      }
      if (u.pathname === '/api/recebidos') {   // os pacotes bipados neste dia que já estavam no CGE: a Produtividade os tira do recebido, e o número fica igual ao da TV
        await entrar(); const dia = u.searchParams.get('dia') || ''; if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Falha(400, 'pedido inválido'); return responder(req, res, 200, JSON.stringify(tv.jaEstavam(dia)));
      }
      if (u.pathname === '/api/bipes') {
        await entrar(); const tipo = u.searchParams.get('tipo'), de = u.searchParams.get('de') || '', sabe = u.searchParams.get('total'); if (!/^[dce]$/.test(tipo || '') || !/^\d{4}-\d{2}-\d{2} \d{2}:\d0:00$/.test(de) || de > agoraDe() || (sabe && !/^\d{1,7}$/.test(sabe))) throw new Falha(400, 'pedido inválido');
        const g = await bipes.ler(comToken(token), tipo, de, sabe ? Number(sabe) : -1); if (g.igual) return responder(req, res, 200, JSON.stringify(g));
        const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || ''); return res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Accept-Encoding' }, SEGURANCA, gzip ? { 'Content-Encoding': 'gzip' } : {})).end(gzip ? g.gz : zlib.gunzipSync(g.gz));
      }
      if (u.pathname === '/api/bipes-lote') {   // os mesmos blocos, muitos de uma vez, só do que já está na memória (POST só porque a lista é grande)
        await entrar(); const { l } = await lerCorpo(req), ate = agoraDe(); if (!Array.isArray(l) || !l.length || l.length > MAX_LOTE || !l.every((x) => Array.isArray(x) && /^[dce]$/.test(x[0]) && /^\d{4}-\d{2}-\d{2} \d{2}:\d0:00$/.test(x[1]) && x[1] <= ate && Number.isInteger(x[2]) && x[2] >= -1)) throw new Falha(400, 'pedido inválido');
        return responder(req, res, 200, { gz: Promise.resolve(bipes.lote(l)) });
      }
      if (u.pathname === '/api/remessas') {   // histórico de cada remessa parada (POST só porque a lista é grande: continua sendo consulta)
        await entrar(); const { ids } = await lerCorpo(req); if (!Array.isArray(ids) || !ids.length || ids.length > MAX_REMESSAS || !ids.every((x) => /^[A-Za-z0-9-]{6,30}$/.test(x))) throw new Falha(400, 'pedido inválido');
        return responder(req, res, 200, JSON.stringify({ r: await bipes.remessas(comToken(token), [...new Set(ids)]) }));
      }
      if (u.pathname === '/api/chegou') {   // o que a viagem mostra sem descarga, conferido no histórico (POST só porque a lista é grande)
        await entrar(); const { base, l } = await lerCorpo(req); if (typeof base !== 'string' || !/^[\p{L}\p{N} .\-_/()]{2,60}$/u.test(base) || !Array.isArray(l) || !l.length || l.length > MAX_CHEGOU || !l.every((x) => Array.isArray(x) && /^[A-Za-z0-9-]{6,30}$/.test(x[0]) && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(x[1]))) throw new Falha(400, 'pedido inválido');
        return responder(req, res, 200, JSON.stringify({ r: await bipes.chegou(comToken(token), base, l, false, true) }));
      }
      if (u.pathname === '/api/curva') {   // viagens de um período (POST só porque manda a lista das que o aparelho já tem)
        await entrar(); const { de, ate, tenho = {}, guarda } = await lerCorpo(req), hoje = agoraDe().slice(0, 10), dia = /^\d{4}-\d{2}-\d{2}$/; if (!dia.test(de) || !dia.test(ate) || de > ate || de < somaDia(hoje, -CURVA_DIAS) || ate > somaDia(hoje, 3) || !tenho || typeof tenho !== 'object' || Object.keys(tenho).length > 2000) throw new Falha(400, 'período inválido');
        return responder(req, res, 200, JSON.stringify(await curva.viagens(comToken(token), { de, ate, tenho, guarda: guarda === true, fins: await lerFins(planilhaPronta) }).catch((e) => { throw e instanceof Falha ? e : new Falha(502, e.message); })));
      }
      if (u.pathname === '/api/curva/cargas') {   // carga e descarga de cada viagem por base: só totais
        await entrar(); const { c = [], d = [] } = await lerCorpo(req), bom = (l) => Array.isArray(l) && l.length <= CURVA_VIAGENS && l.every((x) => Array.isArray(x) && ID.test(x[0]) && /^[0-9a-f]{1,12}$/.test(x[1])); if (!bom(c) || !bom(d) || !(c.length + d.length)) throw new Falha(400, 'pedido inválido');
        return responder(req, res, 200, JSON.stringify(await curva.detalhes(comToken(token), { c, d }).catch((e) => { throw e instanceof Falha ? e : new Falha(502, e.message); })));
      }
      if (u.pathname === '/api/backlog') { await entrar(); return responder(req, res, 200, JSON.stringify(await backlog(comToken(token)))); }
      if (u.pathname === '/api/grupos') { await entrar(); if (!lerDocas) throw new Falha(502, 'grupos de embarque não configurados no servidor'); const d = await lerDocas().catch((e) => { throw new Falha(502, e.message); }); return responder(req, res, 200, JSON.stringify({ bases: Object.fromEntries(Object.entries(d.bases).map(([b, x]) => [b, [x.g, (d.grupos[x.g] || {}).doca || 'A DEFINIR']])) })); }
      if (u.pathname.startsWith('/api/jms/')) {
        if (!consulta) throw new Falha(404, 'consulta não permitida');
        if (!token) throw new Falha(401, 'falta o token do JMS');
        const dados = consulta.corpo ? await lerCorpo(req) : u.searchParams, r = token === SISTEMA ? await cofre.usar((t) => jms(consulta, dados, t, agente), (x) => recusou(x.status, x.json, x.json && x.json.code !== 1 ? String(x.json.msg || '') : '') || semAcesso(x.json), consulta.url) : await jms(consulta, dados, token, agente);
        return responder(req, res, r.status, enxugar(r, consulta.campos));
      }
      arquivo(req, res, u.pathname, u.searchParams.get('v'));
    } catch (e) {
      if (!(e instanceof Falha)) console.error('erro inesperado:', e && String(e.stack || e.message).split('\n').slice(0, 3).join(' | '));
      if (!res.headersSent) responder(req, res, e instanceof Falha ? e.status : 500, JSON.stringify({ erro: e instanceof Falha ? e.message : 'erro no servidor da página' }));
    }
  });
  if (op.publico || op.medir) medir(gasto, srv, (req) => (req.url.startsWith(ROTA) ? 'passagem' : req.url.startsWith('/api/') ? 'telas' : req.url.startsWith('/saude') ? 'saude' : 'arquivos'), antigas.levou); return Object.assign(srv, { passar });
}

module.exports = { criarServidor };
