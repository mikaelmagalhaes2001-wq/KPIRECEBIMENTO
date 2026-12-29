'use strict';
/* TOKEN DO SISTEMA (pedido da operação em 25/12/2026): uma pessoa cola o token do JMS e todos passam a ver as informações. Cada pessoa tem o seu token, e o de uma não tira o da outra:
   o servidor guarda todos os que forem colados (até 20), usa o mais novo que o JMS aceita e, quando ele vence, passa para o seguinte. Só quando não sobra nenhum as páginas pedem outro.
   O acesso no JMS também muda de pessoa para pessoa: consulta negada ao token de uma é feita com o de outra.
   O servidor perde a memória quando reinicia ou dorme. Por isso cada aparelho leva uma cópia cifrada (AES-256-GCM) num cookie que nenhum script lê e que só este servidor abre:
   o primeiro que voltar devolve o token para todos. O token nunca vai para a página, para arquivo nem para o log. */
const { createHash, createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const MAX = 20, REVER = 15 * 60e3, SEM_ACESSO = 10 * 60e3, DIAS_30 = 30 * 86400, DESCANSO = 20e3, MAX_RUINS = 500, SISTEMA = 'sistema';
const resumo = (s) => createHash('sha256').update(String(s)).digest('hex');

/** op = { segredo, conferir(token, denovo) -> estoura { status: 401 } se o JMS recusa, relogio?, aoTrocar? } */
function criarCofre(op, Falha) {
  const agora = op.relogio || Date.now, chave = createHash('sha256').update('cofre do token ' + (op.segredo || randomBytes(32).toString('hex'))).digest(), ruins = new Set(), revendo = new Map(), negados = new Map();   // negados: token + consulta que o usuário dele não pode fazer -> até quando fica por último
  let lista = [], lacre = '', abrindo = null, tentar = 0, revisao = 0, revisando = false;   // lista = [{ valor, em }], do mais novo ao mais velho

  const trancar = () => { if (!lista.length) return ''; const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', chave, iv), t = Buffer.concat([c.update(JSON.stringify(lista.map((x) => [x.valor, x.em])), 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), t]).toString('base64url'); };
  function destrancar(s) {
    try { const b = Buffer.from(s, 'base64url'), d = createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); const l = JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')); return l.filter((x) => typeof x[0] === 'string' && Number.isFinite(x[1])).map(([valor, em]) => ({ valor, em })); } catch (_) { return []; }
  }
  const atual = () => (lista[0] ? lista[0].valor : ''), doCookie = (req) => (/(?:^|;\s*)cofre=([\w-]+)/.exec(req.headers.cookie || '') || [])[1] || '';
  function por(l) { const antes = atual(); lista = l.sort((a, b) => b.em - a.em).slice(0, MAX); while (lista.length > 1 && lista.reduce((n, x) => n + x.valor.length, 0) > 2400) lista.pop(); lacre = trancar(); if (atual() && atual() !== antes && op.aoTrocar) op.aoTrocar(); }   // o cookie tem limite de 4 KB
  const ruim = (v) => { ruins.add(resumo(v)); if (ruins.size > MAX_RUINS) ruins.delete(ruins.values().next().value); por(lista.filter((x) => x.valor !== v)); };

  /** token colado por alguém: só fica o que o JMS aceita agora */
  async function guardar(s) {
    const v = String(s || '').trim().replace(/^["']+|["']+$/g, ''); if (!v || v === SISTEMA || v.length > 4096 || /\s/.test(v)) throw new Falha(400, 'token inválido');
    try { await op.conferir(v, true); } catch (e) { if (e.status === 401) ruim(v); throw e; } ruins.delete(resumo(v)); por([{ valor: v, em: agora() }, ...lista.filter((x) => x.valor !== v)]);
  }
  /** o JMS recusou uma consulta com este token: pergunta de novo antes de descartar, porque ele também recusa por falta de permissão. true = venceu e saiu da lista */
  function recusado(v) {
    if (!lista.some((x) => x.valor === v)) return Promise.resolve(true);
    if (!revendo.has(v)) revendo.set(v, op.conferir(v, true).then(() => false, (e) => { if (e.status !== 401) return false; ruim(v); return true; }).finally(() => revendo.delete(v)));
    return revendo.get(v);
  }
  /** os de reserva também vencem: de tempos em tempos confere cada um, para não contar com quem já caiu */
  function rever() { if (revisando || lista.length < 2 || agora() < revisao) return; revisao = agora() + REVER; revisando = true; (async () => { for (const x of lista.slice(1)) await recusado(x.valor); })().finally(() => { revisando = false; }); }
  /** token cifrado que veio no cookie: entra se for mais novo que o daqui ou se aqui não há nenhum; mais velho fica de reserva */
  async function abrir(req) {
    rever(); const c = doCookie(req); if (!c || c === lacre) return; const l = destrancar(c).filter((x) => !ruins.has(resumo(x.valor)) && !lista.some((y) => y.valor === x.valor)); if (!l.length) return;
    const velhos = lista[0] ? l.filter((x) => x.em <= lista[0].em) : []; if (velhos.length) por(lista.concat(velhos)); const novos = l.filter((x) => !velhos.includes(x)); if (!novos.length) return;
    if (!abrindo && agora() >= tentar) abrindo = (async () => { for (const x of novos) try { await op.conferir(x.valor, true); por(lista.concat(x)); break; } catch (e) { if (e.status !== 401) { tentar = agora() + DESCANSO; break; } ruim(x.valor); } })().finally(() => { abrindo = null; });
    if (!lista.length) await abrindo;
  }
  /** põe a cópia cifrada de agora no aparelho, se a dele for outra */
  function levar(req, res) { if (lacre && doCookie(req) !== lacre) res.setHeader('Set-Cookie', `cofre=${lacre}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${DIAS_30}${/https/.test(req.headers['x-forwarded-proto'] || '') ? '; Secure' : ''}`); }
  /** passagem.js: a mesma cópia cifrada que vai no cookie. O servidor novo confere com o JMS antes de usar */
  const receber = (c) => abrir({ headers: { cookie: 'cofre=' + c } });
  const estado = () => (lista[0] ? { estado: 'ok', em: lista[0].em, n: lista.length } : { estado: ruins.size ? 'vencido' : 'falta' }), motivo = () => (ruins.size ? 'o token do JMS venceu: alguém precisa colar o novo' : 'o sistema está sem token do JMS: alguém precisa colar um');
  /** f(token) com o token do sistema. Vencido, sai da lista e a mesma consulta segue com o próximo; sem acesso a esta consulta (assunto), tenta com o de outra pessoa.
      f devolve a resposta ou estoura { status: 401 }; foi(resposta) = o JMS recusou */
  async function usar(f, foi = () => false, assunto = '') {
    const tentados = new Set(), nega = (x) => assunto && negados.get(assunto + ' ' + resumo(x.valor)) > agora();
    for (;;) {
      if (!lista.length) throw new Falha(401, motivo()); const l = lista.filter((x) => !tentados.has(x.valor)), x = l.find((y) => !nega(y)) || (tentados.size ? null : l[0]); if (!x) throw new Falha(502, 'o JMS não liberou esta consulta para nenhum dos tokens colados');
      try { const r = await f(x.valor); if (!foi(r)) return r; } catch (e) { if (e.status !== 401) throw e; }
      if (!(await recusado(x.valor))) { tentados.add(x.valor); if (assunto) { negados.set(assunto + ' ' + resumo(x.valor), agora() + SEM_ACESSO); if (negados.size > MAX_RUINS) negados.delete(negados.keys().next().value); } }
    }
  }
  return { atual, guardar, recusado, abrir, receber, copia: () => lacre, levar, estado, motivo, usar };
}
module.exports = { criarCofre, SISTEMA };
