'use strict';
/* CAUSAS DO ATRASO do registro de avaria, pacote a pacote. Conta pura, vinda do módulo de Avarias da operação, com os turnos do sistema (06h, 13h, 22h).
   O JMS não grava o motivo de nenhuma demora. O que dá para provar é ONDE o tempo passou, pelos horários da viagem em que o pacote chegou e pelos bipes dele:
     chegada do veículo -> deslacre -> início da descarga -> bipe do pacote -> registro da avaria
   As 6 h contam do deslacre; a espera antes dele aparece como etapa, marcada "fora das 6h". Início da descarga = 1º bipe da viagem na base a partir do deslacre (o campo do JMS traz bipes soltos de horas antes). */
// a partir de quantos minutos cada situação entra na lista do que contribuiu
var LIM = { loteMin: 5, loteN: 5, atrasoSaida: 30, atrasoChegada: 30, esperaDeslacre: 60, doca: 30, fila: 120, interno: 120, semLeitura: 120 };
var ETAPAS = {
  veiculo: 'Veículo parado antes do deslacre',
  doca: 'Espera para começar a descarga',
  fila: 'Fila dentro da descarga do veículo',
  interno: 'Processo interno (do bipe do pacote ao registro)',
  descarga: 'Descarga (do deslacre ao bipe do pacote)'
};
var GRUPOS = ['Caminhão', 'Descarga', 'Processo interno', 'Passagem pelo CGE', 'Dados do JMS'];

var txt = function (v) { return v === null || v === undefined ? '' : String(v).trim(); };
function hora(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(txt(s));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null;
}
/** minutos de a até b (negativo quando b vem antes); null sem um dos horários */
function minutos(a, b) { var x = hora(a), y = hora(b); return x === null || y === null ? null : Math.round((y - x) / 60000); }
function dur(m) { if (m === null || m === undefined) return '—'; var a = Math.abs(m); return (m < 0 ? '−' : '') + (a < 60 ? a + ' min' : Math.floor(a / 60) + 'h' + (a % 60 < 10 ? '0' : '') + (a % 60)); }
function dh(s) { return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(txt(s)) ? s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16) : '—'; }
var nBR = function (v) { return Number(v || 0).toLocaleString('pt-BR'); };
function turno(s) { var h = hora(s); if (h === null) return ''; var d = new Date(h), mm = d.getUTCHours() * 60 + d.getUTCMinutes(); return mm >= 360 && mm < 780 ? 'T1' : mm >= 780 && mm < 1320 ? 'T2' : 'T3'; }
/** quantas viradas de turno (06h, 13h, 22h) há entre dois horários */
function trocasDeTurno(a, b) {
  var x = hora(a), y = hora(b); if (x === null || y === null || y <= x) return 0;
  var n = 0, d0 = Math.floor(x / 864e5) * 864e5;
  for (var d = d0; d <= y; d += 864e5) [6, 13, 22].forEach(function (h) { var t = d + h * 36e5; if (t > x && t <= y) n++; });
  return n;
}

/** tempos = horários do 1º bipe de cada pacote da viagem na base, em ordem; null = a lista não pôde ser lida */
function inicioDescarga(tempos, deslacre, falha) {
  var o = { inicio: '', nota: '', pacotes: tempos ? tempos.length : 0, antes: 0, fim95: '', durMin: null };
  if (!txt(deslacre)) { o.nota = 'sem horário de deslacre no JMS'; return o; }
  if (!tempos) { o.nota = falha || 'a lista de bipes de descarga não foi lida'; return o; }
  if (!tempos.length) { o.nota = 'a viagem não tem bipe de descarga nesta base'; return o; }
  var dep = tempos.filter(function (t) { return t >= deslacre; });
  o.antes = tempos.length - dep.length;
  if (o.antes * 2 >= tempos.length) { o.nota = 'o deslacre foi registrado depois de ' + nBR(o.antes) + ' dos ' + nBR(tempos.length) + ' bipes: não dá para medir'; return o; }
  o.inicio = dep[0]; o.fim95 = dep[Math.ceil(dep.length * 0.95) - 1]; o.durMin = minutos(deslacre, dep[0]);
  return o;
}
/** parte do veículo já bipada antes deste pacote (0 a 1), contando do deslacre */
function fatiaAntes(tempos, deslacre, recebido) {
  if (!tempos || !txt(deslacre) || !txt(recebido)) return null;
  var dep = 0, antes = 0;
  tempos.forEach(function (t) { if (t >= deslacre) { dep++; if (t < recebido) antes++; } });
  return dep ? antes / dep : null;
}

