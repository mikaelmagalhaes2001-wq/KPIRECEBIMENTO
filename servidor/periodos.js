'use strict';
/* EXPEDIDO E NÃO CHEGOU DE OUTROS DIAS (30/12/2026). Hoje já saía pronto do servidor, em 7 KB. "Ontem", "7 dias" e "15 dias" eram lidos por cada aparelho, com as listas de remessas inteiras passando por aqui:
   3 a 4 MB de cada vez, de novo a cada poucos minutos, dos 5 GB que a hospedagem inclui no mês. Agora o servidor lê o período uma vez, para todos, e manda só os totais de cada veículo; a lista de um vem quando alguém o abre.
   O veículo que já está na leitura de hoje (prontos.js) vale como está lá. Os outros ficam aqui, com as listas comprimidas, por um dia: a primeira leitura de 7 dias são uns 14 MB de perguntas ao JMS, e amanhã seis desses dias são os mesmos.
   Só é lido de novo o período que alguém está olhando. */
const zlib = require('node:zlib'), E = require('../public/expedido-n5qnad/core.js'), { solto, emPedacos } = require('./passagem.js');
const DIAS = 16, ATRAS = 35, VALE = 5 * 60e3, GUARDA = 26 * 3600e3, PERIODOS = 4, MAX = 20e6, ADIANTA = 12 * 3600e3, SOSSEGO = 20 * 60e3, DE_NOVO = 6 * 3600e3, JUNTOS = 3;
/** op = { api(consulta, { q, corpo }), planilha() -> Map ID -> linha, chegou(base, lista, porTras), relogio?, calma?, fora?() -> desconsiderados,
    hoje: { ler(id) -> viagem, sabe: Map id -> conferência, por(id, viagem | null, conferência | null) } = os veículos da leitura de hoje, com(viagem, planilha) -> com o que a planilha completa } */
