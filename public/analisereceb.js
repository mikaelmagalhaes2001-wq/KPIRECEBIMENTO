'use strict';
/* KPI Recebimento (tela). Regras e leitura das viagens em analiserecebcore.js. Somente leitura no JMS.
   A página fala só com o próprio servidor (servidor/app.js), que repassa as consultas ao JMS e lê a planilha do Feishu.
   Período = dia da chegada ao CGE. Os cartões e a tabela seguem período, origem e busca; clicar em "fora", "sem registro"…
   de um cartão filtra só a tabela. Período com o dia de hoje é relido sozinho a cada 5 min. */
(function () {
  const A = window.ANREC, PARALELO = 5, CICLO_MIN = 5, MAX_DIAS = 31;
  const cartoes = matchMedia('(max-width:900px)'), PAGINA = cartoes.matches ? 20 : 100;   // celular e tablet: cada viagem é um cartão, então vêm menos por vez
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (n) => Number(n || 0).toLocaleString('pt-BR');
  const hoje = () => A.agoraBR().slice(0, 10);
  const hora = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16) : '—');
  const ddmm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const dur = (m) => { if (m == null) return '—'; const s = m < 0 ? '−' : '', x = Math.round(Math.abs(m)); return s + (x < 60 ? x + ' min' : x < 1440 ? Math.floor(x / 60) + 'h' + String(x % 60).padStart(2, '0') : Math.floor(x / 1440) + 'd ' + Math.floor((x % 1440) / 60) + 'h'); };
  const horas = (m) => { if (m == null) return '—'; const x = Math.round(m); return Math.floor(x / 60) + 'h' + String(x % 60).padStart(2, '0'); };   // sempre em horas, para o rótulo que diz "em horas"
  const pc = (p) => (p == null ? '—' : (p * 100).toLocaleString('pt-BR', { maximumFractionDigits: p > 0 && p < 0.1 ? 1 : 0 }) + '%');

  const IND = {
    s: { nome: 'Saída da origem', regra: 'lacre na origem → saída real · tolerância de 10 min', dentro: 'saíram em até 10 min do lacre', grafico: '% dentro da tolerância, por dia de chegada', col: 'Lacre → saída' },
    c: { nome: 'Chegada no CGE', regra: 'chegada planejada → chegada real no CGE', dentro: 'chegaram até o horário planejado', grafico: '% até o horário planejado, por dia de chegada', col: 'Planejada → real', rot: { ok: 'até o horário', fora: 'depois do horário' } },
    p: { nome: 'Espera no pátio', regra: 'chegada real no CGE → deslacre', dentro: 'em média, da chegada ao deslacre', grafico: 'tempo médio, por dia de chegada', col: 'Chegada → deslacre' },
    d: { nome: 'Descarga', regra: 'deslacre → fim da descarga · máximo de 3 h', dentro: 'descarregados em até 3 h', grafico: '% em até 3 h, por dia de chegada', col: 'Deslacre → fim' }
  };
  /** o que cada quadro do cartão significa (pedido do usuário) */
  const SENTIDO = {
    s: { me: 'tempo médio do lacre até a saída real', mx: 'viagem que mais demorou para sair depois do lacre' },
    c: { at: 'de quem chegou depois do horário planejado', ad: 'de quem chegou antes do horário planejado', mx: 'viagem que mais passou do horário planejado' },
    p: { me: 'tempo médio da chegada ao CGE até o deslacre', mx: 'viagem que mais esperou no pátio pelo deslacre' },
    d: { me: 'tempo médio do deslacre até o fim da descarga', mx: 'viagem que mais demorou para descarregar' }
  };
  const ADIANTADOS = 'Média em horas de veículos adiantados';   // nome pedido pelo usuário, no lugar de "Adianto médio"
  const SIT = { ok: ['✓', 'dentro'], fora: ['!', 'fora'], inv: ['⇄', 'horários invertidos'], sem: ['–', 'sem registro'] };
  const CAMPOS = ['s', 'c', 'p', 'd'], rotulo = (k, sit) => (IND[k].rot || {})[sit] || (sit === 'inv' && INVERTIDO[k]) || SIT[sit][1];
  const INVERTIDO = { s: 'saída antes do lacre', p: 'deslacre antes da chegada', d: 'fim antes do deslacre' };   // o usuário não entendeu "fora de ordem": dizer o que está invertido
  /** diferença para o horário planejado, em palavras */
  const difPlano = (m) => (m === 0 ? 'na hora' : (m < 0 ? 'adiantou ' : 'atrasou ') + dur(Math.abs(m)));
  const COLS = [
    { k: 'id', t: 'Viagem', v: (v) => v.id }, { k: 'origem', t: 'Origem', v: (v) => v.origem },
    { k: 'lacre', t: 'Lacre na origem', v: (v) => v.lacre }, { k: 'saida', t: 'Saída real', v: (v) => v.saida }, { k: 's', t: IND.s.col, v: (v) => v.s.min, i: true },
    { k: 'plano', t: 'Chegada planejada', v: (v) => v.plano }, { k: 'chegada', t: 'Chegada no CGE', v: (v) => v.chegada || v.deslacre }, { k: 'c', t: IND.c.col, v: (v) => v.c.min, i: true },
    { k: 'deslacre', t: 'Deslacre', v: (v) => v.deslacre }, { k: 'p', t: IND.p.col, v: (v) => v.p.min, i: true },
    { k: 'fim', t: 'Fim da descarga', v: (v) => v.fim }, { k: 'd', t: IND.d.col, v: (v) => v.d.min, i: true }
  ];

  const S = { de: A.somaDia(hoje(), -6), ate: hoje(), origem: '', busca: '', f: null, ord: 'chegada', desc: true, mostra: PAGINA,
    viagens: [], cache: new Map(), lista: [], fs: { mapa: null, em: 0, erro: '', sem: false }, vez: 0, lendo: false, prog: 0, msg: '', erro: '', falhas: 0, lidoEm: 0, acao: '' };

  // ---------- JMS (somente consulta) ----------
  class SemSessao extends Error {} // falta o token ou o JMS recusou: quem resolve é o botão do token
  const { limpa: limpaTk, ler: tkSalvo } = window.TokenJms;
  /** consulta o servidor da página: { status, json } */
  async function buscar(url, token, seg) {
    let r;
    try { r = await fetch(url, { headers: { authToken: token }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(seg * 1000) }); }
    catch (e) { throw new Error(e.name === 'TimeoutError' ? 'o servidor da página não respondeu em ' + seg + ' s' : 'este aparelho não alcançou o servidor da página: confira a internet'); }
    try { return { status: r.status, json: (await r.json()) || {} }; } catch (_) { throw new Error('o servidor da página respondeu ' + r.status + ' sem dados'); }
  }
  async function api(caminho, q, teste) {
    const tk = teste || (tkSalvo() || {}).valor; if (!tk) throw new SemSessao('falta o token do JMS');
    let ultimo = '';
    for (let t = 0; t < 3; t++) {
      if (t) await new Promise((r) => setTimeout(r, 2000 * t));
      try {
        const { status, json: j } = await buscar('/api/jms/' + caminho + '?' + new URLSearchParams(q), tk, 60);
        if (status === 401 || status === 403 || j.code === 401 || (!j.erro && j.code !== 1 && /token|login|expir|登录/i.test(String(j.msg || '')))) throw new SemSessao('o JMS recusou o token: está vencido ou foi copiado incompleto');
        if (j.code === 1) return j.data || {};
        ultimo = j.erro || 'o JMS respondeu: ' + String(j.msg || 'sem mensagem').slice(0, 120) + ' (código ' + j.code + ')';
      } catch (e) { if (e instanceof SemSessao) throw e; ultimo = String((e && e.message) || e); }
    }
    throw new Error(ultimo);
  }

  // ---------- planilha do Feishu (somente leitura): chegada, deslacre e fim da descarga quando o JMS não tem ----------
  /** nunca derruba a leitura do JMS: com falha, segue o que já tinha lido da planilha e avisa */
  async function atualizarPlanilha() {
    const tk = (tkSalvo() || {}).valor; if (!tk) return;
    try {
      const { status, json: j } = await buscar('/api/planilha', tk, 120);
      if (status === 401) return; // token recusado: a leitura do JMS já avisa
      if (j.erro || !j.linhas) throw new Error(j.erro || 'o servidor da página respondeu ' + status);
      S.fs.sem = !j.configurada; S.fs.mapa = j.configurada ? A.horarios(j.linhas) : null; S.fs.em = Date.now(); S.fs.erro = '';
    } catch (e) { S.fs.erro = String((e && e.message) || e); }
    juntar(); desenhar();
  }
  /** viagens do período, com a chegada, o deslacre e o fim da descarga da planilha onde o JMS não tem */
  function juntar() { S.viagens = S.lista.map((id) => S.cache.get(id)).filter((v) => v && v.dia >= S.de && v.dia <= S.ate).map((v) => A.comPlanilha(v, S.fs.mapa)); }

  /** forcar = relê também as viagens antigas que ainda não têm todos os horários */
  async function ler(forcar) {
    const vez = ++S.vez, vale = () => vez === S.vez, { de, ate } = S;
    S.lendo = true; S.erro = S.acao = ''; S.falhas = 0; S.prog = 0.03; S.msg = 'lendo a lista de viagens…'; desenhar();
    const planilha = atualizarPlanilha().catch(() => {});
    try {
      const lista = await A.listar(api, de, ate); if (!vale()) return;
      S.lista = lista.map((r) => r.shipmentNo);
      const recente = A.somaDia(hoje(), -2), fila = [];
      const guardada = (r) => { const v = S.cache.get(r.shipmentNo); return v !== undefined && (v === null || A.completa(v) || (!forcar && v.dia && v.dia < recente)); };
      for (const r of lista) if (!guardada(r)) fila.push(r);
      const total = fila.length; let feitas = 0;
      juntar();
      await Promise.all(Array.from({ length: PARALELO }, async () => {
        while (fila.length && vale()) {
          const r = fila.shift();
          try { S.cache.set(r.shipmentNo, await A.ler(api, r)); } catch (e) { if (e instanceof SemSessao) throw e; S.falhas++; }
          feitas++; if (!vale()) return;
          S.prog = 0.1 + 0.9 * (feitas / total); S.msg = 'lendo as viagens: ' + nf(feitas) + ' de ' + nf(total);
          if (feitas % 25 === 0) { juntar(); desenhar(); } else andamento();
        }
      }));
      S.msg = 'lendo a planilha do Feishu…'; andamento(); await planilha;
      if (!vale()) return;
      juntar(); S.lidoEm = Date.now(); S.lidoPeriodo = de + ate;
    } catch (e) { if (!vale()) return; S.vez++; S.erro = String((e && e.message) || e); S.acao = e instanceof SemSessao ? 'token' : ''; }
    S.lendo = false; S.msg = ''; S.prog = 0; desenhar();
  }

  // ---------- dados da tela ----------
  const filtradas = () => { const b = S.busca.trim().toUpperCase(); return S.viagens.filter((v) => (!S.origem || v.origem === S.origem) && (!b || [v.id, v.linha, v.placa, v.carreta, v.transp].join(' ').toUpperCase().includes(b))); };
  /** filtro aberto por um clique no cartão: situação, viagem do maior tempo ou fim da descarga vindo do Feishu */
  /** a viagem usa neste indicador (sem k: em algum) horário que veio da planilha? */
  const doFeishu = (v, k) => !!(((!k || k === 'c' || k === 'p') && v.chegPlanilha) || ((!k || k === 'p' || k === 'd') && v.deslPlanilha) || ((!k || k === 'd') && v.fimPlanilha));
  const passa = (v) => { const f = S.f; return !f || (f.id ? v.id === f.id : f.fonte ? doFeishu(v, f.campo) : v[f.campo].sit === f.sit); };
  const tituloF = (f) => IND[f.campo].nome + ': ' + (f.id ? (f.campo === 'c' || f.campo === 's' ? 'maior atraso' : 'maior tempo') : f.fonte ? 'horário não achado no JMS, vindo do Feishu' : rotulo(f.campo, f.sit));
  function daTabela(l) {
    const col = COLS.find((c) => c.k === S.ord), s = S.desc ? -1 : 1, vazio = (x) => x === '' || x == null;
    return l.filter(passa).sort((a, b) => {
      const x = col.v(a), y = col.v(b);
      if (vazio(x) || vazio(y)) return vazio(x) - vazio(y); // sem horário sempre no fim
      return s * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) || a.id.localeCompare(b.id);
    });
  }

  // ---------- desenho ----------
  function cartao(k, l, dias) {
    const I = IND[k], r = A.resumo(l, k), meta = k !== 'p';
    const bt = (sit, rot) => (r[sit] || sit === 'ok' || sit === 'fora' ? `<button type="button" class="fb${S.f && S.f.campo === k && S.f.sit === sit ? ' on' : ''}" data-c="${k}" data-s="${sit}"><span class="ic ${sit}">${SIT[sit][0]}</span><b>${nf(r[sit])}</b> ${rot}</button>` : '');
    const maxM = Math.max(1, ...dias.map((d) => d.p.media || 0)), passo = Math.ceil(dias.length / 8);
    const barras = dias.map((d) => {
      const x = d[k], val = meta ? x.pct : x.media, alt = val == null ? 0 : Math.max(2, (meta ? val : val / maxM) * 100);
      const dica = `<b>${ddmm(d.dia)}</b><br>` + (val == null ? 'sem viagem medida' : meta ? `${pc(val)}: ${nf(x.ok)} de ${nf(x.base)} viagens` : `${dur(val)} em média, ${nf(x.medidos)} viagens`);
      return `<div class="b" tabindex="0" data-d="${esc(dica)}" aria-label="${esc(dica.replace(/<[^>]+>/g, ' '))}">${dias.length <= 10 && val != null ? `<em>${meta ? pc(val) : dur(val)}</em>` : ''}<i style="height:${(alt * 0.76).toFixed(1)}%"></i></div>`;
    }).join('');
    const doJms = { c: [['chegPlanilha', 'a chegada']], p: [['chegPlanilha', 'a chegada'], ['deslPlanilha', 'o deslacre']], d: [['fimPlanilha', 'o fim da descarga'], ['deslPlanilha', 'o deslacre']] }[k] || [];
    const partes = doJms.map(([c, oque]) => [l.filter((v) => v[c]).length, oque]).filter(([n]) => n).map(([n, oque], i) => `<b>${nf(n)}</b> ${i ? '' : n === 1 ? 'viagem ' : 'viagens '}${n === 1 ? 'não tinha' : 'não tinham'} ${oque}`);
    return `<article class="cd${dias.length > 1 ? '' : ' sg'}"><h2>${I.nome}<small>${I.regra}</small></h2>
      <div class="gr"><b>${meta ? pc(r.pct) : dur(r.media)}</b><span>${I.dentro}</span></div>
      <div class="fx">${meta ? bt('ok', rotulo(k, 'ok')) + bt('fora', rotulo(k, 'fora')) : `<span class="fb"><b>${nf(r.medidos)}</b> medidas</span>`}${bt('sem', 'sem registro')}${bt('inv', rotulo(k, 'inv'))}</div>${partes.length ? `<button type="button" class="fonte${S.f && S.f.fonte && S.f.campo === k ? ' on' : ''}" data-c="${k}" data-fonte="feishu"><span class="fsh">Feishu</span><span>${partes.join(' e ')} no JMS: ${partes.length > 1 ? 'os horários vieram' : 'o horário veio'} da planilha do Feishu</span></button>` : '<div class="fonte jms"><span class="fsh">JMS</span><span>horários lidos só do JMS</span></div>'}
      <div class="st">${(k === 'c' ? [['Atraso médio', r.atraso, 'at'], [ADIANTADOS, r.adianto, 'ad', horas], ['Maior atraso', r.maior > 0 ? r.maior : null, 'mx']] : [['Média', r.media, 'me'], k === 's' ? ['Maior atraso', r.maior > 0 ? r.maior : null, 'mx'] : ['Maior tempo', r.maior, 'mx']]).map(([t, x, c, f]) => `<div class="kv ${c}${x == null ? ' nd' : ''}"><small>${t}</small><em>${SENTIDO[k][c]}</em><span><b>${(f || dur)(x)}</b>${c === 'mx' && x != null ? `<button type="button" class="mid" data-c="${k}" data-id="${esc(r.maiorId)}" title="Mostrar esta viagem na tabela">${esc(r.maiorId)}</button>` : ''}</span></div>`).join('')}</div>
      ${dias.length > 1 ? `<div class="gf"><small>${I.grafico}</small><div class="bs">${barras}</div><div class="ex">${dias.map((d, i) => `<span>${i % passo ? '' : ddmm(d.dia)}</span>`).join('')}</div></div>` : ''}</article>`;
  }
  /** de onde veio cada horário, para explicar o invertido: deslacre do JMS com fim da planilha pode se cruzar */
  const origemHoras = (v, k) => (k === 'd' ? `Deslacre ${hora(v.deslacre)} (${v.deslPlanilha ? 'Feishu' : 'JMS'}) e fim ${hora(v.fim)} (${v.fimPlanilha ? 'Feishu' : 'JMS'}). ` : '') + 'Não entra no percentual nem na média.';
  const COPIA = 'O check-in da planilha é igual ao deslacre: não mede a espera.';
  const etiquetaDe = (v, k) => (k === 'p' && v.chegPlanilha && v.p.sit === 'sem' ? `<span title="${COPIA}">${etiqueta(v.p)}</span>` : v[k].sit === 'inv' ? `<span class="tg inv" title="${esc(origemHoras(v, k))}"><span class="ic inv">${SIT.inv[0]}</span><span>${INVERTIDO[k]}</span></span>` : etiqueta(v[k]));
  const etiqueta = (x) => (x.sit === 'med' ? `<span class="tg">${dur(x.min)}</span>` : `<span class="tg ${x.sit}"><span class="ic ${x.sit}">${SIT[x.sit][0]}</span>${x.sit === 'ok' || x.sit === 'fora' ? dur(x.min) : SIT[x.sit][1]}</span>`);
  const doFs = (s, col) => `<td title="Não achado no JMS: ${col} da planilha CGE Controle de Pátio">${hora(s)} <span class="fsh">Feishu</span><small>não achado no JMS</small></td>`;
  const quando = (s) => (s ? `<td>${hora(s)}</td>` : '<td class="q">—</td>');
  const etiquetaPlano = (x) => (x.sit === 'sem' ? etiqueta(x) : `<span class="tg ${x.sit}"><span class="ic ${x.sit}">${SIT[x.sit][0]}</span>${difPlano(x.min)}</span>`);
  const linha = (v) => `<tr><td><b>${esc(v.id)}</b><small>${esc(v.linha)}</small><small>${esc([v.placa, v.carreta].filter(Boolean).join(' + ') || 'sem placa')}</small></td>
    <td title="${esc(v.rota)}">${esc(v.origem)}${v.segue ? `<small>para no CGE, segue p/ ${esc(v.segue)}</small>` : ''}<small>${v.fimCarga ? 'fim da carga ' + hora(v.fimCarga) : 'fim da carga sem registro'}</small></td>
    ${quando(v.lacre)}${quando(v.saida)}<td class="i">${etiquetaDe(v, 's')}</td>${quando(v.plano)}${v.chegPlanilha ? doFs(v.chegada, 'CHECK-IN') : quando(v.chegada)}<td class="i">${etiquetaPlano(v.c)}</td>${v.deslPlanilha ? doFs(v.deslacre, 'DESLACRE') : quando(v.deslacre)}<td class="i">${etiquetaDe(v, 'p')}</td>${v.fimPlanilha ? doFs(v.fim, 'TÉRMINO DESCARGA') : quando(v.fim)}<td class="i">${etiquetaDe(v, 'd')}</td></tr>`;

  function planilhaTxt() {
    const f = S.fs; if (f.erro) return `<span class="erro">Planilha do Feishu não lida: ${esc(f.erro)}${f.mapa ? ' (valendo a leitura das ' + A.agoraBR(f.em).slice(11, 16) + ')' : ''}</span>`;
    return f.sem ? 'Planilha do Feishu não configurada no servidor: valem só os horários do JMS' : f.mapa ? `Planilha do Feishu lida às <b>${A.agoraBR(f.em).slice(11, 16)}</b>, ${nf(f.mapa.size)} viagens com horário` : '';
  }
  /** com token aceito o botão some do topo (fica o link do rodapé); volta quando falta o token ou o JMS o recusa */
  function botoesTk() {
    const tem = !!tkSalvo(), falta = S.acao === 'token';
    $('token').hidden = tem && !falta; $('token').classList.toggle('falta', falta); $('trocar').hidden = !tem;
  }
  function andamento() {
    const par = !!S.erro;
    $('vivo').className = 'live' + (S.lendo ? ' ler' : par ? ' par' : ''); $('liveTxt').textContent = S.lendo ? 'LENDO O JMS…' : par ? 'SEM LEITURA' : 'ATUALIZADO';
    $('progBox').classList.toggle('off', !S.lendo); $('prog').style.width = Math.round(S.prog * 100) + '%';
    $('erro').textContent = S.erro; botoesTk();
    $('frescor').innerHTML = [S.msg && esc(S.msg), !S.lendo && S.lidoEm && `Lido às <b>${A.agoraBR(S.lidoEm).slice(11, 16)}</b>` + (S.ate >= hoje() ? ` · relê sozinho a cada ${CICLO_MIN} min` : ''), S.falhas && `<span class="erro">${nf(S.falhas)} ${S.falhas === 1 ? 'viagem não lida' : 'viagens não lidas'}: clique em Atualizar</span>`, planilhaTxt()].filter(Boolean).join(' · ');
  }
  function desenhar() {
    andamento();
    const l = filtradas(), t = daTabela(l), h = hoje();
    $('resumo').innerHTML = `<b>${nf(l.length)}</b> ${l.length === 1 ? 'viagem chegou' : 'viagens chegaram'} ao CGE ${S.de === S.ate ? 'em ' + ddmm(S.de) : 'de ' + ddmm(S.de) + ' a ' + ddmm(S.ate)}`;
    $('de').value = S.de; $('ate').value = S.ate; $('de').max = $('ate').max = h;
    const per = S.ate === h ? (S.de === h ? 'hoje' : S.de === A.somaDia(h, -6) ? '7' : S.de === A.somaDia(h, -29) ? '30' : '') : S.de === S.ate && S.de === A.somaDia(h, -1) ? 'ontem' : '';
    document.querySelectorAll('#periodos button').forEach((b) => b.classList.toggle('on', b.dataset.p === per));
    const ors = [...new Set(S.viagens.map((v) => v.origem).concat(S.origem || []))].sort((a, b) => a.localeCompare(b)), op = '<option value="">Todas as origens</option>' + ors.map((o) => `<option>${esc(o)}</option>`).join('');
    if ($('origem').dataset.h !== op) { $('origem').innerHTML = op; $('origem').dataset.h = op; } $('origem').value = S.origem;
    const dias = A.porDia(l, S.de, S.ate);
    $('cards').innerHTML = CAMPOS.map((k) => cartao(k, l, dias)).join('');
    $('dica').hidden = true;
    $('cab').innerHTML = COLS.map((c) => `<th data-o="${c.k}"${c.i ? ' class="i"' : ''} aria-sort="${S.ord === c.k ? (S.desc ? 'descending' : 'ascending') : 'none'}">${c.t}${S.ord === c.k ? (S.desc ? ' ↓' : ' ↑') : ''}</th>`).join('');
    $('tTit').textContent = S.f ? tituloF(S.f) : 'Viagens';
    $('tSub').textContent = nf(t.length) + (t.length === 1 ? ' viagem' : ' viagens'); $('limpar').hidden = !S.f; $('legFs').hidden = !t.some((v) => doFeishu(v));
    $('corpo').innerHTML = t.slice(0, S.mostra).map(linha).join('') || `<tr><td colspan="${COLS.length}" class="vazio">${S.lendo ? 'lendo o JMS…' : S.erro ? esc(S.erro) : 'Nenhuma viagem com esses filtros.'}</td></tr>`;
    for (const tr of $('corpo').rows) if (tr.cells.length > 1) COLS.forEach((c, i) => { tr.cells[i].dataset.l = c.t; });   // no celular, cada horário mostra o nome da coluna
    $('mais').hidden = t.length <= S.mostra; $('mais').textContent = 'Mostrar mais ' + nf(Math.min(PAGINA, t.length - S.mostra));
    $('excel').disabled = !t.length || S.lendo;
  }

  // ---------- Excel: resumo geral + as viagens que estão na tabela ----------
  async function exportar() {
    await window.comExcel();
    const l = filtradas(), t = daTabela(l), wb = new ExcelJS.Workbook(); wb.creator = 'Painel CGE';
    const dt = (s) => { const m = /(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/.exec(s || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))) : null; };
    const topo = (ws) => { const h = ws.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF212529' } }; h.alignment = { vertical: 'middle', wrapText: true }; h.height = 32; };
    const r = wb.addWorksheet('Resumo', { views: [{ state: 'frozen', ySplit: 1 }] });
    r.columns = [['Indicador', 22], ['Regra', 52], ['% dentro', 11], ['Dentro', 10], ['Fora', 10], ['Sem registro', 13], ['Horários invertidos', 19], ['Média (min)', 13], ['Maior tempo (min)', 13], ['Viagem do maior tempo', 22], ['Atraso médio (min)', 13], [ADIANTADOS, 20]].map(([header, width]) => ({ header, width }));
    const int = (x) => (x == null ? null : Math.round(x));
    for (const k of CAMPOS) { const x = A.resumo(l, k), m = k !== 'p', c = k === 'c', sem = c && !(x.maior > 0); r.addRow([IND[k].nome, IND[k].regra, m ? x.pct : null, m ? x.ok : null, m ? x.fora : null, x.sem, x.inv, c ? null : int(x.media), sem ? null : x.maior, sem ? '' : x.maiorId, c ? int(x.atraso) : null, c && x.adianto != null ? Math.round(x.adianto) / 1440 : null]); if (c) r.lastRow.getCell(12).numFmt = '[h]:mm'; }
    r.getColumn(3).numFmt = '0.0%'; [8, 9, 11].forEach((c) => (r.getColumn(c).numFmt = '#,##0')); topo(r);
    r.addRow([]); r.addRow(['Período', ddmm(S.de) + ' a ' + ddmm(S.ate) + ' (chegada ao CGE)']); r.addRow(['Origem', S.origem || 'Todas']); if (S.busca.trim()) r.addRow(['Busca', S.busca.trim()]); r.addRow(['Viagens', l.length]);
    r.addRow(['Chegada: JMS', l.filter((v) => v.chegada && !v.chegPlanilha).length]); r.addRow(['Chegada: Feishu', l.filter((v) => v.chegPlanilha).length, 'não achada no JMS; horário da planilha CGE Controle de Pátio (CHECK-IN)']); r.addRow(['Chegada: nenhuma', l.filter((v) => !v.chegada).length]);
    r.addRow(['Deslacre: JMS', l.filter((v) => v.deslacre && !v.deslPlanilha).length]); r.addRow(['Deslacre: Feishu', l.filter((v) => v.deslPlanilha).length, 'não achado no JMS; horário da planilha CGE Controle de Pátio (DESLACRE)']); r.addRow(['Deslacre: nenhum', l.filter((v) => !v.deslacre).length]);
    r.addRow(['Fim da descarga: JMS', l.filter((v) => v.fim && !v.fimPlanilha).length]); r.addRow(['Fim da descarga: Feishu', l.filter((v) => v.fimPlanilha).length, 'não achado no JMS; horário da planilha CGE Controle de Pátio (TÉRMINO DESCARGA)']); r.addRow(['Fim da descarga: nenhum', l.filter((v) => !v.fim).length]);
    const ws = wb.addWorksheet('Viagens', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] }), H = 17;
    ws.columns = [['Viagem', 20], ['Linha', 24], ['Placa', 11], ['Carreta', 11], ['Transportadora', 28], ['Origem', 14], ['Destino final', 14], ['Rota', 30], ['Fim da carga na origem', H], ['Lacre na origem', H], ['Saída real', H], ['Lacre → saída (min)', 13], ['Saída em até 10 min', 16],
      ['Chegada planejada no CGE', H], ['Chegada no CGE', H], ['Fonte da chegada', 27], ['Planejada → real (min; negativo = adiantou)', 19], ['Chegada x planejado', 18], ['Deslacre', H], ['Fonte do deslacre', 27], ['Chegada → deslacre (min)', 15], ['Fim da descarga', H], ['Fonte do fim da descarga', 27], ['Deslacre → fim (min)', 13], ['Descarga em até 3 h', 16]].map(([header, width]) => ({ header, width }));
    const res = (x, k) => ({ ok: 'Dentro', fora: 'Fora', inv: INVERTIDO[k][0].toUpperCase() + INVERTIDO[k].slice(1), sem: 'Sem registro' }[x.sit]);
    const fonte = (fs, x) => (fs ? 'Feishu (não achado no JMS)' : x ? 'JMS' : '');
    for (const v of t) ws.addRow([v.id, v.linha, v.placa, v.carreta, v.transp, v.origem, v.segue || 'MG CGE', v.rota, dt(v.fimCarga), dt(v.lacre), dt(v.saida), v.s.min, res(v.s, 's'), dt(v.plano), dt(v.chegada), fonte(v.chegPlanilha, v.chegada), v.c.min, { ok: 'Até o horário', fora: 'Depois do horário', sem: 'Sem registro' }[v.c.sit], dt(v.deslacre), fonte(v.deslPlanilha, v.deslacre), v.p.min, dt(v.fim), fonte(v.fimPlanilha, v.fim), v.d.min, res(v.d, 'd')]);
    [9, 10, 11, 14, 15, 19, 22].forEach((c) => (ws.getColumn(c).numFmt = 'dd/mm/yyyy hh:mm')); [12, 17, 21, 24].forEach((c) => (ws.getColumn(c).numFmt = '#,##0')); topo(ws);
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 25 } };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = 'KPI_Recebimento_' + S.de + '_a_' + S.ate + '.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- eventos ----------
  function periodo(de, ate) {
    if (!de || !ate) return desenhar();
    if (de > ate) [de, ate] = [ate, de];
    if (A.somaDia(de, MAX_DIAS - 1) < ate) { alert('Período longo demais\nEscolha até ' + MAX_DIAS + ' dias.'); return desenhar(); }
    Object.assign(S, { de, ate, f: null, mostra: PAGINA }); S.lista = [...S.cache.keys()]; juntar(); ler(false);
  }
  $('periodos').addEventListener('click', (e) => { const p = e.target.dataset.p, h = hoje(); if (!p) return; if (p === 'hoje') periodo(h, h); else if (p === 'ontem') periodo(A.somaDia(h, -1), A.somaDia(h, -1)); else periodo(A.somaDia(h, 1 - Number(p)), h); });
  $('de').addEventListener('change', (e) => periodo(e.target.value, S.ate < e.target.value ? e.target.value : S.ate));
  $('ate').addEventListener('change', (e) => periodo(S.de > e.target.value ? e.target.value : S.de, e.target.value));
  $('origem').addEventListener('change', (e) => { S.origem = e.target.value; S.mostra = PAGINA; desenhar(); });
  $('busca').addEventListener('input', (e) => { S.busca = e.target.value; S.mostra = PAGINA; desenhar(); });
  $('cards').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; const d = b.dataset, n = { campo: d.c, sit: d.s, id: d.id, fonte: d.fonte }; S.f = S.f && Object.keys(n).every((c) => S.f[c] === n[c]) ? null : n; S.mostra = PAGINA; desenhar(); $('rol').scrollTop = 0; if (S.f && cartoes.matches) document.querySelector('.tbl').scrollIntoView({ behavior: 'smooth' }); });   // no celular as viagens ficam longe do cartão tocado
  $('limpar').addEventListener('click', () => { S.f = null; desenhar(); $('rol').scrollTop = 0; });
  $('cab').addEventListener('click', (e) => { const h = e.target.closest('[data-o]'); if (!h) return; if (S.ord === h.dataset.o) S.desc = !S.desc; else { S.ord = h.dataset.o; S.desc = true; } desenhar(); $('cab').parentElement.scrollLeft = 0; });   // no celular a ordem escolhida vai para o começo da fila
  $('mais').addEventListener('click', () => { S.mostra += PAGINA; desenhar(); });
  // ---------- token do JMS colado à mão ----------
  const infoTk = (t, c) => { $('tkInfo').className = 'aviso ' + (c || ''); $('tkInfo').textContent = t; };
  function abrirTk() {
    const t = tkSalvo(); $('tkValor').value = ''; $('tkApagar').hidden = !t;
    infoTk(t ? 'Token colado em ' + hora(A.agoraBR(t.em)) + '. Cole outro para trocar.' : ''); if (!$('dlgTk').open) $('dlgTk').showModal(); $('tkValor').focus();
  }
  $('token').addEventListener('click', abrirTk); $('trocar').addEventListener('click', abrirTk);
  $('tkFechar').addEventListener('click', () => $('dlgTk').close());
  $('tkApagar').addEventListener('click', () => { window.TokenJms.apagar(); $('dlgTk').close(); ler(false); });
  $('tkForm').addEventListener('submit', async (e) => { // só guarda o token depois de o JMS aceitar
    e.preventDefault(); const valor = limpaTk($('tkValor').value); if (!valor) return infoTk('Cole o token.', 'ruim');
    $('tkOk').disabled = true; infoTk('Testando no JMS…');
    try {
      await api('tmsShipment/page', { current: 1, size: 1, searchType: 'manage', pointNetworkCode: A.BASE, startDateTime: hoje() + ' 00:00:00', endDateTime: hoje() + ' 23:59:59' }, valor);
      window.TokenJms.guardar(valor); $('tkValor').value = ''; $('dlgTk').close(); ler(true);
    } catch (x) { infoTk('Não salvou: ' + ((x && x.message) || x) + '.', 'ruim'); } finally { $('tkOk').disabled = false; }
  });
  $('atualizar').addEventListener('click', () => ler(true));
  $('excel').addEventListener('click', () => exportar().catch((e) => alert('Não exportou\n' + ((e && e.message) || e))));
  const dica = (b) => { const d = $('dica'); if (!b) { d.hidden = true; return; } d.innerHTML = b.dataset.d; d.hidden = false; const r = b.getBoundingClientRect(); d.style.left = Math.max(8, Math.min(innerWidth - d.offsetWidth - 8, r.left + r.width / 2 - d.offsetWidth / 2)) + 'px'; d.style.top = Math.max(8, r.top - d.offsetHeight - 6) + 'px'; };
  $('cards').addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') dica(e.target.closest('.b')); }); $('cards').addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') dica(null); });
  document.addEventListener('click', (e) => dica(e.target.closest('#cards .b'))); document.addEventListener('touchmove', () => dica(null), { passive: true });   // no celular: o toque na barra mostra o número; rolar a tela ou tocar fora esconde
  $('cards').addEventListener('focusin', (e) => dica(e.target.closest('.b'))); $('cards').addEventListener('focusout', () => dica(null));
  setInterval(() => { if (!document.hidden && !S.lendo && !S.erro && S.ate >= hoje() && Date.now() - S.lidoEm >= CICLO_MIN * 60e3) ler(false); }, 15e3);
  desenhar(); ler(false).then(() => { if (S.acao === 'token') abrirTk(); }); // sem token, a janela para colar já abre
})();
