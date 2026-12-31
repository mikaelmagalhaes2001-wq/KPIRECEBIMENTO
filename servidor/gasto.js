'use strict';
/* TRAVA DA HOSPEDAGEM (30/12/2026: "consegue fazer o sistema rodar abaixo dos 5 GB? E nunca estourar o limite?").
   O plano grátis do Render inclui 5 GB por mês de tudo o que SAI do servidor: cada pergunta ao JMS, à Techis e ao Feishu e cada resposta às páginas. O que entra não conta. Passou disso, o site é suspenso até o dia 1.
   Aqui fica a conta do mês e o ritmo que ela permite. O gasto permitido cresce com o mês: na metade dele, metade do teto. Abaixo disso o sistema lê no ritmo normal (30 s);
   acima, calma() sobe aos poucos e tudo passa a ser lido mais devagar, até o gasto voltar para a linha. Ninguém precisa fazer nada, e na virada do mês a conta recomeça.
   Se mesmo assim chegar a 4,9 GB (por exemplo, com muita gente baixando planilhas), o servidor para de ler e só responde com um aviso curto até o dia 1: o limite não é passado.
   A conta não se perde quando o servidor troca ou reinicia: vai para o próximo (passagem.js) e no mesmo cookie cifrado que leva o token (cofre.js). Quando nem isso existe, supõe que o mês foi gasto no ritmo do teto. */
const fs = require('node:fs'), canal = require('node:diagnostics_channel'), { createHash, createHmac, randomBytes } = require('node:crypto'), { AsyncLocalStorage } = require('node:async_hooks'), { observar } = require('./pedir.js');
const MB = 1e6, TETO = 4450 * MB, FOLGA = 100 * MB, DOBRA = 60 * MB, MAX_CALMA = 64, FREIO = 4900 * MB, REDE_CADA = 5e3;   // acima da linha do mês mais a folga, o ritmo cai pela metade a cada 60 MB: nem dez vezes o gasto normal chega aos 4.900
/** quanto somar à conta feita aqui. Dezembro de 2026 fechou em 6,15 GB na página de cobrança do Render e o site foi suspenso com a conta daqui em 4,6: ela supunha o que veio antes dela, e supôs pouco.
    A partir de 1/1/2027 ela conta o mês inteiro; até ser comparada com o número da cobrança (Billing, Included Bandwidth), tudo entra com 35% a mais: se o Render contar mais do que se vê daqui, ainda cabe */
const MARGEM = 1.35;
const DE_QUEM = [[/jtjms-br\.com$/, 'jms'], [/techis\.com\.br$/, 'techis'], [/feishu\.cn$/, 'planilha'], [/mapbox\.com$/, 'mapa']], quem = (h) => (DE_QUEM.find(([r]) => r.test(h)) || [0, 'outros'])[1];
/** do que a rede gasta além do texto: cabeçalho de cada pacote (66 bytes), da cifra (29) e o aviso de recebimento do que entra (um a cada dois pacotes); conexão nova custa uns 1.100 */
const PACOTE = 66, CIFRA = 29, SEGMENTO = 1400, NOVA = 1100, comRede = (n) => n + Math.ceil(n / SEGMENTO) * PACOTE + CIFRA, avisos = (n) => Math.ceil(n / (2 * SEGMENTO)) * PACOTE;

/** início e fim do mês (UTC, como a hospedagem conta) */
const mesDe = (t) => new Date(t).toISOString().slice(0, 7), comeco = (m) => Date.parse(m + '-01T00:00:00Z'), fimDe = (m) => { const [a, b] = m.split('-').map(Number); return Date.UTC(a, b, 1); };
/** o que a placa de rede mandou desde que a máquina ligou, ou null onde não dá para saber */
function daRede() { try { return fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2).map((l) => l.trim().split(/[:\s]+/)).filter((x) => x.length > 9 && x[0] !== 'lo').reduce((n, x) => n + Number(x[9]), 0); } catch (_) { return null; } }

