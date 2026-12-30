'use strict';
/* LANÇADO NO JMS (somente leitura): o bipe de pacote problemático "Encomenda expedida mas não chegou" feito pelo CGE, ao vivo, e de qual veículo é cada um (pedido de 30/12/2026: "de cada veículo, para mensurar o lançado").
   Antes só se sabia do registro pelo histórico, na procura de cada pacote: o dos dias anteriores levava até 6 horas para aparecer (30/12/2026: 13 de 5.284), e o de quem chegou não era guardado.
   O JMS não diz o veículo no lançamento. Ele sai do pacote: o lançamento é da viagem em que o pacote estava carregado naquela hora. Medido nos 5.284 pacotes lançados de 29 para 30/12/2026:
   1) 4.518 estão na lista "carregado sem descarga" de um veículo, com o carregamento antes do lançamento;
   2) os outros 766 já tinham saído da lista: 708 foram descarregados na própria viagem, 216 antes e 492 depois de lançados. O último carregamento antes do lançamento diz a viagem (764 dos 766).
   Pacote em mais de um veículo (76): vale o último carregamento. No mais antigo só conta se ele também não chegou lá: já lançado, não falta lançar outra vez. */
const zlib = require('node:zlib'), { NAO_CHEGOU } = require('./chegou.js'), { emPedacos } = require('./passagem.js');
const BLOCO = 600e3, DIA = 864e5, DIAS = 6, JUNTOS = 6, POR_VOLTA = 72, CALMO = 20 * 60e3, DE_NOVO = 5 * 60e3, FECHA = 75 * 60e3, ORFAS_VOLTA = 480, NOVOS = 10 * 60e3, MUITAS = 60e3;
const ms = (s) => Date.parse(s.replace(' ', 'T') + 'Z'), hora = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

