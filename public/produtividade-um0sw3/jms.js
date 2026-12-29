// Consultas ao JMS (só leitura), pelo servidor desta página. Usado pela tela e pelo motor.
class SemSessao extends Error {}
const Jms = {
  abrir: (j, ini) => (j.igual ? j : { total: j.total, exato: j.exato, r: j.b.map((b, i) => [b, ini + j.s[i] * 1000, j.t[j.e[i]], j.t[j.c[i]], j.t[j.d[i]], j.t[j.v[i]], j.t[j.p[i]]]) }),
  /** muitos blocos que o servidor já tem prontos, num pedido só. l = [[tipo, início em ms, início em texto, total que já se tem ou -1]]. null no lugar do que precisa ser pedido sozinho */
  async blocos(token, l) { try { return (await Jms.pedir('/api/bipes-lote', { method: 'POST', headers: { authToken: token, 'Content-Type': 'application/json' }, body: JSON.stringify({ l: l.map((x) => [x[0], x[2], x[3]]) }) })).map((j, i) => j && Jms.abrir(j, l[i][1])); } catch (e) { if (e instanceof SemSessao) throw e; return l.map(() => null); } },
  /** um bloco de 10 minutos, já lido e conferido pelo servidor. total = o que já se tem: se for o mesmo, volta { igual } */
  async bloco(token, tipo, ini, de, total) {
    let ult = '';
    for (let t = 0; t < 3; t++) {
      if (t) await new Promise((r) => setTimeout(r, 1500 * t)); let r, j;
      try { r = await fetch('/api/bipes?' + new URLSearchParams({ tipo, de, ...(total >= 0 && { total }) }), { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(95000), headers: { authToken: token } }); j = await r.json(); } catch (e) { ult = e.name === 'TimeoutError' ? 'o JMS não respondeu a tempo' : 'o servidor da página não respondeu'; continue; }
      if (r.status === 401) throw new SemSessao('o JMS recusou o token'); if (!r.ok) { ult = j.erro || 'o servidor da página respondeu ' + r.status; continue; }
      return Jms.abrir(j, ini);
    }
    throw new Error(ult);
  },
  async pedir(caminho, op) {
    const r = await fetch(caminho, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(95000), ...op }), j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new SemSessao('o JMS recusou o token'); if (!r.ok) throw new Error(j.erro || 'o servidor da página respondeu ' + r.status); return j;
  },
  /** o histórico resumido de até 100 remessas (servidor/bipes.js, ficha) */
  remessas: async (token, ids) => (await Jms.pedir('/api/remessas', { method: 'POST', headers: { authToken: token, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })).r,
  /** candidatas a paradas há mais tempo, pelo relatório de backlog do JMS: { dia, total, b: [[remessa, dias]] } */
  backlog: (token) => Jms.pedir('/api/backlog', { headers: { authToken: token } }),
  /** a regra dos grupos de embarque, a mesma da Composição do recebimento: { base: [grupo, doca] } */
  grupos: async (token) => (await Jms.pedir('/api/grupos', { headers: { authToken: token } })).bases,
  /** { pronto, l: [remessas] }: bipadas neste dia e que já estavam no CGE antes dele; a TV e o Início fazem a mesma conta (servidor/recebidos.js) */
  jaEstavam: (token, dia) => Jms.pedir('/api/recebidos?dia=' + dia, { headers: { authToken: token } }),
  /** números oficiais do sorter por hora, de até 3 dias do calendário (/api/sorter) */
  async sorter(token, dias) {
    const r = await fetch('/api/sorter?dias=' + dias.join(), { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(90000), headers: { authToken: token } }), j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new SemSessao('o JMS recusou o token'); if (!r.ok || !j.dias) throw new Error(j.erro || 'o servidor da página respondeu ' + r.status); return j.dias;
  }
};
