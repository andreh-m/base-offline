# Atualizações

## Como o app se atualiza

1. Ao ser aberto, ao voltar para a tela e a cada 30 minutos, com internet, o app consulta `https://andreh-m.github.io/base-offline/latest.json`, que informa o número da versão mais recente e o endereço do pacote.
2. Se a versão publicada for maior que a instalada, o pacote (`bundle-N.zip`) é baixado em segundo plano.
3. A nova versão é aplicada quando o app vai para segundo plano e volta, ou quando é reaberto.
4. Sem internet, o app continua com a última versão baixada.

A versão em uso aparece no título da tela inicial, por exemplo "Meu Estoque (v18)". O número corresponde ao build do GitHub Actions que a gerou.

**Tela Status** (toque no indicador no canto superior direito): mostra a versão instalada, a mais recente publicada, a situação (em dia, baixando, pronta, sem internet ou erro), a última verificação e o último erro. O botão **Verificar agora** consulta na hora, e **Atualizar agora** aplica a versão já baixada sem precisar sair do app. Quando há versão pronta, um aviso com o mesmo botão aparece também na tela inicial. A mesma tela mostra a sincronização de dados: conexão, última sincronização e alterações aguardando envio.

**Proteção contra versão quebrada:** cada versão precisa confirmar que abriu corretamente (`notifyAppReady`). Se não confirmar em 10 segundos, o plugin volta automaticamente para a versão anterior.

## O que chega sozinho e o que exige novo APK

| Tipo de mudança | Entrega |
|---|---|
| Telas, textos, regras, consultas ao banco (`app/src/**`, `app/index.html`) | Automática |
| Novos plugins, dependências nativas, permissões (`app/package.json`, `app/capacitor.config.ts`, `app/android/**`) | Novo APK |

O registro de auditoria de cada build indica qual dos dois casos se aplica.

## Ciclo de publicação

Todo commit na branch `main` que altere `app/**` ou o workflow dispara o pipeline `.github/workflows/apk.yml`:

1. Compila a camada web e o APK, e assina o APK.
2. Gera o pacote de atualização e o registro de auditoria.
3. Publica uma Release `build-N` com o APK e o relatório da versão.
4. Versiona a auditoria em `auditoria/` e publica as atualizações no GitHub Pages.

Builds disparados em sequência rápida são cancelados em favor do mais recente, para que só a última versão seja publicada.

## Como reverter uma versão

Não existe "voltar" no aparelho: a reversão é feita publicando uma versão nova com o código antigo.

1. Restaure o código da versão boa: com Git (`git revert <commit>`) ou editando os arquivos no GitHub. O link "Diff completo" do relatório de auditoria mostra exatamente o que desfazer.
2. O pipeline gera um build com número maior contendo o código anterior.
3. Os aparelhos recebem essa versão pela atualização automática.

Para reverter um APK (mudança nativa), siga o mesmo processo e reinstale o APK da nova Release.

## Limitações

- O servidor de atualizações não sabe quais aparelhos já atualizaram; ele só publica arquivos. Para acompanhar isso, seria preciso que o app reportasse a versão a um servidor.
- As atualizações são públicas, porque o GitHub Pages gratuito exige repositório público.
- O cache do GitHub Pages pode levar alguns minutos para refletir uma publicação; o app contorna isso com um parâmetro anti-cache na consulta.
