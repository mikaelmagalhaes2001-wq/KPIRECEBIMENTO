// Consulta das bipagens do JMS (só leitura), pelo servidor desta página. Usado pela tela (testar o token) e pelo motor.
class SemSessao extends Error {}
const Jms = {
  base: '53102',
  /** corpo da consulta; mais = o que muda em cada uso */
  corpo: (tipo, de, ate, mais) => ({ current: 1, size: 100, startDates: de, endDates: ate, scanSite: Jms.base, scanType: tipo, bilNos: [], sendSites: [], reachAddressList: [], querySub: '', countryId: '1', ...mais }),
  /** uma página da consulta. Tenta de novo quando o JMS falha; token recusado não adianta repetir */
  async pagina(token, corpo, { vezes = 3, espera = 1500 } = {}) {
    let ult = '';
    for (let t = 0; t < vezes; t++) {
      if (t) await new Promise((r) => setTimeout(r, espera * t));
      let r, j;
      try {
        r = await fetch('/api/jms/scanRecordQuery/listPage', { method: 'POST', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(50000), headers: { authToken: token, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
        j = await r.json();
      } catch (e) { ult = e.name === 'TimeoutError' ? 'o JMS não respondeu a tempo' : 'o servidor da página não respondeu'; continue; }
      if (j.erro && r.status !== 401) { ult = j.erro; continue; }
      if (r.status === 401 || r.status === 403 || j.code === 401 || (j.code !== 1 && /token|login|expir|登录/i.test(String(j.msg || '')))) throw new SemSessao('o JMS recusou o token: está vencido ou foi copiado incompleto');
      if (j.code !== 1) { ult = 'o JMS respondeu: ' + String(j.msg || 'código ' + j.code).slice(0, 100); continue; }
      return j.data || {};
    }
    throw new Error(ult);
  }
};
