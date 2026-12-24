# KPI Recebimento · CGE

Página web com os tempos de cada viagem que chega ao MG CGE (as que terminam aqui e as que param e seguem). Era uma extensão do Chrome; agora abre em qualquer navegador, inclusive no celular.

| Indicador | Mede | Limite |
|---|---|---|
| Saída da origem | lacre na origem → saída real | tolerância de 10 min |
| Chegada no CGE | chegada planejada → chegada real | até o horário planejado |
| Espera no pátio | chegada real → deslacre | sem limite, só mede |
| Descarga | deslacre → fim da descarga da operação | máximo de 3 h |

Quando o JMS não tem a chegada, o deslacre ou o fim da descarga, valem o CHECK-IN, o DESLACRE e o TÉRMINO DESCARGA da planilha CGE Controle de Pátio do Feishu (aba REC), com a marca "Feishu". Sem um dos horários a viagem aparece como "sem registro" e fica fora do percentual. Nada é estimado.

## Por que tem um servidor

O JMS só aceita pedidos vindos do site dele, e o App Secret do Feishu não pode ficar numa página que qualquer um abre. Por isso o GitHub Pages não serve: a página precisa do `server.js` rodando.

- Cada pessoa cola o próprio token do JMS. Ele fica no navegador dela; o servidor só o repassa ao JMS, sem gravar.
- O App Secret fica só no servidor. A planilha só é entregue a quem tem um token que o JMS aceita, e só com o ID da viagem e os três horários.
- O servidor só faz consultas. Não grava nada no JMS nem na planilha.

## Página Produtividade

Há uma segunda página, com recebimento, produção, expedição e piso por dia operacional. De propósito, nenhuma página aponta para ela: só abre quem tem o endereço. Ela usa o mesmo token do JMS e não lê nada sem ele.

- **JMS:** lê a Consulta das bipagens enquanto a página estiver aberta e guarda um resumo por dia no navegador. O turno escolhido na tela é lido primeiro, e o que ainda não foi lido aparece marcado. O recebido é toda remessa ou saca com bipe de descarga (sorter, coletor ou balança), uma vez, na hora do 1º bipe, sem o que já tinha chegado no dia anterior; um dia só fecha 1 h depois de acabar, já com os bipes que o coletor mandou atrasados. O JMS embaralha as páginas das listas longas (repete uns bipes e perde outros), então cada consulta pega só o intervalo que cabe em uma página.
- **Sorter:** só responde na rede da empresa, então os números vêm da planilha Sort Trace Data que ele exporta (botão "Planilha do sorter"), lida no próprio navegador. Conta a peça que saiu do sorter, na hora em que entrou; com mensagem de exceção é rejeito. Sem a planilha, a produção mostra só o manual e a tela avisa.
- **Histórico:** em Configuração dá para ligar a leitura dos últimos 30 dias, baixar em CSV ou JSON e importar o `historico-produtividade.json` da extensão.

## Página Expedido e Não Chegou

Terceira página, também sem nenhum link apontando para ela. Mostra, por veículo, o que foi carregado e não foi descarregado, chegando no CGE e saindo do CGE. No recebimento, o prazo é de 5 h a partir do deslacre (aviso às 4h30).

- **Número:** é a lista "carregado mas não descarregado" do próprio JMS. Só entram veículos já deslacrados. Planejado = recebido + em descarga + expedido e não chegou. "Não descarregado" é falta do bipe de descarga daquela viagem; a remessa pode ter outro bipe no destino.
- **Quando vira "não chegou":** com a descarga concluída, com 5 h do deslacre ou, no recebimento, com o ENC lançado, o que vier primeiro. Antes disso a falta aparece como "em descarga". Descarga concluída é a hora de término do descarregamento da operação no JMS, na base onde o veículo descarrega. No recebimento, o DESLACRE e o TÉRMINO DESCARGA da planilha do Feishu valem quando o JMS não tem o horário, com a marca "Feishu". O veículo concluído aparece como "Concluído com falta" também depois das 5 h; "Tempo esgotado" é o que passou das 5 h sem conclusão. Na expedição, a viagem secundária não traz o término no JMS, então valem as 5 h.
- **Dia e turnos:** o dia vai das 06:00 às 06:00, pela hora do deslacre: T1 06h às 14h, T2 14h às 22h, T3 22h às 06h.
- **Alertas:** a aba precisa ficar aberta. Sirene e voz só no Painel de TV; notificação só depois que a pessoa permitir no navegador.
- **ENC lançado:** a marcação fica só no navegador em que foi feita e não grava nada no JMS.

## Configuração

| Variável | O que é |
|---|---|
| `FEISHU_APP_ID` | App ID do app do Feishu que lê a planilha |
| `FEISHU_APP_SECRET` | App Secret do mesmo app |
| `FEISHU_PLANILHA` | link da planilha (`https://…/sheets/…`) |
| `PORT` | porta do servidor (padrão 3000) |

Sem as três do Feishu a página funciona só com os horários do JMS.

**Nunca coloque o App Secret em um arquivo do repositório.** Use as variáveis da hospedagem ou um arquivo `.env`, que o Git ignora.

## Rodar no computador

Precisa do [Node.js](https://nodejs.org) 20.12 ou mais novo. Não há nada para instalar além dele.

1. Copie `.env.example` para `.env` e preencha.
2. Rode `npm start` e abra http://localhost:3000.

Para ver a tela com viagens inventadas, sem JMS nem Feishu: `npm run simulado` (o token aparece no terminal).

## Publicar no Render

1. Em [render.com](https://render.com), entre com o GitHub.
2. **New > Blueprint** e escolha este repositório. O `render.yaml` já traz a configuração.
3. Preencha as três variáveis do Feishu quando ele pedir e confirme.

Qualquer hospedagem que rode Node serve, desde que use HTTPS: o token do JMS viaja em cada consulta.

## Estrutura

- Celular e tablet (até 900 px de largura): as três páginas trocam as tabelas largas por cartões, sem rolar para o lado; no computador e na TV nada muda.
- `public/`: as páginas. `analiserecebcore.js` tem as regras dos indicadores, `analisereceb.js` a tela, `tokenjms.js` guarda o token no navegador, `excel.js` baixa a biblioteca do Excel só quando alguém pede uma planilha e `ignorar.js` lista as viagens desconsideradas. Na pasta da Produtividade, `calculo.js` tem as regras, `motor.js` a leitura, `planilha.js` abre a planilha do sorter, `tela.js` o painel, e `docas.js` e `segmentos.js` os cadastros.
- `servidor/`: `app.js` entrega as páginas e repassa as consultas; `feishu.js` lê a planilha.
- `test/`: testes (`npm test`) e os dados inventados.
