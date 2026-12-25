# Recebimento · CGE

Páginas web do recebimento do MG CGE. Eram extensões do Chrome; agora abrem em qualquer navegador, inclusive no celular.

## Página principal e menu

O endereço do site abre a página principal: um quadro por módulo com os números do momento e a lista do que precisa de atenção. O mesmo menu lateral aparece em todos os módulos (no celular, pelo botão ☰): KPI Recebimento (`/kpi/`), Expedido e Não Chegou, TV de Recebimento, Mapa de veículos, Fila do pátio e Ordem de descarga (`/ordem-descarga/`). Na TV em tela cheia e no Painel de TV do Expedido o menu some. O tamanho de tudo se ajusta em um lugar só, `--escala` em `public/menu.css`; os ícones são um conjunto próprio, em `public/icones.js`.

- **Token do JMS:** um só para o sistema inteiro. Uma pessoa cola, em qualquer página ou no menu, e **todos passam a ver tudo, em qualquer aparelho, sem colar nada**. Cada pessoa tem o seu token e o de uma não tira o da outra: o servidor guarda todos os colados (até 20), usa o mais novo que o JMS aceita e, quando ele vence, passa para o seguinte. Tela do JMS que o usuário de uma pessoa não abre é consultada com o token de outra. Só quando não sobra nenhum as páginas pedem outro; assim que alguém cola, as telas abertas voltam sozinhas. Por isso quem tem o endereço vê as informações, inclusive nome e telefone dos motoristas: não divulgue o link.
- **Reinício do servidor:** ele perde a memória quando reinicia ou dorme (plano grátis do Render). Cada aparelho leva uma cópia do token num cookie cifrado, que nenhum script lê e que só o servidor abre com a `TV_CHAVE`: o primeiro que voltar devolve o token para todos.
- **Mesmos números:** a página principal usa os mesmos arquivos de regra e as mesmas leituras guardadas de cada módulo. O que uma aba lê do JMS as outras aproveitam, e a principal só lê quando nenhuma leu há pouco. Desconsiderados, ENC lançado e prioridades da fila também valem em todas.
- **Dias diferentes:** cada módulo conta o dia do seu jeito, e o quadro diz qual: KPI pelo dia da chegada, Expedido das 06h às 06h e TV das 22h às 22h. Por isso o recebido de um não é igual ao do outro.

## KPI Recebimento

Os tempos de cada viagem que chega ao MG CGE (as que terminam aqui e as que param e seguem).

| Indicador | Mede | Limite |
|---|---|---|
| Saída da origem | lacre na origem → saída real | tolerância de 10 min |
| Chegada no CGE | chegada planejada → chegada real | até o horário planejado |
| Espera no pátio | chegada real → deslacre | sem limite, só mede |
| Descarga | deslacre → fim da descarga da operação | máximo de 3 h |

Quando o JMS não tem a chegada, o deslacre ou o fim da descarga, valem o CHECK-IN, o DESLACRE e o TÉRMINO DESCARGA da planilha CGE Controle de Pátio do Feishu (aba REC), com a marca "Feishu". Sem um dos horários a viagem aparece como "sem registro" e fica fora do percentual. Nada é estimado. Quando os dois têm o horário e a diferença passa de 15 min, vale o do JMS e a tabela mostra também o da planilha; a página Expedido e Não Chegou faz igual.

## Visões

- **Período:** os quatro indicadores e a lista de viagens, por dias ou por mês.
- **Evolução:** os três últimos meses lado a lado, semana a semana, e a tabela mês a mês. Os meses mais antigos só são lidos quando alguém pede.
- **Carta de controle:** o resultado de cada dia com a média e os limites calculados dos próprios dados. Nos percentuais é uma carta p (média ± 3 desvios, conforme o número de viagens do dia); na espera no pátio, uma carta de valores individuais (média ± 2,66 × amplitude móvel média). Marca o dia fora dos limites e as sequências de 8 dias ou mais do mesmo lado da média. Os limites não são meta.
- **Fechamento do mês:** o resultado oficial ao lado do que seria sem desconsiderar nada, o mês anterior e a lista das viagens desconsideradas com o motivo. O botão Excel gera o arquivo do fechamento. O mês é o da chegada ao CGE; um mês não muda mais quando é lido depois de 10 dias do fim.
- **Check-in:** abre com as anomalias; as viagens normais ficam a um clique. Compara o nome de quem fez o check-in no CGE com o do motorista da viagem, e a hora do check-in com a **chegada apurada** (tolerância de 10 min, que dá para mudar na tela). A chegada apurada é a do rastreamento da Techis; quando ela não tem hora, ou a hora é impossível (depois do deslacre ou antes da saída da origem), vale o CHECK-IN da planilha do pátio. A fonte aparece ao lado de cada hora. Mostra também se o check-in foi pelo app do motorista ou por um usuário do JMS. Quando falta um dos nomes, a viagem não conta como anomalia de nome.

