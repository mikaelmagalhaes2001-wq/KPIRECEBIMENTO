'use strict';
/* QUANTIDADE RECEBIDA de cada veículo, para a TV de Recebimento (somente leitura). Vale a lista de bipes de descarga da própria viagem no JMS ("Monitoramento de
   descarga do veículo"): o bipe aparece lá em 10 a 20 s, enquanto o resumo do JMS chega horas atrasado (medido: 1.164 no resumo com 2.764 na lista).
   Conta cada pacote uma vez, na hora do 1º bipe, por qualquer conta: sorter, coletor ou BALANÇA CGE. Não conta a etiqueta de saca (BR + 11 números).
   A balança ficou de fora de 03/12 a 25/12/2026: num caminhão isso escondia 18.051 dos 20.452 pacotes, e a planilha da operação sempre os contou.
   Primeiro pergunta só o TOTAL de bipes, que é leve; a lista inteira só é lida de novo quando o total muda. */
const { BASE } = require('../public/analiserecebcore.js'), { txt, num, diaOp, turno, entre } = require('../public/tv-q7m4xk/regras.js');
const PRIMARIA = 'trackingDeatil/unloading/scan/page', SECUNDARIA = 'tmsBranchTrackingDetail/unloading/scan/page', PARALELO = 3, SACA = /^BR\d{11}$/;
const FECHA_MIN = 180;   // coletor pode mandar bipe atrasado: até 3 h depois do fim o total ainda é conferido

/** bipes -> { q: pacotes, t: { 'AAAA-MM-DD T1': pacotes }, ini, ult } pelo dia e turno da operação em que cada pacote foi bipado */
function contar(bipes) {
  const primeiro = new Map(), t = {}; let ini = '', ult = '';
  for (const x of bipes) { const b = txt(x.billCode), h = txt(x.scanTime); if (!b || h.length < 19 || SACA.test(b)) continue; const a = primeiro.get(b); if (!a || h < a) primeiro.set(b, h); }
  for (const h of primeiro.values()) { const k = diaOp(h) + ' ' + turno(h); t[k] = (t[k] || 0) + 1; if (!ini || h < ini) ini = h; if (h > ult) ult = h; }
  return { q: primeiro.size, t, ini, ult };
}

function criarDescargas(relogio = Date.now) {
  const guardadas = new Map();   // id -> { totais, q, t, ini, ult, em, visto, erro }
  const de = (id, tamanho) => ({ current: 1, size: tamanho, shipmentNo: id, scanNetworkCode: BASE });
  async function inteira(api, caminho, id, total) {
    for (let k = 0, tam = total + 500; k < 3; k++) { const d = (await api(caminho, de(id, tam))) || {}, l = d.records || []; if (l.length >= num(d.total) && l.length >= total) return l; tam = Math.max(num(d.total), total) + 2000; }
    throw new Error('o JMS entregou os bipes de ' + id + ' pela metade');
  }
  /** lê quem está na hora. alvos = [{ id, sit, fim }]; agora = hora de Brasília; avisar() = tem número novo. Devolve quantas falharam */
  async function ler(api, alvos, agora, avisar = () => {}) {
    const vivos = new Set(alvos.map((a) => a.id)), t0 = relogio(); for (const id of [...guardadas.keys()]) if (!vivos.has(id)) guardadas.delete(id);
    const espera = (a) => (a.sit === 'descg' ? 0 : a.sit === 'feito' ? 5 * 60e3 : 40e3);
    const naHora = (a) => { const g = guardadas.get(a.id); if (!g || g.erro) return true; if (a.fim && (!g.visto || g.visto < a.fim)) return true; return !(a.fim && entre(a.fim, g.visto) >= FECHA_MIN) && t0 - g.em >= espera(a) - 5e3; };
    const ordem = { descg: 0, patio: 1, feito: 2 }, l = alvos.filter(naHora).sort((a, b) => (ordem[a.sit] ?? 1) - (ordem[b.sit] ?? 1) || (b.fim || '').localeCompare(a.fim || ''));
    let i = 0, falhas = 0, ultimoErro = null, lidas = 0;
    await Promise.all(Array.from({ length: Math.min(PARALELO, l.length) }, async () => {
      while (i < l.length) {
        const { id } = l[i++], g = guardadas.get(id), caminhos = /^S[ER]TR/i.test(id) ? [PRIMARIA, SECUNDARIA] : [PRIMARIA];   // secundária: cada endereço pode trazer só uma parte
        try {
          const totais = []; for (const c of caminhos) totais.push(num(((await api(c, de(id, 1))) || {}).total));
          if (g && !g.erro && g.totais.join() === totais.join()) { g.em = relogio(); g.visto = agora; lidas++; continue; }
          const bipes = []; for (let k = 0; k < caminhos.length; k++) if (totais[k]) for (const x of await inteira(api, caminhos[k], id, totais[k])) bipes.push(x);
          guardadas.set(id, Object.assign({ totais, em: relogio(), visto: agora }, contar(bipes))); lidas++; avisar();
        } catch (e) { if (e.status === 401) throw e; falhas++; ultimoErro = e; if (g) g.erro = true; }
      }
    }));
    if (falhas && !lidas) throw ultimoErro; return falhas;
  }
  /** { ID: { q, t, ini, ult, visto, velho? } }: visto = até que hora o total foi conferido; velho = a última conferência falhou */
  const todas = () => Object.fromEntries([...guardadas].map(([id, g]) => [id, Object.assign({ q: g.q, t: g.t, ini: g.ini, ult: g.ult, visto: g.visto }, g.erro ? { velho: true } : {})]));
  return { ler, todas };
}

module.exports = { criarDescargas, contar, PRIMARIA, SECUNDARIA };
