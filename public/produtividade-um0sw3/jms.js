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
  /** hoje, ontem, anteontem e o piso, já contados no servidor (servidor/producao.js): só o que mudou desde a marca { serie, ate } */
  pronto: (token, m = {}) => Jms.pedir(`/api/pronto/prod?desde=${m.ate || 0}&serie=${encodeURIComponent(m.serie || '')}`, { headers: { authToken: token } }),
  /** o piso remessa por remessa -> { em, piso: [{ idade, l }], fora: [[idade, linha]] }, com as linhas de calculo.js (somarPiso) */
  async piso(token) {
    const j = await Jms.pedir('/api/pronto/piso', { headers: { authToken: token } }), { t } = j, ms = (s) => s * 1000, um = (o, i) => [o.b[i], ms(o.m[i]), t[o.k[i]], t[o.s[i]], ms(o.c[i]), t[o.d[i]], ms(o.u[i]), { q: t[o.q[i]], c: o.cm[i] ? [ms(o.cm[i]), t[o.cv[i]], t[o.cp[i]]] : null, f: o.fm[i] ? [ms(o.fm[i]), t[o.ft[i]], t[o.fb[i]]] : null, ...(o.pm[i] && { p: [t[o.pt[i]], ms(o.pm[i])] }) }], por = new Map();
    j.b.b.forEach((_, i) => { const d = j.b.i[i]; (por.get(d) || por.set(d, []).get(d)).push(um(j.b, i)); }); return { em: j.em, piso: [...por].sort((a, b) => a[0] - b[0]).map(([idade, l]) => ({ idade, l })), fora: j.fora.b.map((_, i) => { const x = um(j.fora, i), f = x[7].f || []; return [j.fora.i[i], [x[0], f[0] || 0, f[1] || '', f[2] || '', x[6], x[2], x[3], x[5], x[7].q || '']]; }) };
  },
  /** { pronto, l: [remessas] }: bipadas neste dia e que já estavam no CGE antes dele; a TV e o Início fazem a mesma conta (servidor/recebidos.js) */
  jaEstavam: (token, dia) => Jms.pedir('/api/recebidos?dia=' + dia, { headers: { authToken: token } }),
  /** números oficiais do sorter por hora, de até 3 dias do calendário (/api/sorter) */
  async sorter(token, dias) {
    const r = await fetch('/api/sorter?dias=' + dias.join(), { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(90000), headers: { authToken: token } }), j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new SemSessao('o JMS recusou o token'); if (!r.ok || !j.dias) throw new Error(j.erro || 'o servidor da página respondeu ' + r.status); return j.dias;
  }
};