Cada viagem é lida do JMS uma vez e fica guardada no navegador de quem lê, por até 12 meses.

## Desconsiderar viagens e pacotes

Viagens (ID) e pacotes (remessa ou saca) podem sair da conta, sempre com um motivo. Nada é apagado, e a tela mostra quantos saíram.

- **Para todos:** crie na planilha CGE Controle de Pátio uma aba chamada `EXPURGO`, com as colunas `ID`, `MOTIVO` e `QUEM`. A página lê essa aba junto com a REC.
- **Só no próprio aparelho:** pelo botão Desconsiderar. Ele copia a lista no formato da aba, para colar na planilha.

A viagem sai dos indicadores daqui e da página Expedido e Não Chegou. O pacote só muda o número da página Expedido e Não Chegou: os indicadores daqui medem horários de viagem. A Produtividade não muda.

## Por que tem um servidor

O JMS só aceita pedidos vindos do site dele, e o App Secret do Feishu não pode ficar numa página que qualquer um abre. Por isso o GitHub Pages não serve: a página precisa do `server.js` rodando.

- O token do JMS é colado à mão por alguém e fica no servidor (`servidor/cofre.js`), que lê o JMS com ele para todos. As páginas nunca recebem o valor: mandam só a palavra `sistema`. Ele não vai para arquivo nem para o log.
- O App Secret fica só no servidor. A planilha só é entregue enquanto o sistema tem um token que o JMS aceita, e só com o ID da viagem, os três horários e a lista de desconsiderados.
- O servidor só faz consultas. Não grava nada no JMS nem na planilha.

## Página Produtividade

Uma página à parte, com recebimento, produção, expedição e piso por dia operacional. De propósito, nenhuma página aponta para ela: só abre quem tem o endereço. Ela usa o mesmo token do JMS e não lê nada sem ele.

- **JMS:** lê a Consulta das bipagens enquanto a página estiver aberta e guarda um resumo por dia no navegador. O turno escolhido na tela é lido primeiro, e o que ainda não foi lido aparece marcado. O recebido é toda remessa ou saca com bipe de descarga (sorter, coletor ou balança), uma vez, na hora do 1º bipe, sem o que já tinha chegado no dia anterior; um dia só fecha 1 h depois de acabar, já com os bipes que o coletor mandou atrasados. O JMS embaralha as páginas das listas longas (repete uns bipes e perde outros), então cada consulta pega só o intervalo que cabe em uma página.
- **Sorter:** só responde na rede da empresa, então os números vêm da planilha Sort Trace Data que ele exporta (botão "Planilha do sorter"), lida no próprio navegador. Conta a peça que saiu do sorter, na hora em que entrou; com mensagem de exceção é rejeito. Sem a planilha, a produção mostra só o manual e a tela avisa.
- **Histórico:** em Configuração dá para ligar a leitura dos últimos 30 dias, baixar em CSV ou JSON e importar o `historico-produtividade.json` da extensão.

## Página Expedido e Não Chegou

Mostra, por veículo, o que foi carregado e não foi descarregado, chegando no CGE e saindo do CGE. No recebimento, o prazo é de 5 h a partir do deslacre (aviso às 4h30).

- **Número:** é a lista "carregado mas não descarregado" do próprio JMS. Só entram veículos já deslacrados. Planejado = recebido + em descarga + expedido e não chegou. "Não descarregado" é falta do bipe de descarga daquela viagem; a remessa pode ter outro bipe no destino.
- **Quando vira "não chegou":** com a descarga concluída, com 5 h do deslacre ou, no recebimento, com o ENC lançado, o que vier primeiro. Antes disso a falta aparece como "em descarga". Descarga concluída é a hora de término do descarregamento da operação no JMS, na base onde o veículo descarrega. No recebimento, o DESLACRE e o TÉRMINO DESCARGA da planilha do Feishu valem quando o JMS não tem o horário, com a marca "Feishu". O veículo concluído aparece como "Concluído com falta" também depois das 5 h; "Tempo esgotado" é o que passou das 5 h sem conclusão. Na expedição, a viagem secundária não traz o término no JMS, então valem as 5 h.
- **Dia e turnos:** o dia vai das 06:00 às 06:00, pela hora do deslacre: T1 06h às 14h, T2 14h às 22h, T3 22h às 06h.
- **Alertas:** a aba precisa ficar aberta. Sirene e voz só no Painel de TV; notificação só depois que a pessoa permitir no navegador.
- **ENC lançado:** a marcação fica só no navegador em que foi feita e não grava nada no JMS.