/** a conta começou a ser feita em 30/12/2026, com o aviso de 5 GB já dado: até a virada do mês, supõe que ele passou da linha, e lê com calma */
const JA_GASTO = { '2026-12': FOLGA + DOBRA * Math.log2(3) };
/** op = { ligada?: false = só conta, sem mandar no ritmo (fora da hospedagem não há limite), relogio?, rede?: () -> bytes | null, teto?, segredo? (assina a conta que vai no cookie) } */
function criarGasto({ ligada = true, relogio = Date.now, rede = ligada ? daRede : () => null, teto = TETO, segredo = '', margem = MARGEM } = {}) {
  const eu = randomBytes(6).toString('hex'), chave = createHash('sha256').update('conta da hospedagem ' + segredo).digest(), assina = (t) => createHmac('sha256', chave).update(t).digest('hex').slice(0, 24), k = teto / TETO;
  let mes = mesDe(relogio()), base = null, baseEm = 0, desde = relogio(), por = {}, modulos = {}, meu = 0, rede0 = rede(), redeVista = 0, redeEm = 0;   // base: o que o mês já tinha quando este servidor começou a contar (desde)
  const linha = (t) => (teto * (t - comeco(mes))) / (fimDe(mes) - comeco(mes)), suposto = () => linha(desde) + (JA_GASTO[mes] || 0) * k;
  function virar() { const m = mesDe(relogio()); if (m === mes) return; mes = m; base = 0; baseEm = desde = comeco(m); por = {}; modulos = {}; meu = 0; rede0 = rede(); redeVista = 0; }
  /** A placa de rede só informa, em /saude. No Render ela marca 1,6 KB por segundo sem leitura nenhuma (30/12/2026: 140 MB por dia, do trânsito interno da hospedagem): somada, frearia o sistema à toa.
      A conta feita aqui, medida contra a placa numa máquina sem esse trânsito, deu de 5% a 15% a mais do que saiu: erra para o lado seguro */
  function daPlaca() { const t = relogio(); if (t - redeEm >= REDE_CADA) { redeEm = t; const n = rede(); redeVista = n === null || rede0 === null ? 0 : n - rede0; } return redeVista; }
  const aqui = () => meu, usado = () => { virar(); return (base ?? suposto()) + aqui(); };
  function conta(tipo, n) { if (!(n > 0)) return; virar(); por[tipo] = (por[tipo] || 0) + n; meu += n; }
  /** quantas vezes mais devagar ler: 1 = ritmo normal */
  function calma() { if (!ligada) return 1; const u = usado(); if (u >= FREIO * k) return MAX_CALMA; const demais = u - linha(relogio()) - FOLGA * k; return demais <= 0 ? 1 : Math.min(MAX_CALMA, 2 ** (demais / (DOBRA * k))); }
  const DONO = new AsyncLocalStorage();
  const copia = () => [mes, Math.round(usado()), relogio(), eu];
  /** a conta que outro servidor deixou: vale a mais nova. Do que foi gasto entre ela e a partida deste, supõe o ritmo do teto */
  function receber(x) { virar(); if (!Array.isArray(x) || x[3] === eu || x[0] !== mes || !(x[1] >= 0) || !(x[2] <= relogio() + 60e3) || (base !== null && x[2] <= baseEm)) return; base = x[1] + Math.max(0, linha(desde) - linha(x[2])); baseEm = x[2]; }
  const doCookie = (req) => (/(?:^|;\s*)gasto=([\w.-]+)/.exec((req.headers && req.headers.cookie) || '') || [])[1] || '';
  return {
    conta, calma, usado, copia, receber,
    /** chegou perto demais do limite: nada mais é lido nem mostrado até a virada do mês */
    parado: () => ligada && usado() >= FREIO * k,
    /** roda f com o nome do módulo: os pedidos que saírem dela entram no gasto dele, em /saude */
    dentro: (nome, f) => DONO.run(nome, f), dono: () => DONO.getStore() || 'paginas',
    /** pedido que saiu daqui: ida, e o aviso de recebimento da volta */
    pedido(host, ida, volta, novo, de = '') { const n = (comRede(ida) + avisos(volta) + (novo ? NOVA : 0)) * margem; conta(quem(host), n); if (de) modulos[de] = (modulos[de] || 0) + n; },
    /** resposta a uma página */
    pagina(tipo, n) { conta(tipo, comRede(n) * margem); },
    /** a conta que veio no aparelho, e a de agora para ele levar, uma vez por hora */
    abrir(req) { const c = doCookie(req).split('.'); if (c.length === 5 && assina(c.slice(0, 4).join('.')) === c[4]) receber([c[0], Number(c[1]), Number(c[2]), c[3]]); },
    levar(req) { if (!ligada) return ''; const c = doCookie(req).split('.'); if (c[0] === mes && relogio() - Number(c[2]) < 3600e3) return ''; const t = copia().join('.'); return `gasto=${t}.${assina(t)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${32 * 86400}${/https/.test(req.headers['x-forwarded-proto'] || '') ? '; Secure' : ''}`; },
    /** para /saude: só números, em MB */
    ver() { const r = (n) => Math.round(n / 1e4) / 100, u = usado(), h = (relogio() - desde) / 3600e3; return { mes, usado: r(u), teto: r(teto), linha: r(linha(relogio())), sabe: base !== null, porDia: h > 0.05 ? r((aqui() / h) * 24) : null, calma: Math.round(calma() * 10) / 10, aqui: r(aqui()), rede: r(daPlaca()), margem, por: Object.fromEntries(Object.entries(por).map(([x, n]) => [x, r(n)])), modulos: Object.fromEntries(Object.entries(modulos).sort((a, b) => b[1] - a[1]).map(([x, n]) => [x, r(n)])) }; }
  };
}

/** liga a conta ao que sai deste processo: pedir.js, os fetch (Feishu, mapa, visita) e as respostas do servidor web */
function medir(gasto, srv, tipoDe = () => 'paginas', depois = () => {}) {
  observar((host, ida, volta, novo, de) => gasto.pedido(host, ida, volta, novo, de), gasto.dono);
  const idas = new WeakMap(); canal.subscribe('undici:client:sendHeaders', ({ request, headers }) => { try { idas.set(request, headers.length + (Number(request.contentLength) || 0)); } catch (_) { /* só a conta */ } });
  canal.subscribe('undici:request:headers', ({ request, response }) => { try { const l = response.headers, i = l.findIndex((x, k) => k % 2 === 0 && /^content-length$/i.test(String(x))); gasto.pedido(new URL(String(request.origin)).hostname, idas.get(request) || 600, i < 0 ? 20e3 : Number(String(l[i + 1])) || 0, false); } catch (_) { /* só a conta */ } });
  const contado = new WeakMap(); srv.on('request', (req, res) => { const s = req.socket; res.on('close', () => { const n = s.bytesWritten, a = contado.get(s) || 0; contado.set(s, n); gasto.pagina(tipoDe(req), n - a); depois(req, n - a); }); });
  return srv;
}
module.exports = { criarGasto, medir, TETO };
