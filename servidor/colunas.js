'use strict';
/* A PLANILHA MUDA E A LEITURA ACOMPANHA (pedido de 28/12/2026). Nada aqui depende de letra de coluna, de número de linha nem de nome exato. A cada leitura cada coluna usada é procurada de novo e ganha pontos por:
   1) nome igual ao conhecido; 2) nome parecido (outra forma de escrever, erro de digitação); 3) CONTEÚDO igual ao da última leitura: as mesmas viagens com os mesmos valores provam que é a mesma coluna, com qualquer
   nome; 4) tipo do que está escrito (data, número, ID de viagem, status); 5) lugar, quando o título está vazio. Vence a que somar mais, e coluna nova nunca ocupa o lugar de uma que saiu.
   A coluna que some de verdade não para o sistema: a leitura segue sem ela, a tela avisa qual falta e o JMS responde pelo resto. */
const H = require('../public/chegada.js');
const norm = (s) => String(s == null ? '' : s).toUpperCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, '');
const DE = '(DE|DA|DO|DOS|DAS)?', QD = `(DATAEHORA|DATAHORA|DATA|HORA|HORARIO)?${DE}`, QT = `(QTDE|QTD|QTE|QUANTIDADE|QUANT|TOTAL|N|NUMERO)?${DE}(PACOTES?|VOLUMES?|REMESSAS?|PCTS?)?${DE}`, DESC = `${DE}(DESCARGA|DESCARREG|DESCARREGAMENTO|RECEBIMENTO|OPERACAO)`;
const re = (t) => new RegExp('^' + t, '');
const PARECE = {
  STATUS: re('(STATUS|SITUACAO)'), IDVIAGEM: re(`((ID|COD|CODIGO|NUMERO|NUM|N)${DE}(TMS|JMS)?(VIAGEM|VIAGENS|TRANSPORTE|SHIPMENT)?(TMS|JMS)?|VIAGEM|SHIPMENT(ID|NO)?)$`), VEICULOS: re(`(NOME${DE})?(VEICULOS?|LINHAS?|ROTAS?|NOMEDAVIAGEM)$`), ORIGEM: re(`((BASE|SC|CIDADE|LOCAL)${DE})?ORIGEM$`),
  TIPO: re(`TIPO${DE}(VEICULOS?|CARRO|CAMINHAO)?$`), QTDPREVISTA: re(`${QT}(PREVIST[AO]S?|PREV|PREVISAO|PLANEJAD[AO]S?)$`), SACAS: re(`(${QT})(SACAS?|SACOS?)$`), CHEGADAPLANEJADA: re(`${QD}(CHEGADA(PLANEJAD[AO]|PLANO|PLAN)|(PLANEJAD[AO]|PLANO)${DE}CHEGADA)`),
  CHECKIN: re(`${QD}(CHECKIN|CHEKIN|CHECIN)(REAL|PATIO|CGE|JMS)?$`), DESLACRE: re(`${QD}(INICIO${DE})?(DESLACRE|DESLACRAGEM|DESLACRADO)(CGE|REAL)?$`), INICIODESCARGA: re(`${QD}(INICIO|INICIAL|INI|COMECO)${DESC}`), TERMINODESCARGA: re(`${QD}(TERMINO|TERM|FIM|FINAL|FINALIZACAO|ENCERRAMENTO|CONCLUSAO)${DESC}`),
  QTDRECEBIDA: re(`${QT}(RECEBID[AO]S?|RECEB|DESCARREGAD[AO]S?)$`), EXPNCHEG: re('EXP(EDID[AO]S?)?(E|MAS)?(N|NAO)CHEG(OU|ARAM)?$')
};
const DATA = new Set(['CHEGADAPLANEJADA', 'CHECKIN', 'DESLACRE', 'INICIODESCARGA', 'TERMINODESCARGA']), NUM = new Set(['QTDPREVISTA', 'SACAS', 'QTDRECEBIDA', 'EXPNCHEG']);
const TITULO = { STATUS: 'STATUS', IDVIAGEM: 'ID VIAGEM', VEICULOS: 'VEÍCULOS', ORIGEM: 'ORIGEM', TIPO: 'TIPO', QTDPREVISTA: 'QTD PREVISTA', SACAS: 'SACAS', CHEGADAPLANEJADA: 'CHEGADA PLANEJADA', CHECKIN: 'CHECK-IN', DESLACRE: 'DESLACRE', INICIODESCARGA: 'INÍCIO DESCARGA', TERMINODESCARGA: 'TÉRMINO DESCARGA', QTDRECEBIDA: 'QTD RECEBIDA', EXPNCHEG: 'EXP.N.CHEG' };
const ID = /^[A-Z]{2,6}\d{5,}$/, idDe = (x) => String(x == null ? '' : x).trim().toUpperCase(), STATUS = /AGUARD|FINALIZ|CONCLU|VIAJ|RECEB|CANCEL|PROGRAM|CARREG|PROBLEMA|PRIORID|DESCARREG|PLANEJ/i;
const serve = (nome, x) => (nome === 'IDVIAGEM' ? ID.test(idDe(x)) : nome === 'STATUS' ? STATUS.test(String(x)) : DATA.has(nome) ? !!H.dataPlanilha(x) : NUM.has(nome) ? typeof x === 'number' || /^-?[\d.,]+$/.test(String(x)) : typeof x !== 'number' && !H.dataPlanilha(x));
/** letras de diferença entre dois nomes, até o limite */
function longe(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1; let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length];
}