## TV de Recebimento

Tela para a TV da operação, que também funciona no celular. Ela mostra motorista, placa, telefone e a posição dos caminhões. Abre em qualquer aparelho enquanto o sistema tiver um **token do JMS** que vale; quando ele vence, pode ser colado nela ou em qualquer outro aparelho.

- **Recebido:** cada pacote conta uma vez, na hora do primeiro bipe de descarga da viagem no JMS ("Monitoramento de descarga do veículo"). Não contam a etiqueta de saca nem o bipe da balança. O total de bipes de quem está na doca é conferido a cada 30 s. Sem o JMS vale a QTD RECEBIDA da planilha, na hora do término. A QTD PREVISTA nunca passa por recebido. A tela diz de onde veio a conta e avisa quando o JMS e a planilha não batem (mais de 50 pacotes e 2%).
- **Previsto, pátio e fila:** planilha CGE Controle de Pátio. Previsto = recebido + pendente + o que não veio nas viagens já descarregadas. O dia vai das 22:00 da véspera às 22:00 (T3 22h às 06h, T1 06h às 14h, T2 14h às 22h).
- **Chegada e previsão:** a chegada é a da Techis; sem ela, o check-in; sem ele, o GPS dentro do pátio. A previsão é a da Techis, depois a do JMS e por último o plano com o atraso que a viagem já tem, sempre com a fonte ao lado.
- **Mapa de veículos:** lista do mais perto ao mais longe com rota, ID, placas, motorista e o botão que abre o WhatsApp dele (o telefone é o do JMS). O mapa tem ruas, trânsito, satélite e escuro, anéis de 100, 250 e 500 km e rastros; tocando num caminhão aparecem o caminho que falta pela estrada, as paradas e a cidade onde ele está. `?mapa` no endereço abre direto nele.
- **Fila do pátio:** prioridade (vale em todas as telas) e etiquetas A4 com QR da viagem e do WhatsApp do motorista. Embaixo de cada caminhão, o cruzamento das fontes.
- **Cruzamento das fontes:** cada caminhão é casado pelo ID entre planilha, JMS e Techis. Chegada, check-in, deslacre, término, quantidade, placa, previsão e situação que não batem aparecem com os valores de cada fonte, qual vale, a causa provável e o que corrigir (`cruzar`, em `regras.js`). A mesma conta serve a Fila, a Conferência da Ordem de descarga, a TV e a página principal. Fonte que ainda não foi lida não acusa nada.
- **Token do JMS:** é o do sistema. Dá para trocar em ⚙ ou no botão que aparece no aviso.
- **Fonte parada:** a tela mostra a hora da última leitura e o motivo, e não passa número velho por atual.

## Ordem de descarga

Diz qual caminhão descarregar primeiro para a carga pegar a próxima saída do CGE, até que horas começar e o que se perde se esperar. Usa os mesmos caminhões da TV, do mapa e da fila, cruzados pelo ID entre JMS, planilha e Techis, e abre com o mesmo token.

- **Horário das saídas:** só do JMS. Vale a viagem criada; enquanto ela não existe, vale o cadastro da linha (Gestão de Linha Principal e Secundária): só linha habilitada, dentro da vigência e que roda no dia da semana, sempre marcado como "só no cadastro". O H EXPED do plano de docas aparece apenas para comparar.
- **Destino dos pacotes:** os bipes de carregamento de cada viagem no JMS, sem repetido, sem etiqueta de saca, sem o que segue para outra base e sem o que desceu numa parada antes do CGE. Do servidor só saem totais por base.
- **Em qual saída cada base vai:** 1) o caminhão em que ela embarcou nas últimas 48 h; 2) a linha que para nela; 3) o grupo do plano de docas; 4) grupo sem saída própria segue pelo MG CHV. Fora disso aparece "sem saída confirmada": nenhum horário é presumido.
- **Começar até:** hora da saída menos o tempo de descarga e triagem (120 min, dá para mudar na tela). Priorizar: folga de até 60 min; atenção: até 120 min. Prioridade da planilha ou marcada na Fila do pátio vem sempre antes.
- **Conferência:** cada ponto em que as fontes não batem, com os dois valores, qual vale, a causa provável e o que corrigir.
- **Excel:** a ordem com a carga por base, as saídas e a conferência; e a planilha por horário de chegada (12:00 e 16:00, dá para mudar), uma coluna por base.

