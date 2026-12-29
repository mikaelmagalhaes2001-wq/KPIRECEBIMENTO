'use strict';
/* RASTREIO PONTO A PONTO de cada avaria declarada contra o CGE. Conta pura, vinda do módulo de Avarias da operação, com os turnos do sistema (06h, 13h, 22h).
   A data de declaração do ticket é lançamento do sistema (sai por volta das 02h); o registro em campo é o bipe de pacote problemático, no CGE ou na base depois dele.
   Caminho: viagem que trouxe -> deslacre no CGE -> bipe no CGE -> registro no CGE (se houve) -> expedição -> deslacre no destino -> descarga -> registro no destino -> declaração. */
const K = require('./avcausas.js');
var txt = function (v) { return v === null || v === undefined ? '' : String(v).trim(); };
var up = function (v) { return txt(v).toUpperCase(); };
var semChines = function (s) { return txt(s).replace(/[　-鿿＀-￯]+/g, '').replace(/^[\s,.;:()\-]+|[\s,;:\-]+$/g, '').trim(); };
// 'YYYY-MM-DD HH:mm:ss' -> Date com o horário de parede (UTC = hora local do JMS)
function hora(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(txt(s));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))) : null;
}
var turno = function (s) { var d = hora(s); if (!d) return ''; var mm = d.getUTCHours() * 60 + d.getUTCMinutes(); return mm >= 360 && mm < 780 ? 'T1' : mm >= 780 && mm < 1320 ? 'T2' : 'T3'; }; // T3 22–06 · T1 06–13 · T2 13–22
var diaOp = require('../comum.js').diaOp; // o dia da operação vai das 22:00 da véspera às 21:59
var ehCarga = function (x) { return /digitaliza[cç][aã]o de carregamento/i.test(txt(x.scanType)); };
var ehDescarga = function (x) { return /digitaliza[cç][aã]o de descarga|chegadas ao centro|coleta de chegadas|bipe de receb/i.test(txt(x.scanType)); };
var ehProblema = function (x) { return /problem/i.test(txt(x.scanType)); };
var tipoProblema = function (x) { return semChines(x && x.difficultType) || semChines(x && x.stayType) || 'Sem tipo informado'; };
// "Encomenda expedida mas não chegou" e "Erro de triagem" são problema, mas não são registro de avaria
var ehAvaria = function (x) { return ehProblema(x) && /avaria|descarte|violad|danific|quebrad/i.test(tipoProblema(x)); };
var PRAZO_H = 6;
// papel da base que abriu a declaração (a "Origem da Solicitação", conferida igual à tela de arbitragem nos 220 casos de 18 a 24/11)
var PAPEIS = ['Base remetente (coletou o pacote)', 'Outra base do caminho, antes do CGE', 'Base que bipou o pacote depois do CGE', 'Não aparece nos bipes'];
// onde há bipe de avaria em campo
var BIPOU = ['Somente o CGE', 'Base depois do CGE', 'CGE e base depois do CGE', 'Ninguém bipou avaria'];

function horas(a, b) { var x = hora(a), y = hora(b); return x && y ? Math.round((y - x) / 36000) / 100 : null; }
function ordenar(scans) { return (scans || []).slice().sort(function (a, b) { return txt(a.scanDate).localeCompare(txt(b.scanDate)); }); }
function ultima(L, f) { for (var i = L.length - 1; i >= 0; i--) if (f(L[i])) return L[i]; return null; }
function primeira(L, f) { for (var i = 0; i < L.length; i++) if (f(L[i])) return L[i]; return null; }

