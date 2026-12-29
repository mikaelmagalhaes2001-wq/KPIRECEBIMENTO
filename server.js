'use strict';
/* Memória: a hospedagem grátis derruba o processo que passa de 512 MB, e com ele tudo o que já foi lido. Nos mesmos limites (512 MB e 15% de um núcleo), em 28/12/2026, o Node como vem chegou a 476 MB em sete minutos e,
   com estes ajustes, a 206 MB: menos áreas de alocação, blocos grandes devolvidos ao sistema na hora e pilha com teto. Só valem no início do processo, então ele se troca por si mesmo uma vez. */
const AJUSTE = { MALLOC_ARENA_MAX: '2', MALLOC_MMAP_THRESHOLD_: '131072', MALLOC_TRIM_THRESHOLD_: '131072' };
if (process.env.RENDER && !process.env.MALLOC_ARENA_MAX && typeof process.execve === 'function') {
  try { process.execve(process.execPath, [process.execPath, '--max-old-space-size=300', '--max-semi-space-size=8', ...process.argv.slice(1)], { ...process.env, ...AJUSTE }); } catch (e) { console.log('Partida sem o ajuste de memória: ' + e.message); }
}
const { criarServidor } = require('./servidor/app.js');
require('./servidor/escapou.js').proteger();
try { process.loadEnvFile(); } catch (_) { /* sem .env: valem as variáveis da hospedagem */ }

const { FEISHU_APP_ID: appId, FEISHU_APP_SECRET: secret, FEISHU_PLANILHA: planilha, TECHIS_USUARIO: usuarioTechis, TECHIS_SENHA: senhaTechis, TV_CHAVE: chaveTv, MAPBOX_TOKEN: mapbox, FEISHU_DOCAS: docas } = process.env, porta = Number(process.env.PORT) || 3000;
const srv = criarServidor({ appId, secret, planilha, usuarioTechis, senhaTechis, chaveTv, mapbox, docas, aquecer: true, vigiar: true, passar: true, publico: process.env.RENDER_EXTERNAL_URL });
srv.on('error', (e) => { console.log('Não abriu a porta ' + porta + ': ' + e.code); process.exit(1); });
// a publicação nova recebe da que está no ar o que ela já leu (servidor/passagem.js); sem ninguém no ar, desiste em pouco mais de um minuto
srv.passar(process.env.RENDER_EXTERNAL_URL).finally(() => srv.listen(porta, () => {
  console.log('KPI Recebimento em http://localhost:' + porta);
  if (!appId || !secret || !planilha) console.log('Planilha do Feishu desligada: faltam FEISHU_APP_ID, FEISHU_APP_SECRET ou FEISHU_PLANILHA. A página usa só o JMS.');
  if (!usuarioTechis || !senhaTechis) console.log('Techis desligada: faltam TECHIS_USUARIO ou TECHIS_SENHA. A chegada apurada do check-in fica com a hora do pátio.');
}));