## Configuração

| Variável | O que é |
|---|---|
| `FEISHU_APP_ID` | App ID do app do Feishu que lê a planilha |
| `FEISHU_APP_SECRET` | App Secret do mesmo app |
| `FEISHU_PLANILHA` | link da planilha (`https://…/sheets/…`) |
| `TECHIS_USUARIO` e `TECHIS_SENHA` | acesso ao portal da Techis, de onde sai a chegada apurada do check-in |
| `TV_CHAVE` | segredo que assina a liberação dos aparelhos na TV, no mapa e na fila, com 16 letras ou mais; ninguém precisa digitar |
| `MAPBOX_TOKEN` | token público do Mapbox (`pk.…`), para o mapa da TV |
| `FEISHU_DOCAS` | opcional: link do plano de docas. Sem ela vale o que está em `servidor/docas.js`, cifrado com o App Secret |
| `PORT` | porta do servidor (padrão 3000) |

Sem as três do Feishu a página funciona só com os horários do JMS.

Sem as duas da Techis a chegada apurada fica com a hora do pátio, e a TV fica sem posição nem previsão dos caminhões. Sem `TV_CHAVE` a TV fica desligada; sem `MAPBOX_TOKEN` ela funciona sem o fundo do mapa e sem o caminho pela estrada.

**Nunca coloque o App Secret, a senha da Techis nem a chave da TV em um arquivo do repositório: ele é público.** Use as variáveis da hospedagem ou um arquivo `.env`, que o Git ignora.

## Rodar no computador

Precisa do [Node.js](https://nodejs.org) 20.12 ou mais novo. Não há nada para instalar além dele.

1. Copie `.env.example` para `.env` e preencha.
2. Rode `npm start` e abra http://localhost:3000.

Para ver a tela com viagens inventadas, sem JMS nem Feishu: `npm run simulado` (o token aparece no terminal).

## Publicar no Render

1. Em [render.com](https://render.com), entre com o GitHub.
2. **New > Blueprint** e escolha este repositório. O `render.yaml` já traz a configuração.
3. Preencha as variáveis do Feishu e da Techis quando ele pedir e confirme.

Qualquer hospedagem que rode Node serve, desde que use HTTPS: o token do JMS viaja quando alguém cola, e a cópia cifrada vai no cookie.

## Estrutura

- Celular e tablet (até 900 px de largura): todas as páginas trocam as tabelas largas por cartões, sem rolar para o lado; no computador e na TV nada muda.
- `public/`: as páginas. `inicio.js` é a principal, `menu.js` e `menu.css` o menu de todas e `kpi/` a página do KPI, que usa os arquivos da raiz. Na pasta da TV, `regras.js` tem as contas (as mesmas no servidor e na tela), `app.js` a tela, `mapa.js` o mapa, `voz.js` os avisos falados e `etiquetas.js` a fila do pátio. `analiserecebcore.js` tem as regras dos indicadores, `analisereceb.js` a tela, `gestao.js` as visões de gestão, `memoria.js` guarda as viagens lidas, `expurgo.js` a lista e a janela de desconsiderados, `tokenjms.js` guarda o token no navegador, `excel.js` baixa a biblioteca do Excel só quando alguém pede uma planilha e `ignorar.js` lista as viagens fixas no código que nenhuma página lê. Na pasta da Produtividade, `calculo.js` tem as regras, `motor.js` a leitura, `planilha.js` abre a planilha do sorter, `tela.js` o painel, e `docas.js` e `segmentos.js` os cadastros.
- `servidor/`: `app.js` entrega as páginas e repassa as consultas; `feishu.js` lê a planilha; `techis.js` lê a chegada no CGE e a posição dos caminhões pelo rastreamento; `tv.js` junta tudo para a TV, com `viagens.js` (viagens a caminho no JMS), `descargas.js` (bipes de descarga) e `mapbox.js` (mapa, caminho e cidade). Para a Ordem de descarga, `saidas.js` lê as linhas e as viagens que saem, `cargas.js` o destino dos pacotes e `docas.js` o plano de docas; as contas estão em `public/ordem-descarga/regras.js`.
- `test/`: testes (`npm test`) e os dados inventados.