/** Pernas (viagem + base de chegada) de que cada produto precisa: serve para consultar só as viagens necessárias. */
function pernas(scans, base) {
  var L = ordenar(scans), B = up(base), noCGE = function (x) { return up(x.inputDept) === B; };
  var cheg = primeira(L, function (x) { return noCGE(x) && ehDescarga(x); }) || primeira(L, noCGE);
  var ref = cheg ? txt(cheg.scanDate) : '';
  var vinda = ref ? ultima(L, function (x) { return ehCarga(x) && !noCGE(x) && up(x.upOrNextStation) === B && txt(x.scanDate) <= ref; }) : null;
  var saida = ultima(L, function (x) { return noCGE(x) && ehCarga(x); });
  var depois = saida ? L.filter(function (x) { return txt(x.scanDate) > txt(saida.scanDate) && !noCGE(x); }) : [];
  var regDest = primeira(depois, ehAvaria);
  var baseDest = regDest ? txt(regDest.inputDept) : saida ? txt(saida.upOrNextStation) : '';
  // perna que entrega na base de destino: o último carregamento PARA ela, entre a saída do CGE e o registro
  var ida = saida && baseDest ? ultima(L, function (x) { return ehCarga(x) && up(x.upOrNextStation) === up(baseDest) && txt(x.scanDate) >= txt(saida.scanDate) && (!regDest || txt(x.scanDate) <= txt(regDest.scanDate)); }) : null;
  // RECEBIMENTO: o deslacre que vale é o da viagem em que o pacote foi RECEBIDO. A viagem do bipe de carregamento nem sempre é a que trouxe o pacote
  var regCGE = primeira(L, function (x) { return noCGE(x) && ehAvaria(x); });
  var doCGE = L.filter(function (x) { return noCGE(x) && ehDescarga(x) && (!regCGE || txt(x.scanDate) <= txt(regCGE.scanDate)) && (regCGE || !saida || txt(x.scanDate) <= txt(saida.scanDate)); });
  var comViagem = ultima(doCGE, function (x) { return !!txt(x.transferCode); });
  var recCGE = comViagem ? primeira(doCGE, function (x) { return up(x.transferCode) === up(comViagem.transferCode); }) : doCGE.length ? doCGE[doCGE.length - 1] : null;
  var recDest = saida && baseDest ? primeira(depois, function (x) { return up(x.inputDept) === up(baseDest) && ehDescarga(x) && (!regDest || txt(x.scanDate) <= txt(regDest.scanDate)); }) : null;
  var trecho = function (rec, carga) {
    var idR = rec ? up(rec.transferCode) : '', idC = carga ? up(carga.transferCode) : '', id = idR || idC;
    return { id: id, doRecebimento: !!idR, carga: carga && id && idC === id ? txt(carga.scanDate) : '', idCarga: idC };
  };
  return { L: L, cheg: cheg, vinda: vinda, saida: saida, depois: depois, regDest: regDest, baseDest: baseDest, ida: ida, noCGE: noCGE, regCGE: regCGE, recCGE: recCGE, recDest: recDest, trCGE: trecho(recCGE, vinda), trDest: trecho(recDest, ida) };
}

