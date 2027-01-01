# Recebimento · CGE

Páginas web do recebimento do MG CGE. Eram extensões do Chrome; agora abrem em qualquer navegador, inclusive no celular.

## Página principal e menu

O endereço do site abre a página principal: um quadro por módulo com os números do momento e a lista do que precisa de atenção. O mesmo menu lateral aparece em todos os módulos (no celular, pelo botão ☰): KPI Recebimento (`/kpi/`), Produtividade (`/produtividade-um0sw3/`), Piso (`/piso/`), Curva de chegada (`/curva-chegada/`), TV de Recebimento, Expedido e Não Chegou, Gestão do Recebimento (`/gestao-recebimento/`), Mapa de veículos, Fila do pátio, Composição do recebimento (`/ordem-descarga/`), Expedição ao vivo (`/expedicao/`), Prazo SC-SC (`/prazo-sc-sc/`), Prazo SC-HUB (`/prazo-sc-hub/`), Saída de veículos (`/saida-de-veiculos/`), Plano de docas (`/plano-de-docas/`), Segmentos (`/segmentos/`), Utilização de Sacas (`/utilizacao-de-sacas/`), Triagem errada (`/triagem-errada/`), Extravios (`/extravios/`), Avarias (`/avarias/`), Sem movimento (`/sem-movimento/`), Falta de bipe de recebimento (`/falta-de-bipe-recebimento/`), Falta de bipe na expedição (`/falta-de-bipe-expedicao/`), Indicadores Matriz (`/indicadores-matriz/`) e Consulta em massa (`/consulta-em-massa/`). O menu junta os módulos em grupos que abrem e fecham. Na TV em tela cheia e no Painel de TV do Expedido o menu some. O tamanho de tudo se ajusta em um lugar só, `--escala` em `public/menu.css`; os ícones são um conjunto próprio, em `public/icones.js`.

