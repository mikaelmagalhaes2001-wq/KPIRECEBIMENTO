'use strict';
/* Um erro que ninguém tratou derruba o processo do Node, e com ele tudo o que o servidor já leu (são uns 15 minutos para ler de novo). Aqui ele é anotado e o servidor segue: cada leitura já se refaz sozinha na volta seguinte.
   Em /saude saem só quantos foram e o lugar no código, nunca a mensagem, que pode trazer dado da operação. */
let n = 0, onde = '';
const lugar = (e) => (String((e && e.stack) || '').match(/((?:servidor|public)\/[\w./-]+:\d+)/) || [])[1] || String((e && (e.code || e.name)) || 'sem lugar').slice(0, 40);
function anotar(e) { n++; onde = lugar(e); console.log('Erro não tratado em ' + onde); }
function proteger(processo = process) { processo.on('uncaughtException', anotar); processo.on('unhandledRejection', anotar); }
module.exports = { proteger, escapados: () => (n ? { escapados: { n, onde } } : {}) };
