# Atualizações

## Como o app se atualiza

1. Ao abrir, ao voltar para o app, quando a internet volta e a cada 30 minutos, o app consulta `https://andreh-m.github.io/base-offline/latest.json`.
2. Se houver versão maior que a instalada, o app mostra o número, o **tamanho do download** e as notas da versão.
3. O download começa sozinho no Wi-Fi. Em dados móveis, por padrão, ele espera você tocar em **Baixar agora** (opção "Baixar atualizações automaticamente só no Wi-Fi").
4. Durante o download aparecem a **barra de progresso**, os megabytes baixados, o tempo decorrido e uma estimativa do tempo restante.
5. O pacote é conferido pelo SHA-256; se não bater, é descartado.
6. A versão nova é aplicada ao tocar em **Atualizar agora**, ao sair e voltar para o app ou na próxima abertura.
7. Sem internet, o app continua com a última versão baixada.

### Aba Atualizações

- **Versão instalada** e situação atual (em dia, disponível, baixando, pronta, exige APK, sem internet ou erro).
- **Atualizações aplicadas neste aparelho:** de qual versão para qual, data, tamanho, tempo de download e tempo de aplicação (últimas 20).
- **Versões publicadas:** as 10 mais recentes, com data, tamanho, notas e se exigem APK.

O título da tela inicial mostra a versão em uso, por exemplo "Meu Estoque (v3)". Quando há versão pronta, um aviso com o botão "Atualizar agora" aparece também na tela inicial, e a aba Atualizações ganha um ponto de destaque.

### Manifesto (`latest.json`)

Gerado pelo pipeline a partir do registro de auditoria. Campos: `version`, `data`, `tamanho` (bytes), `checksum` (SHA-256), `url`, `exige_apk`, `notas` (mensagens dos commits da versão) e `historico` (10 versões mais recentes, com os mesmos campos).

Quando `exige_apk` é verdadeiro, o app não baixa o pacote: mostra o botão **Baixar APK**, que leva à página da Release, porque a versão depende de partes nativas que só chegam pelo APK.

## O que chega sozinho e o que exige novo APK

| Tipo de mudança | Entrega |
|---|---|
| Telas, textos, regras, consultas ao banco (`app/src/**`, `app/index.html`) | Automática |
| Novos plugins, dependências nativas, permissões (`app/package.json`, `app/capacitor.config.ts`, `app/android/**`) | Novo APK |

O registro de auditoria de cada versão indica qual dos dois casos se aplica.

## Ciclo de publicação

Todo commit na branch `main` que altere `app/**` ou o workflow dispara o pipeline `.github/workflows/build.yml`:

1. Compila a camada web e o APK, e assina o APK.
2. Gera o pacote de atualização e o registro de auditoria.
3. Publica uma Release `vN` com o APK e o relatório da versão.
4. Versiona a auditoria em `auditoria/`.
5. Publica o pacote e o `latest.json` no GitHub Pages do repositório. Só o pacote mais recente fica disponível.

O número de build do Android (`versionCode`) é definido como 1000 + N a cada versão. É por ele que o plugin reconhece um APK novo instalado por cima e passa a usar a versão embutida nesse APK, em vez da última atualização baixada.

Builds disparados em sequência rápida são cancelados em favor do mais recente, para que só a última versão seja publicada.

## Como reverter uma versão

Não existe "voltar" no aparelho: a reversão é feita publicando uma versão nova com o código antigo.

1. Restaure o código da versão boa: com Git (`git revert <commit>`) ou editando os arquivos no GitHub. O link "Diff completo" do relatório de auditoria mostra exatamente o que desfazer.
2. O pipeline gera um build com número maior contendo o código anterior.
3. Os aparelhos recebem essa versão pela atualização automática.

Para reverter um APK (mudança nativa), siga o mesmo processo e reinstale o APK da nova Release.

## Limitações

- O servidor de atualizações não sabe quais aparelhos já atualizaram; ele só publica arquivos. Para acompanhar isso, seria preciso que o app reportasse a versão a um servidor.
- As atualizações são públicas enquanto o repositório for público, porque o GitHub Pages gratuito exige repositório público. Ao tornar o repositório privado, será preciso outro local para os pacotes (ver DT-03 em [decisoes.md](decisoes.md)).
- O cache do GitHub Pages pode levar alguns minutos para refletir uma publicação; o app contorna isso com um parâmetro anti-cache na consulta.