/** r = linha do rastreio (avrastreio.rastrear) já com r.veicCGE e r.veicDest */
function analisar(r) {
  var destino = r.prazoTrecho === 'Destino', temReg = !!r.baseBipou;
  var V = (destino ? r.veicDest : r.veicCGE) || {};
  var viagem = destino ? r.destinoViagem : r.viagemRecebCGE;
  var deslacre = destino ? r.deslacreDestino : r.deslacreCGE;
  var chegada = destino ? r.chegadaDestino : r.chegadaVeiculoCGE;
  var receb = destino ? r.recebDestino : r.recebCGE;
  var reg = !temReg ? '' : destino ? r.regDestino : r.regCGE;
  var base = destino ? r.baseDestino : 'CGE';
  var F = [], etapas = [];
  var fator = function (grupo, tipo, texto, min) { F.push({ grupo: grupo, tipo: tipo, texto: texto, min: min === undefined ? null : min }); };
  var etapa = function (chave, de, ate, conta) {
    var m = minutos(de, ate);
    etapas.push({ chave: chave, nome: ETAPAS[chave], de: txt(de), ate: txt(ate), min: m !== null && m >= 0 ? m : null, invertida: m !== null && m < 0, conta: conta });
    return m;
  };
  var inicio = V.inicio || '';

  etapa('veiculo', chegada, deslacre, false);
  var recVale = reg && receb && receb > reg ? '' : receb;
  // início da descarga depois do bipe do pacote só acontece com horários que não batem: nesse caso a descarga vira uma etapa só
  var inicioVale = inicio && (!recVale || inicio <= recVale) ? inicio : '';
  if (inicioVale || !deslacre || !recVale) { etapa('doca', deslacre, inicioVale, true); etapa('fila', inicioVale, recVale, true); }
  else etapa('descarga', deslacre, recVale, true);
  if (temReg) etapa('interno', recVale, reg, true);
  var E = {}; etapas.forEach(function (e) { E[e.chave] = e; });
  var total = minutos(deslacre, reg);

  // ----- caminhão -----
  var x = minutos(V.saidaPrevista, V.saidaReal);
  if (x !== null && x >= LIM.atrasoSaida) fator('Caminhão', 'Caminhão saiu atrasado da origem', 'Caminhão saiu da origem ' + dur(x) + ' depois do previsto (previsto ' + dh(V.saidaPrevista) + ', saiu ' + dh(V.saidaReal) + ')', x);
  x = minutos(V.chegadaPrevista, chegada);
  if (x !== null && x >= LIM.atrasoChegada) fator('Caminhão', 'Caminhão chegou atrasado', 'Caminhão chegou ' + dur(x) + ' depois do previsto (previsto ' + dh(V.chegadaPrevista) + ', chegou ' + dh(chegada) + ', turno ' + turno(chegada) + ')', x);
  if (E.veiculo.min !== null && E.veiculo.min >= LIM.esperaDeslacre) fator('Caminhão', 'Caminhão esperou para ser deslacrado', 'Caminhão esperou ' + dur(E.veiculo.min) + ' da chegada até o deslacre (não conta nas 6h)', E.veiculo.min);
  if (!destino && r.cargaCGE === '' && r.vindaViagem && r.viagemRecebCGE && r.viagemCGEDoRecebimento && r.vindaViagem !== r.viagemRecebCGE)
    fator('Caminhão', 'Pacote não veio na viagem em que foi carregado', 'Pacote carregado para o CGE na viagem ' + r.vindaViagem + ' (' + dh(r.vindaExpedicao) + ') só foi recebido na viagem ' + r.viagemRecebCGE, minutos(r.vindaExpedicao, r.recebCGE));

  // ----- descarga -----
  var docaMin = E.doca ? E.doca.min : null;
  if (docaMin !== null && docaMin >= LIM.doca) fator('Descarga', 'Descarga demorou para começar', 'Descarga começou ' + dur(docaMin) + ' depois do deslacre', docaMin);
  var filaE = E.fila && E.fila.min !== null ? E.fila : E.descarga && E.descarga.min !== null ? E.descarga : null;
  if (filaE && filaE.min >= LIM.fila) {
    var det = [];
    if (V.pacotes) det.push('veículo com ' + nBR(V.pacotes) + ' pacotes bipados');
    if (V.fatiaAntes !== null && V.fatiaAntes !== undefined) det.push(Math.round(V.fatiaAntes * 100) + '% deles bipados antes deste');
    if (inicio && V.fim95) det.push('95% do veículo em ' + dur(minutos(inicio, V.fim95)));
    fator('Descarga', 'Pacote demorou a ser bipado na descarga', 'Pacote só foi bipado ' + dur(filaE.min) + (filaE.chave === 'fila' ? ' depois do início da descarga' : ' depois do deslacre') + (det.length ? ' (' + det.join(' · ') + ')' : ''), filaE.min);
  }

  // ----- processo interno (entre o bipe de recebimento e o registro) -----
  if (temReg && E.interno && E.interno.min !== null) {
    var noTrecho = (r.passos || []).filter(function (p) { return (destino ? txt(p.base).toUpperCase() === txt(r.baseDestino).toUpperCase() : p.cge) && p.data >= recVale && p.data <= reg; });
    if (E.interno.min >= LIM.interno) fator('Processo interno', 'Demora entre o recebimento e o registro', 'Registro feito ' + dur(E.interno.min) + ' depois do bipe de recebimento do pacote', E.interno.min);
    var maior = null;
    for (var i = 1; i < noTrecho.length; i++) { var g = minutos(noTrecho[i - 1].data, noTrecho[i].data); if (!maior || g > maior.min) maior = { min: g, a: noTrecho[i - 1], b: noTrecho[i] }; }
    if (maior && maior.min >= LIM.semLeitura) fator('Processo interno', 'Pacote ficou parado sem leitura', 'Ficou ' + dur(maior.min) + ' sem nenhuma leitura na base, entre “' + maior.a.tipo + '” (' + dh(maior.a.data) + ') e “' + maior.b.tipo + '” (' + dh(maior.b.data) + ')', maior.min);
    var trocas = trocasDeTurno(recVale, reg);
    if (trocas) fator('Processo interno', 'Passou de um turno para outro', 'Atravessou ' + trocas + (trocas > 1 ? ' trocas' : ' troca') + ' de turno: recebido no ' + turno(recVale) + ' e registrado no ' + turno(reg), null);
    var outros = noTrecho.filter(function (p) { return p.problema && p.data < reg && !/avaria|descarte|violad|danific|quebrad/i.test(p.problema); });
    if (outros.length) fator('Processo interno', 'Outro problema bipado antes da avaria', 'Antes do registro de avaria o pacote foi bipado com outro problema: ' + outros.map(function (p) { return p.problema + ' (' + dh(p.data) + ')'; }).join('; '), minutos(outros[0].data, reg));
  }
  if (temReg && !destino && r.saidaCGE && r.regCGE > r.saidaCGE) fator('Processo interno', 'Registrado depois de expedir', 'O CGE só registrou a avaria depois do bipe de expedição (' + dh(r.saidaCGE) + ')', minutos(r.saidaCGE, r.regCGE));
  if (temReg && !destino && r.saidaCGE && r.regCGE < r.saidaCGE) fator('Processo interno', 'Expedido mesmo com avaria bipada', 'Depois do registro da avaria o pacote ainda foi expedido (' + dh(r.saidaCGE) + ' para ' + r.proximaBase + ')', null);

  // ----- passagem pelo CGE quando quem registrou foi outra base -----
  if (destino) {
    var noCGE = minutos(r.recebCGE, r.saidaCGE);
    fator('Passagem pelo CGE', 'Saiu do CGE sem registro de avaria', 'Passou pelo CGE sem registro de avaria' + (noCGE !== null && noCGE >= 0 ? ': recebido ' + dh(r.recebCGE) + ', expedido ' + dh(r.saidaCGE) + ' (' + dur(noCGE) + ' na base)' : '') + (r.turnoSaida ? ' · expedição no ' + r.turnoSaida : ''), noCGE !== null && noCGE >= 0 ? noCGE : null);
    var cg = r.veicCGE || {};
    if (cg.durMin !== null && cg.durMin !== undefined && cg.durMin >= LIM.doca) fator('Passagem pelo CGE', 'Descarga no CGE demorou para começar', 'No CGE a descarga da viagem ' + r.viagemRecebCGE + ' começou ' + dur(cg.durMin) + ' depois do deslacre', cg.durMin);
    if (r.basesNoMeio) fator('Caminhão', 'Passou por outras bases antes do destino', 'Entre o CGE e a base que registrou, passou por ' + r.basesNoMeio, null);
  }

  // ----- o que faltou no JMS (explica o que não dá para medir) -----
  var falta = function (t) { fator('Dados do JMS', 'Falta informação no JMS', t, null); };
  if (!viagem) falta('O bipe de recebimento não informa o ID da viagem' + (base === 'CGE' ? ' no CGE' : ' na base de destino'));
  else {
    if (!chegada) falta('A viagem ' + viagem + ' não tem horário de chegada na parada');
    if (!deslacre) falta('A viagem ' + viagem + ' não tem horário de deslacre na parada' + (destino ? (r.notaDeslacreDestino ? ' (' + r.notaDeslacreDestino + ')' : '') : (r.notaDeslacreCGE ? ' (' + r.notaDeslacreCGE + ')' : '')));
    else if (!inicio) falta('Início da descarga não medido: ' + (V.nota || 'sem informação'));
    if (inicio && !inicioVale) falta('O bipe do pacote (' + dh(recVale) + ') é anterior ao início da descarga contado do deslacre (' + dh(inicio) + ')');
  }
  if (!receb) falta('O pacote não tem bipe de recebimento ' + (destino ? 'na base de destino' : 'no CGE'));
  else if (reg && receb > reg) falta('O registro da avaria é anterior ao bipe de recebimento do pacote');
  else if (deslacre && receb < deslacre) falta('O pacote foi bipado (' + dh(receb) + ') antes do deslacre (' + dh(deslacre) + ')');
  if (reg && deslacre && reg < deslacre) falta('O registro da avaria é anterior ao deslacre');

  // ----- causa principal: a etapa que mais consumiu o tempo que conta nas 6h -----
  var contam = etapas.filter(function (e) { return e.conta && e.min !== null; });
  var maiorE = contam.slice().sort(function (a, b) { return b.min - a.min; })[0] || null;
  var completo = temReg && total !== null && total >= 0 && etapas.filter(function (e) { return e.conta; }).every(function (e) { return e.min !== null; });
  var sozinha = contam.filter(function (e) { return e.min > 360; })[0] || null;
  var principal = { chave: '', nome: '', min: null, pct: null };
  var situacao = !temReg ? 'sem registro' : r.prazo === 'NÃO RESPEITOU' ? 'atrasado' : r.prazo === 'RESPEITOU' ? 'no prazo' : 'sem medição';
  var usar = completo ? maiorE : sozinha;
  if (situacao === 'sem registro') principal.nome = 'Ninguém bipou avaria: não há registro para medir';
  else if (situacao === 'no prazo') principal = maiorE && completo ? { chave: maiorE.chave, nome: maiorE.nome, min: maiorE.min, pct: total > 0 ? maiorE.min / total : null } : { chave: '', nome: 'Registrado no prazo', min: null, pct: null };
  else if (usar) principal = { chave: usar.chave, nome: usar.nome, min: usar.min, pct: total > 0 ? usar.min / total : null };
  else principal.nome = 'Não dá para apontar: falta horário no JMS';

  // em que momento do fluxo a base fez o registro: a leitura imediatamente anterior a ele
  var antesReg = '';
  if (reg) (r.passos || []).forEach(function (p) { if ((destino ? txt(p.base).toUpperCase() === txt(r.baseDestino).toUpperCase() : p.cge) && p.data < reg && !p.problema) antesReg = p.tipo; });
  var ateBipe = minutos(deslacre, receb);
  var temM = function (k) { return !!(E[k] && E[k].min !== null); };
  var medivel = { 'Caminhão saiu atrasado da origem': minutos(V.saidaPrevista, V.saidaReal) !== null, 'Caminhão chegou atrasado': minutos(V.chegadaPrevista, chegada) !== null, 'Caminhão esperou para ser deslacrado': temM('veiculo'),
    'Descarga demorou para começar': V.durMin !== null && V.durMin !== undefined, 'Pacote demorou a ser bipado na descarga': ateBipeVale(), 'Demora entre o recebimento e o registro': temM('interno'), 'Pacote ficou parado sem leitura': temM('interno'), 'Passou de um turno para outro': temM('interno') };
  function ateBipeVale() { var m = minutos(deslacre, receb); return m !== null && m >= 0 && !(reg && receb > reg); }
  var resumo = principal.chave ? (situacao === 'no prazo' ? 'No prazo · maior etapa: ' : '') + principal.nome + ': ' + dur(principal.min) + (principal.pct !== null && completo ? ' de ' + dur(total) + ' (' + Math.round(principal.pct * 100) + '%)' : '') : principal.nome;
  return { situacao: situacao, trecho: temReg ? (destino ? 'Destino' : 'CGE') : '', base: base, viagem: viagem || '', chegada: txt(chegada), deslacre: txt(deslacre), inicio: inicio, notaInicio: V.nota || '',
    recebido: txt(receb), registro: reg, totalMin: total, medivel: medivel, difChegadaMin: minutos(V.chegadaPrevista, chegada), difSaidaMin: minutos(V.saidaPrevista, V.saidaReal), lote: 0, antesDoRegistro: antesReg, ateBipeMin: ateBipe !== null && ateBipe >= 0 && !(reg && receb > reg) ? ateBipe : null, iniMin: V.durMin === undefined ? null : V.durMin, pacotesVeiculo: V.pacotes || null, fatiaAntes: V.fatiaAntes === undefined ? null : V.fatiaAntes,
    turnoDeslacre: turno(deslacre), turnoRegistro: turno(reg), completo: completo, etapas: etapas, principal: principal, resumo: resumo,
    fatores: F.sort(function (a, b) { return GRUPOS.indexOf(a.grupo) - GRUPOS.indexOf(b.grupo); }) };
}

