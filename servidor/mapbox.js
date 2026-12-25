'use strict';
/* Mapbox pelo servidor: o navegador nunca recebe o token. Entrega os quadradinhos do mapa (ruas, trânsito, satélite, escuro), o caminho pela estrada e o nome da cidade. */
const ESTILOS = { ruas: 'streets-v12', transito: 'traffic-day-v2', satelite: 'satellite-streets-v12', escuro: 'dark-v11' };
const MAX_BYTES = 48 * 1024 * 1024, VALE_TRANSITO = 5 * 60e3, VALE_ESTILO = 7 * 864e5, VALE_ROTA = 5 * 60e3, MAX_PARADAS = 12;
const ponto = (p) => `${(+p.lng).toFixed(5)},${(+p.lat).toFixed(5)}`;

function criarMapbox({ token, base = 'https://api.mapbox.com', relogio = Date.now }, Falha) {
  const quadros = new Map(), rotas = new Map(), lugares = new Map(); let bytes = 0;
  async function buscar(caminho, busca = '') {
    if (!token) throw new Falha(404, 'mapa desligado: falta MAPBOX_TOKEN');
    let r; try { r = await fetch(`${base}${caminho}?${busca ? busca + '&' : ''}access_token=${encodeURIComponent(token)}`, { redirect: 'manual', signal: AbortSignal.timeout(15e3) }); } catch (_) { throw new Falha(502, 'o Mapbox não respondeu'); }
    if (!r.ok) throw new Falha(502, 'o Mapbox respondeu ' + r.status); return r;
  }
  /** um quadradinho do mapa, com memória de até 48 MB (o de trânsito vale 5 min) */
  async function quadro(estilo, z, x, y) {
    if (!Object.hasOwn(ESTILOS, estilo) || z > 19 || x >= 2 ** z || y >= 2 ** z) throw new Falha(400, 'pedido inválido');
    const k = [estilo, z, x, y].join('/'), vale = estilo === 'transito' ? VALE_TRANSITO : VALE_ESTILO; let g = quadros.get(k);
    if (g) { quadros.delete(k); if (g.ate > relogio()) quadros.set(k, g); else { bytes -= g.corpo.length; g = null; } }
    if (!g) {
      const r = await buscar(`/styles/v1/mapbox/${ESTILOS[estilo]}/tiles/512/${z}/${x}/${y}@2x`), tipo = r.headers.get('content-type') || ''; if (!/^image\/(png|jpeg|webp)$/.test(tipo)) throw new Falha(502, 'o Mapbox não mandou uma imagem');
      g = { tipo, corpo: Buffer.from(await r.arrayBuffer()), ate: relogio() + vale }; const velho = quadros.get(k); if (velho) { bytes -= velho.corpo.length; quadros.delete(k); } quadros.set(k, g); bytes += g.corpo.length;
      for (const [c, v] of quadros) { if (bytes <= MAX_BYTES) break; quadros.delete(c); bytes -= v.corpo.length; }
    }
    return { tipo: g.tipo, corpo: g.corpo, segundos: Math.max(1, Math.round((g.ate - relogio()) / 1000)) };
  }
  const comMemoria = (m, k, vale, f) => { const g = m.get(k); if (g && g.ate > relogio()) return g.p; const p = f(); m.delete(k); m.set(k, { p, ate: relogio() + vale }); p.catch(() => { if (m.get(k) && m.get(k).p === p) m.delete(k); }); if (m.size > 300) m.delete(m.keys().next().value); return p; };
  /** caminho pela estrada passando pelos pontos -> { km, min, linha } (linha no formato compacto do Mapbox); min é de carro, com o trânsito de agora quando transito = true */
  function rota(pontos, transito) {
    const l = pontos.length > MAX_PARADAS ? [pontos[0], ...pontos.slice(-(MAX_PARADAS - 1))] : pontos, c = l.map(ponto).join(';'), perfil = transito ? 'driving-traffic' : 'driving';
    return comMemoria(rotas, perfil + c, transito ? VALE_ROTA : 30 * 60e3, async () => {
      const j = await (await buscar(`/directions/v5/mapbox/${perfil}/${c}`, 'overview=full&geometries=polyline')).json(), r = j && j.routes && j.routes[0]; if (!r) throw new Falha(502, 'o Mapbox não achou caminho');
      return { km: Math.round(r.distance / 1000), min: Math.round(r.duration / 60), linha: r.geometry };
    });
  }
  /** cidade (e bairro ou distrito) onde está o ponto; memória por quadrado de ~1 km */
  const lugar = (p) => comMemoria(lugares, `${(+p.lat).toFixed(2)},${(+p.lng).toFixed(2)}`, 864e5, async () => {
    const j = await (await buscar(`/geocoding/v5/mapbox.places/${ponto(p)}.json`, 'types=place,locality,district&language=pt&limit=1')).json(), f = j && j.features && j.features[0]; if (!f) return '';
    return String(f.place_name_pt || f.place_name || f.text || '').replace(/, Brasil$/i, '');
  });
  return { ligado: !!token, quadro, rota, lugar };
}

module.exports = { criarMapbox, ESTILOS };
