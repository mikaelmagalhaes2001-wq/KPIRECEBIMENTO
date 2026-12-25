'use strict';
/* Voz da TV: a voz brasileira do próprio navegador, sem serviço de fora. Uma frase por vez (a voz do Google corta falas longas); placa e ID letra a letra. */
(function (root) {
  const VELOCIDADE = 1.1, MAX_FILA = 80, S = root.speechSynthesis;
  const NOMES = { A: 'á', B: 'bê', C: 'cê', D: 'dê', E: 'é', F: 'éfe', G: 'gê', H: 'agá', I: 'í', J: 'jota', K: 'cá', L: 'éle', M: 'ême', N: 'êne', O: 'ó', P: 'pê', Q: 'quê', R: 'érre', S: 'ésse', T: 'tê', U: 'ú', V: 'vê', W: 'dáblio', X: 'xis', Y: 'ípsilon', Z: 'zê', 0: 'zero', 1: 'um', 2: 'dois', 3: 'três', 4: 'quatro', 5: 'cinco', 6: 'seis', 7: 'sete', 8: 'oito', 9: 'nove' };
  const soletrar = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').split('').map((c) => NOMES[c]).join(', ');
  // rota "CHV-CGE-0000-1" falada como "Origem CHV. Destino CGE."; horário e sequência não são lidos
  const rota = (s) => String(s || '').toUpperCase().split('-').map((p) => p.trim()).filter((p) => /[A-Z]/.test(p)).map((p, i) => `${i ? 'Destino' : 'Origem'} ${p.length <= 3 ? soletrar(p) : p}.`).join(' ');
  const SIGLAS = /\b(AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO) ([A-Z]{3})\b/g;
  const limpar = (s) => String(s || '').replace(SIGLAS, (m, uf, sg) => `${soletrar(uf)}, ${soletrar(sg)}`).replace(/\+/g, '').replace(/[^\p{L}\p{N}\s.,:;!?()-]/gu, ', ').replace(/\b([A-Z]{4}\d{8,})\b/g, (m) => soletrar(m)).replace(/(\d+)h(\d{2})/g, (m, h, mi) => `${Number(h)} ${Number(h) === 1 ? 'hora' : 'horas'} e ${Number(mi)} minutos`).replace(/(\d+)d (\d+)h\b/g, (m, d, h) => `${d} ${d === '1' ? 'dia' : 'dias'} e ${h} ${h === '1' ? 'hora' : 'horas'}`).replace(/(\d+)h\b/g, '$1 horas').replace(/(\d+)min\b/g, '$1 minutos').replace(/(\s*,)+/g, ',').replace(/^[,\s]+/, '').trim();
  const voz = () => { const l = S ? S.getVoices() : [], br = l.filter((v) => /^pt[-_]BR/i.test(v.lang)); return br.find((v) => /google/i.test(v.name)) || br.find((v) => /francisca|maria|luciana|female|feminin/i.test(v.name)) || br[0] || l.find((v) => /^pt/i.test(v.lang)) || null; };
  if (S) S.getVoices();   // a lista de vozes só carrega depois da primeira consulta
  const dizer = (t) => new Promise((fim) => { if (!S) return fim(); const u = new root.SpeechSynthesisUtterance(t), v = voz(); u.lang = 'pt-BR'; u.rate = VELOCIDADE; if (v) u.voice = v; u.onend = u.onerror = fim; S.speak(u); setTimeout(fim, 30000); });

  // o navegador só libera som depois de um toque na página
  let ctx = null, fila = Promise.resolve(), esperando = 0;
  const ligado = () => !!ctx && ctx.state === 'running';
  async function ligar() { if (!ctx) { const C = root.AudioContext || root.webkitAudioContext; if (!C) return false; ctx = new C(); } if (ctx.state !== 'running') await Promise.race([ctx.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]); return ligado(); }   // sem o toque, resume() nunca responde
  function campainha() {
    if (!ligado()) return;
    for (const [hz, ini] of [[880, 0], [1174, 0.22]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + ini;
      o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.4);
    }
  }
  /** partes = frases; ativa() = o aviso ainda vale? Quando deixa de valer (a planilha foi preenchida) a fala é cortada. Devolve null com o som desligado, ou uma promessa que termina com a fala */
  function falar(partes, ativa) {
    const l = [].concat(partes).map(limpar).filter(Boolean); if (!l.length || !ligado() || esperando >= MAX_FILA) return null;
    esperando++;
    fila = fila.then(async () => {
      let corte = false; const vale = () => !ativa || !!ativa(), vigia = ativa ? setInterval(() => { if (!corte && !vale()) { corte = true; if (S) S.cancel(); } }, 500) : 0;
      try { for (const t of l) { if (corte || !vale()) break; await dizer(t); } } finally { clearInterval(vigia); }
    }).catch(() => {}).finally(() => { esperando--; });
    return fila;
  }
  root.TVVOZ = { falar, soletrar, rota, limpar, ligar, ligado, campainha };
})(window);