/** REGISTRO EM LOTE: 5 ou mais avarias da mesma base registradas com menos de 5 min entre uma e outra.
 *  Só entram os produtos reclamados, então o lote real pode ter sido maior. Precisa de todos os pacotes juntos. */
function marcarLotes(linhas) {
  var porBase = {};
  linhas.forEach(function (r) { var c = r.causas; if (c && c.registro) (porBase[c.base] || (porBase[c.base] = [])).push(r); });
  Object.keys(porBase).forEach(function (b) {
    var L = porBase[b].sort(function (x, y) { return x.causas.registro.localeCompare(y.causas.registro); }), ini = 0;
    for (var i = 1; i <= L.length; i++) {
      if (i < L.length && minutos(L[i - 1].causas.registro, L[i].causas.registro) <= LIM.loteMin) continue;
      var bloco = L.slice(ini, i); ini = i;
      if (bloco.length < LIM.loteN) continue;
      bloco.forEach(function (r) {
        if (r.causas.lote) return;
        r.causas.lote = bloco.length;
        r.causas.fatores.push({ grupo: 'Processo interno', tipo: 'Registrado em lote', min: null, texto: 'Registro feito num lote de ' + bloco.length + ' avarias reclamadas, registradas em sequência (' + dh(bloco[0].causas.registro) + ' a ' + dh(bloco[bloco.length - 1].causas.registro) + ')' });
        r.causas.fatores.sort(function (x, y) { return GRUPOS.indexOf(x.grupo) - GRUPOS.indexOf(y.grupo); });
      });
    }
  });
  return linhas;
}

