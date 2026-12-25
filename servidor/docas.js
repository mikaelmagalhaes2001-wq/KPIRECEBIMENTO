'use strict';
/* PLANO DE DOCAS E LINHAS (planilha do Feishu, somente leitura): de qual grupo de embarque é cada base, a doca e o H EXPED.
   O horário da janela NÃO sai daqui, sai do JMS (saidas.js): o H EXPED só serve para mostrar onde a planilha está diferente.
   O endereço da planilha fica cifrado com o App Secret, que só existe no servidor; FEISHU_DOCAS (opcional) troca por outro. */
const { createHash, createDecipheriv, createCipheriv, randomBytes } = require('node:crypto'), { criarAcesso, celula, norm, LETRA, tokenPlanilha } = require('./feishu.js');
const CIFRADO = 'B3rj_HOtPIg4hyuTRASm-nMFGXGFNmA5ezumlX0Di6-vmE9mYH0pax02i2HruVBDGiwnl6MZBw';
const chaveDe = (s) => createHash('sha256').update('docas ' + s).digest();
const cifrar = (texto, segredo) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', chaveDe(segredo), iv), t = Buffer.concat([c.update(texto, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), t]).toString('base64url'); };
function decifrar(cifrado, segredo) { try { const b = Buffer.from(cifrado, 'base64url'), d = createDecipheriv('aes-256-gcm', chaveDe(segredo), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch (_) { return ''; } }

/** '09:00 H | 15:00 | 0:00' ou '23:00:00 PM' -> ['00:00', '09:00', '15:00'] */
function horas(s) {
  const out = new Set(); for (const m of String(s || '').matchAll(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP])?\.?M?/gi)) { let h = Number(m[1]); const ap = (m[3] || '').toUpperCase(); if (ap === 'A' && h === 12) h = 0; else if (ap === 'P' && h < 12) h += 12; if (h < 24) out.add(String(h).padStart(2, '0') + ':' + m[2]); }
  return [...out].sort();
}
const limpo = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim(), vazio = (s) => !s || /^(-|noinfo|vazio|#n\/a|a definir)$/i.test(s);
/** grade -> [{ NOMEDACOLUNA: valor }] a partir da linha de cabeçalho que tem todas as colunas pedidas */
function tabela(grade, pede) {
  const i = grade.slice(0, 12).findIndex((l) => { const h = l.map(norm); return pede.every((p) => h.includes(p)); }); if (i < 0) return null;
  const cab = grade[i].map(norm); return grade.slice(i + 1).map((l) => { const o = {}; cab.forEach((n, k) => { if (n && !(n in o)) o[n] = limpo(l[k]); }); return o; });
}
/** junta as duas abas: { bases: { base: { g, doca } }, grupos: { grupo: { doca, h } } }. A aba DOCAS E ROTAS manda; o que falta nela vem da ROTAS_PLANEJAMENTO (grupo ou, sem ele, a base que atende) */
function montar(docas, rotas) {
  const bases = {}, grupos = {};
  for (const o of docas || []) {
    const g = o.GRUPODEEMBARQUE, b = o.BASEDESTINO; if (vazio(g) || vazio(b) || /fechou/i.test(b)) continue;
    const x = grupos[g] || (grupos[g] = { doca: '', h: [] }); if (/\d/.test(o.DOCA || '')) x.doca = o.DOCA; x.h = [...new Set(x.h.concat(horas(o.HEXPED)))].sort();
    const n = b.replace(/\s*\(reabriu\)/i, ''); if (!bases[n]) bases[n] = { g };
  }
  for (const o of rotas || []) { const b = o.BASEGERAL; if (vazio(b) || bases[b]) continue; const g = !vazio(o.GRUPODEEMBARQUECGE) ? o.GRUPODEEMBARQUECGE : !vazio(o.ORIGEM) && !/^MG CGE$/i.test(o.ORIGEM) ? o.ORIGEM : ''; if (g) bases[b] = { g }; }
  return { bases, grupos };
}

/** cfg = { appId, secret, planilha?, base? }. Devolve uma função que lê o plano, ou null sem o endereço da planilha */
function criarDocas(cfg) {
  const sp = tokenPlanilha(cfg.planilha || decifrar(CIFRADO, cfg.secret)); if (!sp) return null; const { API, pedir, cabecalho } = criarAcesso(cfg);
  return async () => {
    const headers = await cabecalho(), meta = await pedir(`${API}/sheets/v3/spreadsheets/${sp}/sheets/query`, { headers }), abas = (meta.data && meta.data.sheets) || [], achar = (n) => abas.find((a) => norm(a.title) === n);
    const ler = async (a) => { if (!a) return []; const g = a.grid_properties || {}, f = `${a.sheet_id}!A1:${LETRA(Math.min(g.column_count || 20, 30) - 1)}${Math.min(g.row_count || 400, 1500)}`, j = await pedir(`${API}/sheets/v2/spreadsheets/${sp}/values/${encodeURIComponent(f)}?valueRenderOption=FormattedValue`, { headers }); return ((j.data && j.data.valueRange && j.data.valueRange.values) || []).map((l) => (l || []).map(celula)); };
    const d = tabela(await ler(achar('DOCASEROTAS')), ['GRUPODEEMBARQUE', 'BASEDESTINO', 'HEXPED']); if (!d) throw new Error('não achei a aba DOCAS E ROTAS no plano de docas');
    const p = montar(d, tabela(await ler(achar('ROTASPLANEJAMENTO')), ['BASEGERAL'])); if (!Object.keys(p.bases).length) throw new Error('o plano de docas veio vazio'); return p;
  };
}
module.exports = { criarDocas, cifrar, decifrar, horas, montar, tabela };
