'use strict';
/* ABAS DE ANTES DA ATUALIZAÇÃO (30/12/2026). Uma aba aberta continua com o código do dia em que foi aberta, e a economia de dados (public/rede.js) não chega nela: em 9 minutos, uma só levou 10,8 MB dos 5 GB do mês,
   e a Curva de chegada antiga repetia a mesma pergunta 33 vezes por segundo, quase 1 GB por dia. As páginas de hoje se identificam (x-rede). Quem não se identifica tem uma cota: passou dela,
   a resposta espera SEGURA e diz para recarregar. A aba recarregada já é a nova.
   As listas inteiras do Expedido (4 MB) entram na cota de qualquer aba: a página de hoje pede só os totais, em qualquer período (periodos.js). */
const LIVRE = 6e6, POR_DIA = 20e6, SEGURA = 20e3, AVISO = 'Esta aba foi aberta antes da última atualização do sistema: recarregue a página (F5)', FORA = /^\/api\/((tv\/)?token|tv\/mapa|passagem)\b/, INTEIRA = /^\/api\/pronto\/exp(?!.*[?&](leve|so|acha)=)/;
/** op = { ligada? (fora da hospedagem não há limite), relogio?, segura?: ms } */
function criarAntigas({ ligada = true, relogio = Date.now, segura = SEGURA } = {}) {
  const contas = new Map(), antiga = (req) => ligada && req.url.startsWith('/api/') && ((!req.headers['x-rede'] && !req.headers['x-tenho']) || INTEIRA.test(req.url)) && !FORA.test(req.url), quem = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() + '|' + (req.headers['user-agent'] || '');
  function conta(k) { const t = relogio(), g = contas.get(k) || { saldo: LIVRE, em: t }; g.saldo = Math.min(LIVRE, g.saldo + (POR_DIA * (t - g.em)) / 864e5); g.em = t; contas.delete(k); contas.set(k, g); if (contas.size > 500) contas.delete(contas.keys().next().value); return g; }
  let recusou = 0;
  return {
    AVISO,
    /** true = pode responder; false = passou da cota, e já esperou */
    async pode(req) { if (!antiga(req) || conta(quem(req)).saldo > 0) return true; recusou++; await new Promise((ok) => setTimeout(ok, segura)); return false; },
    /** quantos bytes foram para ela */
    levou(req, n) { if (n > 0 && antiga(req)) conta(quem(req)).saldo -= n; },
    recusadas: () => recusou
  };
}
module.exports = { criarAntigas };