- **Token do JMS:** um só para o sistema inteiro. Uma pessoa cola, em qualquer página ou no menu, e **todos passam a ver tudo, em qualquer aparelho, sem colar nada**. Cada pessoa tem o seu token e o de uma não tira o da outra: o servidor guarda todos os colados (até 20), usa o mais novo que o JMS aceita e, quando ele vence, passa para o seguinte. Tela do JMS que o usuário de uma pessoa não abre é consultada com o token de outra. Só quando não sobra nenhum as páginas pedem outro; assim que alguém cola, as telas abertas voltam sozinhas. Por isso quem tem o endereço vê as informações, inclusive nome e telefone dos motoristas: não divulgue o link.
- **Reinício do servidor:** ele perde a memória quando reinicia ou dorme (plano grátis do Render). Cada aparelho leva uma cópia do token num cookie cifrado, que nenhum script lê e que só o servidor abre com a `TV_CHAVE`: o primeiro que voltar devolve o token para todos.
- **Sempre atualizado, com ou sem gente na tela:** enquanto houver token, o servidor lê todos os módulos sozinho (`servidor/vigia.js`), de 30 em 30 segundos com alguém olhando e a cada minuto e meio sem ninguém (`servidor/presenca.js`), e quem entra vê a última leitura na hora. Uma volta só começa quando a anterior do mesmo módulo acabou: se o JMS demora ou a hospedagem é pequena, o ritmo cai sozinho em vez de acumular pedidos. KPI e Expedido saem prontos do servidor (`servidor/prontos.js`, com as contas das próprias páginas), e o aparelho só pega o que mudou (`public/prontos.js`). A primeira tela do Expedido e o Início pedem só os totais de cada veículo (`leve=1`, uns 5 KB, com a mesma conta); a lista de remessas vem só do veículo que alguém abre, exporta ou procura. A planilha do pátio é respondida na hora com a última leitura do servidor (de no máximo 90 s), enquanto a próxima já é feita. Os pedidos ao JMS saem por um cliente direto (`servidor/pedir.js`), que gasta metade do processador do `fetch`: na hospedagem grátis é ele que limita o ritmo. Um erro que ninguém tratou é anotado e o servidor segue (`servidor/escapou.js`); em `/saude` aparece quantos foram e onde. Se a planilha não abrir na partida, em 2 minutos o sistema segue só com o JMS. Os arquivos de tela levam a versão no endereço (`?v=`): o aparelho os guarda, e quem abre todo dia só pede a página e os dados. Procurar no JMS, uma a uma, as remessas que faltam não segura a leitura dos veículos nem a do KPI, e na fila de pedidos ao JMS o dia ao vivo passa sempre na frente dos dias anteriores. O Expedido inteiro tem mais de 10 MB de texto: cada veículo é comprimido uma vez, quando muda, e a resposta é só juntar as partes (`servidor/pedacos.js`). Na Produtividade o servidor deixa lidos todos os bipes do dia operacional e dos dois anteriores, que o piso também usa, e a página só faz a conta. Os blocos de 10 minutos vão até 120 por pedido (`/api/bipes-lote`), só os que não podem ter mudado; o que ainda recebe bipes é perguntado ao JMS um a um. O histórico de cada remessa parada há mais de 12 h, que o piso confere uma a uma, também fica pronto no servidor e é renovado antes de completar 1 h. Nos módulos de indicadores, um dia já lido só é lido de novo se o JMS mudou: a pergunta é feita a cada 30 segundos para hoje e ontem, 5 minutos para os três dias anteriores e 15 minutos para o resto, numa fila própria, que não espera as leituras longas. Essa pergunta só enxerga mudança de quantidade; por isso cada dia também é relido por inteiro de tempos em tempos, mesmo sem ela mudar: a cada 30 minutos o de hoje e o de ontem, 2 horas os três anteriores e 8 horas o resto (as partes pesadas, no dobro). **Nada fica congelado:** a operação corrige horário depois de lançado e a lista de viagens do JMS não acusa, então viagem concluída também é relida (a cada 3 minutos as de hoje e de ontem, 1 hora as da semana, uma vez por dia as mais antigas), e o mesmo vale para a chegada na Techis (10 minutos). Para o plano grátis não dormir, o servidor visita o próprio endereço a cada 10 minutos. Em `/saude` aparece quanto cada volta levou, a memória e o processador, sem dado nenhum da operação.
- **Quem chega não espera caminhão novo:** enquanto um caminhão que acabou de aparecer é contado, quem abre recebe a última leitura inteira e cruzada, de no máximo 4 min atrás, com a hora dela. Ele entra sozinho em seguida. O bloco de bipes de agora tem fila própria, na frente de tudo, e as outras abas de cada módulo já vêm prontas depois que a primeira abre.
- **Relê só o que mudou:** quando a soma de um bloco de 10 min muda, o servidor pergunta quantos bipes há em cada pedaço e lê de novo só o que não bate. O pacote que o JMS registrou sem destino é relido 10 min depois do fim do bloco.
- **Finalizado cedo no PDA:** a operação às vezes registra o fim da descarga com o caminhão ainda cheio (em 29/12/2026, 18 mil de 32.884 pacotes sem bipe). O fim do JMS continua valendo, mas a TV e a Gestão avisam, e, enquanto os bipes não pararem, o que falta não conta como "expedido e não chegou". Também há aviso quando mais da metade dos bipes de uma viagem é de pacotes que já tinham entrado por outro caminhão, e quando a planilha lançou a carga inteira de um caminhão que segue para outra base.
- **Mesmos números:** a página principal usa os mesmos arquivos de regra e as mesmas leituras guardadas de cada módulo. O que uma aba lê do JMS as outras aproveitam, e a principal só lê quando nenhuma leu há pouco. Desconsiderados, ENC marcado e prioridades da fila também valem em todas.
- **Publicar não apaga o que já foi lido** (`servidor/passagem.js`): a hospedagem não tem disco, então o servidor novo, antes de atender, recebe do que ainda está no ar tudo o que ele já leu, cifrado, e continua dali, com o token e tudo. A parte cuja regra mudou na versão nova é descartada e lida de novo. Só quando o servidor cai ou dorme é que a leitura recomeça do zero. Tenta três vezes, e o motivo de cada tentativa que falhou aparece em `/saude`.
- **Cabe nos 5 GB da hospedagem** (30/12/2026): o plano grátis do Render inclui 5 GB por mês de tudo o que *sai* do servidor (perguntas ao JMS, à Techis e ao Feishu, e respostas às telas); passou disso, sem cartão o site fica suspenso até o dia 1, e com cartão é cobrado. O que entra não conta.
  - **Pergunta-se menos, sem perder o ao vivo:** a leitura das viagens é uma só para todos os módulos (`servidor/fonte.js`), e o ritmo de cada viagem segue a situação dela (descarregando, a cada volta; já encerrada, de 20 em 20 minutos). Os bipes são conferidos pela soma do dia inteiro no JMS, e só o pedaço que mudou é lido de novo (`servidor/bipes.js`): descarga a cada 30 s; carregamento, ensacamento e problema a cada 90 s; os pacotes parados, em grupos de 64 (`servidor/chegou.js`). A remessa que a viagem mostra sem descarga é procurada antes nos bipes que o servidor já tem. A lista que o JMS já fechou (falta de bipe) é lida pacote a pacote uma vez; depois, só os que entrarem nela. Na Techis, quem está chegando é consultado a cada volta, e quem está longe, a cada poucos minutos.
  - **Sem ninguém com página aberta** (4 minutos sem pergunta de nenhuma tela), a leitura continua, três vezes mais devagar; quem abre encontra tudo pronto e a leitura volta ao ritmo normal na hora. Só com a TV aberta, o que ela não mostra também espera (`servidor/presenca.js`).
  - **Outros dias do Expedido e Não Chegou** (`servidor/periodos.js`): "Ontem", "7 dias", "15 dias" ou qualquer período de até 16 dias, dos últimos 35, é lido uma vez no servidor, para todos, e a tela recebe só os totais de cada veículo (20 KB no lugar de 4 MB). A lista de um veículo vem quando alguém o abre. Os 7 dias são lidos sozinhos, duas vezes por dia, e o que foi lido segue para o servidor novo a cada atualização.
  - **As telas recebem só o que mudou** (`public/rede.js` e `servidor/dif.js`): a página diz qual resposta já tem, o servidor manda a diferença e o texto é remontado e conferido no aparelho. Aba escondida há mais de 5 minutos não pergunta nada, e ao voltar pergunta na hora. No Expedido e Não Chegou a lista de remessas vem só do veículo aberto ou exportado.
  - **Aba aberta antes de uma atualização** continua com o código antigo. As páginas se identificam (`x-rede`); a que não se identifica tem uma cota pequena e, passada ela, recebe só o aviso para recarregar (`servidor/antigas.js`).
  - **Trava** (`servidor/gasto.js`): o servidor conta tudo o que sai dele. O gasto permitido cresce com o mês; acima da linha, a leitura fica mais espaçada (a cada 60 MB de excesso, metade do ritmo) até voltar para ela. Se ainda assim chegar a 4,9 GB, para de ler e mostra um aviso até a virada do mês. A conta passa de um servidor para o outro na publicação e também fica num cookie assinado; quanto já saiu, a linha do mês e o ritmo estão em `/saude`, em `gasto`. A conta é a do próprio servidor, com 35% a mais (`MARGEM`) até ser comparada com a página de cobrança do Render (Billing, Included Bandwidth): dezembro de 2026 fechou em 6,15 GB e o site foi suspenso no dia 31, com a conta daqui em 4,6, porque ela só começou no dia 30 e supôs pouco para o que veio antes. O que a placa de rede marca aparece ali só para comparar, porque inclui o trânsito interno da hospedagem. Em `gasto.modulos` aparece quanto cada módulo gasta em perguntas. A conferência que o Render faz a cada 5 segundos recebe só `{"ok":true}`.
