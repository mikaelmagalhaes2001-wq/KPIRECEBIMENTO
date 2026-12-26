'use strict';
/* Visões de gestão do KPI Recebimento (pedido de 24/12/2026): evolução, carta de controle, fechamento do mês e conferência do check-in.
   Só desenha: as contas estão em analiserecebcore.js e os dados vêm da tela (K = o que analisereceb.js empresta). */
window.Gestao = (K) => {
  const { S, A, IND, CAMPOS, esc, nf, hora, ddmm, dur, $ } = K, E = window.Expurgo;
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = (m) => MES[Number(m.slice(5)) - 1] + '/' + m.slice(0, 4), Mes = (m) => nomeMes(m)[0].toUpperCase() + nomeMes(m).slice(1);
  const pc1 = (p) => (p == null ? '—' : (p * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%');
  const valor = (r, k) => (k === 'p' ? r.media : r.pct), texto = (x, k) => (x == null ? '—' : k === 'p' ? dur(x) : pc1(x));
  const mesAtual = () => K.hoje().slice(0, 7), lido = (m) => !!S.meses[m], ultimos = (n) => Array.from({ length: n }, (_, i) => A.somaMes(mesAtual(), -i));
  const doMes = (l, m) => l.filter((v) => A.mesDe(v.dia) === m && (!S.origem || v.origem === S.origem));
  const resumos = (l) => Object.fromEntries(CAMPOS.map((k) => [k, A.resumo(l, k)]));
  /** diferença entre dois períodos, com seta e se é melhora: no pátio menos tempo é melhor, nos outros mais % é melhor */
  function delta(a, b, k, com) {
    if (a == null || b == null) return ''; const d = a - b, n = k === 'p' ? Math.round(d) : Math.round(d * 1000) / 10; if (!n) return `<em class="dl">igual a ${com}</em>`;
    const bom = k === 'p' ? n < 0 : n > 0, t = k === 'p' ? dur(Math.abs(n)) : Math.abs(n).toLocaleString('pt-BR') + ' p.p.';
    return `<em class="dl ${bom ? 'bom' : 'mau'}">${n > 0 ? '▲' : '▼'} ${t} <span>${bom ? 'melhor' : 'pior'} que ${com}</span></em>`;
  }
  const grade = (cab, linhas, vazio) => `<div class="gd"><table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${linhas.map((l) => `<tr>${l.map((c, i) => `<td data-l="${esc(cab[i])}">${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cab.length}" class="vazio">${vazio}</td></tr>`}</tbody></table></div>`;
  const lendo = (ms) => { const f = ms.filter((m) => !lido(m)); return !f.length ? '' : `<p class="nt av">${f.some((m) => S.naFila.has(m)) ? 'Lendo ' : S.erro ? 'Não foi lido: ' : 'Falta ler '}${f.map(nomeMes).join(', ')}: os números ainda não estão completos. ${S.semMemoria ? 'Este navegador não deixa guardar as viagens, então elas são lidas a cada visita.' : 'Cada mês é lido do JMS uma vez e fica guardado neste navegador.'}</p>`; };
  const soOrigem = () => (S.origem ? `<p class="nt">Só viagens de <b>${esc(S.origem)}</b> (filtro de origem).</p>` : '');

  // ---------- gráfico de linha (uma medida só) ----------
  const passoBom = (max) => [15, 30, 60, 120, 180, 240, 360, 480, 720, 1440, 2880, 4320, 7200, 14400].find((p) => max / p <= 5) || max / 4;
  /** pts = [{ x: rótulo, v, dica, sinal?, lic?, lsc? }]; ref = média com nome */
  function linha(pts, k, W, H, media) {
    const com = media != null, pl = 44, pr = com ? (W < 560 ? 12 : 92) : 52, pt = 14, pb = 24, n = pts.length, vs = pts.filter((p) => p.v != null); if (!vs.length) return '<p class="nt">Sem viagem medida neste período.</p>';
    const max = k === 'p' ? Math.max(30, ...vs.map((p) => Math.max(p.v, p.lsc || 0))) : 1, passo = k === 'p' ? passoBom(max) : W < 420 ? 0.5 : 0.25, topo = k === 'p' ? Math.ceil(max / passo) * passo : 1;
    const larg = (W - pl - pr) / n, X = (i) => pl + larg * (i + 0.5), Y = (v) => pt + (H - pt - pb) * (1 - v / topo), f = (v) => (k === 'p' ? (passo % 60 ? dur(v) : v / 60 + 'h') : Math.round(v * 100) + '%');
    let g = ''; for (let v = 0; v <= topo + 1e-9; v += passo) g += `<line class="gl" x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${pl - 7}" y="${Y(v) + 4}" text-anchor="end">${f(v)}</text>`;
    const cada = Math.ceil(44 / larg); pts.forEach((p, i) => { if (i % cada === 0) g += `<text x="${X(i)}" y="${H - 7}" text-anchor="middle">${p.x}</text>`; });
    if (com) {
      const deg = (c) => { let d = ''; pts.forEach((p, i) => { if (p[c] != null) d += `${d ? 'L' : 'M'}${X(i) - larg / 2} ${Y(p[c])}L${X(i) + larg / 2} ${Y(p[c])}`; }); return d; }, u = vs[vs.length - 1];
      g += `<path class="lim" d="${deg('lsc')}"/><path class="lim" d="${deg('lic')}"/><line class="lim md" x1="${pl}" x2="${W - pr}" y1="${Y(media)}" y2="${Y(media)}"/>`;
      const rot = W < 560 ? [] : [['Limite sup.', u.lsc], ['Média', media], ['Limite inf.', u.lic]].map(([t, v]) => ({ t: `${t} ${k === 'p' ? dur(v) : Math.round(v * 100) + '%'}`, y: Y(v) + 4 }));   // nomes na ponta, afastados quando se encostam
      if (rot.length) { rot[1].y = Math.max(rot[1].y, rot[0].y + 13); rot[2].y = Math.max(rot[2].y, rot[1].y + 13); } for (const r of rot) g += `<text x="${W - pr + 5}" y="${r.y}">${r.t}</text>`;
    }
    let d = '', solto = true; pts.forEach((p, i) => { if (p.v == null) { solto = true; return; } d += `${solto ? 'M' : 'L'}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`; solto = false; }); g += `<path class="ln" d="${d}"/>`;
    const r = larg < 11 ? 3 : 4, lq = larg < 7 ? 4 : 9; pts.forEach((p, i) => { if (p.v == null || (larg < 7 && !p.sinal)) return; const x = X(i), y = Y(p.v); g += p.sinal === 'seq' ? `<rect class="pt seq${larg < 7 ? ' mini' : ''}" x="${x - lq / 2}" y="${y - lq / 2}" width="${lq}" height="${lq}" transform="rotate(45 ${x} ${y})"/>` : `<circle class="pt${p.sinal ? ' fora' : ''}" cx="${x}" cy="${y}" r="${p.sinal ? 6 : r}"/>`; });
    if (!com) { const i = pts.lastIndexOf(vs[vs.length - 1]); g += `<text class="vl" x="${X(i) + 9}" y="${Y(pts[i].v) + 4}">${k === 'p' ? dur(pts[i].v) : Math.round(pts[i].v * 100) + '%'}</text>`; }
    pts.forEach((p, i) => { g += `<rect class="b hit" x="${pl + larg * i}" y="${pt}" width="${larg}" height="${H - pt - pb}" tabindex="${p.v == null ? -1 : 0}" data-d="${esc(p.dica)}" aria-label="${esc(p.dica.replace(/<[^>]+>/g, ' '))}"/>`; });
    return `<svg class="gr1" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group">${g}</svg>`;
  }
  const dicaDe = (tit, x, k) => `<b>${k === 'p' ? dur(x.media) : pc1(x.pct)}</b><br>${tit}<br>` + (k === 'p' ? `${nf(x.medidos)} viagens medidas` : `${nf(x.ok)} de ${nf(x.base)} viagens`);

  // ---------- evolução ----------
  function evolucao() {
    const ms = ultimos(3).reverse(), l = S.todas.filter((v) => !S.origem || v.origem === S.origem), de = ms[0] + '-01', ate = K.hoje(), sem = A.porSemana(l.filter((v) => v.dia >= de && v.dia <= ate), de, ate), porMes = ms.map((m) => resumos(doMes(S.todas, m)));
    const area = $('visao').clientWidth || 900, col = area >= 900 ? 2 : 1, W = Math.floor((area - (col - 1) * 14) / col - 38);
    const cartoes = CAMPOS.map((k) => `<article class="cx"><h2>${IND[k].nome}<small>${IND[k].regra}</small></h2><div class="tms">${ms.map((m, i) => `<div class="tm${i === ms.length - 1 ? ' at' : ''}"><small>${Mes(m)}${m === mesAtual() ? ' (até hoje)' : ''}</small><b>${lido(m) ? texto(valor(porMes[i][k], k), k) : '…'}</b>${i && lido(m) && lido(ms[i - 1]) ? delta(valor(porMes[i][k], k), valor(porMes[i - 1][k], k), k, MES[Number(ms[i - 1].slice(5)) - 1]) : ''}</div>`).join('')}</div>
      <small class="lg">${k === 'p' ? 'tempo médio' : '% dentro'}, por semana de chegada (segunda a domingo)</small>${linha(sem.map((s) => ({ x: ddmm(s.de), v: valor(s[k], k), dica: dicaDe(`${ddmm(s.de)} a ${ddmm(s.ate)}`, s[k], k) })), k, W, 190)}</article>`).join('');
    const linhas = ultimos(12).map((m) => {
      if (!lido(m)) return [`<b>${Mes(m)}</b>`, '—', '—', '—', '—', '—', '—', S.naFila.has(m) ? 'na fila de leitura' : `<button type="button" class="ghost" data-ler="${m}">Ler este mês</button>`];
      const x = doMes(S.todas, m), r = resumos(x); return [`<button type="button" class="mid" data-fechar="${m}">${Mes(m)}</button>`, nf(x.length), ...CAMPOS.map((k) => texto(valor(r[k], k), k)), nf(doMes(S.fora, m).length), !x.length ? 'sem viagens no JMS' : m === mesAtual() ? 'em andamento' : S.meses[m].falhas ? `${nf(S.meses[m].falhas)} não lidas` : 'fechado'];
    });
    return lendo(ms) + soOrigem() + `<div class="evs">${cartoes}</div><section class="cx"><h2>Mês a mês<small>os três últimos meses são lidos sozinhos; os anteriores, só quando você pede. Toque no mês para abrir o fechamento.</small></h2>${grade(['Mês', 'Viagens', ...CAMPOS.map((k) => IND[k].nome), 'Desconsideradas', 'Situação'], linhas, '')}</section>`;
  }

  // ---------- carta de controle ----------
  const mesesCarta = () => (S.mesCarta ? [S.mesCarta] : ultimos(3));
  function dadosCarta() {
    const ms = mesesCarta(), de = ms[ms.length - 1] + '-01', f = A.fimMes(ms[0]), ate = f < K.hoje() ? f : K.hoje(), l = S.todas.filter((v) => v.dia >= de && v.dia <= ate && (!S.origem || v.origem === S.origem));
    return { ms, dias: A.porDia(l, de, ate) };
  }
  const SINAL = { alto: 'acima do limite', baixo: 'abaixo do limite', seq: 'numa sequência de 8 dias ou mais do mesmo lado da média' };
  const bomSinal = (s, k) => (s === 'alto') === (k !== 'p');
  function carta() {
    const k = S.ind, { ms, dias } = dadosCarta(), c = A.carta(dias, k), W = Math.max(300, ($('visao').clientWidth || 900) - 38), m = new Map(c.pontos.map((p) => [p.dia, p])), t = (v) => (k === 'p' ? dur(v) : pc1(v));
    const pts = dias.map((d) => { const p = m.get(d.dia); return p ? { x: ddmm(d.dia), v: p.v, lsc: p.lsc, lic: p.lic, sinal: p.sinal, dica: `<b>${t(p.v)}</b><br>${ddmm(d.dia)} · ${nf(p.n)} viagens<br>limites do dia: ${t(p.lic)} a ${t(p.lsc)}${p.sinal ? '<br>' + SINAL[p.sinal] : ''}` } : { x: ddmm(d.dia), v: null, dica: `${ddmm(d.dia)}<br>sem viagem medida` }; });
    const fora = c.pontos.filter((p) => p.sinal && p.sinal !== 'seq');
    const lin = (p) => [`<b>${ddmm(p.dia)}</b>`, t(p.v), `${t(p.lic)} a ${t(p.lsc)}`, nf(p.n), p.sinal ? `<span class="tg"><span class="ic ${p.sinal === 'seq' ? 'inv' : bomSinal(p.sinal, k) ? 'ok' : 'fora'}">${p.sinal === 'seq' ? '…' : p.sinal === 'alto' ? '↑' : '↓'}</span>${SINAL[p.sinal]}</span>` : 'dentro dos limites', `<button type="button" class="mid" data-dia="${p.dia}">Ver viagens</button>`], CAB = ['Dia', 'Resultado', 'Limites do dia', 'Viagens', 'Sinal', ''];
    const linSeq = (s) => { const x = A.resumo(S.todas.filter((v) => v.dia >= s.de && v.dia <= s.ate && (!S.origem || v.origem === S.origem)), k); return { ate: s.ate, l: [`<b>${ddmm(s.de)} a ${ddmm(s.ate)}</b>`, t(valor(x, k)), '—', nf(s.n), `<span class="tg"><span class="ic ${bomSinal(s.lado > 0 ? 'alto' : 'baixo', k) ? 'ok' : 'inv'}">${s.lado > 0 ? '↑' : '↓'}</span>${nf(s.dias)} dias seguidos ${s.lado > 0 ? 'acima' : 'abaixo'} da média</span>`, ''] }; };
    const olhar = fora.map((p) => ({ ate: p.dia, l: lin(p) })).concat(c.seqs.map(linSeq)).sort((a, b) => b.ate.localeCompare(a.ate)).map((x) => x.l);
    return lendo(ms) + soOrigem() + `<section class="cx"><div class="seg inds">${CAMPOS.map((x) => `<button type="button" data-ind="${x}"${x === k ? ' class="on"' : ''}>${IND[x].nome}</button>`).join('')}</div>
      <h2>${IND[k].nome}: ${k === 'p' ? 'tempo médio de cada dia' : '% dentro da regra em cada dia'}<small>${IND[k].regra}</small></h2>${linha(pts, k, W, W < 500 ? 260 : 330, c.media)}
      <div class="lgs"><span><i class="k f"></i>fora do limite</span><span><i class="k s"></i>8 dias ou mais seguidos do mesmo lado da média</span><span><i class="k t"></i>média e limites de controle</span></div>
      <p class="nt">${c.media == null ? 'Sem dados no período.' : `Média de <b>${t(c.media)}</b> em ${nf(c.pontos.length)} dias. ${fora.length ? `<b>${nf(fora.length)}</b> ${fora.length === 1 ? 'dia saiu' : 'dias saíram'} dos limites: ali houve algo fora do comum, vale procurar a causa.` : 'Nenhum dia saiu dos limites: o sobe e desce é o normal do processo.'}${c.seqs.length ? ` Houve ${c.seqs.length === 1 ? 'uma sequência' : nf(c.seqs.length) + ' sequências'} de 8 dias ou mais do mesmo lado da média: ali o nível pode ter mudado.` : ''} ${k === 'p' ? 'Limites: média ± 2,66 × a variação média de um dia para o outro.' : 'Limites: média ± 3 desvios, mais largos nos dias com poucas viagens.'} Eles saem dos próprios dados; não são a meta.`}</p></section>
      <section class="cx"><h2>Dias para olhar</h2>${grade(CAB, olhar, 'Nenhum dia fora do comum.')}<details><summary>Todos os dias</summary>${grade(CAB, c.pontos.slice().reverse().map(lin), 'Sem dados.')}</details></section>`;
  }

  // ---------- fechamento do mês ----------
  const mesFech = () => S.mesFech || mesAtual();
  const TIRA = { s: 'saída', c: 'chegada', d: 'descarga' };
  function fechamento() {
    const m = mesFech(), ant = A.somaMes(m, -1), l = doMes(S.todas, m), fora = doMes(S.fora, m), r = resumos(l), tudo = resumos(l.concat(fora)), ra = lido(ant) ? resumos(doMes(S.todas, ant)) : null;
    const cab = ['Indicador', 'Resultado do mês', 'Sem desconsiderar', 'Mês anterior', 'Dentro', 'Fora', 'Sem registro', 'Invertidos', 'Média'];
    const lin = CAMPOS.map((k) => { const x = r[k], a = valor(x, k), b = valor(tudo[k], k); return [`<b>${IND[k].nome}</b><small>${IND[k].regra}</small>`, `<b class="nb">${texto(a, k)}</b>`, texto(b, k), ra ? `${texto(valor(ra[k], k), k)}${delta(a, valor(ra[k], k), k, MES[Number(ant.slice(5)) - 1])}` : '—', k === 'p' ? '—' : nf(x.ok), k === 'p' ? '—' : nf(x.fora), nf(x.sem), nf(x.inv), k === 'c' ? `atraso ${dur(x.atraso)}` : dur(x.media)]; });
    const st = !lido(m) ? 'ainda não lido inteiro' : m === mesAtual() ? `em andamento, até ${ddmm(K.hoje())}` : S.meses[m].falhas ? `${nf(S.meses[m].falhas)} viagens não lidas: clique em Atualizar` : 'mês encerrado';
    return lendo([m]) + soOrigem() + `<section class="cx"><h2>Fechamento de ${nomeMes(m)}<small>${st} · ${nf(l.length)} viagens na conta${fora.length ? `, ${nf(fora.length)} desconsideradas` : ''} · o mês é o da chegada ao CGE</small></h2>${grade(cab, lin, '')}
      <p class="nt">O percentual conta só quem tem os dois horários em ordem. Viagem sem registro ou com horário invertido fica fora da conta, e não como erro.</p></section>
      <section class="cx"><h2>Viagens desconsideradas neste mês<small>saíram do resultado; a coluna “Sem desconsiderar” mostra como ficaria com elas</small></h2>${grade(['ID', 'Origem', 'Chegada', 'Fora da regra em', 'Motivo', 'Lista', ''], fora.sort((a, b) => a.dia.localeCompare(b.dia)).map((v) => linhaExp(v, E.todos().get(v.id.toUpperCase()))), 'Nenhuma viagem desconsiderada neste mês.')}<p><button type="button" class="ghost" data-abre="exp">Desconsiderar IDs</button></p></section>`;
  }
  const linhaExp = (v, x) => [`<b>${esc(v.id)}</b>`, esc(v.origem), hora(v.chegada || v.deslacre), Object.keys(TIRA).filter((k) => v[k].sit === 'fora').map((k) => TIRA[k]).join(', ') || 'nenhuma', esc(x.motivo) || '—', x.fonte === 'planilha' ? 'planilha' + (x.quem ? ', ' + esc(x.quem) : '') : 'só neste aparelho', x.fonte === 'planilha' ? '' : `<button type="button" class="mid" data-volta="${esc(v.id)}">Voltar a contar</button>`];

  // ---------- check-in do motorista ----------
  const conferidas = () => K.filtradas().map((v) => { const r = A.conferir(v, S.fs.mapa && S.fs.mapa.get(v.id.toUpperCase()), S.tol, S.tc.mapa.get(v.id)), longe = !!v.ponto && v.ponto.sit === 'longe'; r.longe = longe ? v.ponto.km : 0; r.antes = longe || (r.hora === 'dif' && r.dif < 0 && r.fonte === 'Techis'); r.anomalia = r.anomalia || longe; return { v, r }; });
  const TIPOS = { antes: ['Check-in antes de chegar', (x) => x.r.antes], quem: ['Outra pessoa fez', (x) => x.r.quem === 'outro'], hora: ['Horário diferente', (x) => x.r.hora === 'dif' && !x.r.antes], nada: ['Sem check-in', (x) => !x.r.feito] };
  const semComo = (x) => !x.r.anomalia && x.r.quem === 'sem' && x.r.hora === 'sem', OUTROS = { ok: (x) => !x.r.anomalia && !semComo(x), nc: semComo };
  const FONTE = { Techis: 'Techis', planilha: 'pátio (Feishu)', JMS: 'chegada no JMS' };
  const resultado = (x) => (x.r.anomalia ? motivos(x).join(' e ') : semComo(x) ? 'Sem como conferir' : x.r.hora === 'sem' ? 'Mesmo motorista; hora não conferida' : x.r.quem === 'sem' ? 'Hora certa; nome não conferido' : 'Normal');
  const motivos = (x) => Object.values(TIPOS).filter(([, f]) => f(x)).map(([t], i) => (i ? t.toLowerCase() : t));
  const difTxt = (r) => (r.dif == null ? '—' : !r.dif ? 'na mesma hora' : `${dur(Math.abs(r.dif))} ${r.dif > 0 ? 'depois' : 'antes'}`);
  const COMO = (k) => (!k || k.app == null ? '' : k.app ? 'pelo app do motorista' : 'por um usuário do JMS');
  const feitoPor = (v) => (!v.chk ? '—' : (esc(v.chk.nome) || 'o JMS não diz') + (COMO(v.chk) ? `<small>${COMO(v.chk)}</small>` : ''));
  function checkin() {
    const l = conferidas(), an = l.filter((x) => x.r.anomalia), nome = l.filter((x) => x.r.feito && x.r.quem === 'sem').length, nada = l.filter(semComo).length, f = TIPOS[S.fChk], g2 = OUTROS[S.fChk], m = g2 ? l.filter(g2) : f ? an.filter(f[1]) : an, T = S.tc;
    const de = (k) => l.filter((x) => x.r.fonte === k).length, ruim = l.filter((x) => x.r.techisRuim).length, sem = l.filter((x) => !x.r.apurado).length;
    const lin = m.sort((a, b) => b.v.dia.localeCompare(a.v.dia) || a.v.id.localeCompare(b.v.id)).slice(0, S.mostra).map((x) => [`<b>${esc(x.v.id)}</b>${K.tira(x.v)}<small>${esc(x.v.origem)}</small>`, (x.v.motoristas || []).map(esc).join('<br>') || 'sem nome no JMS', feitoPor(x.v), x.v.chk ? hora(x.v.chk.quando) : '—', x.r.apurado ? `${hora(x.r.apurado)}<small>${FONTE[x.r.fonte]}</small>` : x.r.longe ? `a ${nf(x.r.longe)} km<small>Techis</small>` : '—', x.r.antes ? `<span class="ck antes"><em>${x.r.longe ? 'ainda não chegou' : difTxt(x.r)}</em></span>` : difTxt(x.r), `<span class="tg"><span class="ic ${x.r.anomalia ? 'fora' : semComo(x) ? 'sem' : 'ok'}">${x.r.anomalia ? '!' : semComo(x) ? '–' : '✓'}</span>${resultado(x)}</span>`]);
    return `<section class="cx"><h2>Check-in do motorista<small>quem fez o check-in no CGE é o motorista da viagem? E a hora bate com a chegada apurada?</small></h2>
      <div class="fx"><button type="button" class="fb${f || g2 ? '' : ' on'}" data-chk=""><span class="ic fora">!</span><b>${nf(an.length)}</b> anomalias</button>${Object.entries(TIPOS).map(([k, [t, g]]) => `<button type="button" class="fb${S.fChk === k ? ' on' : ''}" data-chk="${k}"><b>${nf(an.filter(g).length)}</b> ${t.toLowerCase()}</button>`).join('')}<button type="button" class="fb${S.fChk === 'ok' ? ' on' : ''}" data-chk="ok"><span class="ic ok">✓</span><b>${nf(l.length - an.length - nada)}</b> normais</button>${nada ? `<button type="button" class="fb${S.fChk === 'nc' ? ' on' : ''}" data-chk="nc"><span class="ic sem">–</span><b>${nf(nada)}</b> sem como conferir</button>` : ''}
      <label class="tl">Aceitar diferença de <select id="tol">${[5, 10, 15, 30, 60].map((n) => `<option value="${n}"${n === S.tol ? ' selected' : ''}>${n} min</option>`).join('')}</select></label></div>
      ${l.length ? `<p class="nt">Chegada apurada: <b>${nf(de('Techis'))}</b> pela Techis, <b>${nf(de('planilha'))}</b> pelo pátio${de('JMS') ? `, <b>${nf(de('JMS'))}</b> pelo JMS` : ''} e <b>${nf(sem)}</b> sem hora.${ruim ? ` Em ${nf(ruim)} a Techis só tinha hora impossível (depois do deslacre ou antes da saída), que não vale.` : ''}${T.lendo ? ` <b>Lendo a Techis: faltam ${nf(T.falta)}.</b>` : ''}</p>` : ''}
      ${T.sem ? '<p class="nt av">A Techis ainda não está ligada no servidor (faltam TECHIS_USUARIO e TECHIS_SENHA no Render). Até lá a chegada apurada é a do pátio.</p>' : T.erro ? `<p class="nt av">Techis não lida: ${esc(T.erro)}. As viagens que faltaram ficam com a hora do pátio; a página tenta de novo sozinha.</p>` : ''}
      ${nome ? `<p class="nt av">Em <b>${nf(nome)}</b> de ${nf(l.length)} viagens não deu para comparar os nomes: no JMS falta quem fez o check-in ou o motorista, ou o nome veio incompleto. Nelas só a hora foi conferida, e elas não contam como anomalia por isso.</p>` : ''}
      ${grade(['ID', 'Motorista', 'Check-in feito por', 'Check-in no JMS', 'Chegada apurada', 'Diferença', 'Resultado'], lin, S.lendo ? 'lendo o JMS…' : S.erro ? esc(S.erro) : l.length ? 'Nenhuma viagem nesta situação.' : 'Nenhuma viagem no período.')}${m.length > S.mostra ? `<p><button type="button" class="ghost" data-maischk>Mostrar mais ${nf(Math.min(K.PAGINA, m.length - S.mostra))}</button></p>` : ''}
      <p class="nt">A lista abre com as anomalias; clique em “normais” para ver as outras. A chegada apurada é a do rastreamento da Techis no CGE; quando ela não tem hora possível, é o CHECK-IN da planilha do pátio (cópia do deslacre não vale). Nome igual aceita acento, “de/da” e sobrenome faltando.</p></section>`;
  }

  // ---------- Excel ----------
  const dt = (s) => { const m = /(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s || ''); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0))) : null; };
  function folha(wb, nome, cols, linhas, formatos = {}) {
    const w = wb.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 1 }] }); w.columns = cols.map(([header, width]) => ({ header, width })); linhas.forEach((l) => w.addRow(l));
    const h = w.getRow(1); h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF212529' } }; h.alignment = { vertical: 'middle', wrapText: true }; h.height = 32;
    for (const [c, f] of Object.entries(formatos)) w.getColumn(Number(c)).numFmt = f; return w;
  }
  const HORA = 'dd/mm/yyyy hh:mm', int = (x) => (x == null ? null : Math.round(x));
  const folhaExp = (wb, l) => folha(wb, 'Desconsideradas', [['Viagem', 20], ['Origem', 14], ['Chegada', 17], ['Fora da regra em', 24], ['Motivo', 50], ['Quem decidiu', 22], ['Lista', 18]], l.map((v) => { const x = E.todos().get(v.id.toUpperCase()) || {}; return [v.id, v.origem, dt(v.chegada || v.deslacre), Object.keys(TIRA).filter((k) => v[k].sit === 'fora').map((k) => TIRA[k]).join(', '), x.motivo || '', x.quem || '', x.fonte === 'planilha' ? 'planilha' : 'só neste aparelho']; }), { 3: HORA });
  const COLMES = [['Mês', 16], ['Indicador', 20], ['Regra', 52], ['% dentro', 11], ['% sem desconsiderar', 14], ['Dentro', 10], ['Fora', 10], ['Sem registro', 12], ['Invertidos', 12], ['Média (min)', 12], ['Atraso médio (min)', 12], ['Viagens', 10], ['Desconsideradas', 15]];
  const linhasMes = (m) => { const l = doMes(S.todas, m), f = doMes(S.fora, m), t = resumos(l.concat(f)), r = resumos(l); return CAMPOS.map((k) => { const x = r[k], p = k === 'p'; return [Mes(m), IND[k].nome, IND[k].regra, p ? null : x.pct, p ? null : t[k].pct, p ? null : x.ok, p ? null : x.fora, x.sem, x.inv, k === 'c' ? null : int(x.media), k === 'c' ? int(x.atraso) : null, l.length, f.length]; }); };
  /** monta a planilha da visão aberta e devolve o nome do arquivo */
  function excel(wb) {
    if (S.vista === 'fechamento') { const m = mesFech(); folha(wb, 'Fechamento', COLMES, linhasMes(m), { 4: '0.0%', 5: '0.0%' }); folhaExp(wb, doMes(S.fora, m)); K.folhaViagens(wb, doMes(S.todas, m)); return 'KPI_Fechamento_' + m + (lido(m) && m !== mesAtual() ? '' : '_parcial'); }
    if (S.vista === 'checkin') {
      const t = conferidas(), lin = (l) => l.map((x) => { const { v, r } = x; return [v.id, v.origem, (v.motoristas || []).join(' / '), v.chk ? v.chk.nome || 'o JMS não diz' : '', COMO(v.chk), dt(v.chk && v.chk.quando), dt(r.apurado), FONTE[r.fonte] || '', r.dif, resultado(x)]; });
      const cols = [['Viagem', 20], ['Origem', 14], ['Motorista', 34], ['Check-in feito por', 34], ['Como foi feito', 24], ['Check-in no JMS', 17], ['Chegada apurada', 17], ['Fonte da chegada', 18], ['Diferença (min)', 12], ['Resultado', 34]];
      folha(wb, 'Anomalias', cols, lin(t.filter((x) => x.r.anomalia)), { 6: HORA, 7: HORA }); folha(wb, 'Todas', cols, lin(t), { 6: HORA, 7: HORA }); return `KPI_Check-in_${S.de}_a_${S.ate}`;
    }
    const { ms, dias } = dadosCarta(); folha(wb, 'Mês a mês', COLMES, ultimos(12).filter(lido).flatMap(linhasMes), { 4: '0.0%', 5: '0.0%' });
    for (const k of CAMPOS) folha(wb, 'Carta ' + IND[k].nome.replace(/ .*/, ''), [['Dia', 12], [k === 'p' ? 'Média (min)' : '% dentro', 12], ['Média do período', 12], ['Limite inferior', 12], ['Limite superior', 12], ['Viagens', 10], ['Sinal', 38]], (() => { const c = A.carta(dias, k); return c.pontos.map((p) => [dt(p.dia), p.v, c.media, p.lic, p.lsc, p.n, SINAL[p.sinal] || '']); })(), Object.assign({ 1: 'dd/mm/yyyy' }, Object.fromEntries([2, 3, 4, 5].map((c) => [c, k === 'p' ? '#,##0' : '0.0%']))));
    return `KPI_${S.vista === 'carta' ? 'Carta_de_controle' : 'Evolucao'}_${ms[ms.length - 1]}_a_${ms[0]}`;
  }

  const VISTAS = { evolucao, carta, fechamento, checkin };
  /** meses que a visão aberta precisa, do mais novo para o mais antigo */
  const meses = () => (S.vista === 'evolucao' ? [...ultimos(3), ...S.pedidos] : S.vista === 'carta' ? mesesCarta() : S.vista === 'fechamento' ? [mesFech()] : []);
  return { desenhar: () => { $('visao').innerHTML = VISTAS[S.vista](); }, meses, nomeMes: Mes, ultimos, mesFech, excel, folhaExp };
};
