'use strict';
/* Ícones do painel, desenhados para a operação e iguais em todas as páginas. Regras do conjunto: quadro de 24, traço de 1,8 com ponta redonda, corpo (f) com um
   preenchimento leve, linhas de apoio (p) e um só destaque (a), que diz do que se trata e pega a cor de --acento. Cada desenho tem um significado só.
   Icone('fila') devolve o <svg>; Icone.de('📦') troca o sinal que as regras usam para marcar um alerta pelo desenho dele. O tamanho segue a letra (.ico em menu.css). */
(function (root) {
  const CX = 'M4 8.500h16V19a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19z', TAMPA = 'M4 8.500l1.900-4.200a1.300 1.300 0 0 1 1.200-.8h9.800a1.300 1.300 0 0 1 1.200.8L20 8.500M12 3.500v5', BOLA = 'M20.500 12a8.500 8.500 0 1 1-17 0 8.500 8.500 0 0 1 17 0z';
  const PRANCHETA = 'M8 4.800H6.500A1.500 1.500 0 0 0 5 6.300V19a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19V6.300a1.500 1.500 0 0 0-1.500-1.500H16', CLIPE = 'M9 3h6a1 1 0 0 1 1 1v1.600a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', CAIXA_SOM = 'M11.500 5 7 8.700H4a1 1 0 0 0-1 1v4.600a1 1 0 0 0 1 1h3l4.500 3.700z', GAVETA = 'M4 14.500v4A1.500 1.500 0 0 0 5.500 20h13a1.500 1.500 0 0 0 1.500-1.500v-4';
  const CALENDARIO = 'M5 5.500h14A1.500 1.500 0 0 1 20.500 7v12a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 19V7A1.500 1.500 0 0 1 5 5.500z', FOLHAS = 'M3.500 10.200h17M8 3.300v4M16 3.300v4';
  const D = {
    // módulos
    inicio: { f: 'M3.800 11.200 11 4.600a1.500 1.500 0 0 1 2 0l7.200 6.600V19a1.500 1.500 0 0 1-1.500 1.500H5.300A1.500 1.500 0 0 1 3.800 19z', a: 'M9.500 20.500V15a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5.500' },
    kpi: { f: 'M4.500 20v-5a1 1 0 0 1 1-1H7a1 1 0 0 1 1 1v5zM10.200 20V10.300a1 1 0 0 1 1-1h1.600a1 1 0 0 1 1 1V20z', p: 'M3 20h18', a: 'M16 20V5a1 1 0 0 1 1-1h1.500a1 1 0 0 1 1 1v15' },
    expedido: { f: CX, p: TAMPA, a: 'M9.700 12.200l4.600 4.600M14.300 12.200l-4.600 4.600' },
    tv: { f: 'M4.500 4h15A1.500 1.500 0 0 1 21 5.500v10a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 15.500v-10A1.500 1.500 0 0 1 4.500 4z', p: 'M8 20.500h8', a: 'M8 13v-1.800M12 13V8M16 13V9.800' },
    mapa: { f: 'M7.500 18a2.200 2.200 0 1 1-4.400 0 2.200 2.200 0 0 1 4.400 0z', p: 'M7.500 18H18a2.700 2.700 0 0 0 0-5.400H9.200A2.700 2.700 0 0 1 6.500 9.900V8.500', a: 'M12.300 5.500a3.700 3.700 0 0 1 7.400 0c0 2.300-3.700 5-3.700 5s-3.700-2.700-3.700-5z' },
    fila: { f: 'M4.700 17.500H3.500a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v11H9.300', p: 'M14.500 9.500h3.700a1 1 0 0 1 .8.400l2.300 3a1 1 0 0 1 .2.600v3a1 1 0 0 1-1 1h-.7', a: 'M9.300 17.700a2.300 2.300 0 1 1-4.600 0 2.300 2.300 0 0 1 4.600 0zM19.700 17.700a2.300 2.300 0 1 1-4.600 0 2.300 2.300 0 0 1 4.600 0z' },
    ordem: { p: 'M10.500 5.500H20M10.500 12H17M10.500 18.500h3.500', f: 'M7.500 5.500a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7.500 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z', a: 'M5.500 15.500v5.500M3 18.700l2.500 2.500L8 18.700' },
    curva: { f: 'M4 20V16.500c3.500 0 4.300-6.500 7.500-6.500s3.500 3 8.500-4.500V20z', p: 'M3 20h18', a: 'M4 16.500c3.500 0 4.300-6.500 7.500-6.500s3.500 3 8.500-4.500' },
    gestao: { f: PRANCHETA, p: CLIPE, a: 'M8.700 16.800v-2.600M12 16.800v-5.300M15.300 16.800v-3.900' },
    extravios: { f: CX, p: TAMPA, a: 'M10.200 12.700a1.850 1.850 0 1 1 2.750 1.600c-.600.350-.950.700-.950 1.350M12 18h.01' },
    avarias: { f: CX, p: 'M4 8.500l1.900-4.200a1.300 1.300 0 0 1 1.200-.8h9.800a1.300 1.300 0 0 1 1.200.8L20 8.500', a: 'M12.700 3.500l-2.200 5 3.600 3.300-3.300 3.400 2.400 5.300' },
    semmov: { f: CX, p: TAMPA, a: 'M10 12.300v4.600M14 12.300v4.600' },
    token: { f: 'M12.300 15.500a4.700 4.700 0 1 1-9.400 0 4.700 4.700 0 0 1 9.400 0z', p: 'M11 12.200 20.200 3', a: 'M16.600 6.600l3.200 3.200M13.200 10l2.200 2.200' },
    // operação
    produtividade: { f: 'M4.500 18a8.500 8.500 0 1 1 15 0z', p: 'M7.200 14h.01M8.600 10.600h.01M12 9.200h.01M16.800 14h.01', a: 'M12 14.200l3.600-4.100' },
    patio: { f: 'M3 20.500V9.400a1 1 0 0 1 .6-.9l8-3.800a1 1 0 0 1 .8 0l8 3.800a1 1 0 0 1 .6.900v11.100', p: 'M2 20.500h20', a: 'M7.500 20.500v-7.300h9v7.300M7.500 16.800h9' },
    pacote: { f: CX, p: TAMPA, a: 'M9 16.800h6' },
    saida: { f: 'M3.500 5A1.500 1.500 0 0 1 5 3.500h7A1.500 1.500 0 0 1 13.500 5v14a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 19z', a: 'M9 12h11.500M17 8.500l3.500 3.500-3.500 3.500' },
    confere: { f: BOLA, a: 'M8 12.300l2.800 2.700L16 9.500' },
    base: { f: 'M4 20.500V8l8-4.500L20 8v12.500z', p: 'M2.500 20.500h19', a: 'M9.500 20.500V14h5v6.500' },
    lancar: { f: PRANCHETA, p: CLIPE, a: 'M12 10.500v6M9 13.500h6' },
    checkin: { f: PRANCHETA, p: CLIPE, a: 'M9.700 11.300l4.600 4.600M14.300 11.300l-4.600 4.600' },
    proibido: { f: BOLA, a: 'M6.200 6.200l11.600 11.600' },
    sinal: { f: 'M13.900 10.500a1.900 1.900 0 1 1-3.800 0 1.900 1.900 0 0 1 3.800 0z', p: 'M12 12.400v8.100M8.500 20.500h7', a: 'M7.700 14.500a6 6 0 0 1 0-8M16.300 6.500a6 6 0 0 1 0 8M4.700 17a10 10 0 0 1 0-13M19.300 4a10 10 0 0 1 0 13' },
    pino: { f: 'M12 21s-6.800-5.700-6.800-11.200a6.800 6.800 0 0 1 13.600 0C18.800 15.300 12 21 12 21z', a: 'M14.300 9.800a2.300 2.300 0 1 1-4.600 0 2.300 2.300 0 0 1 4.600 0z' },
    descarga: { f: 'M7.500 3.500v3.300a3 3 0 0 0 1.100 2.300L12 12l3.400-2.900a3 3 0 0 0 1.100-2.300V3.500M7.500 20.500v-3.300a3 3 0 0 1 1.100-2.300L12 12l3.400 2.900a3 3 0 0 1 1.100 2.300v3.300', p: 'M6 3.500h12M6 20.500h12', a: 'M10.300 17.800h3.400' },
    espera: { f: 'M19.500 13.500a7.500 7.500 0 1 1-15 0 7.500 7.500 0 0 1 15 0z', p: 'M9.700 2.800h4.600M12 2.800V6', a: 'M12 13.500V9.500' },
    atraso: { f: BOLA, a: 'M12 7.300V12l3.200 2' },
    corrigir: { f: 'M4 20l1-4.300L16.200 4.500a2 2 0 0 1 2.800 0l.5.500a2 2 0 0 1 0 2.800L8.300 19z', a: 'M13.500 20.500H20' },
    diferenca: { f: 'M5.700 8 3 14a2.700 2.700 0 0 0 5.400 0zM18.300 8l-2.700 6a2.700 2.700 0 0 0 5.400 0z', p: 'M12 4v16.500M8 20.500h8', a: 'M4.700 8 12 6.500 19.300 8' },
    data: { f: CALENDARIO, p: FOLHAS, a: 'M9.800 13.200l4.400 4.400M14.200 13.200l-4.400 4.400' },
    adiantado: { f: CALENDARIO, p: FOLHAS, a: 'M14.700 15.400H9.300M11.500 13.200l-2.200 2.200 2.200 2.200' },
    alerta: { f: 'M10.700 4.300 2.900 17.800a1.500 1.500 0 0 0 1.300 2.200h15.600a1.500 1.500 0 0 0 1.300-2.200L13.300 4.300a1.500 1.500 0 0 0-2.600 0z', a: 'M12 9.300v4.200M12 16.700h.01' },
    certo: { f: BOLA, a: 'M8.200 12.300l2.600 2.600 5-5.400' },
    prioridade: { f: 'M12 3.500l2.600 5.300 5.900.9-4.300 4.100 1 5.800L12 16.900l-5.200 2.700 1-5.800L3.500 9.700l5.900-.9z' },
    // ações
    chegando: { p: GAVETA, a: 'M12 3.500V14M7.800 9.900 12 14l4.200-4.100' },
    saindo: { p: GAVETA, a: 'M12 14V3.500M7.800 7.600 12 3.500l4.200 4.100' },
    conversa: { f: 'M20.500 11.500a8 8 0 0 1-11.900 7L3.500 20l1.500-5a8 8 0 1 1 15.500-3.500z', a: 'M9 11.700h.01M12.500 11.700h.01M16 11.700h.01' },
    imprimir: { f: 'M7 17.500H4.500A1.500 1.500 0 0 1 3 16v-6a1.500 1.500 0 0 1 1.500-1.500h15A1.500 1.500 0 0 1 21 10v6a1.500 1.500 0 0 1-1.500 1.500H17', p: 'M7 8.500v-5h10v5', a: 'M7 14h10v6.500H7z' },
    atualizar: { p: 'M20 12a8 8 0 0 1-14.200 5M4 12a8 8 0 0 1 14.200-5', a: 'M18.700 3.200V7.200h-4M5.300 20.800v-4h4' },
    planilha: { f: 'M13.500 3.500h-7A1.500 1.500 0 0 0 5 5v14a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19V9z', p: 'M13.500 3.500V9H19', a: 'M8.500 13h7M8.500 16.800h7M12 13v3.800' },
    som: { f: CAIXA_SOM, a: 'M15 9a4.200 4.200 0 0 1 0 6M17.800 6.200a8.200 8.200 0 0 1 0 11.600' },
    mudo: { f: CAIXA_SOM, a: 'M15.800 9.500l5 5M20.800 9.500l-5 5' },
    cheia: { p: 'M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15' },
    ampliar: { p: 'M14 4h6v6M10 20H4v-6', a: 'M20 4l-6.500 6.500M4 20l6.500-6.500' },
    ajustes: { p: 'M4 7h7.500M16.500 7H20M4 17h3.500M12.500 17H20', a: 'M16.500 7a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM12.500 17a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z' },
    tirar: { f: BOLA, a: 'M8.200 12h7.600' },
    sobe: { p: 'M6 15l6-6 6 6' }, desce: { p: 'M6 9l6 6 6-6' }, volta: { p: 'M19.500 12H5M11 5.800 4.800 12l6.200 6.200' }, menu: { p: 'M4 7h16M4 17h16M4 12h16' }
  };
  const SINAL = { '🗓': 'data', '🔔': 'lancar', '⛔': 'proibido', '📡': 'sinal', '📍': 'pino', '🚚': 'adiantado', '⏳': 'descarga', '🏁': 'espera', '⏰': 'atraso', '📵': 'checkin', '📦': 'expedido', '✎': 'corrigir', '⚖': 'diferenca', '≠': 'corrigir' };
  const Icone = (nome) => { const d = D[nome] || D.alerta; return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${['f', 'p', 'a'].map((k) => (d[k] ? `<path class="${k}" d="${d[k]}"/>` : '')).join('')}</svg>`; };
  /** o desenho do módulo para a aba do navegador: o mesmo do menu, em branco no quadrado vermelho da marca, com traço mais grosso porque aparece com 16 px. Vai pronto em icons/aba-<nome>.svg */
  Icone.aba = (nome) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5.5" fill="#D0202E"/><g transform="translate(2.400 2.400) scale(.8)" fill="none" stroke="#fff" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round">${['f', 'p', 'a'].map((k) => (D[nome][k] ? `<path${k === 'f' ? ' fill="#fff" fill-opacity=".25"' : ''} d="${D[nome][k]}"/>` : '')).join('')}</g></svg>`;
  Icone.de = (sinal) => Icone(SINAL[sinal]);
  /** <i data-ico="nome"> escrito na página vira o desenho */
  Icone.por = (onde) => onde.querySelectorAll('i[data-ico]').forEach((el) => { el.outerHTML = Icone(el.dataset.ico); });
  Icone.sinais = Object.keys(SINAL); Icone.nomes = Object.keys(D);
  if (root.document) { root.Icone = Icone; Icone.por(root.document); } else module.exports = Icone;
})(typeof window !== 'undefined' ? window : globalThis);