var minDe = function (c, chave) { var e = c.etapas.filter(function (x) { return x.chave === chave; })[0]; return e ? e.min : null; };
var textoFatores = function (c) { return c.fatores.map(function (f) { return f.grupo + ': ' + f.texto; }).join(' · '); };

/** quadro geral: causa principal dos atrasados (separando CGE de outras bases) e em quantos pacotes cada fator apareceu */
function resumir(linhas) {
  var L = linhas.filter(function (r) { return r.causas; });
  var atras = L.filter(function (r) { return r.causas.situacao === 'atrasado'; });
  var conta = function (chaveDe, lista) { var m = {}; lista.forEach(function (r) { var k = chaveDe(r); (m[k] || (m[k] = { nome: k, n: 0, CGE: 0, Destino: 0 })).n++; if (r.causas.trecho) m[k][r.causas.trecho]++; }); return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.n - a.n || a.nome.localeCompare(b.nome, 'pt-BR'); }); };
  var fm = {};
  L.forEach(function (r) {
    var vistos = {};
    r.causas.fatores.forEach(function (f) {
      var k = f.grupo + '|' + f.tipo; if (vistos[k]) return; vistos[k] = 1;
      var g = fm[k] || (fm[k] = { grupo: f.grupo, tipo: f.tipo, n: 0, atrasados: 0, atrasadosCGE: 0, atrasadosDestino: 0 });
      g.n++; if (r.causas.situacao === 'atrasado') { g.atrasados++; if (r.causas.trecho === 'CGE') g.atrasadosCGE++; else g.atrasadosDestino++; }
    });
  });
  var fatores = Object.keys(fm).map(function (k) { return fm[k]; }).sort(function (a, b) { return GRUPOS.indexOf(a.grupo) - GRUPOS.indexOf(b.grupo) || b.atrasados - a.atrasados || b.n - a.n; });
  var sit = function (s) { return L.filter(function (r) { return r.causas.situacao === s; }).length; };
  var med = function (a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
  var desl = L.map(function (r) { return r.veicCGE && r.veicCGE.durMin; }).filter(function (v) { return v !== null && v !== undefined; });
  return { n: L.length, atrasados: atras.length, noPrazo: sit('no prazo'), semMedicao: sit('sem medição'), semRegistro: sit('sem registro'),
    principais: conta(function (r) { return r.causas.principal.nome; }, atras), fatores: fatores,
    deslIni: { n: desl.length, mediana: med(desl), maior: desl.length ? Math.max.apply(null, desl) : null } };
}

