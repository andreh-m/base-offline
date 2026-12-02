# Changelog

Mudanças relevantes por versão. Cada versão tem também um registro automático com métricas em [auditoria/INDICE.md](auditoria/INDICE.md). O número da versão é o exibido no título do app.

A numeração foi reiniciada em 29/11/2026, depois da validação da infraestrutura (24 versões, removidas).

## [Próxima versão]
- Sincronização em duas abas: **Monitor** (uma tela só com o gráfico de pings e tráfego, o tráfego por categoria, os envios e recebimentos e o total por dia) e **Servidor**. Um período no topo vale para tudo: botões m h d s M, datas de/até (até 31 dias) ou pinça no gráfico. A barra de período fica fixa ao rolar. `GET /api/sincronizacoes` aceita `desde` e `ate`. Endereços antigos (Conexão, Tráfego, Histórico) abrem o Monitor.
- **Exige APK**: ícone minimalista: duas setas de sincronização em volta de um ponto (o dado guardado no aparelho).
- **Exige APK**: instalação silenciosa do APK (Android 12+) pelo PackageInstaller: com o app aberto ou fechado (worker, só no Wi-Fi), a versão que exige APK é baixada e instalada sem confirmação. A primeira instalação pelo jeito novo ainda pede uma confirmação; depois, nenhuma. Sem a dispensa, a confirmação aparece na tela ou numa notificação.
- A notificação "Auto Sync atualizado" depois de instalar um APK passa a mostrar o que mudou.
- App renomeado para **Auto Sync** (título, notificações, aba do navegador com ícone). A aba Estoque segue com o mesmo nome.
- **Exige APK**: nome Auto Sync no launcher e ícone novo (setas de sincronização em volta do banco local, com selo âmbar de "sem rede": sync + offline), adaptativo e com versão monocromática para ícones temáticos (Android 13+).
- Aviso de versão nova pelo servidor: a API grava a versão publicada na tabela `versoes` e o PowerSync avisa os aparelhos conectados em segundos (antes só na próxima verificação).
- **Exige APK**: notificações de atualização mostram o que mudou (notas da versão) ao expandir, também quando detectada com o app fechado.
- Menu do perfil: Tema no topo e Atualizações por último; a versão instalada aparece no item Atualizações (o item Versão separado, que abria a mesma tela, saiu).
- Atualização em segundo plano: ao sair do app ele verifica de novo e a versão baixada é aplicada na hora, sem aparecer; na tela, continua aplicando quando ninguém está digitando.
- **Exige APK**: badge no ícone do app enquanto houver versão nova que não se instala sozinha (APK a confirmar, Wi-Fi exigido, ou detectada com o app fechado); some quando o app está na mais nova. A verificação com o app fechado passa a entender versões com decimal (34.6), antes ignoradas.
- Conexão: período em botões (m, h, d, s, M), gráficos maiores, mini cards ao lado de cada faixa e sem os rótulos à esquerda; pings do servidor e da internet a cada 1 s por padrão.
- Sincronização em módulos, uma aba cada: Servidor (estado e configuração), Conexão (pings e tráfego em tempo real) e Tráfego (volume por categoria e por dia; a categoria Sincronização abre os envios e recebimentos deste aparelho, offline, ou de todos pelo servidor). Auditoria fica só com os registros dos dados (Alterações, Lixeira, Tabelas, Dados registrados); endereços antigos (#/trafego, #/sincronizacoes) redirecionam.
- Tráfego: todo o tráfego do app por categoria (sincronização, autenticação, pings, descoberta, atualizações, auditoria, outros) em Hoje / 7 dias / 30 dias / desde o início, com atalho da categoria Sincronização para o Histórico, total por dia e a lista do que fica fora da contagem. Downloads nativos de pacote e APK passam a contar.
- **Exige APK**: botão voltar do Android volta para a tela anterior e, na tela inicial, pede confirmação antes de sair (antes fechava o app em qualquer tela). Plugin `@capacitor/app`.
- Túnel do notebook para a internet (Cloudflare, sem abrir portas): `node scripts/tunel.mjs` liga e mostra o endereço https, `parar` desliga; endereço fixo com `TUNEL_TOKEN`. Modo de autenticação `misto`: chave do app na rede local, usuário e senha (token de 1 h) pela internet; limite de tentativas pelo IP real. O app não troca um servidor https pelo IP local na descoberta automática. Documentação: tópico Túnel.
- Servidor na nuvem: `docker-compose.nuvem.yml` + `.env.nuvem.example` (HTTPS automático, Adminer desligado, token de 1 h).
- Login por usuário (`AUTENTICACAO=usuario`): `POST /api/auth/login`, acesso revogável por aparelho (chave de renovação guardada como hash), limite de 5 tentativas por 15 min, gerência com `node src/usuarios.js`. O app detecta o modo do servidor e mostra usuário/senha no lugar da chave; "Sair deste aparelho". Modo `chave` (rede local) continua o padrão.
- Documentação: tópico Nuvem; autenticação em Dados e sincronização e Servidor.
- **Exige APK (v34)**: notificação com barra de progresso do download e da instalação das atualizações (pacote e APK); sem o APK novo, só a mensagem final.
- Documentação interna técnica e visual: Arquitetura, Estrutura do código, Dados e sincronização, Atualizações, Servidor, Rede e métricas; diagramas de fluxo e de camadas desenhados pelo próprio app.
- Segurança: manifesto de atualização assinado (ECDSA P-256; pipeline com o segredo `ATUALIZACAO_CHAVE_PRIVADA`, publicação local com `.chaves/`); o app só aceita versão decidida pelo servidor local (http) com assinatura válida.
- Pacote de atualização sem o SQLite em WebAssembly (só o navegador usa): ~70% menor.
- Servidor: PowerSync fixo na 1.29.1; backup diário do banco em `./backups` (14 dias); registro de acessos no Caddy; retenção de 180 dias no histórico de sincronizações.
- Consumo: ping do servidor a cada 5 s e da internet a cada 15 s por padrão; históricos do gráfico no IndexedDB em vez do localStorage.
- **Exige APK (próximo)**: o plugin de Wi-Fi informa o IP do aparelho e a descoberta varre só a rede dele.
- Documentação interna no app (menu do perfil › Documentação): visão geral, funcionalidades, código, sincronização, atualizações e servidor.
- Código: `ui.ts` dividido em módulos (`src/ui/`).
- Histórico de sincronizações guardado no servidor (tabela `sincronizacoes`, `POST/GET /api/sincronizacoes`): cada aparelho envia seus envios/recebimentos com bytes; Auditoria > Sincronizações mostra todos os aparelhos, com filtro e totais.
- Auditoria > Alterações: cada alteração mostra os bytes modificados (registro inteiro ao criar/apagar; só os campos alterados ao editar).
- Sincronização: histórico com cada envio (alterações, recusadas e bytes) e recebimento (bytes) e o total do dia.
- **Exige APK**: o plugin de atualização passa a aceitar o servidor local em http (`httpsOnly: false`). Antes ele recusava os pacotes da rede local e só o GitHub entregava; versões publicadas só no servidor local falhavam com "failed to download".
- Auditoria > Dados: volume registrado no aparelho (registros e tamanho por tabela, lixeira e fila de envio) e volume trafegado pelo app (hoje, 7 e 30 dias, desde o início da contagem e por dia, com download e upload).
- Servidor encontrado automaticamente na rede local: ao abrir sem servidor e depois de 3 pings sem resposta (no máximo a cada 2 min), o app varre os servidores já usados, as sub-redes deles e sub-redes comuns (portas 8090 e 80) procurando `/api/descoberta`; botão "Procurar servidor na rede" em Editar servidor.
- Topo: ícone só com as barras do ping do servidor (sem setas e sem Wi-Fi/4G), na cor da qualidade.
- Conexão: mini cards com valor atual e média do período (Servidor, Internet, Download, Upload); período num seletor (Minuto/Hora/Dia/Semana/Mês); zoom (pinça, roda do mouse) e deslizar para os lados no gráfico, toque duplo volta; blocos quadrados; intervalo do ping da internet ajustável.
- Atualizações: o app consulta primeiro o servidor local e só vai ao GitHub se ele não tiver versão mais nova. `scripts/publicar-local.mjs` publica uma versão só no servidor local (29 → 29.1…).
- Conexão: sem a faixa do sinal do Wi-Fi; o gráfico fica com Ping (servidor e internet) e Dados (download e upload). O sinal continua no ícone do topo.
- Conexão: a faixa Download/Upload passa a mostrar o volume de dados trafegado pelo app (sincronização, API, pings, atualizações), em B/KB/MB por coluna e total do período à direita. O teste de velocidade com o servidor (`/api/velocidade`) saiu.
- Conexão: sem as colunas de resumo; o gráfico tem três faixas — Ping (servidor e internet juntos), Wi-Fi e Velocidade (download e upload juntos) — com o valor atual de cada série à direita, na cor da qualidade. Barras lado a lado e blocos em duas linhas quando a faixa tem duas séries.
- Conexão: um gráfico só, com período m/h/d/s/m (minuto, hora, dia, semana, mês); as colunas Servidor, Wi-Fi e Internet escolhem a métrica e mostram os valores coloridos pela qualidade. O cartão Histórico separado saiu.
- Engrenagem do gráfico: toggle de ícones linha/barras/blocos (heatmap) e intervalo do ping.
- Resumo por hora guardado por 31 dias, para semana e mês.
- Menu do perfil compacto: Atualizações, Auditoria, Tema (toggle só de ícones) e Versão no final, cada um com ícone.

## [25] — 30/11/2026
- Topo: círculo de perfil com menu (versão, Atualizações, Auditoria e tema); barra de abas só com Estoque e Sincronização.
- Ícone de conexão: Wi-Fi com arcos pelo nível do sinal e barras de ping mais baixas.
- Conexão: servidor, Wi-Fi e internet lado a lado, acima do gráfico.
- Histórico também do sinal do Wi-Fi e do ping da internet (medidos a cada 5 s com o app aberto), com seletor de métrica; botão de configuração para trocar barras/linha; sem o botão de limpar.

## [24] — 30/11/2026
- Ícone de conexão do mesmo tamanho do ícone de tema, sem ser espremido pelo topo; barras redesenhadas com espaçamento uniforme.

## [23] — 30/11/2026
- Sem o "esticar" do Android nas bordas: a página não rola mais; só a área de conteúdo rola, e o topo e as abas ficam parados.

## [22] — 30/11/2026
- Gráfico de Conexão mostra o ping do servidor e o da internet juntos, no tempo; rótulo "Ping do servidor".
- Histórico do ping: períodos de 1 min e 15 min (granularidade de segundos) e 1 h e 24 h (minutos); cada barra mostra a média e uma marca do pior ping.
- Wi-Fi: sem permissão de localização, mostra o botão para permitir (antes ficava em "lendo…").

## [21] — 30/11/2026
- **Exige APK novo (baixado e aberto pelo próprio app).** Verificação de atualizações com o app em segundo plano ou fechado (WorkManager, a cada 15 min no mínimo) e notificação no celular quando há versão nova e quando ela é instalada.
- Ícone de conexão como o do celular: tipo de rede no alto (Wi-Fi, 4G…), setinhas ↑↓ lado a lado e barras de sinal.
- Aba Atualizações: listas mostram só as 3 mais recentes, com "Ver mais".
- Textos explicativos longos removidos do app.

## [20] — 29/11/2026
- Atualizações totalmente automáticas: verificação a cada 5 min (padrão), download em qualquer rede (opção "só no Wi-Fi" desligada por padrão) e instalação assim que a pessoa não estiver digitando. Versões com APK abrem a instalação sozinhas (o Android pede a confirmação).
- Ícone de conexão no tamanho dos demais, com as setas ↑↓ à esquerda das barras.
- Aba Sincronização compacta: os três cartões cabem numa tela; intervalo do ping no cartão Conexão.

## [19] — 29/11/2026
- Aba Sincronização: um único cartão com o estado, os detalhes e o servidor (em "Editar servidor"); saíram a lista repetida, "Testar servidor" e "Pausar sincronização".
- Ícone de conexão como o de dados do celular: barras de sinal pelo ping e setas ↑↓ que acendem ao enviar e receber.
- Sem o efeito de "esticar" ao rolar até o topo ou o fim, que deformava as barras fixas.
- Simulador: botão "Ficar offline / Voltar online" em cada aparelho, no lugar da pausa no app.

## [18] — 29/11/2026
- Ícone único de conexão no topo: as setas de sincronização formam um anel com as barras de sinal dentro (setas pela sincronização, barras pelo ping).
- Lista de estoque: rótulo em texto para saldo negativo ou sem estoque e seta indicando que a linha abre o produto.
- Tela do produto mostra o nome do produto no título.

## [17] — 29/11/2026
- Topo: um único indicador de conexão (sincronização + sinal do servidor); tocar abre a aba Sincronização. O balão do sinal saiu.
- Aba Sincronização: cartão Conexão (servidor, ping ao vivo com gráfico, Wi-Fi e internet) e Histórico do ping guardado no aparelho por 24 h (1 h / 24 h, média, pior, % sem resposta).
- Polimento: alvos de toque maiores, retorno visual ao tocar, ícone de estado corrigido e respeito a "reduzir movimento".

## [16] — 29/11/2026
- Corrige Auditoria › Tabelas, que ficava em "Carregando…".

## [15] — 29/11/2026
- Versão no canto do topo, depois do ícone de sincronização; tocar leva à aba Atualizações.
- Abas na ordem Estoque, Sincronização, Atualizações, Auditoria.
- Servidor: Adminer pode ser liberado na rede local (`BANCO_ENDERECO=0.0.0.0`) para ver e editar o banco pelo celular.
- Auditoria › Tabelas: ver as tabelas do banco local (produtos e movimentos) com todas as colunas e valores.

## [13] — 29/11/2026
- Balão do sinal acompanha o tema: claro no tema claro, escuro no escuro.

## [12] — 29/11/2026
- Alternador de tema no topo: automático (segue o aparelho), claro ou escuro, guardado por aparelho.
- Balão do sinal sempre com fundo escuro.

## [11] — 29/11/2026
- Ping do servidor a cada 1 s por padrão, ajustável por aparelho na aba Sincronização (1, 2, 5, 10 ou 30 s). Gráfico com as últimas 60 medições.

## [10] — 29/11/2026
- **Exige instalar o APK novo (a última vez pelo navegador).** Versões que exigem APK passam a ser baixadas pelo próprio app (servidor local primeiro, GitHub como plano B), com checksum conferido, e instaladas com **Instalar agora**; a tela inicial avisa quando o APK está pronto.
- Pipeline: manifesto traz endereço, checksum e tamanho do APK.
- Servidor: espelha também o APK da versão atual.

## [9] — 29/11/2026
- **Exige instalar o APK novo.** Balão do sinal mostra o nome do Wi-Fi, o sinal (barras e dBm), a velocidade e a frequência (plugin nativo; o nome precisa da permissão de localização).
- Balão do sinal: servidor, gráfico do ping com média (últimas 30 medições) e qualidade da internet (latência até a internet e estimativa do Android). Fica aberto até tocar fora.
- Botão para limpar o histórico de atualizações do aparelho.
- Servidor: administração do banco pelo navegador (Adminer em http://localhost:8091, só no notebook).

## [8] — 29/11/2026
- Excluir um produto exclui junto todos os movimentos dele.
- Restaurar produto abre uma tela para escolher quais movimentos voltam; vêm marcados os excluídos junto com o produto, e o saldo resultante aparece antes de confirmar.
- **Exige instalar o APK novo.** Libera `http` na parte nativa do Android, para o download de atualizações pelo servidor local funcionar (antes falhava sempre).
- Atualização: o app baixa primeiro o pacote do servidor local (`url_local`) e, se falhar, o do GitHub.
- Servidor: o manifesto do espelho mantém o download apontando para o GitHub, para que APKs antigos consigam se atualizar.

## [7] — 29/11/2026
- Intervalo de verificação de atualizações ajustável por aparelho (5, 15, 30, 60 min ou só ao abrir) na aba Atualizações.
- Servidor: intervalo do espelho de atualizações configurável por `ATUALIZACOES_INTERVALO_MIN` no `.env` (padrão 10 min).

## [6] — 29/11/2026
- Atualização: com internet, a versão mais nova é sempre a do GitHub; sem internet, a do servidor local. O download sai do servidor local quando ele tem a mesma versão e, se falhar, tenta na hora pelo GitHub.
- Aba Atualizações mostra se a verificação foi pela internet ou pelo servidor local, e de onde veio cada atualização aplicada.

## [5] — 29/11/2026
- Aba Auditoria: trilha de alterações do servidor (quem criou, editou, excluiu ou restaurou, com antes e depois), filtros por produto e aparelho, e link "Ver quem alterou este produto".
- Lixeira: produtos e movimentos excluídos, com restauração.
- Aviso de saldo ao excluir um produto que ainda tem estoque.
- Servidor: exclusão de movimentos aceita o campo excluido_por enviado pelo app (antes era recusada).
- Pipeline: tenta publicar no GitHub Pages até 3 vezes (a v4 não chegou a ser publicada).

## [3] — 29/11/2026
- Ping do servidor: sinal em barras no topo, no lugar do ícone de internet; tocar mostra o ping em ms. Linha "Ping" na aba Sincronização.
- Versão do app sempre visível no topo.
- Exclusão de movimentos pelo histórico do produto (exclusão lógica, sincronizada).
- Atualização pela rede local: o servidor espelha a última versão do GitHub e os aparelhos baixam dele, sem internet.
- Servidor: porta HTTPS configurável (`PORTA_HTTPS`) e erros da API em JSON.

## [2] — 29/11/2026
- Ping do servidor no topo, no lugar do ícone de internet, e na aba Sincronização.

## [1] — 29/11/2026
- Base do app: controle de estoque offline, com produtos e movimentos de entrada e saída salvos no aparelho.
- Abas Estoque, Sincronização e Atualizações.
- Indicador de conexão com a internet (Wi-Fi, dados móveis ou sem internet) e ícone de sincronização com estado e contador de pendências.
- Atualizações com tamanho do download, barra de progresso, tempo decorrido e estimado, notas da versão, opção de baixar só no Wi-Fi e histórico de atualizações aplicadas com tempos.
- Busca de produtos, aviso antes de saída que deixa o saldo negativo e indicação do aparelho de origem de cada movimento.
- Pausa da sincronização e teste de conexão com o servidor.
- Servidor de teste para notebook com um clique, versão web do app e simulador de vários aparelhos.
- Atualização automática das funcionalidades, com verificação de integridade (SHA-256) e tela Status.
- Sincronização opcional entre aparelhos por servidor próprio.
- O número de build do Android passa a crescer a cada versão, para que um APK novo instalado por cima seja sempre reconhecido.
- Entrega: instalação manual do APK por cima do atual (mesma chave; os dados são mantidos).