- **Segmentos pelo JMS:** o servidor consulta o cadastro de segmentos nas telas Primeiro Segmento (dos centros) e Segundo Segmento (das bases) do JMS, `firstCode/page` e `secondCode/page` em `/api/jms/`. Só leitura, e sem os nomes de quem criou ou alterou.
- **O dia da operação, um só para o sistema inteiro** (pedido de 29/12/2026): começa às 22:00 da véspera e termina às 21:59, com os turnos nesta ordem: T3 (22:00 às 05:59), T1 (06:00 às 12:59) e T2 (13:00 às 21:59). A regra mora em `public/dia.js`, usada pelas páginas e pelo servidor, e o cabeçalho de cada módulo escreve o dia, a janela e o turno de agora (`<dia-op>`). Exceção: relatórios que o JMS só fecha por data, sem respeitar a hora pedida (falta de bipe, triagem errada, avarias, extravios e parte dos indicadores da matriz, conferido em 29/12/2026), valem de 0h às 24h, e a tela deles diz isso.
- **Uma conta só:** "recebidos hoje" é o mesmo número na TV, no Início e na Produtividade (`servidor/recebidos.js`), e quem está na doca, no pátio e a caminho sai de uma função só para todos os quadros (`agoraNoCge`, em `public/tv-q7m4xk/regras.js`), com o ID e o nome da viagem de cada um.
- **A conta fecha na tela:** previstos = recebidos (antes das 22h, hoje ou por outro bipe) + em descarga + ainda por vir + expedidos e não chegaram + em conferência no JMS, caminhão por caminhão (`cartoes`). O "não chegou" é o do módulo Expedido e Não Chegou, pacote a pacote, nunca uma subtração (29/12/2026). O que foi recebido fora do previsto aparece à parte, com dono: pacote bipado sem o ID do caminhão é procurado no histórico do JMS, e o último carregamento diz em qual viagem ele veio (ou, sem carregamento, de qual base saiu). A soma dessas viagens e bases é sempre o total de fora (`deForaDe`; na TV, toque em "fora do previsto" para ver a lista).
- **A conta do dia, igual em todos os módulos** (31/12/2026): "se um fala que a previsão é 100, o outro não pode falar que é 90". Previsão = recebido + em descarga + ainda por vir + expedido e não chegou (+ em conferência no JMS). É feita uma vez, no servidor (`contaDoDia`, em `public/tv-q7m4xk/regras.js`), e vai no cabeçalho `x-conta` de qualquer resposta quando muda. `public/conta.js` a escreve na faixa "Previsão do dia" do KPI, da Curva, da Fila e da Composição; a TV, a Gestão, o Início e o Expedido mostram os mesmos números nos quadros deles. **Recebido** é, da carga prevista, o que já entrou; **bipados hoje** é todo pacote bipado na descarga no dia, também o de fora do previsto. **Em descarga** inclui o caminhão finalizado no PDA com os bipes ainda entrando.
- **Quem conta como veículo do dia** (`motivo`, em `regras.js`): a TV decide e a Curva segue o veredito e a quantidade dela. Ficam fora a viagem cancelada na planilha que o JMS ainda mostra como planejada (se o JMS disser que ela saiu ou chegou, conta), a com problema antes de sair, a programada sem nenhum pacote e a linha que sai de um ponto do próprio CGE. A Curva lista as que deixou de fora e por quê.
- **Horários ideais recusados não fecham a tela** (31/12/2026): nem todo cargo do JMS abre a tela do Tempo de Distribuição. Se nenhum token colado a abre, vale a última lida, por até 7 dias, e sem nenhuma o Início e a Composição abrem do mesmo jeito; a Composição avisa.
- **Publicou, recarregou:** cada página leva a versão dela, e o servidor manda a de agora em toda resposta (`x-versao`). Quando mudam, a página se recarrega sozinha, fora de um diálogo aberto e de quem está escrevendo (`public/rede.js`).
- **KPI de agora:** o quadro do KPI soma às viagens que chegaram hoje as que estão no pátio, na doca e a caminho. O que ainda corre só conta contra quando já não tem volta: hora planejada que passou sem chegar, descarga acima de 3 h.

## KPI Recebimento

Os tempos de cada viagem que chega ao MG CGE (as que terminam aqui e as que param e seguem).

| Indicador | Mede | Limite |
|---|---|---|
| Saída da origem | lacre na origem → saída real | tolerância de 10 min |
| Chegada no CGE | chegada planejada → chegada real | até o horário planejado |
| Espera no pátio | chegada real → deslacre | sem limite, só mede |
| Descarga | deslacre → fim da descarga da operação | máximo de 3 h |

A chegada que vale é a da **Techis**; sem ela, o check-in do JMS; sem os dois, o CHECK-IN da planilha CGE Controle de Pátio do Feishu (aba REC). Deslacre e fim da descarga são os do JMS; o DESLACRE e o TÉRMINO DESCARGA da planilha só entram quando o JMS não tem o horário, com a marca "Feishu". Sem um dos horários a viagem aparece como "sem registro" e fica fora do percentual. Nada é estimado. O check-in do JMS aparece ao lado da chegada da Techis, em vermelho quando foi feito mais de 10 min antes de o caminhão chegar.

## Visões

- **Período:** os quatro indicadores e a lista de viagens, por dias ou por mês.
- **Evolução:** os três últimos meses lado a lado, semana a semana, e a tabela mês a mês. Os meses mais antigos só são lidos quando alguém pede.
- **Carta de controle:** o resultado de cada dia com a média e os limites calculados dos próprios dados. Nos percentuais é uma carta p (média ± 3 desvios, conforme o número de viagens do dia); na espera no pátio, uma carta de valores individuais (média ± 2,66 × amplitude móvel média). Marca o dia fora dos limites e as sequências de 8 dias ou mais do mesmo lado da média. Os limites não são meta.
- **Fechamento do mês:** o resultado oficial ao lado do que seria sem desconsiderar nada, o mês anterior e a lista das viagens desconsideradas com o motivo. O botão Excel gera o arquivo do fechamento. O mês é o da chegada ao CGE; um mês fechado há mais de 10 dias é conferido uma vez por dia.
- **Check-in sem chegada:** a posição do rastreador só acusa quem ainda não foi deslacrado. Depois do deslacre o caminhão esteve aqui, e vê-lo longe horas depois só diz que ele foi embora.
- **Horário que não mede:** check-in da planilha igual ao deslacre é cópia: vale como chegada, sem atraso nem espera. Término da planilha a menos de 5 min do deslacre não é descarga e fica fora da conta. O término da operação no JMS vale sempre.
- **Check-in:** abre com as anomalias; as viagens normais ficam a um clique. Compara o nome de quem fez o check-in no CGE com o do motorista da viagem, e a hora do check-in com a **chegada apurada** (tolerância de 10 min, que dá para mudar na tela). A chegada apurada é a do rastreamento da Techis; quando ela não tem hora, ou a hora é impossível (depois do deslacre ou antes da saída da origem), vale o CHECK-IN da planilha do pátio. A fonte aparece ao lado de cada hora. Mostra também se o check-in foi pelo app do motorista ou por um usuário do JMS. Quando falta um dos nomes, a viagem não conta como anomalia de nome.

As viagens dos três últimos meses vêm do servidor, que as relê no JMS; o navegador guarda até 12 meses para abrir na hora e recebe só o que mudou.

## Desconsiderar viagens e pacotes

Viagens (ID) e pacotes (remessa ou saca) podem sair da conta, sempre com um motivo. Nada é apagado, e a tela mostra quantos saíram.

- **Para todos:** crie na planilha CGE Controle de Pátio uma aba chamada `EXPURGO`, com as colunas `ID`, `MOTIVO` e `QUEM`. A página lê essa aba junto com a REC.
- **Só no próprio aparelho:** pelo botão Desconsiderar. Ele copia a lista no formato da aba, para colar na planilha.

