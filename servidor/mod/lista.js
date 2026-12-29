'use strict';
/* Os módulos de indicadores, na ordem em que o servidor os lê: os que fecham em segundos primeiro, os de dezenas de milhares de linhas por último */
const prazos = require('./prazos.js'), faltas = require('./faltas.js');
module.exports = [require('./gestao.js'), require('./docas.js'), require('./piso.js'), require('./expedicao.js'), require('./saidas.js'), require('./matriz.js').matriz, require('./sacas.js').sacas, require('./triagem.js').triagem, prazos.scsc, faltas.recebimento, faltas.expedicao, require('./extravios.js'), require('./avarias.js'), require('./semmov.js'), prazos.schub];