/** desl(idViagem, base) -> { deslacre, nota } */
function rastrear(ticket, scans, desl, base) {
  var p = pernas(scans, base), L = p.L, noCGE = p.noCGE;
  var regCGE = p.regCGE;
  var probCGE = primeira(L, function (x) { return noCGE(x) && ehProblema(x); });
  var nada = { deslacre: '', nota: '' };
  var dVinda = p.trCGE.id ? desl(p.trCGE.id, base) || nada : nada;
  var dIda = p.trDest.id && p.baseDest ? desl(p.trDest.id, p.baseDest, p.trDest.carga || (p.saida ? txt(p.saida.scanDate) : '')) || nada : nada;
  var descDest = p.saida && p.baseDest ? primeira(p.depois, function (x) { return up(x.inputDept) === up(p.baseDest) && ehDescarga(x); }) : null;
  var quem = txt(ticket.declareNetworkName);
  var doDeclarante = L.filter(function (x) { return up(x.inputDept) === up(quem); });
  var caso = !L.length ? 'Sem bipes no JMS' : !p.cheg ? 'Sem bipe no CGE'
    : regCGE && p.regDest ? 'Avaria bipada no CGE e no destino'
      : p.regDest ? 'Avaria bipada no destino (depois do CGE)'
        : regCGE ? 'Avaria bipada no CGE' : 'Sem bipe de avaria';
  // TURNO RESPONSÁVEL (regra do usuário): o da expedição do CGE; sem o bipe de carregamento, o da ÚLTIMA MOVIMENTAÇÃO do produto no CGE.
  // Vale a última até a declaração (bipe posterior já é tratativa do chamado); se só houver depois, vale a última de todas.
  var decl = txt(ticket.declareTime);
  var ultimaMov = ultima(L, function (x) { return noCGE(x) && (!decl || txt(x.scanDate) <= decl); }) || ultima(L, noCGE);
  var passou = p.saida || ultimaMov;
  var r = {
    ticket: txt(ticket.workOrderNum), remessa: txt(ticket.waybillNo), reclamante: quem || '(sem informação)', valor: Number(ticket.adjudicationAmount) || 0,
    tipo: semChines(ticket.secondTypeName), local: txt(ticket.damageLocationFirstName), declaracao: txt(ticket.declareTime), fechamento: txt(ticket.closingTime), baseRemetente: txt(ticket.pickNetworkName),
    caso: caso,
    // vinda para o CGE
    vindaOrigem: p.vinda ? txt(p.vinda.inputDept) : '', vindaExpedicao: p.vinda ? txt(p.vinda.scanDate) : '', vindaViagem: p.vinda ? up(p.vinda.transferCode) : '',
    deslacreCGE: dVinda.deslacre, notaDeslacreCGE: dVinda.nota, recebCGE: p.recCGE ? txt(p.recCGE.scanDate) : '', viagemRecebCGE: p.trCGE.id, viagemCGEDoRecebimento: p.trCGE.doRecebimento, cargaCGE: p.trCGE.carga, chegadaVeiculoCGE: dVinda.chegada || '', chegadaCGE: p.cheg ? txt(p.cheg.scanDate) : '', turnoChegada: p.cheg ? turno(p.cheg.scanDate) : '',
    regCGE: regCGE ? txt(regCGE.scanDate) : '', regCGETipo: regCGE ? tipoProblema(regCGE) : '', turnoRegCGE: regCGE ? turno(regCGE.scanDate) : '',
    problemaCGETipo: probCGE ? tipoProblema(probCGE) : '',
    // saída do CGE
    saidaCGE: p.saida ? txt(p.saida.scanDate) : '', turnoSaida: p.saida ? turno(p.saida.scanDate) : '', proximaBase: p.saida ? txt(p.saida.upOrNextStation) : '', saidaViagem: p.saida ? up(p.saida.transferCode) : '',
    // destino
    recebDestino: p.recDest ? txt(p.recDest.scanDate) : '', cargaDestino: p.trDest.carga, viagemDestinoDoRecebimento: p.trDest.doRecebimento,
    basesNoMeio: p.saida && p.ida && p.ida !== p.saida ? Array.from(new Set(L.filter(function (x) { return !noCGE(x) && up(x.inputDept) !== up(p.baseDest) && txt(x.scanDate) > txt(p.saida.scanDate) && txt(x.scanDate) <= txt(p.ida.scanDate); }).map(function (x) { return txt(x.inputDept); }))).join(', ') : '',
    baseDestino: p.baseDest, destinoViagem: p.trDest.id, deslacreDestino: dIda.deslacre, notaDeslacreDestino: dIda.nota,
    chegadaDestino: dIda.chegada || '', descargaDestino: descDest ? txt(descDest.scanDate) : '', regDestino: p.regDest ? txt(p.regDest.scanDate) : '', regDestinoTipo: p.regDest ? tipoProblema(p.regDest) : '', turnoRegDestino: p.regDest ? turno(p.regDest.scanDate) : '',
    // quem reclamou
    reclamanteNoCaminho: !doDeclarante.length ? 'Não aparece nos bipes' : p.saida && doDeclarante.some(function (x) { return txt(x.scanDate) > txt(p.saida.scanDate); }) ? 'Depois do CGE'
      : p.cheg && doDeclarante.some(function (x) { return txt(x.scanDate) < txt(p.cheg.scanDate); }) ? 'Antes do CGE (origem do trajeto)' : 'Aparece nos bipes',
    // dia de referência no CGE (quando o produto estava com a gente): saída; sem saída, o registro no CGE; sem ele, a chegada
    refCGE: passou ? txt(passou.scanDate) : '', refCGEFonte: p.saida ? 'Expedição do CGE' : passou ? 'Última movimentação no CGE' : '', refCGEBipe: passou ? txt(passou.scanType) : '', atribuido: !p.saida && !!passou
  };
  r.diaCGE = diaOp(r.refCGE); r.turnoCGE = turno(r.refCGE);
  var remetente = up(ticket.pickNetworkName) && up(quem) === up(ticket.pickNetworkName);
  r.papelReclamante = remetente ? PAPEIS[0]
    : doDeclarante.some(function (x) { return !p.cheg || txt(x.scanDate) < txt(p.cheg.scanDate); }) ? PAPEIS[1]
      : doDeclarante.length ? PAPEIS[2] : PAPEIS[3];
  r.quemBipou = r.regCGE && r.regDestino ? BIPOU[2] : r.regDestino ? BIPOU[1] : r.regCGE ? BIPOU[0] : BIPOU[3];
  // base do PRIMEIRO bipe de avaria
  r.baseBipou = r.regCGE && (!r.regDestino || r.regCGE <= r.regDestino) ? base : r.regDestino ? r.baseDestino : '';
  r.gapCGE = horas(r.deslacreCGE, r.regCGE);               // deslacre no CGE -> avaria bipada no CGE
  r.gapDestino = horas(r.deslacreDestino, r.regDestino);   // deslacre no destino -> avaria bipada no destino
  r.gapChegadaDestino = horas(r.chegadaDestino, r.regDestino); // chegada do veículo no destino -> avaria bipada (quando o JMS não dá o deslacre da parada)
  r.gapDeclaracao = horas(r.deslacreDestino, r.declaracao); // deslacre no destino -> lançamento da declaração (sistema)
  r.diasAteFechar = r.refCGE && r.fechamento ? Math.round((hora(r.fechamento.slice(0, 10) + ' 00:00') - hora(r.refCGE.slice(0, 10) + ' 00:00')) / 864e5) : null;
  var al = [];
  var hd = hora(r.declaracao); if (hd && hd.getUTCHours() === 2) al.push('Declaração lançada às 02h (rotina do sistema, não é a hora do registro em campo)');
  if (r.declaracao && r.chegadaCGE && r.declaracao < r.chegadaCGE) al.push('Declaração anterior à chegada no CGE');
  if (r.fechamento && r.declaracao && r.fechamento < r.declaracao) al.push('Fechamento anterior à declaração');
  if (!p.cheg) al.push('Nenhum bipe no CGE');
  if (p.saida && !txt(p.saida.transferCode)) al.push('Saída do CGE sem ID de viagem');
  if (p.trCGE.doRecebimento && p.trCGE.idCarga && p.trCGE.idCarga !== p.trCGE.id) al.push('Recebido no CGE em viagem diferente da do carregamento (carregado na ' + p.trCGE.idCarga + ', recebido na ' + p.trCGE.id + '): vale o deslacre da viagem do recebimento');
  if ((p.vinda || p.trCGE.id) && !r.deslacreCGE) al.push('Sem horário de deslacre no CGE' + (r.notaDeslacreCGE ? ' (' + r.notaDeslacreCGE + ')' : ''));
  if (p.saida && !r.deslacreDestino) al.push('Sem horário de deslacre no destino' + (r.notaDeslacreDestino ? ' (' + r.notaDeslacreDestino + ')' : ''));
  if (r.gapCGE != null && r.gapCGE < 0) al.push('Bipe de avaria no CGE antes do deslacre');
  if (r.gapDestino != null && r.gapDestino < 0) al.push('Bipe de avaria no destino antes do deslacre');
  if (r.regCGE && r.saidaCGE && r.regCGE < r.saidaCGE) al.push('Avaria bipada no CGE ANTES do bipe de expedição');
  r.alertas = al.join(' · ');
  Object.assign(r, prazo6(r));
  // VEÍCULO em que o pacote chegou (pelo ID da viagem do bipe de recebimento): deslacre -> início da descarga
  var veic = function (d, recebido) {
    var v = K.inicioDescarga(d.tempos || null, d.deslacre, d.falhaDescarga);
    v.fatiaAntes = K.fatiaAntes(d.tempos, d.deslacre, recebido);
    v.chegadaPrevista = txt(d.prevista); v.saidaPrevista = txt(d.saidaPrevista); v.saidaReal = txt(d.saidaReal);
    return v;
  };
  r.veicCGE = veic(dVinda, r.recebCGE); r.veicDest = veic(dIda, r.recebDestino);
  r.inicioDescCGE = r.veicCGE.inicio; r.durDeslIniCGE = r.veicCGE.durMin; r.notaInicioCGE = r.veicCGE.nota;
  r.inicioDescDestino = r.veicDest.inicio; r.durDeslIniDestino = r.veicDest.durMin;
  // linha do tempo (sem nome de colaborador)
  r.passos = L.map(function (x) {
    var marca = x === p.vinda ? 'VINDA PARA O CGE' : x === p.cheg ? 'CHEGADA AO CGE' : x === regCGE ? 'AVARIA BIPADA NO CGE' : x === p.saida ? 'SAÍDA DO CGE' : x === descDest ? 'DESCARGA NO DESTINO' : x === p.regDest ? 'AVARIA BIPADA NO DESTINO' : '';
    if (!p.saida && x === passou) marca = (marca ? marca + ' · ' : '') + 'ÚLTIMA MOVIMENTAÇÃO NO CGE (turno responsável)';
    return { data: txt(x.scanDate), tipo: txt(x.scanType), base: txt(x.inputDept), proxima: txt(x.upOrNextStation), viagem: up(x.transferCode), problema: ehProblema(x) ? tipoProblema(x) : '', marco: marca, cge: noCGE(x) };
  });
  r.causas = K.analisar(r);
  return r;
}