/** f em cada item, n por vez */
async function emFila(l, n, f) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, l.length) }, async () => { while (i < l.length) await f(l[i++]); })); }
/** bipes = criarBipes(); agoraBR() = 'AAAA-MM-DD HH:MM:SS' de Brasília; relogio = agora em ms */
function criarLancados(bipes, agoraBR, relogio = Date.now) {
  const blocos = new Map(), orfas = new Map(); let mapa = new Map(), versao = 0, em = 0, faltam = -1, desde = '', pendentes = [];   // blocos: início -> { total, em, fim, l: [[remessa, hora]] }; mapa: remessa -> [horas em que foi lançada]; orfas: 'remessa|hora' -> viagem, ou '' se o histórico não diz
  const semPressa = (api) => Object.assign((...x) => api(...x), { fundo: true });
  const inicio = (agora) => { const d = ms(hora(agora).slice(0, 10) + ' 22:00:00'); return d <= agora ? d : d - DIA; };
  return {
    /** uma volta: o bloco de 10 minutos que enche e o que ainda pode mudar; do dia de hoje para trás, até os dias que a página alcança. true = não falta nenhum */
    async ler(api) {
      const agora = ms(agoraBR()), d0 = inicio(agora), ate = d0 - DIAS * DIA, l = []; let mudou = false;
      for (let t = Math.floor(agora / BLOCO) * BLOCO; t >= ate; t -= BLOCO) { const g = blocos.get(t), s = g && bipes.emDia && bipes.emDia('p', hora(t)); if (s ? s !== g.marca : !g || (!g.fim && (agora - t - BLOCO < CALMO || relogio() - g.em > DE_NOVO))) l.push(t); }
      for (const t of blocos.keys()) if (t < ate) { blocos.delete(t); mudou = true; }
      const atras = semPressa(api); if (bipes.diaPassado && !l.length) for (let n = 1; n <= DIAS; n++) await bipes.diaPassado(atras, 'p', d0 - n * DIA, 2 * DE_NOVO);   // os dias que já acabaram, pela soma de cada um; o de hoje é conferido em bipes.agora()
      const vai = l.splice(0, POR_VOLTA);
      try {
        await emFila(vai, JUNTOS, async (t) => {
          const g = blocos.get(t), r = await bipes.ler(t >= d0 ? api : atras, 'p', hora(t), g ? g.total : -1), x = { total: r.total, em: relogio(), fim: agora >= t + BLOCO + FECHA, l: g ? g.l : [] };
          if (!r.igual) { const j = JSON.parse(zlib.gunzipSync(r.gz).toString()); x.l = []; for (let i = 0; i < j.b.length; i++) if (NAO_CHEGOU.test(j.t[j.p[i]])) x.l.push([j.b[i], hora(t + j.s[i] * 1000)]); if (x.l.length || (g && g.l.length)) mudou = true; }
          const s = bipes.emDia && bipes.emDia('p', hora(t)); x.marca = s || ''; blocos.set(t, x);
        });
      } finally {
        if (mudou) { const m = new Map(); for (const [, g] of [...blocos].sort((a, b) => a[0] - b[0])) for (const [b, h] of g.l) { const a = m.get(b); if (!a) m.set(b, [h]); else if (!a.includes(h)) a.push(h); } for (const a of m.values()) a.sort(); mapa = m; versao++; }
        let t = Math.floor(agora / BLOCO) * BLOCO; while (t >= ate && blocos.has(t)) t -= BLOCO; if (t < Math.floor(agora / BLOCO) * BLOCO) desde = hora(t + BLOCO);
        faltam = 0; for (let x = ate; x <= agora; x += BLOCO) if (!blocos.has(x)) faltam++;
      }
      em = relogio(); return !l.length;
    },
    /** de quem é cada lançamento. cargas = Map remessa -> [[viagem, carregada em, não chegou]] do que está sem descarga nos veículos; antes(remessa, hora) = as viagens que já tinham esse lançamento; ids = Set das viagens que a página mostra.
        Map viagem -> { remessa: hora do lançamento }. O que nenhum dos dois diz fica para procurar() */
    donos(cargas, antes, ids) {
      const r = new Map(), por = (id, b, h) => { const o = r.get(id) || r.set(id, {}).get(id); if (!o[b] || h < o[b]) o[b] = h; }; pendentes = [];
      for (const [b, horas] of mapa) for (const h of horas) {
        const l = (cargas.get(b) || []).filter((x) => x[1] < h); if (l.length) { const u = l.reduce((a, x) => (x[1] > a ? x[1] : a), ''); for (const [id, c, falta] of l) if (falta || c === u) por(id, b, h); continue; }
        const a = antes(b, h); if (a.length) { for (const id of a) por(id, b, h); continue; } const o = orfas.get(b + '|' + h); if (o === undefined) pendentes.push([b, h]); else if (ids.has(o)) por(o, b, h);
      }
      return r;
    },
    /** o que não está na lista de nenhum veículo: o último carregamento antes do lançamento, no histórico do pacote. Do mais novo para o mais antigo. Devolve quantos foram respondidos */
    async procurar(api) {
      const l = pendentes.slice(-ORFAS_VOLTA); if (!l.length) return 0; const r = await bipes.carregamentos(semPressa(api), [...new Set(l.map((x) => x[0]))]); if (orfas.size > MUITAS) for (const k of orfas.keys()) if (!mapa.has(k.slice(0, k.indexOf('|')))) orfas.delete(k);   // só as de dias que já saíram: apagar tudo faria procurar as 60 mil de novo (30/12/2026)
     
      for (const [b, h] of l) { let u = null; for (const x of r.get(b) || []) if (x.d < h && (!u || x.d > u.d)) u = x; orfas.set(b + '|' + h, u && u.b !== 'MG CGE' ? u.v : ''); } versao++; return l.length;
    },
    /* passagem.js: de qual viagem é cada lançamento que não estava na lista de nenhum veículo; os lançamentos saem dos bipes */
    *sair() { for (const l of emPedacos(orfas, 10000)) yield l; }, entrar(l) { for (const [k, v] of l) orfas.set(k, v); },
    tem: (b) => mapa.has(b), versao: () => versao, desde: () => desde,
    /** [lido em, lido desde, quantos blocos faltam (-1 = ainda não começou), hora do lançamento mais novo ainda sem dono, fora os de agora há pouco] */
    andamento() { const ate = hora(ms(agoraBR()) - NOVOS); let u = ''; for (const [, h] of pendentes) if (h > u && h < ate) u = h; return [em, desde, faltam, u]; }, total: () => mapa.size, orfas: () => pendentes.length
  };
}
module.exports = { criarLancados };
