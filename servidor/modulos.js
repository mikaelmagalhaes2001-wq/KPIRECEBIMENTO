'use strict';
/* Os módulos de indicadores (servidor/mod/*.js), todos com o mesmo motor: o servidor lê o JMS dia por dia, guarda e monta a tela pronta; quem entra vê a última leitura na hora.
   Um módulo é { nome, periodo, ritmo?, marca, ler, montar }:
     periodo   { padrao(hoje) -> [de, ate], max: dias, vivo?: true (sem data: é a foto de agora) }
     marca     (api, dia) -> texto. Consulta leve, a cada volta: se não mudou, não relê nada
     ler       (api, dia, avisar, ctx) -> dados do dia (qualquer JSON)
     partes    { nome: ler(api, dia, avisar, ctx, dados do dia, antes) }: leitura pesada, só feita quando alguém abre uma aba que precisa dela: precisa(aba, f) -> [nomes]
               antes (o último argumento) = { d: os dados do dia de antes, p: o que esta parte leu deles }, quando a lista do dia mudou: dá para ler só o que é novo. null = leia tudo
     parcial   [abas]: a aba abre com o que já foi lido por inteiro (os números do dia) enquanto uma parte pesada ainda lê; montar recebe parcial = { pct } e diz o que falta
     direto    (ctx) -> { completa, passos, versao, dados }: módulo que mostra uma leitura que o servidor já mantém (a da TV); não tem marca, ler nem dias
     montar    ({ dias: [{ dia, abrir(parte?) }], aba, f, hoje, agora, ctx }) -> { frase, cards, filtros, abas, blocos, notas }. Conta pura, sem rede
     publicado true: o JMS fecha este relatório por data ou só no dia seguinte, então "hoje" é a data do calendário; nos outros é o dia da operação, das 22:00 da véspera às 21:59 (public/dia.js)
     dia       '' dia da operação | 'data' relatório só por data | 'misto' os dois. Vai para a tela, que escreve isso no cabeçalho
     versao    muda quando os dados guardados de ler mudam de sentido: numa publicação, só o módulo de versão nova recomeça do zero (entrar)
   Os dados de cada dia ficam comprimidos, com um teto de memória: o que ninguém abre há mais tempo sai primeiro e é relido se alguém pedir. */
const zlib = require('node:zlib'), { createHash } = require('node:crypto');
const { somaDia, diaOp } = require('../public/dia.js');
const TETO = 90 * 2 ** 20, TELAS = 80, ERRO_ESPERA = 20e3, VISTO = 30e3, VELHO = 5 * 60e3, PUBLICA = 15 * 60e3, ARQUIVO = 2 * 3600e3, FECHADO = 30 * 60e3, CONFERE = 2, DIA = /^\d{4}-\d{2}-\d{2}$/;
const { solto } = require('./passagem.js');
const diasEntre = (de, ate) => { const l = []; for (let d = de; d <= ate && l.length < 400; d = somaDia(d, 1)) l.push(d); return l; };

