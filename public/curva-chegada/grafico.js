'use strict';
/* Gráfico da Curva de chegada: em cima o acumulado (planejado x recebido), embaixo o que aconteceu em cada dia ou hora. Os dois dividem o mesmo eixo de baixo e a mesma dica.
   Um eixo de números para cada quadro: barras e acumulado têm tamanhos muito diferentes e juntos num só enganam. Os números exatos estão na tabela logo abaixo. */
(function (root) {
  const fmt = (n) => Math.round(n).toLocaleString('pt-BR'), curto = (n) => (n >= 1e6 ? (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi' : n >= 1e3 ? (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : fmt(n));
  const passo = (max, linhas = 4) => { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => max / x <= linhas) || p * 10; };
  const SERIES = [['planejado', 'Planejado', '--plan'], ['chegada', 'Chegada ao centro', '--cheg'], ['plano', 'Recebido do plano', '--rec'], ['anteriores', 'Recebido de dias anteriores', '--ant'], ['posteriores', 'Recebido antecipado', '--pos']];
  const barra = (x, y, w, h, cor, topo) => { if (h <= 0) return ''; const r = topo ? Math.min(3, w / 2, h) : 0; return `<path fill="var(${cor})" d="M${x} ${y + h}V${y + r}${r ? `Q${x} ${y} ${x + r} ${y}` : ''}H${x + w - r}${r ? `Q${x + w} ${y} ${x + w} ${y + r}` : ''}V${y + h}Z"/>`; };
  /** el recebe legenda e desenho. c = curva de regras.js; rot(i) = rótulo curto; nome(i) = rótulo inteiro; fim = última posição que já aconteceu */
  root.graficoCurva = function (el, { c, rot, nome, fim, dica }) {
    const n = c.rot.length, W = Math.max(280, Math.round(el.clientWidth || 900)), L = 52, R = 14, A0 = 20, A1 = 112, B0 = 146, B1 = 330, H = 352, slot = (W - L - R) / n, larg = Math.max(2, Math.min(22, (slot - 6) / 3 - 2)), x0 = (i) => L + slot * (i + 0.5), acP = root.CURVA.acumulado(c.planejado), acR = root.CURVA.acumulado(c.recebido);
    const topo = Math.max(1, ...c.planejado, ...c.chegada, ...c.recebido), pB = passo(topo), mB = Math.ceil(topo / pB) * pB, topoA = Math.max(1, acP[n - 1], acR[n - 1]), pA = passo(topoA, 3), mA = Math.ceil(topoA / pA) * pA, yB = (v) => B1 - (B1 - B0) * v / mB, yA = (v) => A1 - (A1 - A0) * v / mA;
    let s = ''; const eixo = (m, p, y) => { for (let v = 0; v <= m + 1e-6; v += p) s += `<line class="${v ? 'grade' : 'chao'}" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${curto(v)}</text>`; };
    eixo(mA, pA, yA); eixo(mB, pB, yB); s += `<text class="pn" x="0" y="${A0 - 9}">Acumulado</text><text class="pn" x="0" y="${B0 - 12}">${n === 24 && typeof c.rot[0] === 'number' ? 'Por hora' : 'Por dia'}</text>`;
    const cada = Math.max(1, Math.ceil((n === 24 ? 24 : 38) / slot));
    for (let i = 0; i < n; i++) {
      const e = x0(i) - (3 * larg + 4) / 2; let g = `<rect class="foco" x="${L + slot * i}" y="${A0 - 4}" width="${slot}" height="${B1 - A0 + 4}"/>`;
      g += barra(e, yB(c.planejado[i]), larg, B1 - yB(c.planejado[i]), '--plan', true) + barra(e + larg + 2, yB(c.chegada[i]), larg, B1 - yB(c.chegada[i]), '--cheg', true);
      let base = 0; const pilha = SERIES.slice(2).map(([k, , cor]) => [c[k][i], cor]).filter((x) => x[0] > 0); pilha.forEach(([q, cor], j) => { const y1 = yB(base + q), y0 = yB(base) - (j ? 1.5 : 0); base += q; g += barra(e + 2 * larg + 4, y1, larg, Math.max(0, y0 - y1), cor, j === pilha.length - 1); });
      s += `<g data-i="${i}">${g}<rect x="${L + slot * i}" y="0" width="${slot}" height="${H}" fill="transparent"/></g>`; if (i % cada === 0) s += `<text x="${x0(i)}" y="${B1 + 16}" text-anchor="middle">${rot(i)}</text>`;
    }
    const linha = (l, ate, cor, tr) => (ate < 0 ? '' : `<polyline pointer-events="none" fill="none" stroke="var(${cor})" stroke-width="2.500" stroke-linejoin="round" stroke-linecap="round"${tr ? ' stroke-dasharray="1.500 5"' : ''} points="${l.slice(0, ate + 1).map((v, i) => x0(i).toFixed(1) + ',' + yA(v).toFixed(1)).join(' ')}"/><circle pointer-events="none" cx="${x0(ate)}" cy="${yA(l[ate])}" r="4" fill="var(${cor})" stroke="#fff" stroke-width="2"/>`);
    s += linha(acP, n - 1, '--plan', true) + linha(acR, Math.min(n - 1, fim), '--rec');
    el.innerHTML = `<div class="lg">${SERIES.map(([, t, cor]) => `<span><i style="--k:var(${cor})"></i>${t}</span>`).join('')}<span><i class="li tr" style="--k:var(--plan)"></i>Planejado acumulado</span><span><i class="li" style="--k:var(--rec)"></i>Recebido acumulado</span></div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Planejado, chegada e recebido, com os acumulados. Os números estão na tabela abaixo.">${s}</svg>`;
    const svg = el.querySelector('svg'); let em = null;
    const sai = () => { if (em) em.classList.remove('on'); em = null; dica.hidden = true; };
    svg.onpointermove = svg.onpointerdown = (e) => {
      const g = e.target.closest('g[data-i]'); if (!g) return sai(); if (g !== em) { if (em) em.classList.remove('on'); em = g; g.classList.add('on'); }
      const i = Number(g.dataset.i), li = (cor, t, v) => `<div><i style="--k:var(${cor})"></i><span>${t}</span><b>${fmt(v)}</b></div>`;
      dica.innerHTML = `<b class="t">${nome(i)}</b>` + SERIES.filter(([k]) => k === 'planejado' || k === 'chegada' || k === 'plano' || c[k][i]).map(([k, t, cor]) => li(cor, t, c[k][i])).join('') + (c.anteriores[i] || c.posteriores[i] ? li('--rec', 'Recebido, ao todo', c.recebido[i]) : '') + '<hr>' + li('--plan', 'Planejado acumulado', acP[i]) + (i <= fim ? li('--rec', 'Recebido acumulado', acR[i]) : '');
      dica.hidden = false; const z = Number(getComputedStyle(document.body).zoom) || 1, b = dica.getBoundingClientRect(), x = Math.min(innerWidth - b.width - 8, Math.max(8, e.clientX + 16 + b.width > innerWidth ? e.clientX - b.width - 16 : e.clientX + 16)), y = Math.min(innerHeight - b.height - 8, Math.max(8, e.clientY - b.height / 2)); dica.style.left = x / z + 'px'; dica.style.top = y / z + 'px';
    };
    svg.onpointerleave = sai;
  };
})(window);
