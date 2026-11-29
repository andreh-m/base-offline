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

## DT-06 — Reinício da numeração

**Contexto:** a validação da infraestrutura gerou 24 versões; o responsável pediu para começar do zero antes do desenvolvimento das funcionalidades.
**Decisão:** releases, tags, execuções e auditoria das 24 primeiras versões foram apagados; o workflow passou a se chamar `build.yml`, o que reinicia a numeração em v1. O histórico de commits do código e a chave de assinatura foram mantidos.
**Consequências:** não há registro de métricas dessas versões; o código segue recuperável pelo Git. Os aparelhos precisaram instalar a v1 manualmente uma vez, porque a numeração recomeçou abaixo da versão que já tinham.