// ----- CGE x OUTRAS BASES: a mesma régua nos dois lados -----
var MEDIDAS = [
  { chave: 'veiculo', nome: 'Caminhão parado: chegada → deslacre', fora: true, de: function (c) { return minDe(c, 'veiculo'); } },
  { chave: 'inicio', nome: 'Deslacre → início da descarga do veículo', de: function (c) { return c.iniMin; } },
  { chave: 'fila', nome: 'Início da descarga → bipe do pacote', de: function (c) { return minDe(c, 'fila'); } },
  { chave: 'ateBipe', nome: 'Deslacre → bipe do pacote (descarga inteira)', parte: 'descarga', de: function (c) { return c.ateBipeMin; } },
  { chave: 'interno', nome: 'Bipe do pacote → registro da avaria (processo interno)', parte: 'interno', de: function (c) { return c.registro ? minDe(c, 'interno') : null; } },
  { chave: 'total', nome: 'Deslacre → registro da avaria (o que conta nas 6h)', total: true, de: function (c) { return c.registro && c.totalMin !== null && c.totalMin >= 0 ? c.totalMin : null; } }
];
var mediana = function (a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
var POUCO = 5; // menos que isso é amostra pequena demais para comparar

function grupoDe(q) {
  var g = { n: q.length, ok: 0, no: 0, na: 0, medidas: {}, fatores: {}, mediveis: {}, momentos: {}, turnos: {}, horas: [], porReceb: {}, emLote: 0, maiorLote: 0, comInterno: 0, mais24h: 0 };
  for (var h = 0; h < 24; h++) g.horas.push(0);
  q.forEach(function (r) {
    var c = r.causas, k = c.situacao === 'no prazo' ? 'ok' : c.situacao === 'atrasado' ? 'no' : 'na'; g[k]++;
    if (c.registro) g.horas[+c.registro.slice(11, 13)]++;
    Object.keys(c.medivel).forEach(function (t) { if (c.medivel[t]) g.mediveis[t] = (g.mediveis[t] || 0) + 1; });
    if (c.lote) { g.emLote++; g.maiorLote = Math.max(g.maiorLote, c.lote); }
    var int = minDe(c, 'interno');
    if (int !== null) {
      g.comInterno++; if (int > 1440) g.mais24h++;
      var tr0 = turno(c.recebido), pr = g.porReceb[tr0] || (g.porReceb[tr0] = { n: 0, ok: 0, no: 0, reg: { T1: 0, T2: 0, T3: 0 }, v: [] });
      pr.n++; if (k !== 'na') pr[k]++; if (c.turnoRegistro) pr.reg[c.turnoRegistro]++; pr.v.push(int);
    }
    var vistos = {}; c.fatores.forEach(function (f) { var id = f.grupo + '|' + f.tipo; if (!vistos[id]) { vistos[id] = 1; g.fatores[id] = (g.fatores[id] || 0) + 1; } });
    var mo = c.antesDoRegistro || '(nenhuma leitura antes do registro na base)'; var m = g.momentos[mo] || (g.momentos[mo] = { n: 0, ok: 0, no: 0 }); m.n++; if (k !== 'na') m[k]++;
    var t = c.turnoRegistro || '—'; var tt = g.turnos[t] || (g.turnos[t] = { n: 0, ok: 0, no: 0, na: 0 }); tt.n++; tt[k]++;
  });
  MEDIDAS.forEach(function (md) {
    var dos = function (l) { var v = l.map(function (r) { return md.de(r.causas); }).filter(function (x) { return x !== null && x !== undefined; }); return { n: v.length, mediana: mediana(v) }; };
    g.medidas[md.chave] = { todos: dos(q), ok: dos(q.filter(function (r) { return r.causas.situacao === 'no prazo'; })), no: dos(q.filter(function (r) { return r.causas.situacao === 'atrasado'; })) };
  });
  Object.keys(g.porReceb).forEach(function (t) { g.porReceb[t].mediana = mediana(g.porReceb[t].v); delete g.porReceb[t].v; });
  var pac = q.map(function (r) { return r.causas.pacotesVeiculo; }).filter(Boolean), fat = q.map(function (r) { return r.causas.fatiaAntes; }).filter(function (x) { return x !== null && x !== undefined; });
  g.pacotesVeiculo = mediana(pac); g.fatiaAntes = fat.length ? mediana(fat.map(function (x) { return Math.round(x * 100); })) : null;
  g.medidos = g.ok + g.no; g.pctOk = g.medidos ? g.ok / g.medidos : null;
  return g;
}

function comparar(linhas) {
  var L = linhas.filter(function (r) { return r.causas && r.causas.trecho; });
  var nos = L.filter(function (r) { return r.causas.trecho === 'CGE'; }), fora = L.filter(function (r) { return r.causas.trecho === 'Destino'; });
  var A = grupoDe(nos), B = grupoDe(fora);
  var linhasMed = MEDIDAS.map(function (md) {
    var a = A.medidas[md.chave].todos, b = B.medidas[md.chave].todos;
    return { chave: md.chave, nome: md.nome, fora: !!md.fora, parte: md.parte || '', total: !!md.total, cge: A.medidas[md.chave], outras: B.medidas[md.chave], dif: a.mediana !== null && b.mediana !== null ? a.mediana - b.mediana : null };
  });
  var fk = {}; Object.keys(A.fatores).concat(Object.keys(B.fatores)).forEach(function (k) { fk[k] = 1; });
  var fatores = Object.keys(fk).filter(function (k) { var gr = k.split('|')[0]; return gr !== 'Passagem pelo CGE'; }).map(function (k) {
    var p = k.split('|'), a = A.fatores[k] || 0, b = B.fatores[k] || 0;
    var temDado = Object.prototype.hasOwnProperty.call((nos[0] || fora[0]).causas.medivel, p[1]);
    var da = temDado ? A.mediveis[p[1]] || 0 : A.n, db = temDado ? B.mediveis[p[1]] || 0 : B.n;
    return { grupo: p[0], tipo: p[1], cge: a, outras: b, deCge: da, deOutras: db, pctCge: da ? a / da : null, pctOutras: db ? b / db : null };
  }).sort(function (x, y) { return ((y.pctCge || 0) - (y.pctOutras || 0)) - ((x.pctCge || 0) - (x.pctOutras || 0)); });
  var bases = {}; fora.forEach(function (r) { (bases[r.causas.base] || (bases[r.causas.base] = [])).push(r); });
  var porBase = Object.keys(bases).map(function (k) { var g = grupoDe(bases[k]); g.base = k; return g; }).sort(function (a, b) { return b.n - a.n || a.base.localeCompare(b.base, 'pt-BR'); });

  // SIMULAÇÃO: trocando UMA parte do CGE pela mediana das outras bases, quantos atrasados do CGE ficariam em até 6h
  var simula = null, bu = B.medidas.ateBipe.todos.mediana, bi = B.medidas.interno.todos.mediana;
  var alvo = nos.filter(function (r) { var c = r.causas; return c.situacao === 'atrasado' && c.ateBipeMin !== null && minDe(c, 'interno') !== null; });
  if (alvo.length && bu !== null && bi !== null) simula = { n: alvo.length, atrasados: A.no, refDescarga: bu, refInterno: bi,
    trocandoDescarga: alvo.filter(function (r) { return Math.min(r.causas.ateBipeMin, bu) + minDe(r.causas, 'interno') <= 360; }).length,
    trocandoInterno: alvo.filter(function (r) { return r.causas.ateBipeMin + Math.min(minDe(r.causas, 'interno'), bi) <= 360; }).length };

  // CONCLUSÕES: só frases tiradas dos números acima
  var C = [], pc = function (x) { return Math.round(x * 100) + '%'; };
  var pequena = A.medidos < POUCO || B.medidos < POUCO;
  if (A.pctOk !== null && B.pctOk !== null) C.push('No prazo de 6h: CGE ' + pc(A.pctOk) + ' (' + A.ok + ' de ' + A.medidos + ' medidos) e outras bases ' + pc(B.pctOk) + ' (' + B.ok + ' de ' + B.medidos + ').' + (A.pctOk >= B.pctOk ? ' Neste período o CGE NÃO ficou atrás das outras bases.' : ''));
  else C.push('Não há registros medidos dos dois lados para comparar o prazo.');
  var partes = linhasMed.filter(function (m) { return m.parte && m.dif !== null; }).sort(function (a, b) { return b.dif - a.dif; });
  if (partes.length) {
    var m0 = partes[0];
    if (m0.dif > 0) C.push('A maior diferença está em “' + m0.nome + '”: mediana de ' + dur(m0.cge.todos.mediana) + ' no CGE contra ' + dur(m0.outras.todos.mediana) + ' nas outras bases (' + dur(m0.dif) + ' a mais).');
    else C.push('Nem na descarga nem no processo interno a mediana do CGE é maior que a das outras bases.');
    if (partes.length > 1) { var m1 = partes[1]; C.push('Na outra parte, “' + m1.nome + '”: ' + dur(m1.cge.todos.mediana) + ' no CGE contra ' + dur(m1.outras.todos.mediana) + ' nas outras (' + (m1.dif > 0 ? dur(m1.dif) + ' a mais' : m1.dif < 0 ? 'o CGE é ' + dur(-m1.dif) + ' mais rápido' : 'igual') + ').'); }
  }
  if (simula) C.push('Simulação nos ' + simula.n + ' atrasados do CGE com todos os horários: só com o processo interno no tempo das outras bases (' + dur(bi) + '), ' + simula.trocandoInterno + (simula.trocandoInterno === 1 ? ' ficaria' : ' ficariam') + ' em até 6h; só com a descarga no tempo delas (' + dur(bu) + '), ' + simula.trocandoDescarga + '.');
  if (A.pacotesVeiculo && B.pacotesVeiculo) C.push('Tamanho do veículo (mediana de pacotes bipados): ' + nBR(A.pacotesVeiculo) + ' no CGE e ' + nBR(B.pacotesVeiculo) + ' nas outras bases.');
  // quando acontece o registro
  var pico = function (g) { var m = 0, i0 = 0; for (var h = 0; h < 24; h++) { var v = g.horas[h] + g.horas[(h + 1) % 24]; if (v > m) { m = v; i0 = h; } } var z = function (h) { return (h < 10 ? '0' : '') + h + 'h'; }; return { n: m, txt: 'das ' + z(i0) + ' às ' + z((i0 + 2) % 24) }; };
  if (A.n && B.n) { var pa = pico(A), pb = pico(B); C.push('Horário em que se registra: o pico do CGE é ' + pa.txt + ' (' + pa.n + ' de ' + A.n + ' registros); o das outras bases é ' + pb.txt + ' (' + pb.n + ' de ' + B.n + ').'); }
  if (A.comInterno) C.push('Mais de 24h entre o bipe de recebimento e o registro: ' + A.mais24h + ' de ' + A.comInterno + ' no CGE e ' + B.mais24h + ' de ' + B.comInterno + ' nas outras bases.');
  if (A.emLote || B.emLote) C.push('Registro em lote (' + LIM.loteN + ' ou mais com até ' + LIM.loteMin + ' min entre um e outro): ' + A.emLote + ' de ' + A.n + ' no CGE' + (A.maiorLote ? ' (maior lote: ' + A.maiorLote + ')' : '') + ' e ' + B.emLote + ' de ' + B.n + ' nas outras bases. É sinal de avaria acumulada para registrar depois.');
  var dif = fatores.filter(function (f) { return f.grupo !== 'Dados do JMS' && f.pctCge !== null && f.pctOutras !== null && f.deCge >= POUCO && f.deOutras >= POUCO && f.pctCge - f.pctOutras >= 0.15 && f.tipo !== 'Registrado em lote'; }).slice(0, 3);
  if (dif.length) C.push('Aparece bem mais no CGE (contando só os pacotes em que dá para medir): ' + dif.map(function (f) { return f.tipo.toLowerCase() + ' (' + f.cge + ' de ' + f.deCge + ', ' + pc(f.pctCge) + ', contra ' + f.outras + ' de ' + f.deOutras + ', ' + pc(f.pctOutras) + ')'; }).join('; ') + '.');
  if (B.medidos && B.pctOk >= 0.95) C.push('Cuidado com os ' + pc(B.pctOk) + ' das outras bases: aqui só entram produtos cuja reclamação ficou contra o CGE. Um registro atrasado de outra base pode nem gerar reclamação contra o CGE, então esse número não é o desempenho geral delas.');
  if (pequena) C.push('Atenção: um dos lados tem menos de ' + POUCO + ' registros medidos; é pouco para tirar conclusão.');
  return { cge: A, outras: B, medidas: linhasMed, fatores: fatores, porBase: porBase, simula: simula, conclusoes: C, amostraPequena: pequena };
}

module.exports = { marcarLotes: marcarLotes, comparar: comparar, MEDIDAS: MEDIDAS, LIM: LIM, ETAPAS: ETAPAS, GRUPOS: GRUPOS, analisar: analisar, resumir: resumir, inicioDescarga: inicioDescarga, fatiaAntes: fatiaAntes,
  minutos: minutos, dur: dur, minDe: minDe, textoFatores: textoFatores, trocasDeTurno: trocasDeTurno };