/** acha cada coluna conhecida pelo nome exato. Devolve { pos[i] = coluna (ou -1), achadas } */
function mapear(cab, canon) {
  const h = cab.map(norm), pos = new Array(canon.length).fill(-1), usada = new Set(); let ult = -1, achadas = 0;
  canon.forEach((nomes, i) => {
    let j = -1;
    for (let c = ult + 1; c < h.length && j < 0; c++) if (!usada.has(c) && nomes.includes(h[c])) j = c;
    for (let c = 0; c < h.length && j < 0; c++) if (!usada.has(c) && nomes.includes(h[c])) j = c;
    if (j >= 0) { pos[i] = j; usada.add(j); ult = Math.max(ult, j); achadas++; }
  });
  return { pos, achadas };
}

/** onde a coluna i deveria estar, contando da vizinha achada mais próxima: [[coluna, distância]] */
function lugares(pos, i) { const l = []; for (const d of [-1, 1]) { let k = i + d; while (k >= 0 && k < pos.length && pos[k] < 0) k += d; if (k >= 0 && k < pos.length) l.push([pos[k] - (k - i), Math.abs(k - i)]); } return l.sort((a, b) => a[1] - b[1]); }

const LINHAS_CAB = 30, MIN_CAB = 3, AMOSTRA = 500, MIN_IGUAIS = 20, MIN_VARIAS = 10, ACEITA = 20;
/** qual linha é o cabeçalho: a que tem mais nomes conhecidos entre as primeiras. { n: índice (ou -1), m: mapa dela } */
function cabecalhoDe(grade, canon) {
  let r = { n: -1, m: mapear([], canon) }; grade.slice(0, LINHAS_CAB).forEach((l, n) => { const m = mapear(l || [], canon); if (m.achadas >= MIN_CAB && m.achadas > r.m.achadas) r = { n, m }; }); return r;
}
/** grade = linhas já em valor simples; usadas = nomes das colunas de que se precisa; memoria = Map nome -> Map ID -> valor da última leitura.
    Devolve { cab: índice da linha do cabeçalho (ou -1), pos: { nome: coluna ou -1 }, como: { nome: por onde foi achada }, faltam: [nomes] } */
