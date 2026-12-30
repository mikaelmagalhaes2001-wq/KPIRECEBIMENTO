'use strict';
/** quantos pacotes cabem numa página de 100 bipes, pela média do que o próprio JMS vem respondendo: lote que passa de 100 é dividido e pedido de novo, e o primeiro pedido foi à toa. f() = tamanho do lote; f(pacotes, bipes) = aprende */
function lotePor(comeco, max = 60) { let n = 0, b = 0; return (ids, bipes) => { if (ids === undefined) return n < 60 ? comeco : Math.max(1, Math.min(max, Math.floor(80 / Math.max(0.5, b / n)))); n += ids; b += bipes; if (n > 5000) { n /= 2; b /= 2; } }; }
module.exports = { lotePor };