// PRAZO DE 6h: do deslacre até o PRIMEIRO bipe de avaria, no trecho de quem fez esse bipe (a declaração é lançamento do sistema e não serve).
// Sem o horário do deslacre no JMS a resposta ainda pode ser CONCLUSIVA, porque o deslacre fica obrigatoriamente entre dois horários:
//  · não é antes da chegada do veículo (ou do carregamento para a base, quando a chegada do JMS contradiz os bipes);
//  · não é depois do primeiro bipe de recebimento do pacote.
// Se até contando do mais cedo deu 6h ou menos, respeitou; se contando do recebimento já passou de 6h, não respeitou.
var PZ = { ok: 'RESPEITOU', no: 'NÃO RESPEITOU', na: 'NÃO DÁ PARA MEDIR' };
function prazo6(r) {
  var nada = { prazo: PZ.na, prazoTrecho: '', prazoHoras: null, prazoTempo: null, prazoTipo: '', prazoCedo: '', prazoReceb: '', prazoFirme: true, prazoObs: 'ninguém bipou avaria' };
  if (!r.baseBipou) return nada;
  var noCGE = !!r.regCGE && (!r.regDestino || r.regCGE <= r.regDestino);
  var reg = noCGE ? r.regCGE : r.regDestino, dlc = noCGE ? r.deslacreCGE : r.deslacreDestino, gap = noCGE ? r.gapCGE : r.gapDestino;
  var rec0 = noCGE ? r.recebCGE : r.recebDestino, receb = rec0 && rec0 <= reg ? rec0 : '';
  var vale = function (x) { return !!x && x <= reg && (!receb || x <= receb); };
  var chegada = noCGE ? r.chegadaVeiculoCGE : r.chegadaDestino, carga = noCGE ? r.cargaCGE : r.cargaDestino;
  var cedo = vale(chegada) ? chegada : vale(carga) ? carga : '', cedoNome = cedo && cedo === chegada ? 'da chegada do veículo' : 'do carregamento para a base';
  var minimo = receb ? horas(receb, reg) : null, maximo = cedo ? horas(cedo, reg) : null;
  var o = { prazo: PZ.na, prazoTrecho: noCGE ? 'CGE' : 'Destino', prazoHoras: null, prazoTempo: null, prazoTipo: '', prazoCedo: cedo, prazoReceb: receb, prazoFirme: true, prazoObs: '' };
  if (gap != null && gap >= 0) {
    o.prazoHoras = gap; o.prazoTempo = gap; o.prazoTipo = 'exato'; o.prazo = gap <= PRAZO_H ? PZ.ok : PZ.no;
    var doReceb = noCGE ? r.viagemCGEDoRecebimento : r.viagemDestinoDoRecebimento;
    if (doReceb === false && !(minimo != null && minimo > PRAZO_H)) { o.prazoFirme = false; o.prazoObs = 'deslacre da viagem do carregamento (o recebimento não informa a viagem)'; }
    else o.prazoObs = doReceb === false ? 'deslacre da viagem do carregamento; só pelo recebimento já passava de 6h' : 'deslacre da viagem em que o pacote foi recebido';
    return o;
  }
  if (maximo != null && maximo <= PRAZO_H) { o.prazo = PZ.ok; o.prazoTempo = maximo; o.prazoTipo = 'no máximo'; o.prazoObs = 'sem deslacre no JMS: em até 6h mesmo contando ' + cedoNome; return o; }
  if (minimo != null && minimo > PRAZO_H) { o.prazo = PZ.no; o.prazoTempo = minimo; o.prazoTipo = 'no mínimo'; o.prazoObs = 'sem deslacre no JMS: já passava de 6h contando do recebimento'; return o; }
  o.prazoObs = dlc ? 'o bipe de avaria é anterior ao horário de deslacre' : 'sem deslacre no JMS e os outros horários não bastam para concluir';
  return o;
}

