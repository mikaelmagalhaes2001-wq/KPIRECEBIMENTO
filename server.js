'use strict';
const { criarServidor } = require('./servidor/app.js');
try { process.loadEnvFile(); } catch (_) { /* sem .env: valem as variáveis da hospedagem */ }

const { FEISHU_APP_ID: appId, FEISHU_APP_SECRET: secret, FEISHU_PLANILHA: planilha, TECHIS_USUARIO: usuarioTechis, TECHIS_SENHA: senhaTechis, TV_CHAVE: chaveTv, MAPBOX_TOKEN: mapbox, FEISHU_DOCAS: docas } = process.env, porta = Number(process.env.PORT) || 3000;
criarServidor({ appId, secret, planilha, usuarioTechis, senhaTechis, chaveTv, mapbox, docas, aquecer: true, vigiar: true, publico: process.env.RENDER_EXTERNAL_URL }).listen(porta, () => {
  console.log('KPI Recebimento em http://localhost:' + porta);
  if (!appId || !secret || !planilha) console.log('Planilha do Feishu desligada: faltam FEISHU_APP_ID, FEISHU_APP_SECRET ou FEISHU_PLANILHA. A página usa só o JMS.');
  if (!usuarioTechis || !senhaTechis) console.log('Techis desligada: faltam TECHIS_USUARIO ou TECHIS_SENHA. A chegada apurada do check-in fica com a hora do pátio.');
});
