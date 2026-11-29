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
**Decisão:** plugin `@capgo/capacitor-updater` em modo manual, consultando um `latest.json` estático publicado no GitHub Pages pelo próprio pipeline.
**Consequências:** sem custo e sem serviços externos. Mudanças nativas ainda exigem novo APK. Não há telemetria de quais aparelhos atualizaram.
**Alternativa descartada:** serviço Capgo Cloud, que exigiria conta e chave de acesso cadastradas manualmente.

## DT-04 — Repositório público e chave de teste versionada

**Contexto:** o GitHub Pages gratuito exige repositório público; cadastrar a chave de assinatura nos secrets exige ação manual do dono.
**Decisão:** para o teste, o repositório é público e a chave de assinatura é gerada pelo pipeline e versionada em `.signing/`.
**Consequências e riscos:**
- Qualquer pessoa pode ver o código e gerar um APK assinado com a mesma chave. Esse APK só chegaria a um aparelho se alguém o instalasse manualmente.
- Qualquer pessoa pode baixar os pacotes de atualização.

**Para uso real:** criar uma chave nova fora do repositório, cadastrá-la nos secrets `KEYSTORE_BASE64` e `KEYSTORE_PASSWORD` (o pipeline já prioriza os secrets), apagar `.signing/` e reinstalar o app nos aparelhos, porque a troca de chave impede a atualização por cima.

## DT-05 — Auditoria gerada pelo pipeline

**Contexto:** é necessário auditar tamanho, duração e conteúdo de cada mudança.
**Decisão:** o pipeline gera o registro em cada build e o versiona no Git, em vez de depender de anotações manuais.
**Consequências:** o registro é completo e à prova de esquecimento a partir do build 13. Os commits de auditoria aparecem no histórico do repositório.
