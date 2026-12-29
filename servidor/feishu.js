'use strict';
/* Lê a aba REC da planilha CGE Controle de Pátio pela API aberta do Feishu (somente leitura).
   Roda só no servidor: o App Secret nunca chega ao navegador. Da planilha saem apenas o ID da viagem e os três horários
   que a tela usa, com as letras de sempre (C = ID VIAGEM, N = CHECK-IN, O = DESLACRE, T = TÉRMINO DESCARGA).
   Se existir a aba EXPURGO (ou DESCONSIDERAR), sai também a lista de viagens e pacotes que a equipe tirou da conta: item, motivo e quem decidiu. */
const { achar, lembrar, mapear, abasDe, norm, idDe, ID, TITULO } = require('./colunas.js');
const LETRA = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const tokenPlanilha = (s) => { const m = String(s || '').match(/\/sheets\/([A-Za-z0-9]+)/); return m ? m[1] : String(s || '').trim(); };

/** configuração colada com espaço, aspas ou a linha inteira do arquivo (window.FEISHU_CHAVE = '...';): fica só o valor */
function limpaValor(s) {
  const t = String(s || '').trim(), m = /=\s*(["'])(.*?)\1/.exec(t);
  return (m ? m[2] : t.replace(/^["']+|["';]+$/g, '')).trim();
}

/** valor de uma célula: texto simples ou número (datas vêm como número de série do Excel) */
function celula(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map((s) => (s && typeof s === 'object' ? (s.text != null ? s.text : s.link || '') : String(s))).join('').trim();
  if (typeof v === 'object') return v.text != null ? String(v.text) : '';
  return v;
}

// Os nomes conhecidos das colunas da aba REC, na ordem do modelo original. Onde cada uma está hoje quem descobre é colunas.js, a cada leitura
const REC = [['STATUS'], ['OFENSOR'], ['IDVIAGEM', 'ID'], ['VEICULOS', 'VEICULO', 'LINHA'], ['ORIGEM'], ['TIPO'], ['QTDPREVISTA', 'QTDPREV'], ['SACAS'], ['BATIDOPROJETADO'], ['CHEGADAPLANEJADA', 'CHEGADAPLAN'], ['KM'], ['CHEGADAPREV'], ['SLACHEGADA'], ['CHECKIN'], ['DESLACRE'],
  ['CHEGADAANTECIPADA'], ['CHEGADAATRASADA'], ['TDOCAGEM'], ['INICIODESCARGA'], ['TERMINODESCARGA'], ['TDESCARGA'], ['TCICLO'], ['SLAREC'], ['CAPACIDADE'], ['QTDRECEBIDA'], ['DIFERENCA'], ['EXPEDNCHEG'], ['TEXPENCHEG', 'TEXPNCHEG'], ['SLAREGIST'],
  ['EXPNCHEG', 'EXPNCHEGOU', 'EXPNAOCHEGOU', 'EXPCHEGOU'], ['RESPONSAVEL'], ['TURNO'], ['VALIDACAO'], ['AVARIA'], ['EXTRAVIO'], ['COMENTARIO'], ['OTIF'], ['CONT1'], ['DIACHEGADA'], ['MESCHEGADA'], ['HORACHEGADA'], ['TURNOCHEGADA'], ['DIADESCARGA'], ['MESDESCARGA'], ['HORADESCARGA'], ['TURNODESCAGA', 'TURNODESCARGA']];
const USADAS = { A: 'STATUS', C: 'IDVIAGEM', N: 'CHECKIN', O: 'DESLACRE', T: 'TERMINODESCARGA' }; 
// a TV de Recebimento mostra a operação inteira, então lê mais colunas. Só o ID da viagem é indispensável: sem outra coluna a leitura segue, a tela avisa qual falta e o JMS responde pelo resto
const COLUNAS_TV = Object.assign({ D: 'VEICULOS', E: 'ORIGEM', F: 'TIPO', G: 'QTDPREVISTA', H: 'SACAS', J: 'CHEGADAPLANEJADA', S: 'INICIODESCARGA', Y: 'QTDRECEBIDA', AD: 'EXPNCHEG' }, USADAS);

/** acesso à API do Feishu com o app da operação: { API, pedir(url, op), cabecalho() } */
function criarAcesso(cfg) {
  const API = (cfg.base || 'https://open.feishu.cn') + '/open-apis'; let tk = null; // { valor, ate }

  async function pedir(url, op) {
    let res, j = null;
    try { res = await fetch(url, Object.assign({ signal: AbortSignal.timeout(30e3) }, op)); } catch (e) { throw new Error(e.name === 'TimeoutError' ? 'o Feishu não respondeu em 30 s' : 'o servidor não alcançou open.feishu.cn'); }
    try { j = await res.json(); } catch (_) { /* sem corpo */ }
    if (!j) throw new Error('o Feishu respondeu ' + res.status + ' sem dados');
    if (j.code !== 0) {
      const dica = { 10003: 'App ID ou App Secret errados', 10014: 'App Secret errado', 99991663: 'App ID ou App Secret errados', 99991664: 'App ID ou App Secret errados', 91403: 'o app não tem acesso a esta planilha (adicionar como colaborador)', 1310214: 'planilha não encontrada', 99991672: 'o app não tem a permissão de leitura de planilhas' }[j.code];
      const n = cfg.secret.length, tam = j.code === 10014 && n !== 32 ? `: o FEISHU_APP_SECRET do servidor tem ${n} caracteres, o certo são 32` : '';
      throw Object.assign(new Error((dica || j.msg || 'erro') + ' (código ' + j.code + ')' + tam), { codigo: j.code });
    }
    return j;
  }
  async function token() {
    if (tk && tk.ate > Date.now() + 60e3) return tk.valor;
    const j = await pedir(API + '/auth/v3/tenant_access_token/internal', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ app_id: cfg.appId, app_secret: cfg.secret }) });
    tk = { valor: j.tenant_access_token, ate: Date.now() + (j.expire || 7200) * 1000 };
    return tk.valor;
  }
  return { API, pedir, cabecalho: async () => ({ Authorization: 'Bearer ' + await token() }) };
}

const MIN_COLUNAS = 3, ESPERA_SUMIU = 90e3, VALE_MES = 2 * 60e3;   // colunas achadas (com o ID) para a aba valer; quanto esperar antes de aceitar que uma coluna saiu; de quanto em quanto tempo reler a aba de outro mês
/** cfg = { appId, secret, planilha, base?, colunas?, memoria?, relogio? } (colunas = letra -> nome da coluna; padrão USADAS; memoria = o que a última leitura viu, dividido entre os leitores da mesma planilha).
    Devolve uma função que lê { linhas: [{ A, C, N, O, T }] da aba REC, expurgo: [{ item, motivo, quem }] ou null sem a aba, aviso: '' ou qual coluna falta, onde: { nome: por onde foi achada } } */
function criarLeitor(cfg) {
  const { API, pedir, cabecalho } = criarAcesso(cfg), sp = tokenPlanilha(cfg.planilha), relogio = cfg.relogio || Date.now;
  const colunas = cfg.colunas || USADAS, usadas = Object.values(colunas), mem = cfg.memoria || {}, sumidas = new Map(), meses = new Map(); if (!mem.cols) mem.cols = new Map();

  /** aba EXPURGO: as colunas são achadas pelo nome; sem cabeçalho valem A = ID ou pacote, B = motivo, C = quem decidiu */
  async function lerExpurgo(aba, headers) {
    const g = aba.grid_properties || {}, faixa = `${aba.sheet_id}!A1:${LETRA(Math.min(g.column_count || 6, 12) - 1)}${Math.min(g.row_count || 2000, 5000)}`;
    const j = await pedir(`${API}/sheets/v2/spreadsheets/${sp}/values/${encodeURIComponent(faixa)}?valueRenderOption=UnformattedValue`, { headers });
    const vals = ((j.data && j.data.valueRange && j.data.valueRange.values) || []).map((l) => (l || []).map(celula)); let col = [0, 1, 2], ini = 0;
    for (let k = 0; k < Math.min(vals.length, 8); k++) { const h = vals[k].map(norm), a = h.findIndex((x) => /^(ID|IDS|IDVIAGEM|VIAGEM|PACOTE|PACOTES|REMESSA|ITEM|ID(OU)?PACOTE)$/.test(x)); if (a >= 0) { col = [a, h.findIndex((x) => /^MOTIVO/.test(x)), h.findIndex((x) => /^(RESPONSAVEL|QUEM|APROVADO)/.test(x))]; ini = k + 1; break; } }
    const c = (l, i) => (i < 0 || l[i] == null ? '' : String(l[i]).replace(/\s+/g, ' ').trim());
    return vals.slice(ini).map((l) => ({ item: c(l, col[0]), motivo: c(l, col[1]).slice(0, 200), quem: c(l, col[2]).slice(0, 80) })).filter((x) => x.item);
  }

  /** uma aba da operação, do cabeçalho ao fim do preenchido: { linhas, r (onde está cada coluna), grade } ou null se ela não tem o que se espera */
  async function lerAba(aba, headers, memoria) {
    const g = aba.grid_properties || {}, larg = Math.max(1, Math.min(g.column_count || REC.length, 120)), passo = larg > 60 ? 1200 : 2000, total = Math.min(g.row_count || 3000, 25000), linhas = []; let r = null, fimCol = larg, grade = null;
    for (let ini = 1; ini <= total; ini += passo) {
      const fim = Math.min(total, ini + passo - 1), faixa = `${aba.sheet_id}!A${ini}:${LETRA(fimCol - 1)}${fim}`, j = await pedir(`${API}/sheets/v2/spreadsheets/${sp}/values/${encodeURIComponent(faixa)}?valueRenderOption=UnformattedValue`, { headers });
      const vals = ((j.data && j.data.valueRange && j.data.valueRange.values) || []).map((l) => (l || []).map(celula));
      if (!r) { r = achar(vals, REC, usadas, memoria); grade = vals; if (r.pos.IDVIAGEM < 0 || usadas.length - r.faltam.length < MIN_COLUNAS) return null; fimCol = Math.min(larg, Math.max(...Object.values(r.pos)) + 1); }
      const colId = r.pos.IDVIAGEM; vals.forEach((l, k) => {
        if (ini === 1 && k <= r.cab) return; const id = idDe(l[colId]); if (!id || (r.cab < 0 && !ID.test(id)) || REC[2].includes(norm(id))) return;   // cabeçalho repetido no meio da lista não é viagem
        const o = {}; for (const [letra, nome] of Object.entries(colunas)) { const c = r.pos[nome], x = c < 0 ? '' : l[c]; if (x !== '' && x != null) o[letra] = typeof x === 'string' ? x.replace(/\r?\n/g, ' ').trim() : x; } linhas.push(o);
      });
      if (vals.length < fim - ini + 1 || vals.slice(-200).every((l) => l[colId] === '' || l[colId] == null)) break; // acabou o preenchido
    }
    return { linhas, r, grade };
  }

  return async function lerREC() {
    const headers = await cabecalho(), meta = await pedir(`${API}/sheets/v3/spreadsheets/${sp}/sheets/query`, { headers }), sheets = (meta.data && meta.data.sheets) || [], { l: abas, meses: outras } = abasDe(sheets, mem.aba);
    let lida = null, aba = null; for (const a of abas.slice(0, 10)) { const x = await lerAba(a, headers, mem.cols); if (x && (norm(a.title) === 'REC' || a.sheet_id === mem.aba || x.r.faltam.length <= usadas.length / 2)) { lida = x; aba = a; break; } }
    if (!lida) throw new Error(sheets.some((a) => norm(a.title) === 'REC') ? 'não achei a coluna ID VIAGEM e as de horário na aba REC' : 'não achei a aba REC nem outra com as mesmas colunas');
    // coluna que estava na última leitura e agora não está: pode ser alguém mexendo no título neste instante. A última leitura continua valendo até a mudança se confirmar
    const { r } = lida, agora = relogio(); for (const n of usadas) if (!r.faltam.includes(n)) sumidas.delete(n); else if (mem.cols.has(n) && !sumidas.has(n)) sumidas.set(n, agora);
    const novas = r.faltam.filter((n) => sumidas.has(n) && agora - sumidas.get(n) < ESPERA_SUMIU); if (novas.length) throw new Error('a coluna ' + novas.map((n) => TITULO[n]).join(', ') + ' sumiu da planilha: conferindo a mudança');
    lembrar(mem.cols, lida.grade.slice(r.cab + 1), r, usadas); mem.aba = aba.sheet_id;
    // aba de outro mês (REC DEZ…): entra antes, e a linha da aba atual vale por cima
    let linhas = lida.linhas; const antigas = []; for (const a of outras) if (a !== aba) { let m = meses.get(a.sheet_id); if (!m || agora - m.em > VALE_MES) { const x = await lerAba(a, headers).catch(() => undefined); m = { em: agora, l: x === undefined ? (m ? m.l : []) : x ? x.linhas : [] }; meses.set(a.sheet_id, m); } antigas.push(...m.l); }
    if (antigas.length) { const tem = new Set(linhas.map((o) => idDe(o.C))); linhas = antigas.filter((o) => !tem.has(idDe(o.C))).concat(linhas); }
    const abaExp = sheets.find((a) => /^(EXPURGO|DESCONSIDERAR|DESCONSIDERADOS)$/.test(norm(a.title)));
    let expurgo = null; if (abaExp && !cfg.colunas) try { expurgo = await lerExpurgo(abaExp, headers); } catch (_) { expurgo = undefined; /* a página fica com a última lista lida */ }
    const f = r.faltam.map((n) => TITULO[n]); return { linhas, expurgo, onde: r.como, aviso: f.length ? `a planilha está sem ${f.length === 1 ? 'a coluna' : 'as colunas'} ${f.join(', ')}` : '' };
  };
}

module.exports = { criarLeitor, criarAcesso, limpaValor, mapear, celula, norm, LETRA, tokenPlanilha, REC, COLUNAS_TV, USADAS };
