'use strict';
/* DESCONSIDERADOS (expurgo): viagens e pacotes que a equipe decidiu tirar da conta, com o motivo (pedido de 24/12/2026).
   Duas fontes que se somam: a aba EXPURGO da planilha do Feishu, igual para todos, e a lista deste navegador, que só vale nele.
   Viagem (ID) sai do KPI Recebimento e do Expedido; pacote ou saca sai do Expedido (o KPI mede horários de viagem, não pacotes).
   Nada é apagado: a viagem continua lida e aparece na lista, com o número de antes e o de depois. */
(function (root) {
  const LOCAL = 'kpi-recebimento.expurgo', PLANILHA = 'kpi-recebimento.expurgoPlanilha';
  const ler = (k, vazio) => { try { return JSON.parse(root.localStorage.getItem(k)) || vazio; } catch (_) { return vazio; } };
  const gravar = (k, v) => root.localStorage.setItem(k, JSON.stringify(v));
  const limpa = (s) => String(s == null ? '' : s).trim().toUpperCase();
  let memo = null;
  /** ID de viagem começa com letras (DKGX…, JBGX…, SRTR…); pacote é só número; saca começa com BR e número */
  const tipo = (i) => (/^BR\d/.test(i) || /^\d/.test(i) ? 'pacote' : 'viagem');
  /** texto colado (um por linha, com vírgula, ponto e vírgula ou espaço) -> itens sem repetição e o que não parece ID nem pacote */
  function separar(texto) {
    const l = [...new Set(limpa(texto).split(/[\s,;]+/).filter(Boolean))], vale = (x) => /^[A-Z0-9-]{8,30}$/.test(x) && /\d/.test(x);
    return { itens: l.filter(vale), ruins: l.filter((x) => !vale(x)) };
  }
  /** Map item -> { item, tipo, motivo, quem, fonte: 'planilha' | 'aparelho', em }. A planilha vale sobre a lista do navegador */
  function todos() {
    if (memo) return memo;
    const m = new Map();
    for (const [i, x] of Object.entries(ler(LOCAL, {}))) m.set(i, { item: i, tipo: tipo(i), motivo: x.motivo || '', quem: '', fonte: 'aparelho', em: x.em || 0 });
    for (const x of ler(PLANILHA, [])) m.set(x.item, { item: x.item, tipo: tipo(x.item), motivo: x.motivo || '', quem: x.quem || '', fonte: 'planilha', em: 0 });
    return (memo = m);
  }
  root.Expurgo = {
    separar, tipo, todos,
    tem: (i) => todos().has(limpa(i)),
    adicionar(itens, motivo) { const o = ler(LOCAL, {}); for (const i of itens) o[i] = { motivo: String(motivo || '').trim(), em: Date.now() }; gravar(LOCAL, o); memo = null; },
    tirar(i) { const o = ler(LOCAL, {}); delete o[i]; gravar(LOCAL, o); memo = null; },
    /** linhas da aba EXPURGO, vindas do servidor: [{ item, motivo, quem }]. Uma célula pode trazer vários itens */
    daPlanilha(linhas) { const l = []; for (const x of linhas || []) for (const i of separar(x.item).itens) l.push({ item: i, motivo: String(x.motivo || ''), quem: String(x.quem || '') }); gravar(PLANILHA, l); memo = null; }
  };
  root.addEventListener('storage', (e) => { if (e.key === LOCAL || e.key === PLANILHA) { memo = null; mudou(); } });   // mudou em outra aba

  // ---------- janela: colar IDs, ver a lista e voltar atrás ----------
  let dlg = null, avisar = () => {};
  const mudou = () => { if (dlg && dlg.open) lista(); avisar(); };
  const el = (id) => dlg.querySelector('#' + id), nf = (n) => n.toLocaleString('pt-BR');
  const novo = (tag, texto, classe) => { const e = document.createElement(tag); if (texto) e.textContent = texto; if (classe) e.className = classe; return e; };
  const CSS = `.xp{border:0;border-radius:14px;padding:20px 22px;width:min(620px,94vw);max-height:calc(100dvh - 24px);overflow:auto;color:#212529;box-shadow:0 18px 60px rgba(0,0,0,.35);font-size:13.5px;line-height:1.45}.xp::backdrop{background:rgba(33,37,41,.5)}
.xp h3{margin:0 0 6px;font-size:17px}.xp p{margin:0 0 10px;color:#374151}.xp label{display:block;margin:10px 0 4px;font-weight:600}.xp textarea,.xp input{box-sizing:border-box;width:100%;padding:8px 10px;border:1px solid #DEE2E6;border-radius:9px;background:#fff;color:#212529;font:inherit;font-weight:400}.xp textarea{height:84px;resize:vertical}
.xp .f{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:12px}.xp button{height:36px;padding:0 14px;border:1px solid #c4ccd5;border-radius:9px;background:#fff;color:#212529;font:inherit;font-weight:600;cursor:pointer}.xp .p{background:#E60012;border-color:#E60012;color:#fff}.xp [hidden]{display:none}
.xp .i{min-height:20px;margin:8px 0 0;font-weight:600}.xp .i.r{color:#C5221F}.xp ul{list-style:none;margin:8px 0 0;padding:0;max-height:240px;overflow:auto;border-top:1px solid #DEE2E6}.xp li{display:flex;align-items:center;gap:10px;padding:8px 2px;border-bottom:1px solid #DEE2E6}.xp li div{flex:1;min-width:0;overflow-wrap:anywhere}.xp li small{display:block;color:#6B7280;font-size:12px}.xp li button{height:30px;padding:0 10px;font-size:12px}
@media(max-width:900px){.xp textarea,.xp input{font-size:16px}.xp input{min-height:42px}.xp button,.xp li button{height:auto;min-height:40px}}@media(max-width:700px){.xp{width:calc(100vw - 20px);max-width:none;padding:16px}.xp .f button{flex:1 1 40%}}`;
  function montar() {
    const st = novo('style'); st.textContent = CSS; document.head.append(st); dlg = novo('dialog', '', 'xp');
    dlg.innerHTML = `<form id="xpF"><h3>Desconsiderar viagens ou pacotes</h3><p>O que estiver aqui sai da conta. Nada é apagado no JMS, e dá para voltar atrás.</p>
      <label for="xpT">IDs de viagem, remessas ou sacas (pode colar vários)</label><textarea id="xpT" spellcheck="false" autocomplete="off"></textarea><label for="xpM">Motivo</label><input id="xpM" maxlength="200" autocomplete="off"><p id="xpI" class="i" role="status"></p>
      <div class="f"><button type="button" id="xpX">Fechar</button><button type="submit" class="p">Desconsiderar</button></div></form>
      <label id="xpN"></label><ul id="xpL"></ul><p id="xpV" style="margin:10px 0 0">O que é incluído aqui vale <b>só neste aparelho</b>. Para valer para todos, a lista tem de estar na aba <b>EXPURGO</b> da planilha CGE Controle de Pátio, com as colunas ID, MOTIVO e QUEM.</p><div class="f"><button type="button" id="xpC">Copiar a lista deste aparelho para a planilha</button></div>`;
    document.body.append(dlg);
    const info = (t, ruim) => { el('xpI').textContent = t; el('xpI').className = 'i' + (ruim ? ' r' : ''); };
    el('xpF').addEventListener('submit', (e) => {
      e.preventDefault(); const { itens, ruins } = separar(el('xpT').value), motivo = el('xpM').value.trim();
      if (!itens.length) return info(ruins.length ? 'Isto não parece ID nem pacote: ' + ruins.slice(0, 3).join(', ') : 'Cole pelo menos um ID ou pacote.', true);
      if (!motivo) { info('Escreva o motivo: ele aparece no fechamento do mês.', true); return el('xpM').focus(); }
      const novos = itens.filter((i) => !todos().has(i)); root.Expurgo.adicionar(novos, motivo); el('xpT').value = ruins.join('\n'); el('xpM').value = '';
      info((novos.length ? nf(novos.length) + (novos.length === 1 ? ' item saiu da conta.' : ' itens saíram da conta.') : 'Já estava na lista.') + (ruins.length ? ' Não entendi o que ficou no campo.' : ''), !!ruins.length); mudou();
    });
    el('xpX').addEventListener('click', () => dlg.close());
    el('xpL').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { root.Expurgo.tirar(b.dataset.i); info('Voltou a contar.'); mudou(); } });
    el('xpC').addEventListener('click', async () => {
      const t = [...todos().values()].filter((x) => x.fonte === 'aparelho').map((x) => x.item + '\t' + x.motivo.replace(/\s+/g, ' ')).join('\n');
      try { await navigator.clipboard.writeText(t); info('Copiado: cole na aba EXPURGO, na coluna do ID.'); } catch (_) { info('O navegador não deixou copiar.', true); }
    });
  }
  function lista() {
    const l = [...todos().values()].sort((a, b) => b.em - a.em || a.item.localeCompare(b.item)); el('xpN').textContent = l.length ? 'Fora da conta: ' + nf(l.length) : 'Nada está sendo desconsiderado.';
    el('xpL').hidden = !l.length; el('xpC').hidden = !l.some((x) => x.fonte === 'aparelho');
    el('xpL').replaceChildren(...l.map((x) => {
      const li = novo('li'), d = novo('div'); d.append(novo('b', x.item), novo('small', `${x.tipo} · ${x.motivo || 'sem motivo'} · ${x.fonte === 'planilha' ? 'planilha' + (x.quem ? ', ' + x.quem : '') : 'só neste aparelho'}`)); li.append(d);
      if (x.fonte === 'aparelho') { const b = novo('button', 'Voltar a contar'); b.type = 'button'; b.dataset.i = x.item; li.append(b); } return li;
    }));
  }
  /** abre a janela, já com o ID escrito quando vem de uma linha */
  root.Expurgo.abrir = (item) => { if (!dlg) montar(); el('xpT').value = item || ''; el('xpI').textContent = ''; lista(); if (!dlg.open) dlg.showModal(); el(item ? 'xpM' : 'xpT').focus(); };
  /** f roda sempre que a lista muda, nesta aba ou em outra */
  root.Expurgo.aoMudar = (f) => { avisar = f; };
})(window);