A viagem sai dos indicadores daqui e da página Expedido e Não Chegou. O pacote só muda o número da página Expedido e Não Chegou: os indicadores daqui medem horários de viagem. A Produtividade não muda.

## Por que tem um servidor

O JMS só aceita pedidos vindos do site dele, e o App Secret do Feishu não pode ficar numa página que qualquer um abre. Por isso o GitHub Pages não serve: a página precisa do `server.js` rodando.

- O token do JMS é colado à mão por alguém e fica no servidor (`servidor/cofre.js`), que lê o JMS com ele para todos. As páginas nunca recebem o valor: mandam só a palavra `sistema`. Ele não vai para arquivo nem para o log.
- O App Secret fica só no servidor. A planilha só é entregue enquanto o sistema tem um token que o JMS aceita, e só com o ID da viagem, o STATUS, os três horários e a lista de desconsiderados.
- **A planilha pode mudar à vontade** (`servidor/colunas.js`): coluna inserida, removida, movida ou renomeada, cabeçalho em outra linha, horário digitado como texto, aba renomeada ou aba nova na virada do mês (`REC DEZ` ao lado de `REC`). A cada leitura as colunas são procuradas de novo: pelo nome, por nome parecido e, se o nome não disser nada, pelo conteúdo (as mesmas viagens com os mesmos valores da leitura anterior). Se uma coluna sai de verdade, o sistema espera 1 min e meio para confirmar, segue sem ela, avisa na TV e na página principal qual falta, e o JMS responde pelo resto. Só o ID da viagem é indispensável.
- O servidor só faz consultas. Não grava nada no JMS nem na planilha.

## De onde vem cada dado

O JMS é a fonte principal de todos os módulos. A planilha só entra quando o JMS não tem o dado, sempre com a marca de onde veio. Conferido em 25/12/2026 em 56 viagens, contra a resposta crua do JMS: tudo igual, com no máximo 1 segundo de diferença, que é do próprio JMS. Os recebidos de 24/12 também foram batidos, pacote a pacote, com o Monitoramento de tipagem de recebimento (`arrivalbyday_arriver_detail`): 166.694 em comum, 99,95% na mesma viagem. O monitor tem ainda os que chegaram sem viagem, que não entram na conta por viagem.

| Dado | Tela do JMS | Campo | Sem ele no JMS |
|---|---|---|---|
| Viagens que vêm ao CGE | Gestão de transporte primário e secundário | `tmsShipment/page`, `tmsBranchTrackingDetail/page` | aba REC da planilha |
| Chegada planejada | Detalhe da viagem, parada 53102 | `plannedArrivalTime` | CHEGADA PLANEJADA |
| **Chegada real** | **Techis**, se couber entre a saída da origem e o deslacre | `dataChegadaNoDestino`, `chegadaExecutada` | check-in do JMS, depois CHECK-IN da planilha |
| Check-in | Detalhe da viagem, evento 6 na 53102 | `eventDate` | CHECK-IN, dito "no pátio" |
| Saída da origem e lacre | Detalhe da viagem, primeira parada | `actualDepartureTime`, `lockTime` | sem registro |
| Deslacre | Detalhe da viagem, parada 53102 | `unlockTime` | DESLACRE |
| Fim da descarga | Detalhe da viagem, parada 53102 | `optUnloadEndTime` | TÉRMINO DESCARGA, só no KPI e no Expedido |
| Pacotes previstos | Monitoramento de carregamento do veículo | `loading/scan/page`, um por código, só o que desce no CGE | QTD PREVISTA |
| Pacotes recebidos | Monitoramento de descarga do veículo | `unloading/scan/page`, um por código, no 1º bipe | QTD RECEBIDA |
| Placas, motorista e telefone | Detalhe da viagem | `plateNumber`, `driverName`, `driverContact` | planilha |
| Posição e previsão | Techis | última posição e previsão | previsão do JMS, depois o plano com o atraso |
| Horário ideal de saída | Tempo de Distribuição | `goodsDisperseNew` | "sem saída confirmada" |
| Saídas e linhas | Linhas primárias e secundárias, viagens do dia | `lineMainNew`, `lineBranchNew` | não há |
| Grupo de embarque e doca | não existe no JMS | | regra da operação, em `servidor/docas.js` |
| Recebido, produção e expedido por hora | Consulta de bipagens | `scanRecordQuery/listPage`: descarga, ensacamento, carregamento | não há |
| Sorter oficial | Sistema Polar Dia | `CenterEquipmentSortingVolume`, `CenterAnomalyStatistics` | `SortingResultsInfo`: o resultado de cada pacote, ao vivo |
| Piso | Histórico de cada remessa e Monitoramento de backlog | último bipe em qualquer base | não há |
| Expedido e não chegou | Carregado mas não descarregado, conferido no histórico da remessa | `loading/scan/list` e `page` | não há |

**Tela de carregamento** (`public/carga.js`): em todas as páginas, enquanto o JMS está sendo lido, ela cobre o conteúdo e mostra o andamento; os números só aparecem com a leitura completa. O menu continua funcionando por cima dela. Depois de aberta, as atualizações correm por trás, e uma leitura nova só entra inteira. Techis ou planilha fora do ar não prendem a tela: um aviso diz o que faltou. Leitura velha não conta como feita: depois de um tempo sem ninguém na página, quem abre espera a renovação.

## Produtividade

Recebido, produção, expedido e piso por dia da operação (22:00 da véspera às 21:59), turno e hora. **Tudo vem do JMS**, só por consulta, e a página se atualiza sozinha enquanto estiver aberta.

