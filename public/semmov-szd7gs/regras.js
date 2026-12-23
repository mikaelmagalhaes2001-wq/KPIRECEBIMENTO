'use strict';
/* Onde o pedido está parado, pelo último bipe do Monitoramento (mesma regra do módulo SemMov do Hub). Lógica pura, sem tela e sem rede. */
(function (root) {
  const txt = v => (v === null || v === undefined ? '' : String(v).trim());
  const up = v => txt(v).toUpperCase().replace(/\s+/g, ' ');
  const FLUXOS = [
    { id: 'inbound', nome: 'A caminho do CGE' },
    { id: 'recebido', nome: 'Recebido, aguardando triagem' },
    { id: 'ensacado', nome: 'Ensacado, aguardando expedição' },
    { id: 'probint', nome: 'Tratativa interna (CGE)' },
    { id: 'probext', nome: 'Parado fora, tratativa externa' },
    { id: 'outro', nome: 'Outro status' }
  ];
  const INTERNOS = ['recebido', 'ensacado', 'probint'];
  const diasDe = s => { const m = /Exceed (\d+) day/i.exec(txt(s)); return m ? +m[1] : null; };

  function fluxoDe(r, base) {
    const op = txt(r.operateType), noCge = up(r.scanName) === up(base);
    if (/problem/i.test(op)) return noCge ? 'probint' : 'probext';
    if (/expedi/i.test(op) && !noCge && up(r.nextStation) === up(base)) return 'inbound';
    if (noCge && /chegada|descarga/i.test(op)) return 'recebido';
    if (noCge && /lote/i.test(op)) return 'ensacado';
    return 'outro';
  }

  root.SMFLUXO = { FLUXOS, INTERNOS, diasDe, fluxoDe };
})(typeof window !== 'undefined' ? window : globalThis);