function achar(grade, canon, usadas, memoria = new Map()) {
  const { n: cab, m } = cabecalhoDe(grade, canon), titulos = (cab < 0 ? [] : grade[cab] || []).map(norm), linhas = grade.slice(cab + 1), larg = grade.reduce((a, l) => Math.max(a, (l || []).length), 0), conhecidos = new Set(canon.flat()), cheias = Array.from({ length: larg }, () => []);
  for (const l of linhas) for (let c = 0; c < larg; c++) { const x = (l || [])[c]; if (x !== '' && x != null && cheias[c].length < AMOSTRA) cheias[c].push(x); }
  const tipo = (nome, c) => { const v = cheias[c]; return v.length < 5 ? null : v.filter((x) => serve(nome, x)).length / v.length; };
  // o ID vem primeiro: é ele que liga a linha de agora à da leitura passada
  const pontos = [], ponto = (nome, idc) => {
    const i = canon.findIndex((x) => x[0] === nome), mem = memoria.get(nome), varia = mem ? new Set(mem.values()).size : 0, prova = idc >= 0 && varia >= 3 ? mem : null, igual = new Array(larg).fill(0), perto = m.pos[i] < 0 ? lugares(m.pos, i) : []; let vistas = 0;
    if (prova) for (let k = linhas.length - 1; k >= 0 && vistas < AMOSTRA; k--) { const l = linhas[k] || [], v = prova.get(idDe(l[idc])); if (v === undefined) continue; vistas++; for (let c = 0; c < larg; c++) if (l[c] === v) igual[c]++; }
    for (let c = 0; c < larg; c++) {
      if (nome !== 'IDVIAGEM' && c === idc) continue; const t = titulos[c] || '', exato = canon[i].includes(t), outro = !exato && conhecidos.has(t); if (outro) continue;
      const nomeIgual = exato ? 40 : t && (PARECE[nome].test(t) || canon[i].some((x) => x.length >= 6 && longe(t, x, x.length >= 10 ? 2 : 1) <= (x.length >= 10 ? 2 : 1))) ? 22 : 0, vaga = !t || /^\d+$/.test(t) ? perto.find(([x]) => x === c) : null, lugar = m.pos[i] === c ? 3 : vaga ? Math.max(10, 14 - vaga[1]) : 0, tp = tipo(nome, c), livre = !DATA.has(nome) && !NUM.has(nome) && nome !== 'IDVIAGEM';
      const mesmo = vistas >= MIN_IGUAIS ? igual[c] / vistas : null, padrao = tp !== null && tp >= 0.6 && (nome === 'IDVIAGEM' ? 25 : nome === 'STATUS' && cheias[c].length >= 10 ? 14 : 0);
      const s = nomeIgual + lugar + (tp === null ? 0 : tp >= 0.5 ? 10 : livre && nomeIgual ? 0 : exato ? -15 : -25) + (padrao || 0) + (mesmo === null ? 0 : varia < MIN_VARIAS ? (mesmo >= 0.95 ? 30 : 0) : mesmo >= 0.8 ? 100 : mesmo <= 0.2 ? -30 : 0);   // coluna de poucos valores (TIPO, STATUS) só prova se for quase toda igual
      if (s >= ACEITA) pontos.push({ nome, c, s, como: mesmo >= (varia < MIN_VARIAS ? 0.95 : 0.8) && !exato ? 'conteúdo' : exato ? 'nome' : nomeIgual ? 'nome parecido' : lugar ? 'lugar' : 'conteúdo' });
    }
  };
  const pos = {}, como = {}, tomada = new Set(), escolher = (l) => { for (const p of l.sort((a, b) => b.s - a.s || a.c - b.c)) if (!(p.nome in pos) && !tomada.has(p.c)) { pos[p.nome] = p.c; como[p.nome] = p.como; tomada.add(p.c); } };
  ponto('IDVIAGEM', -1); escolher(pontos.splice(0)); const idc = 'IDVIAGEM' in pos ? pos.IDVIAGEM : -1; for (const n of usadas) if (n !== 'IDVIAGEM') ponto(n, idc); escolher(pontos);
  const faltam = usadas.filter((n) => !(n in pos)); for (const n of faltam) pos[n] = -1; return { cab, pos, como, faltam };
}
/** guarda o que cada coluna achada tem, por viagem, para reconhecê-la na próxima leitura. A que sumiu continua lembrada: se voltar com outro nome, é ela */
function lembrar(memoria, linhas, r, usadas) {
  if (r.pos.IDVIAGEM < 0) return; const fim = linhas.filter((l) => l && ID.test(idDe(l[r.pos.IDVIAGEM]))).slice(-AMOSTRA);
  for (const n of usadas) { const c = r.pos[n]; if (n === 'IDVIAGEM' || c < 0) continue; const m = new Map(); for (const l of fim) if (l[c] !== '' && l[c] != null) m.set(idDe(l[r.pos.IDVIAGEM]), l[c]); if (m.size) memoria.set(n, m); }
}
/** abas que têm a operação: a REC; se mudou de nome, a mesma aba pelo código dela; senão a que parece. Cópias e rascunhos nunca. Aba de mês (REC DEZ, REC 12/2026) entra junto, para a virada do mês não apagar o anterior */
const COPIA = /COPIA|COPY|BKP|BACKUP|SANEAR|TESTE|ANTIG|RASCUNHO|MODELO/, MES = /^REC(EBIMENTO)?(DE)?(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ|\d{1,2}|20\d{2})/;
function abasDe(sheets, conhecida) {
  const boas = (sheets || []).filter((a) => !COPIA.test(norm(a.title))), vistas = boas.filter((a) => !a.hidden), rec = boas.find((a) => norm(a.title) === 'REC'), velha = conhecida && (sheets || []).find((a) => a.sheet_id === conhecida);
  const provaveis = [rec, velha, ...vistas.filter((a) => /^REC(EB|EBIMENTOS?)?(CGE|MGCGE)?$/.test(norm(a.title))), ...vistas.filter((a) => MES.test(norm(a.title))).reverse(), ...vistas.filter((a) => /REC(EB|$)|DESCARGA|PATIO/.test(norm(a.title))), ...vistas].filter(Boolean), l = [...new Set(provaveis)];
  return { l, meses: vistas.filter((a) => MES.test(norm(a.title))).slice(0, 3) };
}
module.exports = { achar, lembrar, mapear, cabecalhoDe, abasDe, norm, idDe, ID, TITULO, PARECE, longe };
