'use strict';
/* PÁGINA PRINCIPAL. Um quadro por módulo, com as mesmas contas de cada um (os mesmos arquivos de regra), então o número daqui é o número de lá:
     TV, mapa, fila e ordem de descarga: servidor (/api/tv/ordem), com o token do JMS que o sistema guarda
     KPI: viagens que chegaram hoje, guardadas em memoria.js junto com a página KPI
     Produtividade: o dia operacional que o motor dela leu e guardou neste aparelho; em tela de computador o motor anda aqui também
     Expedido e Não Chegou: veículos deslacrados no dia operacional, guardados em navegador.js junto com a página dele
   O que uma página lê do JMS a outra aproveita. Esta só lê quando nenhuma leu há pouco, e uma aba por vez. Somente leitura.
   NENHUM NÚMERO aparece antes de tudo ter sido lido e cruzado (pedido de 25/12/2026): até lá fica a tela de carregamento (carga.js), com o andamento de cada módulo. */
(function () {
  if (/^#(evolucao|carta|fechamento|checkin)$/.test(location.hash)) return location.replace('/kpi/' + location.hash);   // endereço antigo das visões do KPI
  const A = window.ANREC, E = window.ENC, R = window.TV, C = window.TVC, O = window.ORDEM, H = window.CHEGADA, Tela = window.Carga, T = window.TokenJms, X = window.Expurgo, Mem = window.Memoria, G = window.Guarda, { $, esc, fmtN, span } = C;
  const MIN = 60e3, HOJE_EM = 'kpi-recebimento.hojeEm', DEPOIS = { kpi: 2 * MIN, exp: 2 * MIN, plan: MIN, tv: 10e3 };
  const S = { tv: { est: null, erro: '', status: -1, em: 0 }, plan: { mapa: null, sem: false, em: 0, erro: '' }, kpi: { v: new Map(), t: new Map(), em: 0, erro: '', lidas: [0, 0], tch: [0, 0], techis: { em: 0, erro: '' } }, exp: { v: new Map(), sabe: new Map(), falta: 0, ids: [], enc: {}, prazo: {}, em: 0, lendoEm: 0, erro: '' } };
  const hojeKpi = () => A.agoraBR().slice(0, 10), hojeExp = () => E.diaOp(E.agoraBR()), dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7), hm = (ms) => A.agoraBR(ms).slice(11, 16), dur = (m) => (m == null ? '—' : span(m)), pc = (p) => (p == null ? '—' : Math.round(p * 100) + '%');
  const plural = (n, um, varios) => `${fmtN(n)} ${n === 1 ? um : varios}`, por = (el, h) => { if (el.__h !== h) { el.innerHTML = h; el.__h = h; } };

  // ---------- servidor ----------
  class SemSessao extends Error {}
  const temToken = () => T.estado() === 'ok';
  async function pedir(url, corpo) {
    const tk = (T.ler() || {}).valor; if (!tk) throw new SemSessao('falta o token do JMS'); let ultimo = '';
    for (let t = 0; t < 3; t++) {
      if (t) await new Promise((ok) => setTimeout(ok, 2000 * t)); let r, j;
      try { r = await fetch(url, { method: corpo ? 'POST' : 'GET', body: corpo ? JSON.stringify(corpo) : undefined, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(120e3), headers: { authToken: tk, 'Content-Type': 'application/json' } }); j = (await r.json()) || {}; } catch (_) { ultimo = 'o servidor da página não respondeu'; continue; }
      if (r.status === 401 || r.status === 403 || j.code === 401 || (j.code !== undefined && j.code !== 1 && /token|login|expir|登录/i.test(String(j.msg || '')))) { T.recusado(); throw new SemSessao('o token do JMS venceu'); }
      if (j.erro) { ultimo = j.erro; continue; } T.valeu(tk); return j;
    }
    throw new Error(ultimo);
  }
  async function jms(caminho, q, corpo) { const j = await pedir('/api/jms/' + caminho + (q ? '?' + new URLSearchParams(q) : ''), corpo); if (j.code !== 1) throw new Error('o JMS respondeu: ' + String(j.msg || 'sem mensagem').slice(0, 120)); return j.data || {}; }
  const jmsKpi = (c, q) => jms(c, q), jmsExp = (c, rota, { q, corpo } = {}) => jms(c, q, corpo);
  /** uma aba por vez */
  const sozinho = (nome, f) => (navigator.locks ? navigator.locks.request('inicio-' + nome, { ifAvailable: true }, (l) => (l ? f() : null)) : f());
  /** lê a fila com n pedidos ao mesmo tempo; devolve quantos falharam */
  async function emFila(fila, n, um) { let falhas = 0; await Promise.all(Array.from({ length: n }, async () => { while (fila.length) { const x = fila.shift(); try { await um(x); } catch (e) { if (e instanceof SemSessao) { fila.length = 0; throw e; } falhas++; } } })); return falhas; }

  // ---------- planilha (deslacre, check-in, término e lista de desconsiderados) ----------
  async function lerPlanilha() {
    try { const j = await pedir('/api/planilha'); if (j.expurgo !== undefined) X.daPlanilha(j.expurgo); S.plan = { mapa: j.configurada ? A.horarios(j.linhas) : null, sem: !j.configurada, em: Date.now(), erro: '' }; } catch (e) { S.plan.erro = e.message; S.plan.em = S.plan.em || 1; if (e instanceof SemSessao) throw e; }
  }

  // ---------- KPI: mesmas viagens guardadas e mesma regra da página KPI ----------
  async function guardadasKpi() {
    const m = new Map(await Mem.tudo()), de = A.somaDia(hojeKpi(), -1); if (m.get('versao') !== A.VERSAO) { await Mem.limpar(); await Mem.gravar([['versao', A.VERSAO]]); return; }   // guardadas com regra antiga: lê de novo
    S.kpi.v = new Map([...m].filter(([k, v]) => k.startsWith('v:') && (!v || !v.dia || v.dia >= de)).map(([k, v]) => [k.slice(2), v])); S.kpi.t = new Map([...m].filter(([k, x]) => k.startsWith('t:') && x && x.chegadas && S.kpi.v.has(k.slice(2))).map(([k, x]) => [k.slice(2), x])); S.kpi.em = Number(localStorage.getItem(HOJE_EM)) || 0;
  }
  async function lerKpi() {
    const K = S.kpi, h = hojeKpi(); K.lendo = 'lendo a lista de viagens…'; desenhar();
    try {
      const lista = await A.listar(jmsKpi, h, h), tem = new Set(lista.map((r) => r.shipmentNo)), a = A.somaDia(h, 1 - A.ANTES), b = A.somaDia(h, A.DEPOIS - 1);
      const sumiram = [...K.v].filter(([id, v]) => v && v.partida && v.partida.slice(0, 10) >= a && v.partida.slice(0, 10) <= b && !tem.has(id)).map(([id]) => id); if (sumiram.length) { sumiram.forEach((id) => K.v.delete(id)); await Mem.apagar(sumiram.map((id) => 'v:' + id)); }   // cancelada no JMS
      const fila = lista.filter((r) => { const v = K.v.get(r.shipmentNo); return v === undefined || (v && !(v.dia && (v.dia < h || (A.completa(v) && v.em > Date.now() - 6 * 60 * MIN)))); }), total = fila.length; let n = 0; K.listou = true; K.lidas = [0, total];
      const falhas = await emFila(fila, 5, async (r) => { const v = await A.ler(jmsKpi, r); if (v) v.em = Date.now(); K.v.set(r.shipmentNo, v); await Mem.gravar([['v:' + r.shipmentNo, v]]); K.lendo = `lendo as viagens: ${++n} de ${total}`; K.lidas[0] = n; if (n % 10 === 0) desenhar(); });
      await lerTechisKpi(); K.faltam = falhas;
      K.erro = falhas ? plural(falhas, 'viagem não lida', 'viagens não lidas') + '; tento de novo' : ''; K.em = Date.now(); localStorage.setItem(HOJE_EM, String(K.em));
    } catch (e) { K.erro = e.message; K.tentou = Date.now(); } finally { K.lendo = ''; desenhar(); }
  }
  /** a chegada que vale é a da Techis: pergunta por quem chegou de ontem para cá e por quem saiu e o JMS ainda não dá como chegado */
  async function lerTechisKpi() {
    const K = S.kpi, ontem = A.somaDia(hojeKpi(), -1), alvo = [...K.v.values()].filter((v) => v && (v.dia ? v.dia >= ontem : (v.saida || v.lacre) && (v.saida || v.lacre).slice(0, 10) >= A.somaDia(ontem, 1 - A.ANTES))), vencida = (v) => { const x = K.t.get(v.id); return !x || Date.now() - x.em > (x.fim && x.chegadas.length ? 6 * 60 * MIN : MIN); };
    const ids = alvo.filter(vencida).map((v) => v.id); K.tch = [0, ids.length]; K.lendo = 'lendo a chegada na Techis…'; desenhar();
    try { for (let i = 0; i < ids.length; i += 20) { const j = await pedir('/api/techis?ids=' + ids.slice(i, i + 20).join(',')); if (!j.configurada) throw new Error('Techis desligada no servidor'); const l = Object.entries(j.viagens).map(([id, x]) => [id, { chegadas: x.chegadas, fim: x.fim, achou: x.achou, pos: x.pos, em: Date.now() }]); for (const [id, x] of l) K.t.set(id, x); await Mem.gravar(l.map(([id, x]) => ['t:' + id, x])); K.tch[0] = Math.min(ids.length, i + 20); desenhar(); } K.techis = { em: Date.now(), erro: '' }; }
    catch (e) { if (e instanceof SemSessao) throw e; K.techis.erro = e.message; }
  }
  function resumoKpi() {
    const h = hojeKpi(), l = []; for (const v0 of S.kpi.v.values()) { if (!v0) continue; const v = A.valer(v0, S.plan.mapa, S.kpi.t.get(v0.id)); if (v.dia === h && !X.tem(v.id)) l.push(v); }
    return { l, n: l.length, s: A.resumo(l, 's'), c: A.resumo(l, 'c'), p: A.resumo(l, 'p'), d: A.resumo(l, 'd') };
  }

  // ---------- Expedido e Não Chegou: mesmos veículos guardados e mesma regra da página dele ----------
  function comPlanilha(t) { const x = (S.plan.mapa && S.plan.mapa.get(t.id.toUpperCase())) || {}; t.deslPlan = x.deslacre || ''; t.fimPlan = x.fim || ''; t.enc = S.exp.enc[t.id] || 0; return E.comPlanilha(t); }
  async function guardadosExp() {
    const g = await G.tudo(), D = S.exp; D.v = new Map(Object.entries(g).filter(([k, t]) => k.startsWith('v:') && t.v === E.VERSAO).map(([k, t]) => [k.slice(2), t])); D.sabe = new Map(Object.entries(g).filter(([k]) => k.startsWith('c:') && D.v.has(k.slice(2))).map(([k, c]) => [k.slice(2), c]));
    Object.assign(D, { ids: g.ids || [], enc: g.enc || {}, prazo: g.regra === E.VERSAO ? g.prazo || {} : {}, em: g.lidoEm || 0, lendoEm: g.lendoEm || 0 });
  }
  async function lerExp() {
    const D = S.exp, cal = E.agoraBR().slice(0, 10), h = hojeExp(); D.lendo = 'lendo a lista de veículos…'; desenhar();
    try {
      await G.gravar({ lendoEm: Date.now() }); const lista = await E.listar(jmsExp, E.somaDia(cal, -6), cal); for (const v of lista) v.deslPlan = ((S.plan.mapa && S.plan.mapa.get(v.id.toUpperCase())) || {}).deslacre || '';
      const peso = new Map(lista.map((v) => [v.id, E.prioridade(v, h, h, h)])), fila = lista.filter((v) => { const p = peso.get(v.id), t = D.v.get(v.id); return p !== null && p < 3 && E.precisaReler(t && comPlanilha(t), v); }).sort((a, b) => peso.get(a.id) - peso.get(b.id)), total = fila.length; let n = 0; D.ids = lista.map((v) => v.id); D.listou = true; D.lidas = [0, total];
      const falhas = await emFila(fila, 3, async (v) => {
        const t = await E.ler(jmsExp, v, D.v.get(v.id)); D.v.set(v.id, t); for (const x of E.linhas([comPlanilha(t)])) if (x.sit.fase === 'vencido' && !D.prazo[x.chave]) D.prazo[x.chave] = { em: t.lidoEm, itens: x.g.itens };   // o que faltava quando o prazo venceu
        await G.gravar({ ['v:' + v.id]: t }); D.lendo = `lendo os veículos: ${++n} de ${total}`; D.lidas[0] = n; if (n % 5 === 0) desenhar();
      });
      D.erro = falhas ? plural(falhas, 'veículo não lido', 'veículos não lidos') + '; tento de novo' : ''; D.em = Date.now(); await G.gravar({ regra: E.VERSAO, ids: D.ids, prazo: D.prazo, lidoEm: D.em });
    } catch (e) { D.erro = e.message; D.tentou = Date.now(); G.gravar({ lendoEm: 0 }).catch(() => {}); } finally { D.lendo = ''; desenhar(); }
    if (!D.erro) await conferirExp(h);
  }
  /** o que falta nos veículos fechados de hoje, procurado remessa a remessa no JMS, como na página dele */
  async function conferirExp(h) {
    const D = S.exp, viagens = lidasExp().map((t) => E.recorte(t, h, h, h)).filter(Boolean); let pintou = Date.now();
    try { await E.conferir({ viagens, sabe: D.sabe, vale: temToken, gravar: (id, c) => G.gravar({ ['c:' + id]: c }), pedir: async (base, l) => (await pedir('/api/chegou', { base, l })).r, avancou: (n) => { D.falta = n; D.totRem = Math.max(D.totRem || 0, n); if (Date.now() - pintou > 1500 || !n) { pintou = Date.now(); desenhar(); } } }); } catch (_) { /* sem token: o quadro já avisa */ } D.falta = 0; D.conferiu = Date.now(); desenhar();
  }
  const lidasExp = () => S.exp.ids.map((id) => S.exp.v.get(id)).filter(Boolean).map(comPlanilha), veiculosExp = () => lidasExp().map((t) => E.semExpurgo(E.comConferencia(t, S.exp.sabe.get(t.id)), X.tem)).filter(Boolean);
  function resumoExp() {
    const h = hojeExp(), todos = veiculosExp(), l = todos.map((t) => E.recorte(t, h, h, h)).filter(Boolean), linhas = E.linhas(todos).filter((x) => x.dir === 'chega' && x.pend);
    return { chega: E.somar(l, 'chega'), sai: E.somar(l, 'sai'), alerta: linhas.filter((x) => x.sit.fase === 'alerta'), vencido: linhas.filter((x) => x.sit.fase === 'vencido' && x.sit.min <= 360) };
  }

  // ---------- Produtividade: o que o motor dela guardou neste aparelho. Só um motor lê por vez, aqui ou na página dela ----------
  const PROD = '/produtividade-um0sw3/', prod = { d: null, piso: null, dia: '' }; let banco = null, motor = null;
  const abrirProd = () => banco || (banco = new Promise((ok, no) => { const q = indexedDB.open('produtividade-cge', 1); q.onupgradeneeded = () => q.result.createObjectStore('v'); q.onsuccess = () => ok(q.result); q.onerror = () => { banco = null; no(q.error); }; }));
  const lerProd = async (k) => { const q = (await abrirProd()).transaction('v').objectStore('v').get(k); return new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); };
  async function guardadaProd() { const t = (await lerProd('cfgTurnos')) || { t1: 6, t2: 13, t3: 22 }, x = new Date(); if (x.getHours() >= t.t3) x.setDate(x.getDate() + 1); prod.dia = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; const d = await lerProd('dia:' + prod.dia); prod.d = d && d.turnosKey === `${t.t1}-${t.t2}-${t.t3}` ? d : null; prod.piso = (await lerProd('pisoAgora')) || null; }
  const largo = matchMedia('(min-width:900px)');   // no celular ler o dia inteiro gasta internet à toa: lá ele só é lido na página da Produtividade
  function ligarProd() { const t = T.ler(); if (!temToken() || !t || !largo.matches) return; if (!motor) { motor = new Worker(PROD + 'motor.js'); motor.onmessage = ({ data }) => { if (data.t === 'recusado') T.recusado(); }; } if (motor.__em !== t.em) { motor.__em = t.em; motor.postMessage({ t: 'token', valor: t.valor }); } }

  // ---------- TV ----------
  async function lerTv() {
    const V = S.tv; V.em = Date.now();
    try { V.est = await C.atualizar('ordem'); V.erro = ''; V.status = 200; }
    catch (e) { V.status = e.status; V.erro = e.message; if (e.status === 401 || e.status === 403 || e.status === 503) V.est = null; }
  }

  // ---------- tela de carregamento: o que cada módulo ainda precisa ler ----------
  let semProd = false; const VELHO = 10 * MIN, prodLido = () => !!prod.d && !prod.d.jms.faltam && !prod.d.rec.semAnterior, comProd = () => largo.matches && !semProd;
  const pisoPronto = () => !!prod.piso && !prod.piso.faltamDias.length && (!prod.piso.total || prod.piso.conferidas / prod.piso.total >= 0.95);
  function carga() {
    if (Tela.aberta() || !temToken()) return; const K = S.kpi, D = S.exp, novo = (em) => em > 1 && Date.now() - em < VELHO, passo = (n, feito, de, erro, nota) => ({ n, feito, de, erro: feito < de ? erro || '' : '', nota });
    const kOk = novo(K.em) && !K.lendo && !K.erro && (novo(K.techis.em) || !!K.techis.erro) && (novo(S.plan.em) || !!S.plan.erro), dOk = novo(D.em) && !D.lendo && !D.erro && !D.falta && novo(D.conferiu || 0), pl = S.plan.em > 1 && !S.plan.erro ? 1 : 0;
    Tela.por('kpi', [passo('KPI: viagens que chegam ao CGE, no JMS', kOk ? 1 : K.lidas[0], kOk ? 1 : Math.max(1, K.lidas[1]), K.erro, K.listou ? '' : 'lendo a lista'), passo('KPI: chegada na Techis', kOk && !K.techis.erro ? 1 : K.tch[0], kOk ? 1 : Math.max(1, K.tch[1]), K.techis.erro, K.tch[1] ? '' : 'na fila'), passo('Horários do controle de pátio', pl, 1, S.plan.erro)], kOk);
    Tela.por('exp', [passo('Expedido: remessas de cada veículo no JMS', dOk || D.falta ? 1 : (D.lidas || [0])[0], dOk || D.falta ? 1 : Math.max(1, (D.lidas || [0, 1])[1]), D.erro, D.listou ? '' : 'lendo a lista'), passo('Expedido: remessas que faltam, procuradas no JMS', dOk ? 1 : D.totRem ? D.totRem - D.falta : 0, dOk ? 1 : D.totRem || 1, '', D.totRem ? '' : 'na fila')], dOk);
    if (comProd()) { const d = prod.d, n = d ? d.jms.blocos || 1 : 1, ok = prodLido(); Tela.por('prod', [passo('Produtividade: bipes do dia no JMS', d ? n - d.jms.faltam : 0, n, d && d.jms.erro && !/token/i.test(d.jms.erro) ? d.jms.erro : ''), passo('Produtividade: dia anterior, para não contar duas vezes', ok ? 1 : 0, 1, '', d && !d.jms.faltam ? 'lendo' : 'na fila')], ok); if (kOk && dOk && !ok) Tela.voltar('Abrir sem a Produtividade', () => { semProd = true; Tela.por('prod', [], true); desenhar(); }); }
    else Tela.por('prod', [], true);
  }

  // ---------- desenho ----------
  const num = (v, t, mais, c) => `<div class="${c || ''}"><b>${v}</b><span>${t}</span>${mais ? `<small>${mais}</small>` : ''}</div>`, nada = (t) => `<p class="nada">${t}</p>`, corpo = (m) => document.querySelector(`[data-m=${m}] .c`);
  const pe = (o, dia) => `<p class="pe">${dia}${o.lendo ? ' · ' + o.lendo : o.em > 1 ? ` · lido às <b>${hm(o.em)}</b>` : ''}${o.erro ? ` · <span class="ruim">${esc(o.erro)}</span>` : ''}</p>`;
  const semToken = () => (T.estado() === 'lendo' ? nada('lendo…') : nada(T.estado() === 'vencido' ? 'O token do JMS venceu. Quando alguém colar o novo, os números voltam.' : 'O sistema está sem token do JMS.') + '<button type="button" class="bt" data-tk>Colar o token do JMS</button>');
  function quadroKpi(tv) {
    const el = corpo('kpi'), K = S.kpi; if (!temToken()) return por(el, semToken()); if (!K.em && !resumoKpi().n) return por(el, nada(K.lendo || (K.erro ? 'Não leu: ' + esc(K.erro) : 'cruzando dados…')));
    const r = resumoKpi(), p = (x, t) => num(pc(x.pct), t, x.base ? `${fmtN(x.ok)} de ${fmtN(x.base)}` : 'sem medida');
    por(el, `<div class="ns q">${p(r.s, 'Saída da origem')}${p(r.c, 'Chegada no CGE')}${num(dur(r.p.media), 'Espera no pátio', r.p.medidos ? 'média de ' + fmtN(r.p.medidos) : 'sem medida')}${p(r.d, 'Descarga até 3 h')}</div>` + recado(r, tv) + pe(K, `${plural(r.n, 'viagem chegou', 'viagens chegaram')} em ${dm(hojeKpi())}, da 0h às 24h`));
  }
  /** o que explica a conta do KPI: por onde se soube a chegada, check-in antes de chegar e quem está no pátio sem prova da hora */
  function recado(r, tv) {
    const cedo = r.l.filter((v) => H.pego(v.ponto)), tec = r.l.filter((v) => v.chegTechis).length, tem = new Set(r.l.map((v) => v.id)), so = (tv || []).filter((v) => v.naFila && v.semCheckin && !tem.has(v.id) && (v.chegou || '').slice(0, 10) === hojeKpi());
    return `<p class="lin"><span>${r.n ? `Chegada pela Techis em <b>${fmtN(tec)}</b> e pelo check-in do JMS em <b>${fmtN(r.n - tec)}</b>.` : ''}${so.length ? ` Mais <b>${fmtN(so.length)}</b> no pátio só pelo GPS (${esc(so.map((v) => v.origem || v.id).join(', '))}), sem check-in: ${so.length === 1 ? 'entra' : 'entram'} quando houver a hora.` : ''}</span>${cedo.length ? ` <b class="mau">${plural(cedo.length, 'check-in feito', 'check-ins feitos')} antes de chegar</b>` : ''}</p>`;
  }
  function quadroExp(r) {
    const el = corpo('exp'), D = S.exp; if (!temToken()) return por(el, semToken()); if (!D.em && !D.v.size) return por(el, nada(D.lendo || (D.erro ? 'Não leu: ' + esc(D.erro) : 'lendo…')));
    const c = r.chega; por(el, `<div class="ns">${num(fmtN(c.falta), 'não chegaram', D.falta && c.semVer ? `procurando ${fmtN(c.semVer)} no JMS` : plural(c.comFalta, 'veículo', 'veículos'), c.falta ? 'ruim' : '')}${num(fmtN(c.recebido), 'recebidas', 'de ' + fmtN(c.carregado))}${num(fmtN(c.aberto), 'em descarga', plural(c.emDescarga, 'veículo', 'veículos'))}</div><p class="lin">${r.alerta.length || r.vencido.length ? `<b>${plural(r.alerta.length, 'veículo em pré-alerta', 'veículos em pré-alerta')}</b> <span>· ${fmtN(r.vencido.length)} com as 5 h vencidas na última hora</span>` : '<span>Nenhum veículo perto das 5 h.</span>'}</p>` + pe(D, `remessas de ${dm(hojeExp())}, das 06h às 06h`));
  }
  function quadroProd() {
    const el = corpo('prod'), d = prod.d, p = d && d.prod, ps = prod.piso; if (!temToken()) return por(el, semToken()); if (!prodLido()) return por(el, nada(largo.matches ? `Cruzando dados${d && d.jms.blocos ? `: ${fmtN(d.jms.blocos - d.jms.faltam)} de ${fmtN(d.jms.blocos)} leituras do dia${d.jms.faltam ? '' : ', falta o dia anterior'}` : ''}…` : 'Abra a Produtividade para ler o dia de hoje neste aparelho.'));
    const h = Math.max(1 / 60, ((d.aoVivo ? d.at : d.fim) - d.ini) / 3600e3), r = (n) => (d.jms.faltam ? 'até agora' : fmtN(Math.round(n / h)) + ' por hora'), of = d.horas.map((x) => p.horas[x]).filter((o) => o.f !== 'vivo'), tri = of.reduce((n, o) => n + o.sorter + o.rejSorter, 0), rej = of.reduce((n, o) => n + o.rejSorter, 0), v = (b) => (b.viagens || []).filter((x) => x[0] && x[1] + x[2] >= 50).length;
    por(el, `<div class="ns">${num(fmtN(d.rec.total), 'recebidos', r(d.rec.total))}${num(fmtN(p.total), 'produzidos', r(p.total))}${num(fmtN(d.car.total), 'expedidos', r(d.car.total))}${num(pisoPronto() ? fmtN(ps.total) : '—', 'no piso agora', pisoPronto() ? '' : 'cruzando dados…')}${num(tri ? (100 * rej / tri).toFixed(1).replace('.', ',') + '%' : '—', 'rejeito do sorter', tri ? `${fmtN(rej)} de ${fmtN(tri)}` : 'o JMS fecha no dia seguinte')}${num(fmtN(v(d.rec)), 'veículos recebidos', fmtN(v(d.car)) + ' carregados')}</div>` + pe({ em: d.at, erro: d.jms.erro && !/token/i.test(d.jms.erro) ? d.jms.erro : '', lendo: d.jms.faltam ? `faltam ${fmtN(d.jms.faltam)} de ${fmtN(d.jms.blocos)} leituras` : '' }, `dia operacional ${dm(d.dia)}, pelos bipes do JMS`));
  }
  function quadrosTv(l, agora, hoje) {
    const V = S.tv, tv = corpo('tv'), mapa = corpo('mapa'), fila = corpo('fila'), ordem = corpo('ordem');
    if (!l) {
      const falta = V.status === 401 && !temToken(), diz = V.erro ? esc(V.erro[0].toUpperCase() + V.erro.slice(1)) + '.' : 'lendo…'; for (const x of [mapa, fila, ordem]) por(x, nada(falta && T.estado() !== 'lendo' ? 'Aparece depois do token do JMS.' : falta ? 'lendo…' : diz));
      return por(tv, falta ? semToken() : nada(diz));
    }
    const F = V.est.fontes, espT = !F.techis.em && !F.techis.erro, lida = F.planilha.em > 0, n = (x) => (lida ? fmtN(x) : '—'), c = R.cartoes(l, hoje, 'DIA', hoje), vem = R.aCaminho(l, hoje, 'DIA', hoje), px = vem.find((v) => v.eta.h && !v.eta.vencida), f = R.fila(l, C.prioridades()), doca = l.filter((v) => v.sit === 'descg'), parou = doca.filter((v) => v.parado).length, antigo = f.map((v) => v.chegou).filter(Boolean).sort()[0];
    const fonte = c.pelaPlanilha ? `recebido: digitalização de descarga do JMS${c.peloJms ? ` em ${c.peloJms}` : ''}, planilha em ${c.pelaPlanilha} sem bipe` : `recebido: digitalização de descarga do JMS, cada pacote uma vez${c.repetidos ? ` (${fmtN(c.repetidos)} já tinham vindo em outro caminhão)` : ''}`;
    por(tv, `<div class="ns g">${num(n(c.previsto), 'previstos', lida && c.antes > 0 ? `${fmtN(c.antes)} já ${c.antes === 1 ? 'entrou' : 'entraram'} antes do dia` : '')}${num(n(c.recebido), 'recebidos', lida && c.previsto ? Math.floor(c.pct) + '% do previsto' : '', 'ok')}${num(n(c.pendente), 'pendentes', `${plural(c.pendentes, 'caminhão', 'caminhões')}`)}${num(n(doca.length - parou), 'recebendo agora', parou ? `mais ${fmtN(parou)} sem o fim da operação no JMS` : '', '')}</div><div class="pr"><i style="width:${Math.min(100, c.pct)}%"></i></div>` + pe({ em: F.planilha.em, erro: F.planilha.erro }, `pacotes de ${dm(hoje)}, das 22h às 22h${fonte ? ' · ' + fonte : ''}`));
    const nome = (v) => R.up(v.rota).split('-').map((p) => p.trim()).filter((p) => /[A-Z]/.test(p)).join('-') || v.origem || v.id, atras = vem.filter((v) => v.atrasado).length, semPos = vem.filter((v) => v.sinal === null || v.sinal > R.SINAL_VELHO_MIN).length;
    por(mapa, `<div class="ns">${num(n(vem.length), 'a caminho')}${num(n(atras), atras === 1 ? 'atrasado' : 'atrasados', '', atras ? 'ruim' : '')}${num(espT ? '—' : n(semPos), 'sem sinal recente')}</div><p class="lin">${px ? `<b>${px.eta.h.slice(0, 10) === agora.slice(0, 10) ? '' : dm(px.eta.h) + ' '}${px.eta.h.slice(11, 16)}</b> <span>próximo: ${esc(nome(px))} · ${esc(px.eta.f === 'distância' ? 'pela distância' : px.eta.f)}</span>` : `<span>${espT ? 'Lendo a posição dos caminhões…' : 'Sem previsão pela frente.'}</span>`}</p>` + pe({ em: F.techis.em, erro: F.techis.erro, lendo: espT ? 'lendo…' : '' }, 'posição da Techis'));
    por(fila, `<div class="ns">${num(n(f.length), f.length === 1 ? 'caminhão esperando' : 'caminhões esperando')}${num(n(f.reduce((s, v) => s + v.prev, 0)), 'pacotes')}${num(antigo ? span(R.entre(antigo, agora)) : '—', 'maior espera', '', antigo && R.entre(antigo, agora) > R.SLA_MIN ? 'ruim' : '')}</div><p class="lin">${f.length ? `<b>${esc(f[0].origem || nome(f[0]))}</b> <span>é o próximo, pela ordem de chegada${f[0].placas.length ? ' · ' + esc(f[0].placas.join(' · ')) : ''}</span>` : `<span>${espT ? 'Lendo quem já chegou…' : 'Ninguém esperando.'}</span>`}${f.some((v) => H.pego(v.ponto)) ? ` <b class="mau">${plural(f.filter((v) => H.pego(v.ponto)).length, 'check-in feito', 'check-ins feitos')} antes de chegar</b>` : ''}</p>` + pe({ em: F.planilha.em, erro: '' }, 'planilha, JMS e Techis'));
    const Q = C.ordem() || {}, hora = (x) => (x.slice(0, 10) === agora.slice(0, 10) ? '' : dm(x) + ' ') + x.slice(11, 16), o = O.calcular(R.juntar(C.dados(), agora, null, true), Q, agora, C.ler('ordem', {}), C.prioridades()), t = o.patio[0], lendo = !F.cargas.em && !F.cargas.erro, erro = F.saidas.erro || F.linhas.erro || F.cargas.erro, pac = o.todos.reduce((s, x) => s + O.pacotes(x), 0), k = o.conta;
    por(ordem, `<div class="ns">${num(n(o.todos.length), o.todos.length === 1 ? 'veículo do dia' : 'veículos do dia', k.adiantado ? plural(k.adiantado, 'adiantado', 'adiantados') : k.atrasado ? k.atrasado + ' de dia anterior' : '')}${num(n(o.patio.length + o.doca.length), 'no pátio e na doca')}${num(n(pac), 'pacotes', o.todos.some((x) => x.lida) ? 'pela carga do JMS' : 'pela planilha')}</div><p class="lin">${t ? `<b>${esc(t.v.origem || nome(t.v))}</b> <span>é o primeiro a descarregar, pelo horário ideal da carga${t.prazo ? ' · tem carga para sair até ' + hora(t.prazo.t) : ''}</span>` : '<span>Ninguém esperando no pátio.</span>'}</p>` + pe({ em: F.cargas.em || F.jms.em, erro, lendo: lendo ? 'lendo a carga dos caminhões…' : '' }, 'carga e saídas pelo JMS'));
  }
  let todosAl = false; const estreita = matchMedia('(max-width:899px)');
  function quadroAtencao(l, agora, hoje, r) {
    const out = [], duracoes = (d) => d.replace(/\{(\d+)\}/g, (_, m) => span(Number(m)));
    if (r) for (const x of [...r.alerta, ...r.vencido]) out.push({ sev: 1, ic: x.sit.fase === 'alerta' ? '⏰' : '📦', id: x.t.id, ti: `${x.origem} · ${x.t.id}`, d: `${plural(x.pend, 'remessa', 'remessas')} sem descarga: ${x.sit.fase === 'alerta' ? `faltam ${span(Math.max(1, E.PRAZO_MIN - x.sit.min))} para as 5 h` : 'passou das 5 h'}`, h: '/expedido-n5qnad/?busca=' + encodeURIComponent(x.t.id) });
    if (l) for (const a of R.porVeiculo(R.alertas(l, hoje, hoje, agora))) { const v = l.find((x) => x.id === a.id), j = out.find((x) => x.id === a.id), h = v && v.pos ? '/tv-q7m4xk/?mapa=' + encodeURIComponent(a.id) : '/tv-q7m4xk/'; if (j) j.d += ' · ' + duracoes(a.d); else out.push({ sev: a.sev, ic: a.ic, id: a.id, ti: a.ti, d: duracoes(a.d), h }); }
    out.sort((a, b) => a.sev - b.sev); const u = out.filter((x) => x.sev === 1).length; $('atN').hidden = !out.length; $('atN').textContent = out.length; $('atN').title = u ? plural(u, 'urgente', 'urgentes') : '';
    const pode = l || r, max = todosAl ? out.length : estreita.matches ? 3 : 12; por(document.querySelector('#atencao .c'), out.length ? `<ul class="al">${out.slice(0, max).map((a) => `<li class="s${a.sev}"><a href="${a.h}">${Icone.de(a.ic)}<span><b>${esc(a.ti)}</b><small>${esc(a.d)}</small></span></a></li>`).join('')}</ul>${out.length > max ? `<button type="button" class="bt" data-al>Mostrar os ${out.length}</button>` : ''}` : nada(pode ? 'Nada pedindo atenção agora.' : 'Aparece quando o JMS ou a TV estiverem ligados.'));
  }
  function desenhar() {
    carga(); if (temToken() && !Tela.aberta()) return;   // nenhum número antes de tudo lido
    const V = S.tv, agora = C.agora(), hoje = R.diaOp(agora), l = V.est && C.dados() ? R.juntar(C.dados(), agora) : null, r = temToken() && S.exp.v.size ? resumoExp() : null, F = V.est && V.est.fontes;
    quadrosTv(l, agora, hoje); quadroKpi(l); quadroExp(r); quadroProd(); quadroAtencao(l, agora, hoje, r); const e = T.estado(), li = (n, t, c) => `<li class="${c || ''}"><span><b>${n}</b> ${t}</span></li>`;
    const pl = F ? F.planilha : { em: S.plan.em > 1 ? S.plan.em : 0, erro: S.plan.erro }, fonte = (n, f, max) => (f.em && Date.now() - f.em < max ? li(n, hm(f.em)) : f.erro ? li(n, f.em ? 'parada desde ' + hm(f.em) : 'não lida', 'ruim') : f.em ? li(n, 'parada desde ' + hm(f.em), 'ruim') : li(n, e !== 'ok' && !F ? 'espera o token' : 'lendo…', 'ler'));
    const lidoJms = Math.max(S.kpi.em, S.exp.em, F ? F.jms.em : 0); por($('fontes'), (e === 'ok' ? li('JMS', lidoJms ? hm(lidoJms) : 'lendo…', lidoJms ? '' : 'ler') : e === 'lendo' ? li('JMS', 'lendo…', 'ler') : li('JMS', e === 'falta' ? 'sem token' : 'token venceu', 'ruim')) + (S.plan.sem && !F ? li('Planilha', 'desligada', 'ruim') : fonte('Planilha', pl, 5 * MIN)) + (F ? fonte('Techis', F.techis, 5 * MIN) : ''));
    $('quando').textContent = new Date(Date.now() - 3 * 3600e3).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) + ', ' + agora.slice(11, 16);
    const av = $('aviso'); av.hidden = e === 'ok' || e === 'lendo'; if (!av.hidden) por(av, `<span>${e === 'falta' ? 'O sistema está sem token do JMS. Basta uma pessoa colar: ele abre tudo para todos.' : 'O token do JMS venceu. Basta uma pessoa colar o novo: ele abre tudo para todos.'}</span><button type="button" class="bt" data-tk>Colar o token do JMS</button>`);
  }

  // ---------- ciclo ----------
  let rodando = false, forcar = false;
  const descansou = (o) => !o.tentou || Date.now() - o.tentou > MIN;
  async function ler() {
    if (!temToken()) return; if (!S.guardado) { S.guardado = true; await Promise.all([guardadasKpi().catch(() => {}), guardadosExp().catch(() => {})]); }
    if (forcar || Date.now() - S.plan.em > DEPOIS.plan) await lerPlanilha(); desenhar();
    await Promise.all([
      (forcar || (Date.now() - S.kpi.em > DEPOIS.kpi && descansou(S.kpi))) && sozinho('kpi', lerKpi),
      (forcar || (Date.now() - S.exp.em > DEPOIS.exp && Date.now() - S.exp.lendoEm > 2 * MIN && descansou(S.exp))) && sozinho('exp', lerExp)
    ]); ligarProd();
  }
  const primeira = () => !!S.tv.est && Object.values(S.tv.est.fontes).some((f) => !f.em && !f.erro && f.lendo);   // o servidor acabou de subir: pergunta mais vezes até a primeira leitura chegar
  async function ciclo() {
    if (document.hidden && !forcar) return;
    if (forcar || Date.now() - S.tv.em > (S.tv.status === 200 ? (primeira() ? 3e3 : DEPOIS.tv) : S.tv.status === -1 ? 0 : MIN)) lerTv().then(desenhar);
    if (rodando) return; rodando = true; $('atualizar').disabled = true; try { await ler(); } catch (_) { /* o quadro e o menu já dizem que falta o token */ } finally { rodando = forcar = false; $('atualizar').disabled = false; desenhar(); }
  }
  $('atualizar').onclick = () => { forcar = true; ciclo(); };
  document.addEventListener('click', (e) => { if (e.target.closest('[data-tk]')) window.Menu.abrirToken(); if (e.target.closest('[data-al]')) { todosAl = true; desenhar(); } });
  T.aoMudar(async () => { S.plan.em = S.kpi.tentou = S.exp.tentou = S.tv.em = 0; if (S.tv.status !== 200) S.tv.status = -1; S.kpi.erro = S.exp.erro = ''; if (!T.ler()) { S.kpi.v.clear(); S.kpi.em = 0; S.guardado = false; } desenhar(); ciclo(); }); T.aoEstado(desenhar);
  X.aoMudar(desenhar);
  // outra aba terminou de ler: aproveita na hora
  addEventListener('storage', (e) => { if (e.key === HOJE_EM && !S.kpi.lendo) guardadasKpi().then(desenhar, () => {}); if (/^tv\.prior$/.test(e.key || '')) desenhar(); });
  G.ouvir((c) => { if ('lendoEm' in c) S.exp.lendoEm = c.lendoEm; if (c.enc) { S.exp.enc = c.enc; desenhar(); } if (c.lidoEm && !S.exp.lendo) guardadosExp().then(desenhar, () => {}); });
  try { new BroadcastChannel('produtividade-cge').onmessage = ({ data }) => { if ((data.mudou || []).some((k) => k === 'dia:' + prod.dia || k === 'pisoAgora')) guardadaProd().then(desenhar, () => {}); }; } catch (_) { /* navegador antigo: atualiza no ciclo */ }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) ciclo(); });
  Tela.espera(['tv', 'kpi', 'exp', 'prod']); addEventListener('carga:aberta', () => setTimeout(desenhar));
  (async () => {
    await guardadaProd().catch(() => {}); desenhar(); ciclo(); setInterval(ciclo, 5e3); setInterval(() => { if (!document.hidden) guardadaProd().catch(() => {}).then(desenhar); }, 15e3);
  })();
})();
