'use strict';
/* Página com viagens inventadas, para ver a tela sem JMS nem Feishu: npm run simulado */
const { criarServidor } = require('../servidor/app.js'), { subir, TOKEN, SEGREDO } = require('./falso.js');
(async () => {
  const f = await subir(90, Number(process.env.PASSO) || 20, true), porta = Number(process.env.PORT) || 3000;
  criarServidor({ jms: f.url, feishu: f.url, appId: 'app', secret: SEGREDO, planilha: 'https://x/sheets/abc' }).listen(porta, () => console.log(`Dados inventados em http://localhost:${porta} · token: ${TOKEN}`));
})();
