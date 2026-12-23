'use strict';
/* Consultas ao JMS desta página, pelo servidor dela (servidor/app.js). SOMENTE LEITURA: Monitoramento de movimentação e Report Consolidado. */
(function (root) {
  const CFG = { BASE: 'MG CGE', PAG: 100, PAG_EXP: 1000, PAUSA_PAGINAS: 800, ESPERAS: [5, 15, 30, 60, 90], TIMEOUT: 180000 }; // quem controla o prazo é o servidor, que desiste antes
  class TokenInvalido extends Error {}
  class Cancelado extends Error {}
  class SemPermissao extends Error {} // o JMS negou a tela para este usuário: esperar e repetir não resolve
  const dormir = (ms, sig) => new Promise((res, rej) => {
    if (sig && sig.aborted) return rej(new Cancelado('Cancelado'));
    const t = setTimeout(res, ms);
    if (sig) sig.addEventListener('abort', () => { clearTimeout(t); rej(new Cancelado('Cancelado')); }, { once: true });
  });
  /** o servidor da página explica a falha em { erro } */
  const motivo = async (r) => { try { const j = await r.json(); if (j && j.erro) return j.erro; } catch (_) { /* sem explicação */ } return `HTTP ${r.status} (bloqueio/limite do servidor)`; };

  class Jms {
    constructor(token, opts = {}) {
      this.token = token;
      this.sig = opts.signal; this.log = opts.log || (() => {});
      this.tamanho = CFG.PAG; this.total = null;
      this.pausa = opts.pausa ?? CFG.PAUSA_PAGINAS; this.esperas = opts.esperas || CFG.ESPERAS;
      this.nome = opts.nome || ''; this.aoPagina = opts.aoPagina || null;
    }
    /** pede ao servidor da página, que repassa ao JMS com os cabeçalhos da tela dele */
    _post(consulta, corpo) {
      return fetch('/api/jms/' + consulta, { method: 'POST', headers: { authToken: this.token, 'Content-Type': 'application/json' }, credentials: 'omit', cache: 'no-store', body: JSON.stringify(corpo), signal: this._signal() });
    }
    async _req(pagina, itens) { throw new Error('não implementado'); }
    async pagina(itens, n) {
      let ultimo = null;
      for (let t = 0; t <= this.esperas.length; t++) {
        if (t > 0) {
          const e = this.esperas[t - 1];
          this.log(`  Página ${n}: ${/请求繁忙|稍后重试/.test(ultimo) ? 'o JMS está ocupado' : ultimo}. Nova tentativa em ${e}s...`);
          await dormir(e * 1000, this.sig);
        }
        try {
          const r = await this._req(n, itens);
          if (r.status === 401 || r.status === 403) {
            let corpo = ''; try { corpo = (await r.text()).slice(0, 200); } catch (_) {}
            throw new TokenInvalido(`[${this.nome}] HTTP ${r.status}` + (corpo ? ' · ' + corpo : ''));
          }
          if (r.status === 405 || r.status === 429 || r.status >= 500) { ultimo = await motivo(r); continue; }
          if (!r.ok) { ultimo = 'HTTP ' + r.status; continue; }
          const js = await r.json();
          if (js.code !== 1) {
            const msg = String(js.msg || '');
            if (['token', 'login', 'expir', '登录'].some(p => msg.toLowerCase().includes(p))) throw new TokenInvalido(`[${this.nome}] ${msg}`);
            if (Number(js.code) === 999007000 || /没有访问权限/.test(msg)) {
              throw new SemPermissao(`[${this.nome}] o JMS negou a permissão desta consulta (code=${js.code}: ${msg}). Sem nova tentativa.`);
            }
            throw new Error('API retornou code=' + js.code + ': ' + msg);
          }
          return js.data || {};
        } catch (e) {
          if (e instanceof TokenInvalido || e instanceof Cancelado || e instanceof SemPermissao) throw e;
          if (e && e.name === 'AbortError') throw new Cancelado('Cancelado');
          if (e instanceof TypeError && /header|ISO-8859|invalid/i.test(String(e.message))) throw new TokenInvalido('token com caracteres inválidos (' + e.message + ')');
          ultimo = String(e && e.message || e);
        }
      }
      throw new Error(`Falha na página ${n}: ${ultimo}`);
    }
    async lote(itens) {
      let primeira;
      try { primeira = await this.pagina(itens, 1); }
      catch (e) {
        if (e instanceof TokenInvalido || e instanceof Cancelado) throw e;
        if (this.tamanho !== 20) { this.tamanho = 20; primeira = await this.pagina(itens, 1); } else throw e;
      }
      this.total = primeira.total;
      const regs = [...(primeira.records || [])];
      const paginas = parseInt(primeira.pages || 1, 10) || 1;
      for (let p = 2; p <= paginas; p++) {
        await dormir(this.pausa, this.sig);
        const d = await this.pagina(itens, p);
        regs.push(...(d.records || []));
        if (this.aoPagina) this.aoPagina(p, paginas);
        if (p % 10 === 0 || p === paginas) this.log(`  Página ${p}/${paginas}`);
      }
      return regs;
    }
    _signal() {
      const s = AbortSignal.timeout(CFG.TIMEOUT);
      return this.sig ? AbortSignal.any([this.sig, s]) : s;
    }
  }
  /** Monitoramento de movimentação: a lista toda, até 1000 por página */
  class ExpedicaoApi extends Jms {
    constructor(token, opts = {}) {
      super(token, { ...opts, nome: 'sem movimentação' });
      this.tamanho = CFG.PAG_EXP; this.pausa = opts.pausa ?? 300;
    }
    _req(pagina) {
      const body = { current: pagina, size: this.tamanho, queryType: 2, modleType: 'modern', countryId: '1' };
      return this._post('trajectory_monitor_detail', body);
    }
  }
  /** Report Consolidado: nota, valor e cliente de até 5.000 pedidos por consulta */
  class ReportApi extends Jms {
    constructor(token, opts = {}) {
      super(token, { ...opts, nome: 'report consolidado' });
      this.tamanho = CFG.PAG_EXP; this.pausa = opts.pausa ?? 300;
    }
    _req(pagina, remessas) {
      const body = { current: pagina, size: this.tamanho, dateDimension: '1', waybillNo: remessas, countryId: '1' };
      return this._post('consolidated_statements', body);
    }
  }

  root.JMS = { CFG, TokenInvalido, Cancelado, SemPermissao, ExpedicaoApi, ReportApi };
})(typeof window !== 'undefined' ? window : globalThis);
