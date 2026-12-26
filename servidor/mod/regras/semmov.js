'use strict';
/* SEM MOVIMENTO, conclusão pacote a pacote. Conta pura, vinda do módulo SemMov da operação, com os turnos do sistema (06h, 13h, 22h). Cruza o histórico de bipes de cada remessa em quatro perguntas:
     1) alguém declarou envio para o CGE? (base, viagem, saca)
     2) o CGE leu o pacote FISICAMENTE? (bipe problemático NÃO é leitura física)
     3) existe o bipe problemático "expedida, mas não chegou"? quem fez?
     4) o que aconteceu depois?
   e responde: com quem está a bola, o que foi cruzado, o que isso significa e o que fazer. Bipe prova o registro no sistema, não onde a caixa está: por isso toda ação manda conferir o que precisa. */
const txt = v => (v === null || v === undefined ? '' : String(v).trim());
const up = v => txt(v).toUpperCase().replace(/\s+/g, ' ');
const ms = s => { const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(txt(s)); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) : null; };
const dh = s => (ms(s) === null ? '—' : s.slice(8, 10) + '/' + s.slice(5, 7) + ' ' + s.slice(11, 16));
const turno = s => { if (ms(s) === null) return ''; const h = +s.slice(11, 13); return h >= 6 && h < 13 ? 'T1' : h >= 13 && h < 22 ? 'T2' : 'T3'; };
const tipo = x => txt(x.scanType).replace(/^[^/]*\/\s*/, '');
const ehProblema = x => /problem|问题/i.test(txt(x.scanType));
const ehNaoChegou = x => ehProblema(x) && /expedida.{0,8}n[aã]o.{0,8}chegou|有发未到/i.test((txt(x.difficultType) + ' ' + txt(x.difficultDescription)).replace(/\./g, ' '));
const ehSaida = x => /expedi[çc]|carregamento|hand over/i.test(txt(x.scanType)) && !ehProblema(x) && !/n[aã]o expedido/i.test(txt(x.scanType));
const nomeProblema = x => txt(x.difficultType).replace(/\./g, ' ').replace(/[　-鿿＀-￯]+C?/g, '').trim() || 'sem tipo';
const duracao = h => (h === null || h === undefined ? '—' : h < 1 ? 'menos de 1 h' : h < 48 ? Math.round(h) + ' h' : Math.floor(h / 24) + ' dias');
const PRAZO_TRANSITO_H = 48;