/** op = { api, agora: () => 'AAAA-MM-DD HH:MM:SS', relogio, lista: [módulos], ctx } */
function criarModulos({ api, agora, relogio = Date.now, calma = () => 1, lista, ctx = {} }, Falha) {
  const M = new Map(lista.map((m) => [m.nome, m])), dias = new Map(), telas = new Map(), ativos = new Map(), fila = []; let rodando = 0, conferindo = 0, vivos = 0, usado = 0, numero = 0;
  const hojeDe = (m) => (m.publicado ? agora().slice(0, 10) : diaOp(agora()));
  const chave = (m, dia, parte) => m.nome + '|' + dia + (parte ? '|' + parte : ''), aperta = (t) => zlib.gzipSync(t, { level: 3 }), abre = (g) => JSON.parse(zlib.gunzipSync(g.gz).toString()), padrao = (m) => (m.periodo.vivo ? ['agora', 'agora'] : m.periodo.padrao(hojeDe(m))), dosDias = (m, de, ate) => (m.periodo.vivo ? ['agora'] : diasEntre(de, ate));
  /** de quanto em quanto tempo vale perguntar de novo ao JMS se o dia mudou: os recentes a cada volta, os antigos quase nunca */
  const ritmo = (m, dia) => calma() * base(m, dia), base = (m, dia) => { const h = hojeDe(m); if (m.ritmo) return m.ritmo(dia, h); if (dia === 'agora') return VISTO; const novo = dia >= somaDia(h, -1); return m.publicado ? (novo ? PUBLICA : ARQUIVO) : dia >= h ? VISTO : novo ? 2 * 60e3 : dia >= somaDia(h, -3) ? VELHO : FECHADO; };   // o relatório que o JMS publica por data sai uma ou duas vezes por dia: perguntar por ele a cada 30 s não o traz antes

  function guardar(g, dados) {
    const texto = JSON.stringify(dados), novo = createHash('sha256').update(texto).digest('hex').slice(0, 12); if (novo !== g.selo) { usado -= g.gz ? g.gz.length : 0; g.gz = aperta(texto); usado += g.gz.length; g.selo = novo; g.v = ++numero; }
    if (usado > TETO) for (const [k, x] of [...dias].sort((a, b) => a[1].usado - b[1].usado)) { if (usado <= TETO) break; if (x === g || x.lendo || !x.gz) continue; usado -= x.gz.length; dias.delete(k); }
  }
  const falhou = (m, dia, g, e) => { g.erro = e.message; g.status = e.status; g.visto = relogio() - Math.max(0, ritmo(m, dia) - ERRO_ESPERA); g.falhou = relogio(); };
  /** leitura que veio incompleta (o JMS prometeu mais linhas do que entregou, ou uma consulta falhou): vale, com o aviso na tela, e é refeita em 5 minutos, depois em 10, 20… até 2 horas, mesmo que o JMS não mude. Se a nova vier com mais buracos, fica a anterior */
  /** a marca só acusa mudança de quantidade: linha corrigida no JMS sem mudar o total passaria despercebida. Por isso todo dia é relido por inteiro de tempos em tempos, mesmo com a marca igual (28/12/2026: "se mudar na fonte, obrigatoriamente deve mudar no sistema").
      As partes são o histórico, pacote a pacote, de uma lista que o relatório já fechou: até 15 mil pacotes por dia, e o passado deles quase não muda. São relidas quando a lista muda ou, com ela igual, de 4 em 4 horas (30/12/2026: de hora em hora, gastavam sozinhas um terço da saída da hospedagem) */
  const inteira = (g, m) => { const h = diaOp(agora()), d = g.dia; return (g.parte ? 8 : m.publicado ? 2 : 1) * (d === 'agora' || d >= somaDia(h, -1) ? 30 : d >= somaDia(h, -3) ? 120 : 480) * 60e3 * calma(); };
  const naHora = (g, m) => (!!g.refaz && relogio() >= g.refaz) || (!!g.gz && !!g.leu && relogio() - g.leu >= inteira(g, m)), buracos = (d) => (d ? Math.max(0, Number(d.faltam) || 0) + Math.max(0, Number(d.falhas) || 0) : 0), marcar = (g, inc) => { g.inc = inc; g.tenta = inc ? (g.tenta || 0) + 1 : 0; g.refaz = inc ? relogio() + Math.min(120, 5 * 2 ** (g.tenta - 1)) * 60e3 : 0; };
  /** dia já lido: só pergunta se mudou. Vai numa fila à parte, para não esperar as leituras longas (28/12/2026: com muita aba pesada aberta, uma tela ficou 14 minutos sem conferir) */
  async function conferir(x) {
    const { m, dia, g } = x; g.lendo = true;
    try { const marca = await m.marca(api, dia, ctx); if (marca === g.marca && !naHora(g, m)) { g.em = agora(); g.visto = relogio(); g.erro = ''; } else { x.mudou = marca; fila.push(x); } } catch (e) { falhou(m, dia, g, e); } finally { g.lendo = false; }
  }
  async function trabalhar({ m, dia, g, parte, mudou }) {
    g.lendo = true;
    try {
      const avisar = (feito, de) => { g.passo = [feito, de]; }, pai = parte && dias.get(chave(m, dia)), marca = parte ? pai.selo : mudou !== undefined ? mudou : await m.marca(api, dia, ctx);
      if (!g.gz || marca !== g.marca || naHora(g, m)) { g.passo = [0, 0]; const outra = !g.gz || marca !== g.marca; if (outra) g.tenta = 0; const dados = parte ? await m.partes[parte](api, dia, avisar, ctx, abre(pai), g.gz && outra && pai.velho && pai.velho.selo === g.marca && !naHora(g, m) ? { d: abre(pai.velho), p: abre(g) } : null) : await m.ler(api, dia, avisar, ctx); const inc = buracos(dados); if (outra || inc <= g.inc) { const v = !parte && m.partes && g.gz && { gz: g.gz, selo: g.selo }; guardar(g, dados); if (v && v.selo !== g.selo && Object.keys(m.partes).some((p) => (dias.get(chave(m, dia, p)) || {}).marca === v.selo)) g.velho = v; if (parte) { const o = Object.keys(m.partes).map((p) => dias.get(chave(m, dia, p))).filter((x) => x && x !== g && x.gz); if (pai.velho && !o.some((x) => x.marca === pai.velho.selo)) delete pai.velho; } } marcar(g, outra ? inc : Math.min(inc, g.inc)); g.marca = marca; g.leu = relogio(); g.antes = false; }
      g.em = agora(); g.visto = relogio(); g.erro = '';
    } catch (e) { falhou(m, dia, g, e); if (g.leu) g.leu = Math.max(g.leu, relogio() - inteira(g, m) + VELHO); }   // a releitura inteira que falhou volta em 5 min
    finally { g.lendo = false; g.passo = null; }
  }
  /** põe na fila; urgente = tem alguém esperando na tela: passa na frente e pode andar junto com a leitura de rotina */
  function pedir(m, dia, urgente, parte) {
    const k = chave(m, dia, parte); let g = dias.get(k); if (!g) dias.set(k, (g = { dia, parte: !!parte, gz: null, em: '', visto: 0, v: 0, usado: relogio() })); if (g.lendo) return g;
    const i = fila.findIndex((x) => x.g === g); if (i >= 0) { if (urgente && !fila[i].urgente) { fila[i].urgente = true; fila.sort((a, b) => b.urgente - a.urgente); } return g; }
    if (g.falhou && relogio() - g.falhou < ERRO_ESPERA) return g; fila.push({ m, dia, g, parte, urgente: !!urgente }); fila.sort((a, b) => b.urgente - a.urgente); andar(); return g;
  }
  const leve = (x) => !!x.g.gz && !x.parte && x.mudou === undefined, tirar = (serve) => { const i = fila.findIndex(serve); return i < 0 ? null : fila.splice(i, 1)[0]; };
  function andar() {
    for (let x; conferindo < CONFERE && (x = tirar((y) => leve(y) && base(y.m, y.dia) <= VISTO) || tirar(leve));) { conferindo++; conferir(x).finally(() => { conferindo--; andar(); }); }
    for (let x; vivos < 1 && (x = tirar((y) => y.mudou !== undefined && y.mudou !== y.g.marca && base(y.m, y.dia) <= VISTO));) { vivos++; trabalhar(x).finally(() => { vivos--; andar(); }); }   // o que já está na tela e mudou hoje tem vaga própria: não espera leitura longa
    for (;;) {   // entre os que esperam com a mesma pressa, vai primeiro o módulo que tem menos leitura andando: quem abre uma aba curta não espera os sete dias da aba longa de outra pessoa
      const l = fila.filter((y) => !leve(y)); if (!l.length || rodando >= (l[0].urgente ? 2 : 1)) break; const x = l.filter((y) => y.urgente === l[0].urgente).reduce((a, y) => ((ativos.get(y.m) || 0) < (ativos.get(a.m) || 0) ? y : a));
      tirar((y) => y === x); rodando++; ativos.set(x.m, (ativos.get(x.m) || 0) + 1); trabalhar(x).finally(() => { rodando--; ativos.set(x.m, ativos.get(x.m) - 1); andar(); });
    }
  }
  const velho = (m, dia, parte) => { const g = dias.get(chave(m, dia, parte)); return !g || (!g.lendo && (parte ? !g.gz || g.marca !== dias.get(chave(m, dia)).selo || naHora(g, m) : relogio() - g.visto >= ritmo(m, dia))); };

  /** uma volta do vigia: confere o período que cada módulo mostra ao abrir. false = ainda tem coisa a ler */
  function volta() { let falta = false; for (const m of M.values()) if (!m.direto) for (const d of dosDias(m, ...padrao(m)).reverse()) { if (velho(m, d)) pedir(m, d); const g = dias.get(chave(m, d)); if (!g.gz && !g.erro) falta = true; }
    if (!falta && !rodando && !vivos && fila.every(leve)) adiantar(); return !falta; }
  /** com tudo em dia e ninguém esperando, lê uma das partes pesadas do período padrão, do dia mais novo para o mais antigo: quem abrir a aba já encontra pronta. ctx.folga() = false: ainda há leitura mais urgente (os bipes do Piso e da Expedição); as partes pesadas esperam */
  function adiantar() { if (ctx.folga && !ctx.folga()) return; for (const m of M.values()) if (!m.direto) for (const p of m.adiantar || []) for (const d of dosDias(m, ...padrao(m)).reverse()) if ((dias.get(chave(m, d)) || {}).gz && velho(m, d, p) && usado < TETO * 0.8) { const g = pedir(m, d, false, p); if (g.lendo) return; } }
  const dataBr = (d) => (d === 'agora' ? 'Situação de agora' : d.split('-').reverse().slice(0, 2).join('/'));

  /** resumo = só a frase e os números de cima, para a tela inicial: mostra o que o vigia já leu, sem pedir leitura */
  /** a tela de um módulo: { pronta, passos } enquanto lê; depois { texto, v }. quieto = a página adiantando as outras abas: só o que já está lido, sem pedir nada ao JMS */
  function ver(nome, { de, ate, aba = '', f = {}, v = '', resumo, quieto } = {}) {
    const m = M.get(nome); if (!m) throw new Falha(404, 'módulo não encontrado'); const [pd, pa] = padrao(m), hoje = hojeDe(m); de = de || pd; ate = ate || pa;
    if (!m.periodo.vivo && (!DIA.test(de) || !DIA.test(ate) || de > ate || ate > hoje || diasEntre(de, ate).length > m.periodo.max)) throw new Falha(400, `período inválido: escolha até ${m.periodo.max} dia(s)`);
    if (m.direto) {
      const x = m.direto(ctx), k = JSON.stringify([nome, aba, Object.entries(f).sort()]); if (!x.completa) return { pronta: false, passos: x.passos, feito: x.passos.filter((p) => p.feito >= p.de).length, de: x.passos.length }; const lidoEm = x.lidoEm || agora(), selo = x.versao + '|' + lidoEm.slice(0, 16); let t = telas.get(k);
      if (!t || t.selo !== selo) { const d = m.montar({ dados: x.dados, aba, f, agora: lidoEm, ctx }); const corpo = JSON.stringify({ nome, vivo: true, hoje, dia: 'agora', ...d }); t = { selo, lidoEm, resumo: { frase: d.frase, cards: d.cards || [] }, v: createHash('sha256').update(corpo).digest('hex').slice(0, 12) }; t.saida = { texto: `{"pronta":true,"v":"${t.v}","lidoEm":"${lidoEm}","tela":${corpo}}` }; telas.delete(k); telas.set(k, t); if (telas.size > TELAS) telas.delete(telas.keys().next().value); }
      return resumo ? { pronta: true, lidoEm: t.lidoEm, ...t.resumo } : v === t.v ? { pronta: true, igual: true, v, lidoEm } : t.saida;
    }
    const l = dosDias(m, de, ate), junta = (parte) => l.map((d) => { const g = !resumo && !quieto && velho(m, d, parte) ? pedir(m, d, true, parte) : dias.get(chave(m, d, parte)) || {}; g.usado = relogio(); return g; }), base = junta(), mais = base.every((g) => g.gz) && m.precisa && !resumo ? m.precisa(aba, f) : [], extras = mais.map(junta), gs = [base, ...extras].flat(), falta = gs.filter((g) => !g.gz);
    const parcial = falta.length && mais.length && !quieto && (m.parcial || []).includes(aba) && !Object.values(f).some(Boolean) ? { pct: Math.floor(20 * extras.flat().reduce((n, g) => n + (g.gz ? 1 : g.passo && g.passo[1] ? Math.min(1, g.passo[0] / g.passo[1]) : 0), 0) / extras.flat().length) * 5 } : null;   // de 5 em 5%: a tela não se redesenha à toa
    if (falta.length && !parcial) { if (quieto) return { pronta: false }; const ruim = falta.find((g) => g.status === 401); if (ruim) throw new Falha(401, ruim.erro); if (resumo) return { pronta: false, feito: gs.length - falta.length, de: gs.length, erro: (falta.find((g) => g.erro) || {}).erro }; gs.forEach((g, i) => { if (!g.gz) pedir(m, l[i % l.length], true, mais[Math.floor(i / l.length) - 1]); });
      return { pronta: false, passos: gs.length > 14 ? [{ n: 'Dias lidos no JMS', feito: gs.length - falta.length, de: gs.length, vai: true, erro: (falta.find((g) => g.erro) || {}).erro }] : gs.map((g, i) => ({ n: dataBr(l[i % l.length]) + (i >= l.length ? ' · ' + (m.nomes || {})[mais[Math.floor(i / l.length) - 1]] : ''), feito: g.gz ? 1 : g.passo && g.passo[1] ? g.passo[0] : 0, de: g.gz ? 1 : g.passo && g.passo[1] ? Math.max(g.passo[1], g.passo[0] + 1) : 1, vai: !!g.lendo, erro: g.erro || undefined })) }; }
    const extra = m.extra ? m.extra(ctx) : '', selo = gs.map((g) => g.v).join('.') + '|' + extra + '|' + hoje + (parcial ? '|p' + parcial.pct : ''), lidoEm = base.map((g) => g.em).sort()[0], k = JSON.stringify([nome, de, ate, aba, Object.entries(f).sort(), !!(resumo && m.precisa)]); let t = telas.get(k);   // com partes, o resumo é outra conta: não ocupa o lugar da tela
    if (!t || t.selo !== selo) {   // guardada comprimida: 40 telas em texto aberto passavam de 100 MB
      let d; try { d = m.montar({ resumo: !!resumo, parcial, dias: base.map((g, i) => ({ dia: l[i], abrir: (parte) => abre(parte ? extras[mais.indexOf(parte)][i] : g) })), de, ate, aba, f, hoje, agora: agora(), ctx }); } catch (e) { const antigos = gs.filter((g) => g.antes); if (!antigos.length) throw e; for (const g of antigos) { usado -= g.gz.length; g.gz = null; g.selo = g.marca = ''; g.antes = false; } return ver(nome, { de, ate, aba, f, v, resumo }); }   // leitura do código anterior que não serve no novo: lê de novo
      const corpo = JSON.stringify({ nome, de, ate, max: m.periodo.max, vivo: !!m.periodo.vivo, hoje, dia: m.periodo.vivo ? 'agora' : m.dia || '', padrao: [pd, pa], ...d }); t = { selo, corpo: aperta(corpo), resumo: { frase: d.frase, cards: d.cards || [] }, v: createHash('sha256').update(corpo).digest('hex').slice(0, 12) }; telas.delete(k); telas.set(k, t); if (telas.size > TELAS) telas.delete(telas.keys().next().value);
    }
    if (resumo) return { pronta: true, lidoEm, ...t.resumo };
    if (v === t.v) return { pronta: true, igual: true, v, lidoEm };
    if (t.lidoEm !== lidoEm) { t.lidoEm = lidoEm; t.saida = { texto: `{"pronta":true,"v":"${t.v}","lidoEm":"${lidoEm}","tela":${zlib.gunzipSync(t.corpo).toString()}}` }; }
    return t.saida;
  }
  /* passagem.js: cada dia de cada módulo, comprimido como está, com o selo do código que o montou (selo(m)). Mesmo código: vale como está. Código mudado com a mesma versao: aparece na hora e é relido em seguida. Versao nova: lê de novo */
  function* sair(selo) { yield { numero }; for (const [k, g] of dias) { const m = M.get(k.split('|')[0]); if (g.gz && m) { const { lendo, passo, ...x } = g; yield { k, s: selo(m), ver: m.versao || 1, g: x }; } } }
  function entrar(x, selo) { if (x.numero) numero = Math.max(numero, x.numero); const m = x.k && M.get(x.k.split('|')[0]); if (!m || (selo(m) !== x.s && (x.ver || 1) !== (m.versao || 1))) return; const g = x.g; if (selo(m) !== x.s) Object.assign(g, { marca: '', visto: 0, antes: true }); g.gz = solto(g.gz); if (g.velho) g.velho.gz = solto(g.velho.gz); usado += g.gz.length; dias.set(x.k, g); }
  const recomecar = () => { for (const g of dias.values()) { g.falhou = 0; g.erro = ''; g.status = 0; } };
  return { ver, volta, sair, entrar, recomecar, estado: () => ({ dias: dias.size, mb: Math.round(usado / 2 ** 20), fila: fila.length, lendo: rodando + vivos, conferindo }), tem: (n) => M.has(n) };
}
module.exports = { criarModulos, diasEntre };