- **Recebido:** pacote com bipe de descarga no CGE, por qualquer conta (sorter, coletor ou balança), uma vez, na hora do 1º bipe, sem o que já estava no CGE. As etiquetas de saca aparecem à parte.
- **Contada no servidor** (`servidor/producao.js`): recebido, produção, expedido, piso e rejeito saem prontos, com a mesma conta de `calculo.js`, e a página recebe só o resultado (uns 15 KB): abre na hora em qualquer aparelho, também no celular, e o quadro do Início usa os mesmos números. O aparelho só conta sozinho quando alguém muda o horário dos turnos em Configuração.
- **O que já estava no CGE** (`servidor/recebidos.js`, a mesma lista tira da TV e daqui): teve descarga no dia anterior; ou a lista de bipes do próprio caminhão mostra a descarga dele antes das 22h; ou, no bipe sem caminhão conhecido, o histórico mostra que a descarga anterior também foi no CGE. Medido em 24/12/2026: 12.182 de 205 mil pacotes foram bipados sem o ID do caminhão, e 92% deles chegaram mesmo naquele dia.
- **Produção:** sorter + processamento manual (BALANÇA CGE 01 a 08, os DWS) + rejeito manual (balanças 23, 24, 25, 31, 32, 33 e Laiane).
- **Sorter:** os números oficiais do JMS (Dispositivo inteligente > Sistema Polar Dia), que ele fecha no dia seguinte. Até lá a conta é ao vivo: os bipes da conta EQUIPAMENTO CGE e, para cada pacote, o resultado do sorter (Classificando informações de resultados), que sai em cerca de 3 minutos e diz o rejeito. Conferido com o oficial em seis horas de 23 e 24/12/2026: rejeito igual ou com até 2 pacotes de diferença. Importar a planilha Sort Trace Data ficou opcional.
- **Expedido:** bipe de carregamento no CGE, uma vez, no 1º bipe.
- **Piso:** remessa processada (no sorter, em saca, no manual ou no rejeito) sem carregamento depois disso, nem dela nem da saca em que está. A aba Piso traz a lista **remessa por remessa** (tipo, saca, conta, hora, veículo e chegada, base, grupo de embarque, último bipe, problema registrado) com busca, filtros e Excel.
- **Conferência do piso:** 12 h depois do processamento, e de novo a cada hora, cada remessa é procurada no histórico completo do JMS, em todas as bases. É o único jeito de achar a que saiu sem bipe de carregamento: ela aparece à parte. Entram os três últimos dias, os anteriores já lidos no aparelho (até 10) e as paradas mais antigas do relatório oficial de backlog do JMS, também conferidas uma a uma.
- **Leitura sem perda:** o JMS embaralha as páginas das listas longas (repete uns bipes e perde outros), então o servidor (`servidor/bipes.js`) divide o tempo até cada consulta caber em uma página; mais de 100 bipes no mesmo segundo são pedidos veículo por veículo; se um só passa de 100, com páginas de tamanhos diferentes e, se ainda faltar, pela lista inteira do veículo e por todos os tamanhos de página de 100 a 51, até a soma bater com o total. Um dia só fecha 1 h depois de acabar, com os bipes que o coletor mandou atrasados. Bloco que mesmo assim vier incompleto é contado no aviso da tela e lido de novo a cada meia hora, nos três últimos dias, até bater.
- **Histórico:** em Histórico dá para ligar a leitura dos últimos 30 dias, baixar em CSV ou JSON e importar o `historico-produtividade.json` da extensão.

## Página Expedido e Não Chegou

Mostra, por veículo, o que foi carregado e não foi descarregado, chegando no CGE e saindo do CGE. No recebimento, o prazo é de 5 h a partir do deslacre (aviso às 4h30).

- **Número:** é a lista "carregado mas não descarregado" do próprio JMS. **Hoje, o Planejado e o Recebido são os da TV**: a previsão do dia inteira, com os adiantados, os atrasados e quem ainda não foi deslacrado, que aparecem numa tabela à parte, "Ainda por vir ou por deslacrar". O que é só desta página é o expedido e não chegou, veículo a veículo. Planejado = recebido + em descarga + ainda por vir + expedido e não chegou (+ em conferência). Em outros dias entram os veículos deslacrados.
- **Conferência remessa a remessa:** a lista do JMS só olha o bipe de descarga feito **naquela** viagem. Por isso, quando o veículo fecha (ou entra em pré-alerta), cada remessa dela é procurada no histórico do JMS, em todas as bases (`servidor/chegou.js`). A que tem outro bipe no destino depois do carregamento chegou e conta como recebida; a que não tem é "expedido e não chegou", e a tela diz se ela apareceu em outra base e se o destino já a lançou no JMS. O total da coluna do JMS continua à vista. Medido nos veículos deslacrados em 23 e 24/12/2026: de 47.417 remessas da lista, 84% tinham chegado. Enquanto procura, a tela avisa que o número ainda vai baixar; quem não chegou é procurado de novo a cada 30 min no primeiro dia e a cada 6 h depois; e, a cada volta, o servidor olha também os bipes de descarga do CGE que já tem na memória (ontem e hoje): pacote que acabou de ser bipado aqui vira chegado na hora, sem consulta a mais.
- **Quando vira "não chegou":** com a descarga concluída, com 5 h do deslacre ou, no recebimento, com o ENC marcado, o que vier primeiro. Antes disso a falta aparece como "em descarga". Descarga concluída é a hora de término do descarregamento da operação no JMS, na base onde o veículo descarrega. No recebimento, o DESLACRE e o TÉRMINO DESCARGA da planilha do Feishu valem quando o JMS não tem o horário, com a marca "Feishu". Viagem que a operação não encerrou no JMS e está FINALIZADA na planilha conta como concluída, mesmo sem a hora do término ou sem deslacre: o que foi carregado e não foi descarregado entra em "não chegou" na hora. Quando o JMS registra o fim, passa a valer o dele. O veículo concluído aparece como "Concluído com falta" também depois das 5 h; "Tempo esgotado" é o que passou das 5 h sem conclusão. Na expedição, a viagem secundária não traz o término no JMS, então valem as 5 h.
- **Dia e turnos:** os da TV. Descarregado conta no dia e no turno em que a descarga terminou; aberto conta hoje, no turno da chegada. No alto fica escrito o horário consultado, de quando a quando, e a tela diz quantos veículos já foram finalizados e por qual fonte (JMS ou só Feishu). Na expedição, vale a hora do deslacre.
- **Alertas:** a aba precisa ficar aberta. Sirene e voz só no Painel de TV; notificação só depois que a pessoa permitir no navegador.
- **Lançado no JMS, por veículo:** do que não chegou, quanto já foi registrado no JMS com o bipe de pacote problemático "Encomenda expedida mas não chegou", quanto **falta lançar** (e quanto disso apareceu em outra base) e quanto foi **lançado, mas chegou**. Não chegou = lançado + falta lançar, no total, por turno, por origem, por dia e em cada veículo. Os lançamentos do CGE são lidos ao vivo (`servidor/lancados.js`), de 30 em 30 segundos, com os seis dias anteriores. O JMS não diz o veículo no lançamento: ele é o da viagem em que o pacote estava carregado naquela hora, pela lista da viagem ou, se o pacote já saiu dela, pelo último carregamento no histórico. Na aba Expedição quem lança é o destino, e o registro vem do histórico de cada remessa, relido de meia em meia hora. O filtro "Falta lançar", a janela "Ver" (o que falta lançar vem primeiro) e o Excel trazem remessa a remessa.
- **ENC marcado:** a marcação à mão fica só no navegador em que foi feita e não grava nada no JMS. O que foi mesmo lançado é a coluna "Lançado no JMS".