// ---------- grupos: de quem é a bola ----------
const GRUPOS = [
  { id: 'conosco', nome: 'Está com a gente: recebemos e não saiu', curto: 'Com a gente', cor: '#C8102E', explica: 'Há leitura física no CGE (chegada, descarga, saca...) e nenhum bipe de saída depois. É responsabilidade nossa: localizar e expedir ou tratar.' },
  { id: 'contradiz', nome: 'Declaramos "não chegou", mas nossos próprios bipes dizem que chegou', curto: 'Nossa marca é contrariada', cor: '#8B0A1F', explica: 'Fizemos o bipe de pacote problemático "expedida, mas não chegou" e existe leitura física do CGE antes ou depois dele. Do jeito que está, a marca não se sustenta contra a base que enviou.' },
  { id: 'sustenta', nome: 'Declaramos "não chegou" e os bipes sustentam', curto: 'Não chegou (sustentado)', cor: '#2563EB', explica: 'Fizemos o bipe de pacote problemático e não existe nenhuma leitura física do CGE neste envio. É o que dá para cobrar de quem declarou que mandou.' },
  { id: 'marcar', nome: 'Dizem que está vindo para nós: nunca lemos e ainda NÃO marcamos', curto: 'Falta marcar ou localizar', cor: '#B45309', explica: 'Uma base declarou o envio, não há leitura nossa nem o nosso bipe problemático, e já passou do tempo (mais de 48 h, ou o JMS já avisa). No sistema continua parecendo nosso: localizar e, se não chegou, registrar "expedida, mas não chegou".' },
  { id: 'transito', nome: 'A caminho de nós (envio recente)', curto: 'A caminho', cor: '#0369A1', explica: 'Outra base declarou o envio há 48 h ou menos, ainda não lemos e o JMS não avisa atraso. Dentro do tempo de viagem considerado.' },
  { id: 'expedimos', nome: 'Saímos com ele: falta o destino ler', curto: 'Expedido por nós', cor: '#7C4DFF', explica: 'O último registro é a nossa saída (carregamento/expedição). Temos o bipe de envio; o destino não registrou nada depois. Cobrar a leitura no destino.' },
  { id: 'fora', nome: 'Já não está conosco', curto: 'Fora do CGE', cor: '#15803D', explica: 'Outra base leu o pacote depois, ou ele nunca foi assunto do CGE. Não é pendência nossa de piso (veja o motivo de cada um).' },
  { id: 'semdado', nome: 'Sem conclusão', curto: 'Sem conclusão', cor: '#5F6E7C', explica: 'O JMS não devolveu histórico, a consulta falhou ou os bipes não permitem afirmar nada.' }
];
const G = {}; GRUPOS.forEach(g => { G[g.id] = g; });
const C = (grupo, titulo, significa, fazer, certeza) => ({ grupo, titulo, significa, fazer, certeza: certeza || 'Comprovado pelos bipes' });
const CASOS = {
  R_DESCARGA: C('conosco', 'Descarregado aqui e parado', 'Lemos a chegada/descarga e não há saca, carregamento nem expedição depois.', 'Localizar no piso, separar e expedir.'),
  R_LOTE: C('conosco', 'Ensacado aqui e não carregado', 'O pacote entrou em saca no CGE e não há carregamento depois.', 'Localizar a saca e embarcar na próxima saída da rota.'),
  R_OUTRO: C('conosco', 'Lido aqui e parado em outra etapa', 'A última leitura física é do CGE e não é uma saída.', 'Conferir a etapa e dar sequência.'),
  R_PROBLEMA: C('conosco', 'Recebido e retido com pacote problemático', 'Lemos o pacote e depois registramos um problema (que não é "não chegou"). Continua conosco.', 'Tratar o problema registrado e retomar o fluxo.'),
  O_COM_A_GENTE: C('conosco', 'Outra base marcou "não chegou" e o pacote está lido aqui, sem saída', 'Dizem que não receberam e os bipes mostram que ele não saiu do CGE.', 'Expedir (ou explicar a retenção) e responder à base que marcou.'),
  N_CONTRADITA: C('contradiz', 'Lemos o pacote e DEPOIS marcamos "não chegou"', 'Existe leitura física do CGE neste envio antes do nosso bipe de "não chegou".', 'Conferir o pacote e a leitura anterior. Se está aqui, desfazer a divergência e expedir; se a leitura foi feita sem o pacote, corrigir o processo de bipe.'),
  N_CHEGOU_DEPOIS: C('contradiz', 'Marcamos "não chegou" e depois lemos o pacote aqui', 'Depois do nosso bipe de "não chegou" houve leitura física no CGE e ele não saiu. Está conosco.', 'Dar sequência (expedir) e baixar a divergência: a marca ficou velha.'),
  N_SUSTENTADA: C('sustenta', 'Remetente declarou o envio e nunca lemos', 'Há bipe de saída de outra base para o CGE, nenhuma leitura física nossa e o nosso bipe de "não chegou".', 'Cobrar a base remetente com a viagem, a saca e o horário do envio.'),
  N_SEM_ENVIO: C('sustenta', 'Marcamos "não chegou" e não achamos bipe de envio para nós', 'Não há leitura nossa nem saída de outra base apontando o CGE no histórico lido.', 'Conferir qual base deveria ter enviado: sem bipe de envio não há quem cobrar só pelo histórico.', 'Indício'),
  C_ATRASADO: C('marcar', 'Enviado há mais de 48 h, sem leitura e sem marca', 'Outra base declarou o envio, não lemos e não registramos o problema.', 'Procurar fisicamente. Não achou: registrar o bipe "expedida, mas não chegou".'),
  C_AVISO_JMS: C('marcar', 'O JMS já avisa "não chegou" e ninguém registrou o bipe', 'O Monitoramento mostra o aviso automático "expedida, mas não chegou", não lemos o pacote e não há bipe problemático nosso.', 'Procurar fisicamente. Não achou: registrar o bipe "expedida, mas não chegou". O aviso do sistema sozinho não é a nossa declaração.'),
  C_A_CAMINHO: C('transito', 'Enviado há até 48 h', 'Envio recente para o CGE, ainda sem leitura nossa.', 'Acompanhar a chegada da viagem.'),
  E_SEM_MOVIMENTO: C('expedimos', 'Expedimos e o destino não leu', 'O último registro é a nossa saída.', 'Cobrar o destino com a nossa viagem e o horário; se a viagem não saiu, conferir o piso.'),
  O_NOSSO_COM_PROVA: C('expedimos', 'Outra base diz que não chegou e temos o bipe de saída', 'Existe saída do CGE antes da marca e nada depois no destino.', 'Responder com a viagem, a saca e o horário da nossa saída e conferir o carregamento físico (o bipe não prova a caixa).'),
  N_APARECEU_FORA: C('fora', 'Marcamos "não chegou" e outra base leu depois', 'Depois da nossa marca o pacote foi lido em outra unidade.', 'Encerrar a divergência apontando onde ele apareceu.'),
  N_CHEGOU_E_SAIU: C('fora', 'Marcamos "não chegou", depois lemos e já expedimos', 'A marca ficou velha: o pacote passou por aqui e saiu.', 'Só baixar a divergência.'),
  SAIU_E_ANDOU: C('fora', 'Saiu do CGE e foi lido adiante', 'Há leitura de outra base depois da nossa saída.', 'Nada de piso: sai da pendência na próxima atualização do JMS.'),
  FORA_SEM_SAIDA: C('fora', 'Apareceu em outra base sem o nosso bipe de saída', 'Lemos o pacote, não há saída bipada e outra base o leu depois: saiu sem bipe.', 'Registrar como falta de bipe de expedição (ver o módulo Falta de bipe na expedição).'),
  O_RESOLVIDO: C('fora', 'Outra base marcou "não chegou" e depois houve leitura adiante', 'A divergência foi superada por uma leitura posterior.', 'Nada a fazer no CGE.'),
  O_NAO_PASSOU: C('fora', 'Marca de outra base em pacote que nunca lemos nem nos enviaram', 'Não há passagem nem envio para o CGE no histórico lido.', 'Não é nosso. Conferir só se o Monitoramento insistir em listar para o CGE.'),
  O_TERCEIRO: C('semdado', 'Enviaram para nós, mas quem marcou "não chegou" foi outra base', 'Há envio declarado ao CGE, nunca lemos, e a marca não é nossa.', 'Conferir se o envio ao CGE é mesmo para cá; se não chegou, registrar o nosso bipe.', 'Indício'),
  SEM_PASSAGEM: C('semdado', 'Sem leitura no CGE e sem envio para o CGE', 'O histórico lido não mostra por que está na nossa lista.', 'Abrir no JMS e conferir.', 'Sem conclusão'),
  SEM_HIST: C('semdado', 'O JMS não devolveu histórico', 'Nenhum bipe na janela consultada.', 'Consultar de novo ou conferir no JMS.', 'Sem conclusão'),
  ERRO: C('semdado', 'A consulta deste pacote falhou', 'O lote não foi lido por completo.', 'Rodar de novo.', 'Sem conclusão')
};

