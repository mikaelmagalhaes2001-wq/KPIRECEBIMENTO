'use strict';
/* Lê a aba REC da planilha CGE Controle de Pátio pela API aberta do Feishu (somente leitura).
   Roda só no servidor: o App Secret nunca chega ao navegador. Da planilha saem apenas o ID da viagem e os três horários
   que a tela usa, com as letras de sempre (C = ID VIAGEM, N = CHECK-IN, O = DESLACRE, T = TÉRMINO DESCARGA).
   Se existir a aba EXPURGO (ou DESCONSIDERAR), sai também a lista de viagens e pacotes que a equipe tirou da conta: item, motivo e quem decidiu. */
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

// LAYOUT AUTOMÁTICO: a cada leitura o cabeçalho é lido de novo e cada coluna é achada PELO NOME, então colunas inseridas, movidas ou
// renomeadas não quebram a leitura. Coluna sem nome é posicionada pela vizinha que foi achada.
const norm = (s) => String(s == null ? '' : s).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, '');
const REC = [['STATUS'], ['OFENSOR'], ['IDVIAGEM', 'ID'], ['VEICULOS', 'VEICULO', 'LINHA'], ['ORIGEM'], ['TIPO'], ['QTDPREVISTA', 'QTDPREV'], ['SACAS'], ['BATIDOPROJETADO'], ['CHEGADAPLANEJADA', 'CHEGADAPLAN'], ['KM'], ['CHEGADAPREV'], ['SLACHEGADA'], ['CHECKIN'], ['DESLACRE'],
  ['CHEGADAANTECIPADA'], ['CHEGADAATRASADA'], ['TDOCAGEM'], ['INICIODESCARGA'], ['TERMINODESCARGA'], ['TDESCARGA'], ['TCICLO'], ['SLAREC'], ['CAPACIDADE'], ['QTDRECEBIDA'], ['DIFERENCA'], ['EXPEDNCHEG'], ['TEXPENCHEG', 'TEXPNCHEG'], ['SLAREGIST'],
  ['EXPNCHEG', 'EXPNCHEGOU', 'EXPNAOCHEGOU', 'EXPCHEGOU'], ['RESPONSAVEL'], ['TURNO'], ['VALIDACAO'], ['AVARIA'], ['EXTRAVIO'], ['COMENTARIO'], ['OTIF'], ['CONT1'], ['DIACHEGADA'], ['MESCHEGADA'], ['HORACHEGADA'], ['TURNOCHEGADA'], ['DIADESCARGA'], ['MESDESCARGA'], ['HORADESCARGA'], ['TURNODESCAGA', 'TURNODESCARGA']];
const USADAS = { C: 'IDVIAGEM', N: 'CHECKIN', O: 'DESLACRE', T: 'TERMINODESCARGA' };
// a TV de Recebimento mostra a operação inteira, então lê mais colunas. OBRIGA: sem elas a conta sairia errada, e a leitura para com aviso.
const COLUNAS_TV = Object.assign({ A: 'STATUS', D: 'VEICULOS', E: 'ORIGEM', F: 'TIPO', G: 'QTDPREVISTA', H: 'SACAS', J: 'CHEGADAPLANEJADA', S: 'INICIODESCARGA', Y: 'QTDRECEBIDA', AD: 'EXPNCHEG' }, USADAS);
const OBRIGA_TV = ['STATUS', 'QTDPREVISTA', 'CHEGADAPLANEJADA', ...Object.values(USADAS)];

/** acha cada coluna conhecida no cabeçalho. Devolve { pos[i] = coluna real (ou -1), achadas, faltando: [] } */
function mapear(cab, canon) {
  const h = cab.map(norm), pos = new Array(canon.length).fill(-1), usada = new Set(); let ult = -1, achadas = 0;
  canon.forEach((nomes, i) => {
    let j = -1;
    for (let c = ult + 1; c < h.length && j < 0; c++) if (!usada.has(c) && nomes.includes(h[c])) j = c;
    for (let c = 0; c < h.length && j < 0; c++) if (!usada.has(c) && nomes.includes(h[c])) j = c;
    if (j >= 0) { pos[i] = j; usada.add(j); ult = Math.max(ult, j); achadas++; }
  });
  const nomeOk = pos.map((p) => p >= 0);
  // sem nome (ou nome parecido): mesma distância da vizinha achada. Coluna com OUTRO nome é coluna nova: nunca ocupa o lugar de uma removida.
  const parecida = (t, nomes) => !t || /^\d+$/.test(t) || nomes.some((n) => n.length >= 4 && t.length >= 4 && (t.includes(n) || n.includes(t)));
  for (let i = 0; i < canon.length; i++) {
    if (pos[i] >= 0) continue;
    let a = i - 1; while (a >= 0 && !nomeOk[a]) a--;
    let b = i + 1; while (b < canon.length && !nomeOk[b]) b++;
    const c = a >= 0 ? pos[a] + (i - a) : b < canon.length ? pos[b] - (b - i) : -1;
    if (c >= 0 && c < Math.max(h.length, canon.length + 30) && !usada.has(c) && parecida(h[c] || '', canon[i]) && !(h[c] && canon.some((n, k) => k !== i && nomeOk[k] && n.includes(h[c])))) { pos[i] = c; usada.add(c); }
  }
  return { pos, achadas, faltando: canon.filter((_, i) => pos[i] < 0).map((n) => n[0]) };
}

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

