'use strict';
/* QR versões 1 e 2, correção M, modo alfanumérico: até 38 caracteres (ID da viagem e link do WhatsApp). QR1.matriz(texto) -> quadrado de 0/1, ou null. */
(function (root) {
  const ALF = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  const EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
  function ecc(dados, n) {
    let g = [1];
    for (let i = 0; i < n; i++) { const p = g.concat(0); for (let j = 0; j < g.length; j++) p[j + 1] ^= mul(g[j], EXP[i]); g = p; }
    const r = dados.concat(new Array(n).fill(0));
    for (let i = 0; i < dados.length; i++) { const f = r[i]; if (f) for (let j = 0; j < g.length; j++) r[i + j] ^= mul(g[j], f); }
    return r.slice(dados.length);
  }
  function codigos(t, V) {
    let bits = '0010' + t.length.toString(2).padStart(9, '0');
    for (let i = 0; i < t.length; i += 2) bits += i + 1 < t.length ? (ALF.indexOf(t[i]) * 45 + ALF.indexOf(t[i + 1])).toString(2).padStart(11, '0') : ALF.indexOf(t[i]).toString(2).padStart(6, '0');
    bits += '0'.repeat(Math.min(4, V.dados * 8 - bits.length));
    bits += '0'.repeat((8 - bits.length % 8) % 8);
    const d = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
    for (let k = 0; d.length < V.dados; k++) d.push(k % 2 ? 0x11 : 0xEC);
    return d.concat(ecc(d, V.ecc));
  }
  const MASC = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => (r * c) % 2 + (r * c) % 3 === 0, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0, (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0];
  function montar(cw, mk, N) {
    const M = Array.from({ length: N }, () => new Array(N).fill(null));
    const olho = (y, x) => { for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) if (M[y + r] && x + c >= 0 && x + c < N) M[y + r][x + c] = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4) ? 1 : 0; };
    olho(0, 0); olho(0, N - 7); olho(N - 7, 0);
    if (N > 21) for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) M[N - 7 + r][N - 7 + c] = Math.max(Math.abs(r), Math.abs(c)) !== 1 ? 1 : 0;
    for (let i = 8; i < N - 8; i++) M[6][i] = M[i][6] = i % 2 ? 0 : 1;
    let d = mk, v = d << 10;                       // correção M = 00, depois 3 bits da máscara
    for (let i = 14; i >= 10; i--) if ((v >> i) & 1) v ^= 0x537 << (i - 10);
    const f = ((d << 10) | v) ^ 0x5412, bit = (i) => (f >> i) & 1;
    for (let i = 0; i < 15; i++) {
      M[i < 6 ? i : i < 8 ? i + 1 : N - 15 + i][8] = bit(i);
      M[8][i < 8 ? N - 1 - i : i < 9 ? 15 - i : 14 - i] = bit(i);
    }
    M[N - 8][8] = 1;
    const bits = cw.map((b) => b.toString(2).padStart(8, '0')).join(''); let n = 0, sobe = true;
    for (let col = N - 1; col > 0; col -= 2) {
      if (col === 6) col = 5;
      for (let k = 0; k < N; k++) { const r = sobe ? N - 1 - k : k; for (const c of [col, col - 1]) if (M[r][c] === null) { const b = n < bits.length ? +bits[n++] : 0; M[r][c] = MASC[mk](r, c) ? b ^ 1 : b; } }
      sobe = !sobe;
    }
    return M;
  }
  function pena(M) {
    const N = M.length; let p = 0, escuros = 0;
    const linhas = M.map((l) => l.join('')).concat(M.map((_, c) => M.map((l) => l[c]).join('')));
    for (const l of linhas) { for (const m of l.match(/0{5,}|1{5,}/g) || []) p += m.length - 2; for (let i = 0; i + 11 <= l.length; i++) { const s = l.substr(i, 11); if (s === '10111010000' || s === '00001011101') p += 40; } }
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { escuros += M[r][c]; if (r < N - 1 && c < N - 1) { const s = M[r][c] + M[r][c + 1] + M[r + 1][c] + M[r + 1][c + 1]; if (s === 0 || s === 4) p += 3; } }
    return p + Math.floor(Math.abs(escuros * 100 / (N * N) - 50) / 5) * 10;
  }
  function matriz(texto, mascara) {
    const t = String(texto || '').trim().toUpperCase();
    if (!t || t.length > 38 || [...t].some((ch) => ALF.indexOf(ch) < 0)) return null;
    const V = t.length <= 20 ? { n: 21, dados: 16, ecc: 10 } : { n: 25, dados: 28, ecc: 16 }, cw = codigos(t, V);
    if (mascara !== undefined) return montar(cw, mascara, V.n);
    return MASC.map((_, k) => montar(cw, k, V.n)).sort((a, b) => pena(a) - pena(b))[0];
  }
  const api = { matriz };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.QR1 = api;
})(typeof self !== 'undefined' ? self : this);