function janela(x) {
  var d = function (s) { return s ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16) : ''; };
  return x.cedo && x.ate ? 'JMS não informa: foi entre ' + d(x.cedo) + ' e ' + d(x.ate) : x.cedo ? 'JMS não informa: foi depois de ' + d(x.cedo) : x.ate ? 'JMS não informa: foi antes de ' + d(x.ate) : 'JMS não informa';
}

var media = function (a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; };
var mediana = function (a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
function gapResumo(R, campo) {
  var v = R.map(function (r) { return r[campo]; }).filter(function (x) { return x != null && x >= 0; });
  return { n: v.length, media: media(v), mediana: mediana(v), dentro: v.filter(function (x) { return x <= PRAZO_H; }).length, fora: v.filter(function (x) { return x > PRAZO_H; }).length,
    faixas: [['até 6h', 0, 6], ['6h a 12h', 6, 12], ['12h a 24h', 12, 24], ['24h a 48h', 24, 48], ['acima de 48h', 48, Infinity]].map(function (f, i) { return { nome: f[0], n: v.filter(function (x) { return (i === 0 ? x >= f[1] : x > f[1]) && x <= f[2]; }).length }; }) };
}

function resumir(R) {
  var rk = {};
  R.forEach(function (r) {
    var g = rk[r.reclamante] || (rk[r.reclamante] = { base: r.reclamante, n: 0, valor: 0, T1: 0, T2: 0, T3: 0, semTurno: 0, regCGE: 0, regDestino: 0, semBipe: 0, gaps: [], ultFech: '' });
    g.n++; g.valor += r.valor; if (r.turnoCGE) g[r.turnoCGE]++; else g.semTurno++;
    if (r.regCGE) g.regCGE++; if (r.regDestino) g.regDestino++; if (!r.regCGE && !r.regDestino) g.semBipe++;
    if (r.gapDestino != null && r.gapDestino >= 0) g.gaps.push(r.gapDestino);
    if (r.fechamento > g.ultFech) g.ultFech = r.fechamento;
  });
  var valorTotal = R.reduce(function (s, r) { return s + r.valor; }, 0), ac = 0;
  var ranking = Object.keys(rk).map(function (k) { return rk[k]; }).sort(function (a, b) { return b.n - a.n || b.valor - a.valor || a.base.localeCompare(b.base, 'pt-BR'); });
  ranking.forEach(function (g, i) { ac += g.n; g.pos = i + 1; g.pct = R.length ? g.n / R.length : 0; g.acum = R.length ? ac / R.length : 0; g.gapMedio = media(g.gaps); });
  var dias = {};
  R.forEach(function (r) {
    var k = r.diaCGE || '(sem bipe no CGE)', g = dias[k] || (dias[k] = { dia: k, n: 0, valor: 0, T1: 0, T2: 0, T3: 0, expedidos: 0, parados: 0, fech: {} });
    g.n++; g.valor += r.valor; if (r.turnoCGE) g[r.turnoCGE]++; if (r.saidaCGE) g.expedidos++; else g.parados++;
    var f = r.fechamento.slice(0, 10); g.fech[f] = (g.fech[f] || 0) + 1;
  });
  var porDia = Object.keys(dias).sort().map(function (k) { return dias[k]; });
  var fechamentos = Array.from(new Set(R.map(function (r) { return r.fechamento.slice(0, 10); }))).sort();
  var turnos = ['T3', 'T1', 'T2'].map(function (t) {
    var q = R.filter(function (r) { return r.turnoCGE === t; });
    return { turno: t, n: q.length, valor: q.reduce(function (s, r) { return s + r.valor; }, 0),
      regCGE: R.filter(function (r) { return r.turnoRegCGE === t; }).length, regDestinoDoQueSaiu: R.filter(function (r) { return r.turnoSaida === t && r.regDestino; }).length };
  });
  var conta = function (campo, lista) { var m = {}; lista.forEach(function (r) { if (r[campo]) m[r[campo]] = (m[r[campo]] || 0) + 1; }); return m; };
  var cruz = PAPEIS.map(function (pp) { var q = R.filter(function (r) { return r.papelReclamante === pp; }); return { papel: pp, n: q.length, por: BIPOU.map(function (b) { return q.filter(function (r) { return r.quemBipou === b; }).length; }) }; }).filter(function (x) { return x.n; });
  var mb = conta('baseBipou', R);
  var bipadores = Object.keys(mb).map(function (k) { return { base: k, n: mb[k] }; }).sort(function (a, b) { return b.n - a.n || a.base.localeCompare(b.base, 'pt-BR'); });
  ranking.forEach(function (g) { g.comoRemetente = R.filter(function (r) { return r.reclamante === g.base && r.papelReclamante === PAPEIS[0]; }).length; });
  var contaPz = function (q) { return { n: q.length, ok: q.filter(function (r) { return r.prazo === PZ.ok; }).length, no: q.filter(function (r) { return r.prazo === PZ.no; }).length, na: q.filter(function (r) { return r.prazo === PZ.na; }).length }; };
  ranking.forEach(function (g) { var c = contaPz(R.filter(function (r) { return r.reclamante === g.base; })); g.pzOk = c.ok; g.pzNo = c.no; g.pzNa = c.na; });
  var prazoGeral = contaPz(R);
  var prazoPorTrecho = [['CGE', 'Bipe feito pelo CGE (nós)'], ['Destino', 'Bipe feito pela base depois do CGE'], ['', 'Ninguém bipou avaria']].map(function (t) { var c = contaPz(R.filter(function (r) { return r.prazoTrecho === t[0]; })); c.trecho = t[0]; c.nome = t[1]; return c; }).filter(function (c) { return c.n; });
  var prazoPorBipador = bipadores.map(function (b) { var c = contaPz(R.filter(function (r) { return r.baseBipou === b.base; })); c.base = b.base; return c; });
  var casos = {}; R.forEach(function (r) { casos[r.caso] = (casos[r.caso] || 0) + 1; });
  return { n: R.length, valor: valorTotal, prazoGeral: prazoGeral, prazoPorTrecho: prazoPorTrecho, prazoPorBipador: prazoPorBipador, cruzamento: cruz, bipadores: bipadores, ranking: ranking, porDia: porDia, fechamentos: fechamentos, turnos: turnos,
    casos: Object.keys(casos).map(function (k) { return { caso: k, n: casos[k] }; }).sort(function (a, b) { return b.n - a.n; }),
    gapCGE: gapResumo(R, 'gapCGE'), gapDestino: gapResumo(R, 'gapDestino'), gapChegadaDestino: gapResumo(R, 'gapChegadaDestino'),
    declaracoes02h: R.filter(function (r) { var d = hora(r.declaracao); return d && d.getUTCHours() === 2; }).length,
    expedidos: R.filter(function (r) { return r.saidaCGE; }).length, comRegCGE: R.filter(function (r) { return r.regCGE; }).length, comRegDestino: R.filter(function (r) { return r.regDestino; }).length };
}

/** SEGMENTAÇÃO (regra do usuário): "o que reclamaram contra nós" x "o que o CGE fez". Cada número aparece em um lado só. */
function separar(linhas) {
  var res = resumir(linhas), n = linhas.length;
  var conta = function (q) { return { n: q.length, ok: q.filter(function (r) { return r.prazo === PZ.ok; }).length, no: q.filter(function (r) { return r.prazo === PZ.no; }).length, na: q.filter(function (r) { return r.prazo === PZ.na; }).length }; };
  var grupo = function (campo) {
    var m = {}; linhas.forEach(function (r) { var k = r[campo] || '(sem informação)'; var g = m[k] || (m[k] = { nome: k, n: 0, valor: 0 }); g.n++; g.valor += r.valor; });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.n - a.n || b.valor - a.valor || a.nome.localeCompare(b.nome, 'pt-BR'); });
  };
  // ----- contra nós -----
  var ranking = res.ranking.map(function (g) {
    var papeis = {}; linhas.forEach(function (r) { if (r.reclamante === g.base) papeis[r.papelReclamante] = (papeis[r.papelReclamante] || 0) + 1; });
    var P = Object.keys(papeis).sort(function (a, b) { return papeis[b] - papeis[a]; });
    return { pos: g.pos, base: g.base, n: g.n, pct: g.pct, acum: g.acum, valor: g.valor, papelPrincipal: P[0] || '', papel: (P[0] || '—') + (P.length > 1 ? ' (e outros)' : '') };
  });
  // TEMPOS (do deslacre ao registro da avaria no trecho de quem registrou primeiro)
  var tempos = function (q) {
    var v = q.map(function (r) { return r.prazoHoras; }).filter(function (x) { return x != null; });
    var todos = q.map(function (r) { return r.prazoTempo; }).filter(function (x) { return x != null; });
    return { exatos: v.length, teto: todos.length ? Math.max.apply(null, todos) : null, firmes: q.filter(function (r) { return r.prazo !== PZ.na && r.prazoFirme; }).length, naoFirmes: q.filter(function (r) { return !r.prazoFirme; }).length, medidos: v.length, mediana: mediana(v), menor: v.length ? Math.min.apply(null, v) : null, maior: v.length ? Math.max.apply(null, v) : null };
  };
  var lista = function (q, noCGE) {
    return q.map(function (r) { return { r: r, remessa: r.remessa, base: r.baseBipou, deslacre: noCGE ? r.deslacreCGE : r.deslacreDestino, recebimento: noCGE ? r.recebCGE : r.recebDestino, enviado: r.saidaCGE, abriu: r.reclamante, cedo: r.prazoCedo, ate: r.prazoReceb, meio: noCGE ? '' : r.basesNoMeio, tempo: r.prazoTempo, tipo: r.prazoTipo, como: r.prazoObs, registro: noCGE ? r.regCGE : r.regDestino, turno: noCGE ? r.turnoRegCGE : r.turnoRegDestino, horas: r.prazoHoras, prazo: r.prazo }; })
      .sort(function (a, b) { return (b.tempo == null ? -1 : b.tempo) - (a.tempo == null ? -1 : a.tempo) || a.remessa.localeCompare(b.remessa); });
  };
  // avaria bipada por OUTRA base (o produto já tinha saído do CGE)
  var dePorFora = linhas.filter(function (r) { return r.prazoTrecho === 'Destino'; }), mb = {};
  dePorFora.forEach(function (r) { (mb[r.baseBipou] || (mb[r.baseBipou] = [])).push(r); });
  var outras = Object.keys(mb).map(function (k) { var c = conta(mb[k]); c.base = k; c.tempos = tempos(mb[k]); return c; }).sort(function (a, b) { return b.n - a.n || a.base.localeCompare(b.base, 'pt-BR'); });
  // ----- o que o CGE fez -----
  var nossos = linhas.filter(function (r) { return r.prazoTrecho === 'CGE'; });
  var porTurno = ['T3', 'T1', 'T2'].map(function (t) { var c = conta(nossos.filter(function (r) { return r.turnoRegCGE === t; })); c.turno = t; c.tempos = tempos(nossos.filter(function (r) { return r.turnoRegCGE === t; })); return c; });
  var fechamentos = Array.from(new Set(linhas.map(function (r) { return r.fechamento.slice(0, 10); }))).sort(), varios = fechamentos.length > 1, mm = {};
  linhas.forEach(function (r) {
    if (!r.diaCGE) return; var f = r.fechamento.slice(0, 10), k = (varios ? f + '|' : '') + r.diaCGE;
    var g = mm[k] || (mm[k] = { chave: k, fech: f, dia: r.diaCGE, T1: 0, T2: 0, T3: 0, n: 0, valor: 0 }); g.n++; g.valor += r.valor; if (r.turnoCGE) g[r.turnoCGE]++;
  });
  var matriz = Object.keys(mm).sort().map(function (k) { return mm[k]; });
  var expedidos = linhas.filter(function (r) { return r.regCGE && r.saidaCGE && r.regCGE < r.saidaCGE; }).sort(function (a, b) { return a.saidaCGE.localeCompare(b.saidaCGE); });
  return {
    n: n, valor: res.valor,
    // A CONTA QUE FECHA: cada reclamação cai em um único grupo, pelo PRIMEIRO bipe de avaria
    conta: [{ chave: 'CGE', nome: 'O CGE bipou a avaria primeiro (nós)', n: nossos.length, onde: 'aba O que o CGE fez' }, { chave: 'Destino', nome: 'Outra base bipou a avaria primeiro', n: dePorFora.length, onde: 'nesta aba, logo abaixo' }, { chave: '', nome: 'Ninguém bipou avaria', n: n - nossos.length - dePorFora.length, onde: 'não há tempo para medir' }],
    contra: { ranking: ranking, outras: outras, outrasTotal: conta(dePorFora), tempos: tempos(dePorFora), lista: lista(dePorFora, false), faixas: gapResumo(dePorFora, 'prazoHoras').faixas, tambemDepois: nossos.filter(function (r) { return r.regDestino; }).length, local: grupo('local'), tipo: grupo('tipo') },
    nos: { prazo: conta(nossos), porTurno: porTurno, gap: gapResumo(nossos, 'prazoHoras'), tempos: tempos(nossos), lista: lista(nossos, true), matriz: matriz, variosFechamentos: varios, expedidos: expedidos, declaracoes02h: res.declaracoes02h }
  };
}

module.exports = { janela: janela, separar: separar, PZ: PZ,prazo6: prazo6, PAPEIS: PAPEIS, BIPOU: BIPOU, rastrear: rastrear, resumir: resumir,pernas: pernas, turno: turno, hora: hora, semChines: semChines, ehAvaria: ehAvaria, PRAZO_H: PRAZO_H };