## TV de Recebimento

Tela para a TV da operação, que também funciona no celular. Ela mostra motorista, placa, telefone e a posição dos caminhões. Abre em qualquer aparelho enquanto o sistema tiver um **token do JMS** que vale; quando ele vence, pode ser colado nela ou em qualquer outro aparelho.

- **Recebendo:** começa no deslacre do JMS e termina no fim da descarga da operação: o do JMS (`optUnloadEndTime`) ou, se lá estiver vazio, o TÉRMINO DESCARGA ou o STATUS FINALIZADO da planilha CGE Controle de Pátio. Sem deslacre no JMS, o DESLACRE ou o INÍCIO DESCARGA da planilha já põem o caminhão em Recebendo; sem nenhum deles, a primeira hora com 50 pacotes ou mais bipados depois da chegada. Pacote da carga dele bipado aqui antes disso veio em outro veículo: conta no recebido, mas não abre a descarga. A cada leitura a pergunta é refeita: assim que o JMS registra, vale o JMS. O JMS deixa o campo vazio em metade das viagens (27 de 54, de 21 a 24/12/2026). Sem nenhum dos dois o caminhão continua em Recebendo: bipe parado não encerra ninguém.
- **Recebido:** cada pacote conta uma vez, na hora do primeiro bipe de descarga da viagem no JMS ("Monitoramento de descarga do veículo"), por qualquer conta: sorter, coletor ou balança. Pacote bipado na descarga de dois caminhões entra só pelo primeiro (772 em 343.883, de 22 a 24/12/2026). Não conta a etiqueta de saca. O total de bipes de quem está na doca é conferido a cada 20 s; de quem terminou, a cada 5 min nas 3 h seguintes e depois a cada 15 min, porque ainda entra bipe. Sem o JMS vale a QTD RECEBIDA da planilha, na hora do término. A QTD PREVISTA nunca passa por recebido. A tela diz de onde veio a conta e avisa quando o JMS para.
- **Previsto, pátio e fila:** previsto é a carga bipada na origem que desce no CGE, no JMS; a QTD PREVISTA da planilha CGE Controle de Pátio só vale enquanto o JMS não tem a carga. O dia do veículo é o da chegada planejada no JMS. O dia é o da operação, das 22:00 da véspera às 21:59.
- **Chegada e previsão:** a chegada é a da Techis; sem ela, o check-in; sem ele, o GPS dentro do pátio. A previsão é a da Techis, depois a do JMS e por último o plano com o atraso que a viagem já tem, sempre com a fonte ao lado.
- **Mapa de veículos:** lista do mais perto ao mais longe com rota, ID, placas, motorista e o botão que abre o WhatsApp dele (o telefone é o do JMS). O mapa tem ruas, trânsito, satélite e escuro, anéis de 100, 250 e 500 km e rastros; tocando num caminhão aparecem o caminho que falta pela estrada, as paradas e a cidade onde ele está. `?mapa` no endereço abre direto nele.
- **Finalizar no PDA:** veículo finalizado só na planilha, e 30 min depois o JMS continua sem a finalização da operação. A TV avisa com sino, voz e quadro ("o veículo X não foi finalizado no PDA, favor verificar") e repete a cada 30 min, por até 12 h; depois disso ele fica só na lista. Os 30 min contam da hora em que o lançamento apareceu na planilha. O alerta some sozinho quando o JMS registra e não sai enquanto o JMS estiver parado. Aparece também na página principal e na Gestão do Recebimento.
- **Prioridade do CHV:** caminhão que chega com origem CHV passa na frente da fila em todas as telas. A TV avisa com sino, voz e quadro em tela cheia, uma vez por caminhão, e o alerta fica no topo de "Precisa de atenção" até ele ser deslacrado. A ordem é: o que uma pessoa priorizou, depois o CHV e depois a hora de chegada.
- **Fila do pátio:** prioridade (vale em todas as telas) e etiquetas A4 com QR da viagem e do WhatsApp do motorista. Embaixo de cada caminhão, o cruzamento das fontes.
- **Cruzamento das fontes:** cada caminhão é casado pelo ID entre planilha, JMS e Techis. Chegada, check-in, deslacre, término, quantidade, placa, previsão e situação que não batem aparecem com os valores de cada fonte, qual vale, a causa provável e o que corrigir (`cruzar`, em `regras.js`). A mesma conta serve a Fila, a Conferência da Composição do recebimento, a TV e a página principal. Fonte que ainda não foi lida não acusa nada.
- **Token do JMS:** é o do sistema. Dá para trocar em ⚙ ou no botão que aparece no aviso.
- **Fonte parada:** a tela mostra a hora da última leitura e o motivo, e não passa número velho por atual.

## Composição do recebimento

O que cada veículo do dia traz para cada **grupo de embarque** e para cada **base de destino**, em abas separadas, e qual descarregar primeiro para a carga pegar a saída dela. Usa os mesmos caminhões da TV, do mapa e da fila e abre com o mesmo token.

- **Veículos do dia:** a mesma lista na TV, no Início, na Gestão, na Composição e na Curva (`conta`, `pertence` e `classe` em `public/tv-q7m4xk/regras.js`): quem está ou esteve aqui, quem saiu da origem e quem já tem carga. Entram os planejados para hoje, os adiantados que já chegaram ou chegam hoje pelo rastreamento e os de até 3 dias antes que terminaram hoje ou ainda vêm. Ficam de fora, com aviso na tela, o planejado para hoje descarregado antes das 22h (é do dia anterior) e a viagem programada que não saiu e não tem pacote. A Curva é por plano: mostra os planejados para o dia e, à parte, os de outro dia.
- **Horários:** todos do JMS. O horário em que cada pacote tem de sair vem do **Tempo de Distribuição** (Transporte > Planejamento de rotas); as saídas, das viagens e do cadastro de linhas. A carga fecha 60 min antes da saída. Horário ideal é a primeira saída, no caminho da base, que ainda recebe carga na chegada **planejada** do caminhão.
- **Grupos de embarque:** a única coisa que não vem do JMS é a regra base → grupo → número da doca (`servidor/docas.js`). Quando o JMS leva a base por outro grupo, vale o JMS.
- **Destino dos pacotes:** os bipes de carregamento de cada viagem no JMS, sem repetido, sem etiqueta de saca, sem o que segue para outra base e sem o que desceu numa parada antes do CGE. Do servidor só saem totais por base.
- **Por onde a base sai:** 1) o caminho do Tempo de Distribuição, só por linha que tem viagem de verdade; 2) onde ela embarcou nas últimas 48 h; 3) a linha que para nela; 4) a saída do grupo dela; 5) grupo sem saída própria segue pelo MG CHV. Fora disso aparece "sem saída confirmada": nenhum horário é presumido.
- **Conferência:** cada ponto que o JMS deixa em aberto (grupo sem saída própria, linha direta sem viagem, base sem grupo ou sem saída, embarque fora do caminho), com a causa provável e o que corrigir.
- **Excel:** a ordem com a carga por base, as saídas e a conferência; e a planilha por horário de chegada, uma coluna por base.

