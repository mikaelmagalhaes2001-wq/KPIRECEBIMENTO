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

- **JMS:** lê a Consulta das bipagens enquanto a página estiver aberta e guarda um resumo por dia no navegador. O turno escolhido na tela é lido primeiro, e o que ainda não foi lido aparece marcado. O recebido conta na hora do 1º bipe; um dia só fecha 1 h depois de acabar, já com os bipes que o coletor mandou atrasados.
- **Sorter:** só responde na rede da empresa, então os números vêm da planilha Sort Trace Data que ele exporta (botão "Planilha do sorter"), lida no próprio navegador. Conta a peça que saiu do sorter, na hora em que entrou; com mensagem de exceção é rejeito. Sem a planilha, a produção mostra só o manual e a tela avisa.
- **Histórico:** em Configuração dá para ligar a leitura dos últimos 30 dias, baixar em CSV ou JSON e importar o `historico-produtividade.json` da extensão.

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

- `public/`: as páginas. `analiserecebcore.js` tem as regras dos indicadores, `analisereceb.js` a tela, `tokenjms.js` guarda o token no navegador e `ignorar.js` lista as viagens desconsideradas. Na pasta da Produtividade, `calculo.js` tem as regras, `motor.js` a leitura, `planilha.js` abre a planilha do sorter, `tela.js` o painel, e `docas.js` e `segmentos.js` os cadastros.
- `servidor/`: `app.js` entrega as páginas e repassa as consultas; `feishu.js` lê a planilha.
- `test/`: testes (`npm test`) e os dados inventados.
