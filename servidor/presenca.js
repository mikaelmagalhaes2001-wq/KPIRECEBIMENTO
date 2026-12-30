'use strict';
/* PRESENÇA: tem alguém com uma página aberta? (30/12/2026, para caber nos 5 GB de saída da hospedagem.)
   Com alguém olhando, tudo é lido a cada 30 s. Sem ninguém, o servidor continua lendo, três vezes mais devagar: quem abrir encontra os dados prontos, de no máximo um minuto e meio atrás, e a leitura nova começa na mesma hora.
   Só com telas de TV abertas (/api/tv/), o que elas não mostram também espera. Toda página pergunta pelo menos a cada 30 s; a aba escondida há mais de 5 minutos não pergunta (public/rede.js). */
const VALE = 4 * 60e3, SEM_NINGUEM = 3;
/** op = { ligada? (fora da hospedagem não há limite: sempre como se houvesse alguém), relogio?, calma?(): o ritmo que a conta do mês permite: com ela alta as páginas perguntam menos, acordar?(): alguém chegou } */
function criarPresenca({ ligada = true, relogio = Date.now, calma = () => 1, acordar = () => {} } = {}) {
  const visto = { tv: relogio(), paginas: relogio() }, vale = () => VALE * Math.max(1, calma() / 4), tem = (k) => !ligada || relogio() - visto[k] < vale();
  return {
    /** pedido de dados de uma página: /api/tv/… é das telas de TV, do pátio e da Composição; o resto, das outras */
    veio(caminho) { const k = caminho.startsWith('/api/tv/') ? 'tv' : 'paginas', faltava = !tem(k); visto[k] = relogio(); if (faltava) acordar(); },
    paginas: () => tem('paginas'), alguem: () => tem('paginas') || tem('tv'),
    /** quantas vezes mais devagar, pelo que falta de gente: soPaginas = ninguém nas telas de TV usa isto */
    fator: (soPaginas) => ((soPaginas ? tem('paginas') : tem('paginas') || tem('tv')) ? 1 : SEM_NINGUEM)
  };
}
module.exports = { criarPresenca, SEM_NINGUEM };