## Curva de chegada

Planejado × realizado do CGE, por dia e hora a hora, por origem, embarque, base de entrega e viagem. O plano e os pacotes são lidos sozinhos do JMS e a chegada, da Techis, do histórico de 62 dias até 3 dias à frente; ninguém digita nem cola nada. Lê de novo a cada 30 segundos.

| Dado | De onde vem no JMS |
|---|---|
| Viagens | Gestão de transporte primário (com o CGE como destino ou parada) e secundário (destino CGE), sem as canceladas e sem as que saem daqui |
| Planejado | Detalhe da viagem, parada 53102: `plannedArrivalTime` |
| Chegada | A regra única do sistema, com a mesma função da TV (`chegadaDe`): Techis; sem ela, o check-in do JMS (`actualArrivalTime`), o controle de pátio, o GPS e o deslacre (`unlockTime`); em viagem concluída ou secundária sem os dois, o 1º bipe de descarga, se já tem 10% da carga |
| Recebido | Fim da descarga na operação (`optUnloadEndTime`); sem ele, o TÉRMINO DESCARGA da planilha do pátio; sem os dois, a saída do CGE de quem segue viagem ou, com o STATUS FINALIZADO na planilha, o deslacre. Sem nenhum, o caminhão continua em descarga (linha secundária, que o JMS não fecha: 5 h do 1º bipe; viagem já concluída no JMS: depois de 4 dias). Nunca antes do deslacre |
| Pacotes | Bipes de carregamento menos os que desceram antes; sem bipe na origem, os de descarga; em quem só para aqui, os descarregados no CGE. Viagem aberta usa o total da lista, porque o resumo do JMS atrasa horas |
| Embarque, base, SC-SC e SC-DC | Lista de carregamento, pacote a pacote, pela unidade de destino. O embarque da base é o da Composição do recebimento (`/api/tv/grupos`), e SC-SC é o MG CHV |
| Sacas, em sacas e batido | Digitalização de descarga no CGE: lotes diferentes, pacotes com lote e pacotes sem lote, cada um uma vez |

- **Atraso e adiantamento:** o plano do JMS contra essa chegada; de quem ainda vem, contra a previsão da Techis. O check-in do JMS aparece numa coluna ao lado. O servidor usa o que a TV e o KPI já leram da Techis e só pergunta a ela por quem nenhum dos dois tem; com ela fora do ar vale o check-in, e a tela avisa. O Prazo SC-SC e a Expedição seguem com a hora do JMS, que é a do cálculo oficial.
- **Contas:** só em `public/curva-chegada/regras.js`, o mesmo arquivo da página, do quadro no Início e dos testes. O dia é o da operação; hora a hora, a primeira coluna é a das 22h.
- **Leitura:** `servidor/curva.js`. Um lê e todos aproveitam. Viagem concluída também é relida, porque a operação corrige horário depois: a cada 4 minutos no servidor e, a de mais de 5 dias, que fica guardada no aparelho, a cada 6 horas. A carga pacote a pacote é pesada: até 45 viagens a página lê sozinha; acima disso mostra o tempo e um botão. Do servidor só saem totais por base.
- **Faltou:** viagem ou carga que o JMS não entrega é dita na tela, com o ID, e fica fora da conta. Nada é estimado.

## Gestão do Recebimento

Os números da TV de Recebimento arrumados para decidir: o dia de hoje ou o de ontem, inteiro ou por turno, com previsto × recebido, desempenho por origem, tempos (chegada → deslacre → fim da descarga), atrasos e pendências e a lista veículo a veículo, tudo com Excel. Não lê nada por conta própria: usa a leitura e as contas da TV (`servidor/mod/gestao.js` chama `public/tv-q7m4xk/regras.js`), então os dois sempre dizem o mesmo.

## Segmentos

O segmento, a abreviação e a cidade de cada base e centro que recebe carga do CGE: as 193 abreviações da lista da operação, com busca por segmento, abreviação, cidade, bairro ou base, filtro e Excel. Quem tem mais de um segmento abre a linha. Os dados ficam em `public/segmentos/dados.js` e vêm da tela Segundo Segmento do JMS, exportada em 17/12/2026; para atualizar, troque esse arquivo.

## Módulos de indicadores

Extravios, Avarias, Sem movimento, Prazos, Faltas de bipe, Sacas, Triagem, Matriz, Saída de veículos e Plano de docas têm o mesmo motor. O servidor lê o JMS dia por dia, confere se todas as linhas vieram, faz a conta e entrega a tela pronta em blocos; a página só desenha (`public/modulo.js`). A cada volta de 30 segundos uma consulta leve pergunta se o dia mudou e relê se mudou; de tempos em tempos relê por inteiro mesmo sem mudança.

