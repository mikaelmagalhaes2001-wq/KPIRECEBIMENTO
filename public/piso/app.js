'use strict';
/* Piso: os números e as tabelas vêm prontos do servidor (servidor/mod/piso.js) e são desenhados por /modulo.js. Aqui, só a aba Pacote a pacote: a mesma lista da Produtividade (piso.js), que fica fora do quadro
   que o módulo redesenha a cada leitura, para quem está digitando na busca não perder o que escreveu. Tocar num cartão abre a lista já filtrada. */
(function (root) {
  const $ = (s) => document.querySelector(s), DE = 6e5, SIS = 'sistema'; let regra = root.GRUPOS.mapa(root.DOCA_DA_BASE), regraEm = 0, cx;
  // cartão -> [lista, ensacada ou solta, situação]
  const CARTAO = { 'No piso agora': ['piso'], Ensacado: ['piso', 'saca'], Solto: ['piso', 'solto'], 'Parado há mais de 24 h': ['piso'], 'Com problema registrado': ['piso', '', 'prob'], 'Chegou e não foi processado': ['des'], 'Saiu sem bipe de carregamento': ['fora'] };
  const OP = {
    prontas: async () => { try { return await Jms.piso(SIS); } catch (_) { return undefined; } }, docaDe: (b) => root.GRUPOS.de(regra, b), nomeDoca: root.GRUPOS.doca, segDe: (b) => (root.SEGMENTO_DA_BASE || {})[root.GRUPOS.limpa(b)] || 'sem segmento', hoje: () => root.Dia.hoje(),
    entregar: (blob, nome) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }, erro: (t) => { const e = $('#erro'); e.hidden = false; e.textContent = t; }
  };
  async function lerRegra() { if (Date.now() - regraEm < DE) return; regraEm = Date.now(); try { const m = root.GRUPOS.mapa(await Jms.grupos(SIS)); if (m.size) regra = m; } catch (_) { regraEm = 0; } }
  const naLista = () => !!root.Mod && root.Mod.S.aba === 'lista' && !cx.hidden;
  root.MOD_PRONTO = () => {
    cx = document.createElement('div'); cx.id = 'lista'; cx.hidden = true; $('#corpo').after(cx);
    const vai = (e) => { const c = e.target.closest('#corpo .card[data-vai]'); if (!c) return; const [v, l = '', s = ''] = CARTAO[c.dataset.vai]; root.PisoLista.abrir(v, '', l, s); if (root.Mod.S.aba !== 'lista') { root.Mod.S.aba = 'lista'; root.Mod.ler(true); } else cx.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    $('#corpo').addEventListener('click', vai); $('#corpo').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { if (e.target.dataset.vai) e.preventDefault(); vai(e); } });
    setInterval(() => { if (naLista() && !document.hidden) root.PisoLista.mudou(); }, 15e3); lerRegra();
  };
  root.MOD_DEPOIS = (t) => {
    for (const c of document.querySelectorAll('#corpo>.cards>.card')) { const n = c.querySelector('h3').textContent; if (CARTAO[n]) { c.dataset.vai = n; c.tabIndex = 0; c.setAttribute('role', 'button'); c.title = 'Ver os pacotes'; } }
    cx.hidden = t.aba !== 'lista'; if (cx.hidden) return; lerRegra().then(() => { if (!cx.firstChild) cx.append(root.PisoLista.montar(OP)); else root.PisoLista.mudou(); });
  };
})(window);
