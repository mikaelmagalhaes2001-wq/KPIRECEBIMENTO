'use strict';
/* REGRA DOS GRUPOS DE EMBARQUE: base -> grupo -> número da doca. É a única coisa que não vem do JMS na Ordem de descarga (pedido da operação em 25/12/2026): horário, linha, viagem e
   caminho são dele (prazos.js, saidas.js), e quando ele leva a base por outro grupo vale ele. Horário do arquivo não sai daqui.
   Vale a regra corrigida que a operação mandou em 25/12/2026 (plano.js, cifrada); a do Feishu (somente leitura) só completa base que falte nela.
   O endereço fica cifrado com o App Secret, que só existe no servidor; FEISHU_DOCAS (opcional) troca por outro. */
const { createHash, createDecipheriv, createCipheriv, randomBytes } = require('node:crypto'), zlib = require('node:zlib'), PLANO = require('./plano.js'), { criarAcesso, celula, norm, LETRA, tokenPlanilha } = require('./feishu.js');
const CIFRADO = 'B3rj_HOtPIg4hyuTRASm-nMFGXGFNmA5ezumlX0Di6-vmE9mYH0pax02i2HruVBDGiwnl6MZBw';
const chaveDe = (s) => createHash('sha256').update('docas ' + s).digest();
const cifrar = (texto, segredo) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', chaveDe(segredo), iv), t = Buffer.concat([c.update(texto, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), t]).toString('base64url'); };
function decifrar(cifrado, segredo) { try { const b = Buffer.from(cifrado, 'base64url'), d = createDecipheriv('aes-256-gcm', chaveDe(segredo), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch (_) { return ''; } }

const limpo = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim(), vazio = (s) => !s || /^(-|noinfo|vazio|#n\/a|a definir)$/i.test(s);
/** grade -> [{ NOMEDACOLUNA: valor }] a partir da linha de cabeçalho que tem todas as colunas pedidas */
function tabela(grade, pede) {
  const i = grade.slice(0, 12).findIndex((l) => { const h = l.map(norm); return pede.every((p) => h.includes(p)); }); if (i < 0) return null;
  const cab = grade[i].map(norm); return grade.slice(i + 1).map((l) => { const o = {}; cab.forEach((n, k) => { if (n && !(n in o)) o[n] = limpo(l[k]); }); return o; });
}
const igual = (a, b) => norm(a) === norm(b);
/** junta as duas abas: { bases: { base: { g, gs?, rot? } }, grupos: { grupo: { doca } } }, na ordem das docas. gs = a base está em mais de um grupo na DOCAS E ROTAS; rot = a ROTAS_PLANEJAMENTO diz outro grupo. A aba DOCAS E ROTAS manda; o que falta nela vem da ROTAS_PLANEJAMENTO (grupo ou, sem ele, a base que atende) */
function montar(docas, rotas) {
  const bases = {}, grupos = {};
  for (const o of docas || []) {
    const g = o.GRUPODEEMBARQUE, b = o.BASEDESTINO; if (vazio(g) || vazio(b) || /fechou/i.test(b)) continue;
    const x = grupos[g] || (grupos[g] = { doca: '' }); if (/\d/.test(o.DOCA || '')) x.doca = o.DOCA;
    const n = b.replace(/\s*\(reabriu\)/i, ''); if (!bases[n]) bases[n] = { g }; else if (!(bases[n].gs || [bases[n].g]).some((y) => igual(y, g))) bases[n].gs = (bases[n].gs || [bases[n].g]).concat(g);
  }
  for (const o of rotas || []) { const b = o.BASEGERAL, ge = o.GRUPODEEMBARQUECGE; if (vazio(b)) continue; if (bases[b]) { if (!vazio(ge) && grupos[ge] && !(bases[b].gs || [bases[b].g]).some((y) => igual(y, ge))) bases[b].rot = ge; continue; } const g = !vazio(o.GRUPODEEMBARQUECGE) ? o.GRUPODEEMBARQUECGE : !vazio(o.ORIGEM) && !/^MG CGE$/i.test(o.ORIGEM) ? o.ORIGEM : ''; if (g) bases[b] = { g }; }
  return { bases, grupos };
}

/** regra corrigida: { grupos: { grupo: { doca } }, bases: { base: { g } } }, na ordem das docas; null sem o App Secret certo */
function doArquivo(segredo) {
  const t = decifrar(PLANO, segredo); if (!t) return null; const { g, b } = JSON.parse(zlib.inflateRawSync(Buffer.from(t, 'base64')).toString('utf8'));
  return { grupos: Object.fromEntries(Object.entries(g).map(([k, x]) => [k, { doca: x.doca }])), bases: Object.fromEntries(Object.entries(b).map(([k, x]) => [k, { g: x }])) };
}
/** o plano inteiro, para o módulo Plano de docas: { grupos: { grupo: { doca, h: ['HH:MM'], est } }, seg: { base: segmento }, linhas: { doca: linha de esteira } }. O horário daqui só serve para comparar com o do JMS, que é o que vale */
function plano(segredo) {
  const t = decifrar(PLANO, segredo); if (!t) return null; const o = JSON.parse(zlib.inflateRawSync(Buffer.from(t, 'base64')).toString('utf8'));
  return { grupos: Object.fromEntries(Object.entries(o.g).map(([k, x]) => [k, { doca: x.doca, est: x.e || '', h: (String(x.h || '').match(/\d{1,2}:\d{2}/g) || []).map((h) => h.padStart(5, '0')).sort() }])), seg: o.s || {}, linhas: o.l || {} };
}
/** a do Feishu só acrescenta base que a corrigida não tem, e só em grupo que ainda existe nela */
function completar(certa, feishu) {
  if (!certa || !feishu) return certa || feishu; const curto = (b) => norm(b).replace(/MG$/, ''), tem = new Set(Object.keys(certa.bases).map(curto)), nome = new Map(Object.keys(certa.grupos).map((g) => [norm(g), g])), bases = Object.assign({}, certa.bases);
  for (const [b, x] of Object.entries(feishu.bases)) if (!tem.has(curto(b)) && nome.has(norm(x.g))) bases[b] = { g: nome.get(norm(x.g)) };
  return { bases, grupos: certa.grupos };
}

/** cfg = { appId, secret, planilha?, base? }. Devolve uma função que lê a regra, ou null sem ela */
function criarDocas(cfg) {
  const certa = doArquivo(cfg.secret), sp = tokenPlanilha(cfg.planilha || decifrar(CIFRADO, cfg.secret)); if (!sp) return certa && (async () => certa); const { API, pedir, cabecalho } = criarAcesso(cfg);
  const doFeishu = async () => {
    const headers = await cabecalho(), meta = await pedir(`${API}/sheets/v3/spreadsheets/${sp}/sheets/query`, { headers }), abas = (meta.data && meta.data.sheets) || [], achar = (n) => abas.find((a) => norm(a.title) === n);
    const ler = async (a) => { if (!a) return []; const g = a.grid_properties || {}, f = `${a.sheet_id}!A1:${LETRA(Math.min(g.column_count || 20, 30) - 1)}${Math.min(g.row_count || 400, 1500)}`, j = await pedir(`${API}/sheets/v2/spreadsheets/${sp}/values/${encodeURIComponent(f)}?valueRenderOption=FormattedValue`, { headers }); return ((j.data && j.data.valueRange && j.data.valueRange.values) || []).map((l) => (l || []).map(celula)); };
    const d = tabela(await ler(achar('DOCASEROTAS')), ['GRUPODEEMBARQUE', 'BASEDESTINO']); if (!d) throw new Error('não achei os grupos de embarque');
    const p = montar(d, tabela(await ler(achar('ROTASPLANEJAMENTO')), ['BASEGERAL'])); if (!Object.keys(p.bases).length) throw new Error('os grupos de embarque vieram vazios'); return p;
  };
  return async () => { let f = null; try { f = await doFeishu(); } catch (e) { if (!certa) throw e; } return completar(certa, f); };
}
module.exports = { criarDocas, cifrar, decifrar, montar, tabela, completar, doArquivo, plano };
