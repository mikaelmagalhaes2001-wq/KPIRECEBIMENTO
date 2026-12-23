'use strict';
const { criarServidor } = require('./servidor/app.js');
try { process.loadEnvFile(); } catch (_) { /* sem .env: valem as variáveis da hospedagem */ }

const { FEISHU_APP_ID: appId, FEISHU_APP_SECRET: secret, FEISHU_PLANILHA: planilha } = process.env, porta = Number(process.env.PORT) || 3000;
criarServidor({ appId, secret, planilha, aquecer: true }).listen(porta, () => {
  console.log('KPI Recebimento em http://localhost:' + porta);
  if (!appId || !secret || !planilha) console.log('Planilha do Feishu desligada: faltam FEISHU_APP_ID, FEISHU_APP_SECRET ou FEISHU_PLANILHA. A página usa só o JMS.');
});