- `servidor/modulos.js`: o motor (fila, memória com teto, leitura adiantada das partes pesadas). `servidor/relatorios.js`: o endereço de cada relatório do JMS e a leitura completa: o JMS pagina sem ordem fixa, então a lista é relida com outro tamanho de página até fechar com o total que ele informa.
- `servidor/mod/`: um arquivo por módulo, com a regra explicada no topo. Cada tela tem "De onde vem cada número".
- **Extravios:** ordens por milhão de pedidos processados, onde o pacote sumiu (antes, dentro ou depois do CGE) pelo histórico de bipes. **Avarias:** tickets contra o CGE, prazo de 6 h entre o deslacre e o registro, causas do atraso. **Sem movimento:** onde cada pacote está parado, quem marcou "expedido, mas não chegou" e a prova pacote a pacote.
- **Expedição ao vivo:** o que saiu hoje no prazo e fora dele, e o que ainda está aqui contra o relógio, por parada e por viagem. A regra é a do JMS (`servidor/expedir.js`): o horário ideal é a primeira saída da linha pelo menos 2 h depois da chegada, contando a mais tarde entre a planejada e a real; para DC e base vale a hora do bipe de carregamento, e para outra SC a hora em que o veículo partiu. Num dia inteiro conferido com o publicado pelo JMS, a marca foi a mesma em 99,6% dos pacotes. O número oficial continua sendo o que o JMS publica de madrugada, em Prazo SC-SC e Prazo SC-HUB.
- **Piso:** o que foi processado e não saiu, por grupo de embarque, base e pacote, separando o ensacado do solto. É a mesma conta da Produtividade (`servidor/producao.js`), com a doca e a próxima viagem da Composição do recebimento.
- **Prazo SC-SC e Prazo SC-HUB:** pacotes dentro e fora do prazo do centro e a primeira etapa que passou do corte. O dia é o da operação (22:00 da véspera às 21:59), contado nos detalhes, que respeitam a hora; o resumo do JMS usa 14:00 às 13:59 e por isso não bate por dia. O JMS publica de madrugada até as 13:59 da véspera, então um dia só fica completo dois dias depois.
- **Falta de bipe (recebimento e expedição):** os pacotes que passaram sem o bipe obrigatório, de qual viagem e saca vieram e o que aconteceu com cada um depois.
- **Utilização de Sacas:** sacas autorizadas, com e sem chip. **Triagem errada:** só o erro deste centro; a taxa geral do JMS, que inclui outro tipo de registro, fica à parte.
- **Indicadores Matriz:** os indicadores da matriz num painel só. O período é a soma dividida pela soma, nunca a média das porcentagens.
- **Saída de veículos:** cada viagem do CGE, da carga ao destino, com a causa do atraso. Vale a regra do JMS: passou do minuto planejado, atrasou.
- **Plano de docas:** doca, esteira, grupo e bases, com a próxima saída no JMS. O horário do plano da operação aparece só para comparar.
- **Consulta em massa:** cole até 5 mil pedidos e veja todos os bipes de cada um, com Excel (`servidor/consulta.js`). Nada fica guardado no servidor e os dados de quem envia ou recebe não saem dele.
- O que o JMS não informa aparece como não informado; nada é estimado.

## Configuração

| Variável | O que é |
|---|---|
| `FEISHU_APP_ID` | App ID do app do Feishu que lê a planilha |
| `FEISHU_APP_SECRET` | App Secret do mesmo app |
| `FEISHU_PLANILHA` | link da planilha (`https://…/sheets/…`) |
| `TECHIS_USUARIO` e `TECHIS_SENHA` | acesso ao portal da Techis, de onde sai a chegada apurada do check-in |
| `TV_CHAVE` | segredo que assina a liberação dos aparelhos na TV, no mapa e na fila, com 16 letras ou mais; ninguém precisa digitar |
| `MAPBOX_TOKEN` | token público do Mapbox (`pk.…`), para o mapa da TV |
| `FEISHU_DOCAS` | opcional: link da regra dos grupos de embarque. Sem ela vale o que está em `servidor/docas.js`, cifrado com o App Secret |
| `PORT` | porta do servidor (padrão 3000) |

Sem as três do Feishu a página funciona só com os horários do JMS.

**Memória:** o plano grátis do Render derruba o processo que passa de 512 MB, e com ele tudo o que já foi lido. Por isso o `server.js`, quando está no Render, se troca por si mesmo uma vez com os ajustes de memória (até 300 MB de dados abertos). De cada linha do JMS fica só o campo que a conta usa (`soCampos`, em `servidor/relatorios.js`), e as telas prontas ficam comprimidas. Medido em 28/12/2026 com esses limites, a leitura completa correndo e todas as abas abertas de minuto em minuto: até 180 MB de dados abertos e 360 MB no total. Antes disso, o mesmo teste derrubava o servidor aos 19 minutos. Com a memória apertada (mais de 200 MB de dados abertos depois de uma limpeza, ou 430 MB no total), as leituras que não são da TV andam uma de cada vez (`servidor/aperto.js`; `/saude` mostra `viva` e `aperto`): em 31/12/2026, todas voltaram juntas com a memória já em 422 MB, e o processo caiu.

**Consulta que falha:** nos módulos de indicadores, a consulta que o JMS não responde é refeita até três vezes, sem perder o que a leitura já trouxe. Se mesmo assim o dia vier incompleto, a tela avisa e o servidor refaz a leitura sozinho em 5 minutos, depois em 10, 20 e assim até 2 horas; se a nova vier pior, fica a anterior.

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
- `public/`: as páginas. `inicio.js` é a principal, `menu.js` e `menu.css` o menu de todas e `kpi/` a página do KPI, que usa os arquivos da raiz. Na pasta da TV, `regras.js` tem as contas (as mesmas no servidor e na tela), `app.js` a tela, `mapa.js` o mapa, `voz.js` os avisos falados e `etiquetas.js` a fila do pátio. `analiserecebcore.js` tem as regras dos indicadores, `analisereceb.js` a tela, `gestao.js` as visões de gestão, `memoria.js` guarda as viagens lidas, `expurgo.js` a lista e a janela de desconsiderados, `chegada.js` a regra da chegada e do check-in e `carga.js` a tela de carregamento, em todas as páginas, `tokenjms.js` guarda o token no navegador, `excel.js` baixa a biblioteca do Excel só quando alguém pede uma planilha e `ignorar.js` lista as viagens fixas no código que nenhuma página lê. Na pasta da Produtividade, `calculo.js` tem as regras, `motor.js` a leitura, `guarda.js` o que fica no navegador, `tela.js` o painel, `piso.js` a lista remessa por remessa, `excel-dia.js` o Excel do dia, `planilha.js` abre a planilha do sorter, e `docas.js` e `segmentos.js` os cadastros.
- `servidor/`: `app.js` entrega as páginas e repassa as consultas; `feishu.js` lê a planilha, com `colunas.js` para achar cada coluna mesmo depois de a planilha mudar; `techis.js` lê a chegada no CGE e a posição dos caminhões pelo rastreamento; `tv.js` junta tudo para a TV, com `viagens.js` (viagens a caminho no JMS), `descargas.js` (bipes de descarga) e `mapbox.js` (mapa, caminho e cidade). Para a Composição do recebimento, `saidas.js` lê as linhas e as viagens que saem, `prazos.js` o Tempo de Distribuição, `cargas.js` o destino dos pacotes e `docas.js` a regra dos grupos de embarque; `vigia.js` põe tudo isso para ler sozinho e `prontos.js` faz as leituras do KPI e do Expedido; as contas estão em `public/ordem-descarga/regras.js`. Para a Produtividade, o Piso e a Expedição ao vivo, `producao.js` faz a conta, `bipes.js` lê os bipes, o histórico de cada remessa e o backlog oficial, e `sorter.js` os números do sorter.
- `test/`: testes (`npm test`) e os dados inventados.
