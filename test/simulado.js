'use strict';
/* Página com viagens inventadas, para ver a tela sem JMS nem Feishu: npm run simulado */
const { criarServidor } = require('../servidor/app.js'), { subir, TOKEN, SEGREDO } = require('./falso.js');
(async () => {
  const expurgo = [['ID ou pacote', 'Motivo', 'Quem decidiu'], ['TESTE00003', 'Caminhão quebrou na estrada', 'Coordenação'], ['TESTE00009', 'Lacre lançado errado na origem', 'Coordenação']];
  const f = await subir(Number(process.env.VIAGENS) || 1150, Number(process.env.PASSO) || 20, true, expurgo), porta = Number(process.env.PORT) || 3000;
  criarServidor({ jms: f.url, feishu: f.url, appId: 'app', secret: SEGREDO, planilha: 'https://x/sheets/abc' }).listen(porta, () => console.log(`Dados inventados em http://localhost:${porta} · token: ${TOKEN}`));
})();