/** hist = bipes de UMA remessa; base = nome da base do CGE */
function concluir(hist, base, now, extra) {
  const aviso = !!(extra && extra.avisoJms);   // aviso automático do Monitoramento: não é bipe de ninguém
  const B = up(base), L = (hist || []).slice().sort((a, b) => txt(a.scanDate).localeCompare(txt(b.scanDate)));
  const nosso = x => up(x.inputDept) === B;
  const agora = now ? now.getTime() - now.getTimezoneOffset() * 60000 : Date.now() - new Date().getTimezoneOffset() * 60000;
  const desdeH = s => (ms(s) === null ? null : Math.max(0, (agora - ms(s)) / 3600000));
  const o = { caso: '', grupo: '', titulo: '', conclusao: '', fazer: '', certeza: '', envBase: '', envData: '', envViagem: '', envSaca: '', lidoQuando: '', lidoTipo: '', lidoSemViagem: false, marcaBase: '', marcaData: '', saidaData: '', saidaViagem: '', saidaDestino: '', foraBase: '', foraData: '', ultimoData: '', ultimoTipo: '', ultimoBase: '', turno: '', horas: null, problema: '', cruz: [] };
  const fim = (caso, conclusao, quando) => {
    const c = CASOS[caso];
    Object.assign(o, { caso, grupo: c.grupo, titulo: c.titulo, fazer: c.fazer, certeza: c.certeza, conclusao: conclusao || c.significa });
    const q = quando || o.ultimoData; o.turno = turno(q); o.horas = desdeH(q);
    return o;
  };
  if (!L.length) { o.cruz = ['O JMS não devolveu nenhum bipe.']; return fim('SEM_HIST'); }
  const u = L[L.length - 1]; Object.assign(o, { ultimoData: txt(u.scanDate), ultimoTipo: tipo(u), ultimoBase: txt(u.inputDept) });

  // 1) envio declarado PARA o CGE (o mais recente)
  const env = L.filter(x => !nosso(x) && ehSaida(x) && up(x.upOrNextStation) === B).pop() || null;
  if (env) {
    const irmao = L.filter(x => !nosso(x) && ehSaida(x) && up(x.inputDept) === up(env.inputDept) && up(x.upOrNextStation) === B);
    Object.assign(o, { envBase: txt(env.inputDept), envData: txt(env.scanDate), envViagem: txt((irmao.slice().reverse().find(x => txt(x.transferCode)) || {}).transferCode), envSaca: txt((irmao.slice().reverse().find(x => /^BR/i.test(txt(x.belongNo))) || {}).belongNo) });
  }
  // 2) leitura física no CGE NESTE ciclo (depois do último envio para nós; sem envio, tudo)
  const doCiclo = x => !env || txt(x.scanDate) >= txt(env.scanDate);
  const fis = L.filter(x => nosso(x) && !ehProblema(x) && doCiclo(x));
  const lidoAntigo = !fis.length && L.some(x => nosso(x) && !ehProblema(x));
  const ult = fis[fis.length - 1] || null;
  if (ult) Object.assign(o, { lidoQuando: txt(ult.scanDate), lidoTipo: tipo(ult), lidoSemViagem: fis.every(x => !txt(x.transferCode)) });
  const saidas = fis.filter(ehSaida), saida = saidas[saidas.length - 1] || null;
  if (saida) Object.assign(o, { saidaData: txt(saida.scanDate), saidaViagem: txt((saidas.slice().reverse().find(x => txt(x.transferCode)) || {}).transferCode), saidaDestino: txt(saida.upOrNextStation) });
  const saiuPorUltimo = !!saida && ehSaida(ult);
  const foraDepois = quando => L.find(x => !nosso(x) && !ehProblema(x) && txt(x.scanDate) > quando) || null;
  // 3) bipe "expedida, mas não chegou" deste ciclo (o nosso tem prioridade)
  const marcas = L.filter(x => ehNaoChegou(x) && doCiclo(x));
  const mc = marcas.filter(nosso).pop() || null, mo = marcas.filter(x => !nosso(x)).pop() || null, m = mc || mo;
  if (m) Object.assign(o, { marcaBase: txt(m.inputDept), marcaData: txt(m.scanDate) });

  o.cruz.push(env ? `1) Envio para nós: ${o.envBase} declarou saída em ${dh(o.envData)}${o.envViagem ? ', viagem ' + o.envViagem : ''}${o.envSaca ? ', saca ' + o.envSaca : ''}.` : '1) Envio para nós: não há bipe de saída de outra base apontando o CGE.');
  o.cruz.push(fis.length ? `2) Leitura física no CGE: ${fis.length} bipe(s); o último é "${o.lidoTipo}" em ${dh(o.lidoQuando)}${o.lidoSemViagem ? ' (nenhum deles ligado a uma viagem)' : ''}.` : `2) Leitura física no CGE: nenhuma${env ? ' depois desse envio' : ''}${lidoAntigo ? ' (há leitura antiga, de passagem anterior)' : ''}. O bipe problemático não conta como leitura.`);
  o.cruz.push(m ? `3) "Expedida, mas não chegou": registrado por ${nosso(m) ? 'NÓS (' + o.marcaBase + ')' : o.marcaBase} em ${dh(o.marcaData)}.` : '3) "Expedida, mas não chegou": não há esse bipe neste envio.');
  const diz = t => o.cruz.push('4) Depois: ' + t);
  if (aviso && !m) o.cruz[2] += ' O Monitoramento mostra o aviso automático do JMS com esse nome, mas isso não é um bipe.';
  o.avisoJms = aviso;

  if (mc) {
    const depois = fis.filter(x => txt(x.scanDate) > o.marcaData), antes = fis.filter(x => txt(x.scanDate) <= o.marcaData);
    const ext = foraDepois(depois.length ? txt(depois[depois.length - 1].scanDate) : o.marcaData);
    if (depois.length) {
      if (saiuPorUltimo) { diz(`lemos de novo no CGE e expedimos em ${dh(o.saidaData)}${ext ? '; lido em ' + txt(ext.inputDept) : ''}.`); return fim('N_CHEGOU_E_SAIU', `Marcamos "não chegou" em ${dh(o.marcaData)}, mas depois lemos e expedimos (${dh(o.saidaData)}).`, o.saidaData); }
      if (ext) { diz(`lido no CGE e depois em ${txt(ext.inputDept)} em ${dh(ext.scanDate)}.`); Object.assign(o, { foraBase: txt(ext.inputDept), foraData: txt(ext.scanDate) }); return fim('N_APARECEU_FORA', `Depois da nossa marca o pacote foi lido em ${o.foraBase}.`, o.foraData); }
      diz(`nova leitura física no CGE: "${tipo(depois[depois.length - 1])}" em ${dh(depois[depois.length - 1].scanDate)}, sem saída.`);
      return fim('N_CHEGOU_DEPOIS', `Marcamos "não chegou" em ${dh(o.marcaData)} e lemos o pacote aqui depois (${dh(o.lidoQuando)}). Ele está conosco.`, o.lidoQuando);
    }
    if (ext) { diz(`lido em ${txt(ext.inputDept)} em ${dh(ext.scanDate)}.`); Object.assign(o, { foraBase: txt(ext.inputDept), foraData: txt(ext.scanDate) }); return fim('N_APARECEU_FORA', `Marcamos "não chegou" e o pacote foi lido depois em ${o.foraBase}.`, o.foraData); }
    diz('nenhum bipe físico depois da marca, em nenhuma base.');
    if (antes.length) { const a = antes[antes.length - 1], min = Math.round((ms(o.marcaData) - ms(a.scanDate)) / 60000); return fim('N_CONTRADITA', `Lemos o pacote no CGE ("${tipo(a)}", ${dh(a.scanDate)}) e ${min < 90 ? min + ' min' : duracao(min / 60)} depois registramos que ele não chegou.`, o.marcaData); }
    if (env) return fim('N_SUSTENTADA', `${o.envBase} declarou o envio em ${dh(o.envData)}; não temos nenhuma leitura física e registramos "não chegou" em ${dh(o.marcaData)}.`, o.marcaData);
    return fim('N_SEM_ENVIO', '', o.marcaData);
  }
  if (mo) {
    const ext = foraDepois(o.marcaData);
    if (ext) { diz(`leitura física posterior em ${txt(ext.inputDept)} em ${dh(ext.scanDate)}.`); Object.assign(o, { foraBase: txt(ext.inputDept), foraData: txt(ext.scanDate) }); return fim('O_RESOLVIDO', '', o.foraData); }
    diz('nenhuma leitura física depois da marca.');
    if (saiuPorUltimo) return fim('O_NOSSO_COM_PROVA', `${o.marcaBase} diz que não chegou; temos saída em ${dh(o.saidaData)}${o.saidaViagem ? ', viagem ' + o.saidaViagem : ''}${o.saidaDestino ? ', para ' + o.saidaDestino : ''}.`, o.saidaData);
    if (ult) return fim('O_COM_A_GENTE', `${o.marcaBase} diz que não chegou e a nossa última leitura é "${o.lidoTipo}" (${dh(o.lidoQuando)}), sem saída.`, o.lidoQuando);
    if (env) return fim('O_TERCEIRO', '', o.envData);
    return fim('O_NAO_PASSOU', '', o.marcaData);
  }
  if (!ult) {
    if (env) {
      const ext = foraDepois(o.envData), h = desdeH(o.envData);
      // a própria remetente costuma ter bipes no mesmo minuto da saída; só conta leitura de uma TERCEIRA base
      if (ext && up(ext.inputDept) !== up(o.envBase)) { diz(`lido em ${txt(ext.inputDept)} em ${dh(ext.scanDate)}, sem passar por nós.`); Object.assign(o, { foraBase: txt(ext.inputDept), foraData: txt(ext.scanDate) }); return fim('SAIU_E_ANDOU', `${o.envBase} declarou envio ao CGE, mas o pacote foi lido em ${o.foraBase} (não passou por nós).`, o.foraData); }
      diz(`nada depois do envio, há ${duracao(h)}.`);
      if (aviso && !(h !== null && h > PRAZO_TRANSITO_H)) return fim('C_AVISO_JMS', `${o.envBase} declarou envio há ${duracao(h)}; o JMS já avisa "não chegou", não lemos e não há o nosso bipe.`, o.envData);
      return h !== null && h > PRAZO_TRANSITO_H ? fim('C_ATRASADO', `${o.envBase} diz que enviou há ${duracao(h)}; não lemos e não marcamos.`, o.envData) : fim('C_A_CAMINHO', `${o.envBase} enviou há ${duracao(h)}.`, o.envData);
    }
    diz('último bipe: "' + o.ultimoTipo + '" em ' + o.ultimoBase + '.');
    return fim('SEM_PASSAGEM');
  }
  const ext = foraDepois(o.lidoQuando);
  if (ext) { Object.assign(o, { foraBase: txt(ext.inputDept), foraData: txt(ext.scanDate) }); diz(`lido em ${o.foraBase} em ${dh(o.foraData)}.`); return saida ? fim('SAIU_E_ANDOU', `Saiu do CGE em ${dh(o.saidaData)} e foi lido em ${o.foraBase}.`, o.foraData) : fim('FORA_SEM_SAIDA', `Último bipe nosso "${o.lidoTipo}" (${dh(o.lidoQuando)}); sem bipe de saída, apareceu em ${o.foraBase}.`, o.lidoQuando); }
  if (saiuPorUltimo) { diz('nenhuma leitura no destino depois da nossa saída.'); return fim('E_SEM_MOVIMENTO', `Saímos em ${dh(o.saidaData)}${o.saidaViagem ? ' na viagem ' + o.saidaViagem : ''}${o.saidaDestino ? ' para ' + o.saidaDestino : ''} e não há leitura depois.`, o.saidaData); }
  const prob = L.filter(x => nosso(x) && ehProblema(x) && txt(x.scanDate) >= o.lidoQuando).pop();
  if (prob) { o.problema = nomeProblema(prob); diz(`registramos problema "${o.problema}" em ${dh(prob.scanDate)}.`); return fim('R_PROBLEMA', `Lido aqui e retido com o problema "${o.problema}" (${dh(prob.scanDate)}).`, txt(prob.scanDate)); }
  diz('nenhum bipe depois, em nenhuma base.');
  const t = o.lidoTipo;
  const caso = /lote|saca/i.test(t) ? 'R_LOTE' : /chegada|descarga/i.test(t) ? 'R_DESCARGA' : 'R_OUTRO';
  return fim(caso, `Última leitura nossa: "${t}" em ${dh(o.lidoQuando)}; não saiu.`, o.lidoQuando);
}