/** cfg = { appId, secret, planilha, base?, colunas?, obriga? } (colunas = letra -> nome da coluna; padrão USADAS). Devolve uma função que lê { linhas: [{ C, N, O, T }] da aba REC, expurgo: [{ item, motivo, quem }] ou null sem a aba } */
function criarLeitor(cfg) {
  const { API, pedir, cabecalho } = criarAcesso(cfg), sp = tokenPlanilha(cfg.planilha);
  const colunas = cfg.colunas || USADAS, obriga = cfg.obriga || Object.values(USADAS);

  /** aba EXPURGO: as colunas são achadas pelo nome; sem cabeçalho valem A = ID ou pacote, B = motivo, C = quem decidiu */
  async function lerExpurgo(aba, headers) {
    const g = aba.grid_properties || {}, faixa = `${aba.sheet_id}!A1:${LETRA(Math.min(g.column_count || 6, 12) - 1)}${Math.min(g.row_count || 2000, 5000)}`;
    const j = await pedir(`${API}/sheets/v2/spreadsheets/${sp}/values/${encodeURIComponent(faixa)}?valueRenderOption=UnformattedValue`, { headers });
    const vals = ((j.data && j.data.valueRange && j.data.valueRange.values) || []).map((l) => (l || []).map(celula)); let col = [0, 1, 2], ini = 0;
    for (let k = 0; k < Math.min(vals.length, 8); k++) { const h = vals[k].map(norm), a = h.findIndex((x) => /^(ID|IDS|IDVIAGEM|VIAGEM|PACOTE|PACOTES|REMESSA|ITEM|ID(OU)?PACOTE)$/.test(x)); if (a >= 0) { col = [a, h.findIndex((x) => /^MOTIVO/.test(x)), h.findIndex((x) => /^(RESPONSAVEL|QUEM|APROVADO)/.test(x))]; ini = k + 1; break; } }
    const c = (l, i) => (i < 0 || l[i] == null ? '' : String(l[i]).replace(/\s+/g, ' ').trim());
    return vals.slice(ini).map((l) => ({ item: c(l, col[0]), motivo: c(l, col[1]).slice(0, 200), quem: c(l, col[2]).slice(0, 80) })).filter((x) => x.item);
  }

  return async function lerREC() {
    const headers = await cabecalho();
    const meta = await pedir(`${API}/sheets/v3/spreadsheets/${sp}/sheets/query`, { headers });
    const aba = ((meta.data && meta.data.sheets) || []).find((a) => String(a.title).trim().toUpperCase() === 'REC');
    if (!aba) throw new Error('a planilha não tem a aba REC');
    const abaExp = meta.data.sheets.find((a) => /^(EXPURGO|DESCONSIDERAR|DESCONSIDERADOS)$/.test(norm(a.title)));
    const grade = aba.grid_properties || {}, larg = Math.max(1, Math.min(grade.column_count || REC.length, REC.length + 26, 90)), passo = larg > 60 ? 1200 : 2000;
    const total = Math.min(grade.row_count || 3000, 25000), linhas = [];
    let cols = null, linhaCab = 1;
    for (let ini = 1; ini <= total; ini += passo) {
      const fim = Math.min(total, ini + passo - 1), faixa = `${aba.sheet_id}!A${ini}:${LETRA(larg - 1)}${fim}`;
      const j = await pedir(`${API}/sheets/v2/spreadsheets/${sp}/values/${encodeURIComponent(faixa)}?valueRenderOption=UnformattedValue`, { headers });
      const vals = (j.data && j.data.valueRange && j.data.valueRange.values) || [];
      if (ini === 1) {
        // cabeçalho: a linha (das 8 primeiras) que mais se parece com o cabeçalho conhecido
        let melhor = null;
        vals.slice(0, 8).forEach((row, k) => { const m = mapear((row || []).map(celula), REC); if (!melhor || m.achadas > melhor.m.achadas) melhor = { m, n: k + 1 }; });
        if (!melhor || melhor.m.achadas < 6 || obriga.some((c) => melhor.m.faltando.includes(c))) throw new Error(cfg.obriga ? 'faltam colunas na aba REC: ' + (melhor ? obriga.filter((c) => melhor.m.faltando.includes(c)).join(', ') : 'cabeçalho não achado') : 'não achei as colunas ID VIAGEM, CHECK-IN, DESLACRE e TÉRMINO DESCARGA na aba REC');
        linhaCab = melhor.n; cols = Object.entries(colunas).map(([letra, nome]) => [letra, melhor.m.pos[REC.findIndex((n) => n[0] === nome)]]);
      }
      vals.forEach((row, k) => {
        if (ini + k <= linhaCab) return;
        const o = {};
        for (const [letra, c] of cols) { if (c < 0) continue; const x = celula((row || [])[c]); if (x !== '') o[letra] = typeof x === 'string' ? x.replace(/\r?\n/g, ' ').trim() : x; }
        if (String(o.C || '').trim()) linhas.push(o);
      });
      const colId = cols.find(([l]) => l === 'C')[1];
      if (vals.length < fim - ini + 1 || vals.slice(-200).every((r) => !r || !r[colId])) break; // acabou o preenchido
    }
    let expurgo = null; if (abaExp && !cfg.colunas) try { expurgo = await lerExpurgo(abaExp, headers); } catch (_) { expurgo = undefined; /* a página fica com a última lista lida */ }
    return { linhas, expurgo };
  };
}

module.exports = { criarLeitor, criarAcesso, limpaValor, mapear, celula, norm, LETRA, tokenPlanilha, REC, COLUNAS_TV, OBRIGA_TV };
