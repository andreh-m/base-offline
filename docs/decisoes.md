# Registro de decisões técnicas

Cada decisão segue o formato: contexto, decisão, consequências.

## DT-01 — Dados no aparelho com sincronização opcional

**Contexto:** o app precisa funcionar sem conexão e os dados devem ficar no próprio aparelho.
**Decisão:** SQLite local via PowerSync SDK; o servidor é opcional e serve só para troca de dados entre aparelhos.
**Consequências:** o app funciona sem nenhuma infraestrutura. Sem sincronização, não há cópia dos dados fora do aparelho.

## DT-02 — Regras de conflito: mesclagem por campo e movimentos imutáveis

**Contexto:** vários aparelhos podem editar os mesmos registros offline.
**Decisão:** o aparelho envia só os campos alterados e o servidor mescla; quantidades são registradas como movimentos (entradas e saídas), nunca como saldo.
**Consequências:** conflitos ficam restritos a edições do mesmo campo, resolvidas pela ordem de chegada. Saldo negativo é aceito, porque o movimento já ocorreu fisicamente.

## DT-03 — Atualização automática pelo GitHub Pages

**Contexto:** o usuário não quer reinstalar o APK a cada mudança.
**Decisão:** plugin `@capgo/capacitor-updater` em modo manual, consultando um `latest.json` estático publicado no GitHub Pages pelo próprio pipeline, com checksum SHA-256 de cada pacote.
**Consequências:** sem custo e sem serviços externos. Mudanças nativas ainda exigem novo APK. Não há telemetria de quais aparelhos atualizaram. Exige repositório público.
**Para o uso interno (repositório privado):** publicar os pacotes num repositório público separado, só com os pacotes compilados, usando um token restrito; ou num servidor próprio. Em ambos os casos, muda só o endereço do manifesto no app (`app/src/atualizacao.ts`) e o passo de publicação no pipeline.

## DT-04 — Repositório público e chave de teste versionada

**Contexto:** o GitHub Pages gratuito exige repositório público; cadastrar a chave de assinatura nos secrets exige ação manual do dono.
**Decisão:** durante os testes, o repositório é público e a chave de assinatura é gerada pelo pipeline e versionada em `.signing/`. Em 29/11/2026, o responsável decidiu manter a mesma chave ao reiniciar a numeração, para continuar testando sem reinstalar o app.
**Consequências e riscos:**
- Qualquer pessoa pode ver o código e gerar um APK assinado com a mesma chave. Esse APK só chegaria a um aparelho se alguém o instalasse manualmente.
- Qualquer pessoa pode baixar os pacotes de atualização.

**Antes do uso interno:** tornar o repositório privado, criar uma chave nova fora do repositório, cadastrá-la nos secrets `KEYSTORE_BASE64` e `KEYSTORE_PASSWORD` (o pipeline já os prioriza), apagar `.signing/` e reinstalar o app nos aparelhos, porque a troca de chave impede a atualização por cima.

## DT-05 — Auditoria gerada pelo pipeline

**Contexto:** é necessário auditar tamanho, duração e conteúdo de cada mudança.
**Decisão:** o pipeline gera o registro em cada versão e o versiona no Git, em vez de depender de anotações manuais.
**Consequências:** o registro é completo e à prova de esquecimento. Os commits de auditoria aparecem no histórico do repositório.

## DT-07 — Espelho de atualizações no servidor local

**Contexto:** o responsável quer que os aparelhos da rede local se atualizem sem depender de internet, bastando o servidor estar atualizado.
**Decisão:** a API espelha o `latest.json` e o pacote do GitHub Pages (conferindo o SHA-256) e os serve em `/api/atualizacoes/`. O app consulta o espelho e o GitHub juntos e fica com a versão maior; no empate, baixa do espelho.
**Consequências:** a numeração, o checksum e a auditoria continuam vindo só do pipeline, então não há versões locais concorrentes. Um aparelho só recebe pela rede local o que o servidor já espelhou. A mudança no app chega uma vez pelo caminho normal (GitHub).

## DT-08 — Exclusão lógica de movimentos

**Contexto:** o responsável pediu para poder apagar registros. Os movimentos eram só de inserção (DT-02).
**Decisão:** movimentos podem ser excluídos logicamente (`excluido_em`, `excluido_por`); o valor continua imutável. Excluídos saem do saldo e do histórico em todos os aparelhos e ficam guardados no servidor.
**Consequências:** a exclusão é idempotente e não conflita, mesmo offline. Não há tela para desfazer uma exclusão; o registro pode ser recuperado no banco. A API cria as colunas novas sozinha em bancos já existentes.

## DT-09 — Trilha de auditoria no banco e lixeira no app

**Contexto:** o responsável precisa auditar os dados: saber quem criou, editou ou excluiu cada registro e recuperar exclusões feitas por engano.
**Decisão:** gatilhos no PostgreSQL gravam cada alteração de `produtos` e `movimentacoes` na tabela `auditoria`, com antes e depois e o aparelho (passado pela API em `app.dispositivo`). A trilha fica só no servidor e é consultada pela API; não é sincronizada para os aparelhos. A lixeira do app usa os dados locais e restaura limpando `excluido_em`.
**Consequências:** nada escapa da trilha, nem alterações feitas direto no banco (que aparecem sem aparelho). A consulta da trilha exige conexão; a lixeira, não. A trilha só cobre o que aconteceu depois da implantação. Ela cresce sem limite; num uso real, definir retenção ou arquivamento.