/** cruzamento entre pacotes: mesma saca e mesma viagem do remetente. lista = [{id, c}] */
function cruzarSacas(lista) {
  const sacas = new Map();
  lista.forEach(x => { const k = x.c.envSaca; if (!k) return; let s = sacas.get(k); if (!s) sacas.set(k, s = { saca: k, base: x.c.envBase, total: 0, lidos: 0, naoLidos: 0 }); s.total++; if (x.c.lidoQuando) s.lidos++; else s.naoLidos++; });
  lista.forEach(x => {
    const s = sacas.get(x.c.envSaca); if (!s || x.c.lidoQuando || !['sustenta', 'marcar'].includes(x.c.grupo)) return;
    if (s.lidos) x.c.cruz.push(`5) Mesma saca ${s.saca}: ${s.lidos} outro(s) pacote(s) desta lista foram lidos no CGE. A saca (ao menos parte dela) chegou: procurar dentro/junto dela.`);
    else if (s.total > 1) x.c.cruz.push(`5) Mesma saca ${s.saca}: ${s.total} pacotes desta lista, nenhum lido no CGE. Indício de que a saca inteira não chegou.`);
  });
  return Array.from(sacas.values()).filter(s => s.naoLidos).sort((a, b) => b.naoLidos - a.naoLidos);
}
module.exports = { GRUPOS, CASOS, G, concluir, cruzarSacas };
