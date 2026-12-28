'use strict';
/* PEDAÇOS: uma resposta grande montada com partes que já estavam comprimidas. O Expedido inteiro tem 11,5 MB de texto: comprimir tudo na hora em que alguém abria levava de 7 a 28 segundos na
   hospedagem grátis (28/12/2026). Agora cada veículo é comprimido uma vez, quando muda, e a resposta é só juntar.
   Funciona porque a parte fechada com Z_FULL_FLUSH termina num byte inteiro e não depende da anterior; o gzip só pede, no fim, o tamanho e a soma de verificação (CRC) do texto todo,
   e a soma do todo sai da soma das partes (a conta do crc32_combine da zlib). */
const zlib = require('node:zlib');
const TAB = Int32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1; return n; });
const crcSemZlib = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }, crc = zlib.crc32 || crcSemZlib;   // zlib.crc32 só existe do Node 20.15 em diante
const vezes = (m, v) => { let s = 0; for (let i = 0; v; v >>>= 1, i++) if (v & 1) s ^= m[i]; return s; }, dobro = (m) => m.map((x) => vezes(m, x));
/** a soma de a+b, sabendo a soma de cada um e o tamanho de b */
function somar(a, b, tam) {
  if (!tam) return a; let m = dobro(dobro([0xedb88320 | 0, ...Array.from({ length: 31 }, (_, i) => 1 << i)])); for (let n = tam; n; n = Math.floor(n / 2)) { m = dobro(m); if (n % 2) a = vezes(m, a); }   // m = o efeito de 8, 16, 32… zeros no fim
  return (a ^ b) >>> 0;
}
const parte = (texto, level = 5) => { const b = Buffer.from(texto); return { z: zlib.deflateRawSync(b, { level, finishFlush: zlib.constants.Z_FULL_FLUSH }), n: b.length, c: crc(b) }; };
const CAB = Buffer.from([31, 139, 8, 0, 0, 0, 0, 0, 0, 255]), FIM = Buffer.from([3, 0]);
/** partes em ordem -> gzip de todas elas juntas */
function juntar(partes) {
  let c = 0, n = 0; for (const p of partes) { c = somar(c, p.c, p.n); n += p.n; } const fim = Buffer.alloc(8); fim.writeUInt32LE(c >>> 0, 0); fim.writeUInt32LE(n >>> 0, 4);
  return Buffer.concat([CAB, ...partes.map((p) => p.z), FIM, fim]);
}
module.exports = { parte, juntar, somar, crcSemZlib };
