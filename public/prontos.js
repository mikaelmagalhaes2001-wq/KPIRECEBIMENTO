'use strict';
/* O QUE O SERVIDOR JÁ LEU do KPI e do Expedido (servidor/prontos.js): ele relê o JMS sozinho a cada 30 segundos, com ou sem gente na página, e aqui só se pega o que mudou desde a última vez.
   A marca { serie, ate } diz até onde este aparelho já pegou; fica guardada junto com as viagens, na mesma gravação. Servidor reiniciado = outra série: vem tudo de novo.
   Volta null quando o servidor não serve (versão diferente da página, sem resposta): aí a página lê o JMS ela mesma, como antes. */
(function (root) {
  const RITMO = 30e3, ESPERA = 4 * 60e3; const desde = {};
  /** nome: 'kpi' | 'exp'. { espera: true, j } = o servidor ainda está na primeira leitura, com o andamento em j.lidas */
  async function pegar(nome, versao, marca, mais = '') {
    const tk = (root.TokenJms.ler() || {}).valor; if (!tk) return null; let r, j; const m = marca || {};
    try { r = await fetch(`/api/pronto/${nome}?desde=${m.ate || 0}&serie=${encodeURIComponent(m.serie || '')}${mais}`, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(90e3), headers: { authToken: tk } }); if (r.status === 401) { root.TokenJms.recusado(); return null; } if (!r.ok) return null; j = await r.json(); } catch (_) { return null; }
    root.TokenJms.valeu(tk); if (j.versao !== versao) return null; if (!j.pronta) { desde[nome] = desde[nome] || Date.now(); return Date.now() - desde[nome] < ESPERA ? { espera: true, j } : null; } delete desde[nome]; return { j, marca: { serie: j.serie, ate: j.ate } };
  }
  const A = () => root.ANREC;
  root.Prontos = {
    RITMO, pegar,
    /** KPI: põe o que mudou em o.v (viagens) e o.t (Techis) e guarda no aparelho. o.marca = a marca lida junto com as viagens guardadas */
    async kpi(o) {
      const x = await pegar('kpi', A().VERSAO, o.marca); if (!x || x.espera) return x; const { j } = x, pares = [], fora = j.fora.filter((k) => (k[0] === 'v' ? o.v : o.t).delete(k.slice(2)));
      if (j.cheio) { const h = A().agoraBR().slice(0, 10), a = A().somaDia(h, 1 - A().ANTES), b = A().somaDia(h, A().DEPOIS - 1), tem = new Set(j.m.map((p) => p[0])); for (const [id, v] of o.v) if (v && v.partida && v.partida.slice(0, 10) >= a && v.partida.slice(0, 10) <= b && !tem.has('v:' + id)) { o.v.delete(id); fora.push('v:' + id); } }   // cancelada no JMS enquanto este aparelho estava fechado
      for (const [k, v] of j.m) { (k[0] === 'v' ? o.v : o.t).set(k.slice(2), v); pares.push([k, v]); } o.marca = x.marca;
      try { if (fora.length) await root.Memoria.apagar(fora); if (pares.length) await root.Memoria.gravar(pares.concat([['srv', x.marca]])); } catch (_) { /* aparelho que não guarda: vale o que está na memória */ } return x;
    },
    /** KPI só com o que o Início mostra: as viagens de hoje e as que ainda correm. Nada é guardado no aparelho */
    async kpiLeve(o) { const x = await pegar('kpi', A().VERSAO, null, '&leve=1'); if (!x || x.espera) return x; const m = (c) => new Map(x.j.leve.filter((p) => p[0][0] === c).map(([k, v]) => [k.slice(2), v])); o.v = m('v'); o.t = m('t'); return x; },
    /** Expedido com as remessas só contadas: { j, v: Map id -> viagem }, uns 10 KB. Nada é guardado no aparelho */
    async leve() { const E = root.ENC, x = await pegar('exp', E.VERSAO, null, '&leve=1'); return !x || x.espera ? x : { j: x.j, v: new Map(x.j.leve.map((t) => [t.id, E.daLeve(t)])) }; },
    /** Expedido: o mesmo, com o.v (veículos), o.sabe (remessas procuradas), o.prazo e o.ids */
    async exp(o) {
      const x = await pegar('exp', root.ENC.VERSAO, o.marca); if (!x || x.espera) return x; const { j } = x, g = {}, fora = j.fora.filter((k) => (k[0] === 'v' ? o.v : o.sabe).delete(k.slice(2)));
      for (const [k, v] of j.m) { (k[0] === 'v' ? o.v : o.sabe).set(k.slice(2), v); g[k] = v; } o.marca = x.marca; for (const k in j.prazo) if (!o.prazo[k]) { o.prazo[k] = j.prazo[k]; g.prazo = o.prazo; }   // o que faltava quando o prazo venceu: vale o registro mais antigo
      try { if (fora.length) await root.Guarda.apagar(fora); if (Object.keys(g).length) await root.Guarda.gravar(Object.assign(g, { srv: Object.assign({ em: j.em }, x.marca), ids: j.ids })); } catch (_) { /* idem */ } return x;
    }
  };
})(window);