function criarPeriodos(op) {
  const agora = op.relogio || Date.now, br = () => E.agoraBR(agora()), calma = op.calma || (() => 1), outros = new Map(), periodos = new Map(), nasceu = agora();   // outros: id -> { lv: totais, z: [viagem, conferência] comprimidas, conf: quando foi conferida, falta, k, txt }
  const abre = (g) => JSON.parse(zlib.gunzipSync(g.z).toString()), conjunto = (l) => new Set(l.map((x) => String(x).trim().toUpperCase()));
  function guardar(id, t, c, conf) { const s = conjunto(op.fora ? op.fora() : []), lv = E.leve(t, c, () => false), chave = [...s].join(); outros.delete(id); outros.set(id, { lv, z: zlib.gzipSync(JSON.stringify([t, c || null])), conf, falta: lv.pernas.some((p) => p.grupos.some((g) => g.itens > 0)), k: chave, txt: texto(E.leve(t, c, (x) => s.has(x))) }); }
  const texto = (x) => (x ? JSON.stringify(x) : '');

  /** lê do JMS o que falta ou pode ter mudado, e procura as remessas que faltam */
  async function ler(p) {
    const cal = br().slice(0, 10), h = E.diaOp(br()), m = await op.planilha(), lista = await E.listar(op.api, E.somaDia(p.de, -7), p.ate < cal ? p.ate : cal); for (const v of lista) v.deslPlan = E.deslDaPlanilha(m.get(v.id.toUpperCase()));
    const peso = new Map(lista.map((v) => [v.id, E.prioridade(v, p.de, p.ate, h)])), serve = lista.filter((v) => peso.get(v.id) !== null), corta = (t) => E.recorte(op.com(t, m), p.de, p.ate, h), pedir = (base, l) => op.chegou(base, l, p.em > 0 || !p.pressa, true);
    const muda = (v) => { const t = op.hoje.ler(v.id), g = outros.get(v.id); if (t) return E.precisaReler(op.com(t, m), v, br()); return !g || E.precisaReler(op.com(E.daLeve(g.lv), m), v, br()) || (g.falta && agora() - g.conf >= DE_NOVO); };
    const fila = serve.filter(muda).sort((a, b) => peso.get(a.id) - peso.get(b.id)); if (!p.em) { p.ids = serve.map((v) => v.id); p.listou = true; p.lidas = [0, Math.max(1, fila.length)]; }
    let falhas = 0, i = 0; await Promise.all(Array.from({ length: JUNTOS }, async () => {
      while (i < fila.length) {
        const v = fila[i++]; try {
          const dia = op.hoje.ler(v.id), g = outros.get(v.id), [antes, c0] = dia ? [dia, null] : g ? abre(g) : [null, null], t = await E.ler(op.api, v, antes, br()); if (dia) { op.hoje.por(v.id, t, null); continue; }
          const sabe = new Map(c0 ? [[v.id, c0]] : []), r = corta(t); if (r) falhas += await E.conferir({ relogio: agora, viagens: [r], sabe, vale: () => true, gravar: async () => {}, pedir, avancou() {} }) ? 1 : 0; guardar(v.id, t, sabe.get(v.id), agora());
        } catch (e) { if (e.status === 401) { i = fila.length; throw e; } falhas++; } finally { p.lidas[0]++; }
      }
    }));
    // os da leitura de hoje que são de outro dia: ela só confere os de hoje
    falhas += await E.conferir({ relogio: agora, viagens: serve.map((v) => op.hoje.ler(v.id)).filter(Boolean).map(corta).filter(Boolean), sabe: op.hoje.sabe, vale: () => true, gravar: async (id, c) => op.hoje.por(id, null, c), pedir, avancou: (n) => { p.confere = [n, Math.max(p.confere[1], n)]; } });
    p.ids = serve.map((v) => v.id); p.confere = [0, 0]; p.faltas = falhas; p.em = agora(); limpar();
  }
  /** sai o período que ninguém olha há mais de um dia, e o veículo que não é de nenhum; passou da memória, o período mais antigo */
  function limpar() {
    for (const [k, p] of periodos) if (!p.indo && agora() - p.visto > GUARDA) periodos.delete(k); const soma = () => [...outros.values()].reduce((n, g) => n + g.z.length, 0);
    for (;;) { while (periodos.size > PERIODOS) periodos.delete(periodos.keys().next().value); const ficam = new Set([...periodos.values()].flatMap((p) => p.ids)); for (const id of [...outros.keys()]) if (!ficam.has(id) && ![...periodos.values()].some((p) => !p.em)) outros.delete(id); if (soma() <= MAX || periodos.size <= 1) return; periodos.delete(periodos.keys().next().value); }
  }
  const novo = (x) => ({ ids: [], listou: false, lidas: [0, 1], confere: [0, 0], faltas: 0, em: 0, visto: 0, pressa: false, indo: null, velho() { return agora() - this.em > 3 * VALE * calma(); }, ...x }), eu = {
    /** o período que a página pede (velho() = ninguém olhava havia tempo: a tela mostra a hora verdadeira até a releitura acabar); null = longo ou antigo demais para o servidor. A leitura começa aqui, e a resposta não espera por ela */
    olhar(de, ate, pressa = true) {
      const h = E.diaOp(br()); if (!/^\d{4}-\d\d-\d\d$/.test(de) || !/^\d{4}-\d\d-\d\d$/.test(ate) || de > ate || ate > h || E.somaDia(de, DIAS) <= ate || de < E.somaDia(h, -ATRAS)) return null;
      const k = de + '|' + ate, p = periodos.get(k) || novo({ de, ate }); periodos.delete(k); periodos.set(k, p); p.visto = agora(); if (pressa) p.pressa = true; if (!p.indo) limpar();
      if (!p.indo && (!p.em || agora() - p.em >= VALE * calma()) && !(p.erro && agora() - p.erro < 20e3)) p.indo = ler(p).then(() => { p.erro = 0; }, (e) => { p.erro = agora(); console.log('Período do Expedido: ' + e.message); }).finally(() => { p.indo = null; }); return p;
    },
    /** os 7 dias da página, lidos antes de alguém pedir: duas vezes por dia, atrás de tudo, e nunca quando a hospedagem pede economia (gasto.js) */
    adiantar() {
      const h = E.diaOp(br()), de = E.somaDia(h, -6), p = periodos.get(de + '|' + h); if (calma() > 1.5 || agora() - nasceu < SOSSEGO || [...periodos.values()].some((x) => x.indo) || (p && agora() - p.em < ADIANTA)) return; eu.olhar(de, h, false);
    },
    /** os totais dos veículos do período que não estão na leitura de hoje, já em texto */
    leves(p, fora) {
      const s = conjunto(fora), chave = [...s].join(), deTodos = chave === [...conjunto(op.fora ? op.fora() : [])].join(), l = [];   // deTodos: sem nada desconsiderado só naquele aparelho
      for (const id of p.ids) { const g = outros.get(id); if (!g || op.hoje.ler(id)) continue; let t = g.txt; if (g.k !== chave) { const [v, c] = abre(g); t = texto(E.leve(v, c || undefined, (x) => s.has(x))); if (deTodos) { g.k = chave; g.txt = t; } } if (t) l.push(t); }
      return l;
    },
    /** [viagem, conferência] de um veículo, ou null */
    um(id) { const g = outros.get(id); return g ? abre(g) : null; },
    /** em que veículos do período está este texto (remessa ou lote, em maiúsculas) */
    acha: (q, de, ate) => ((periodos.get(de + '|' + ate) || { ids: [] }).ids).map((id) => [id, outros.get(id)]).filter(([, g]) => g && zlib.gunzipSync(g.z).toString().includes(q)).map(([id]) => id),
    medida: () => [periodos.size, outros.size, Math.round([...outros.values()].reduce((n, g) => n + g.z.length, 0) / 1e5) / 10],
    /* passagem.js: os períodos lidos seguem para o servidor novo */
    *sair() { const l = [...periodos.values()].filter((p) => p.em); if (!l.length) return; yield { per: l.map(({ de, ate, ids, em, visto, faltas }) => ({ de, ate, ids, em, visto, faltas, listou: true })) }; for (const x of emPedacos(outros, 60)) yield { out: x }; },
    entrar(x) { for (const p of x.per || []) periodos.set(p.de + '|' + p.ate, novo(p)); for (const [id, g] of x.out || []) { g.z = solto(g.z); outros.set(id, g); } }
  };
  return eu;
}
module.exports = { criarPeriodos };