## DT-10 — http liberado na parte nativa do Android

**Contexto:** o download das atualizações pelo servidor local falhava sempre. O plugin de atualização baixa pela parte nativa (OkHttp), e o Android bloqueia `http://` sem criptografia por padrão; a sincronização funcionava porque passa pela WebView. O servidor do notebook só tem `http`.
**Decisão:** o pipeline aplica `android:usesCleartextTraffic="true"` no AndroidManifest (`app/nativo/ajustar-android.sh`); mudanças em `app/nativo/` marcam a versão como "exige APK". O espelho mantém `url` no GitHub (para APKs antigos) e o pacote local em `url_local`.
**Consequências:** é preciso instalar o APK da v8 uma vez. O app aceita `http` para qualquer endereço; com servidor na nuvem, usar HTTPS e, no uso real, restringir com um network security config.

## DT-11 — Excluir produto exclui os movimentos; restaurar com escolha

**Contexto:** produtos excluídos deixavam movimentos ativos e invisíveis (e o saldo escondido). O responsável decidiu que excluir um produto deve excluir todos os movimentos dele e que, ao restaurar, quer escolher quais movimentos voltam, com os excluídos junto sugeridos por padrão.
**Decisão:** excluir um produto marca, na mesma transação, os movimentos ativos dele como excluídos com `excluido_com_produto = true`. A tela de restaurar lista os movimentos excluídos do produto, com os excluídos junto já marcados e os excluídos antes desmarcados, e mostra o saldo resultante. Continua sendo exclusão lógica (DT-08); a trilha de auditoria registra cada movimento.
**Consequências:** o histórico e o saldo voltam exatamente como estavam se a pessoa aceitar a sugestão. Um movimento registrado offline num produto que outro aparelho excluiu chega ativo num produto excluído; aparece na tela de restaurar como movimento ativo. Produtos excluídos antes desta mudança mantêm os movimentos ativos.

## DT-12 — Administração do banco com Adminer e plugin nativo de Wi-Fi

**Contexto:** o responsável quer ver e editar o banco direto, e ver no app o nome do Wi-Fi e a qualidade do sinal.
**Decisão:** serviço `adminer` no `docker-compose.yml`, preso a `127.0.0.1` (só no notebook) e protegido pela senha do Postgres; as edições diretas são capturadas pela trilha de auditoria. Para o Wi-Fi, um plugin nativo próprio (`app/nativo/android/WifiInfoPlugin.java`), copiado e registrado pelo pipeline, com as permissões de Wi-Fi e localização (o Android só revela o nome da rede com localização).
**Consequências:** edições pelo Adminer não passam pelas regras da API. O plugin exige APK novo (v9) e a permissão de localização, pedida só quando a pessoa toca no botão do balão.

## DT-13 — Download e instalação do APK pelo próprio app

**Contexto:** versões que exigem APK novo mandavam a pessoa para o navegador, e o download não era automático.
**Decisão:** plugin nativo próprio (`app/nativo/android/InstaladorApkPlugin.java`) que baixa o APK (servidor local primeiro, GitHub como plano B), confere o SHA-256 publicado no manifesto e abre a instalação do Android pelo FileProvider do Capacitor, com a permissão `REQUEST_INSTALL_PACKAGES`. O servidor espelha também o APK.
**Consequências:** o Android sempre exige que a pessoa confirme a instalação e, na primeira vez, permita que o app instale apps. O próprio recurso exige instalar o APK da v10 manualmente uma última vez.

## DT-14 — APK compilado só quando há mudança nativa

**Contexto:** cada publicação levava cerca de 2 min 40 s, dos quais ~1 min 50 s compilando o APK, mesmo quando só mudavam telas e regras.
**Decisão:** o pipeline compara a última release com o commit atual nos caminhos nativos (`app/package.json`, `app/capacitor.config.ts`, `app/nativo/`, `.github/workflows/build.yml`). Sem mudança, baixa o APK da release anterior e o anexa à nova; com mudança (ou se o download falhar), compila, com cache do Gradle.
**Consequências:** publicações só de telas e regras ficam em torno de 1 minuto. A release dessas versões traz o APK anterior (o relatório avisa); quem o instala do zero recebe a versão nova pela atualização automática ao abrir.

## DT-06 — Reinício da numeração

**Contexto:** a validação da infraestrutura gerou 24 versões; o responsável pediu para começar do zero antes do desenvolvimento das funcionalidades.
**Decisão:** releases, tags, execuções e auditoria das 24 primeiras versões foram apagados; o workflow passou a se chamar `build.yml`, o que reinicia a numeração em v1. O histórico de commits do código e a chave de assinatura foram mantidos.
**Consequências:** não há registro de métricas dessas versões; o código segue recuperável pelo Git. Os aparelhos precisaram instalar a v1 manualmente uma vez, porque a numeração recomeçou abaixo da versão que já tinham.
