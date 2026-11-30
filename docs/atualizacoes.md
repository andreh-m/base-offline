# Atualizações

## Como o app se atualiza

1. Ao abrir, ao voltar para o app, quando a internet volta e periodicamente com o app aberto (padrão: a cada 5 minutos; ajustável por aparelho na aba Atualizações entre 1, 5, 15, 30, 60 minutos ou só ao abrir), o app consulta `https://andreh-m.github.io/base-offline/latest.json` e, se houver servidor configurado, o espelho local `/api/atualizacoes/latest.json`. Com internet, quem define a versão mais nova é sempre o GitHub; sem internet, vale a versão mais nova do servidor local. O download sai do servidor local quando ele tem a mesma versão (rede local, sem gastar internet), com o GitHub como plano B (ver "Atualização pela rede local").
2. Se houver versão maior que a instalada, o app mostra o número, o **tamanho do download** e as notas da versão.
3. O download começa sozinho em qualquer rede. Com a opção "Baixar atualizações só no Wi-Fi" ligada (desligada por padrão), em dados móveis ele espera você tocar em **Baixar agora**.
4. Durante o download aparecem a **barra de progresso**, os megabytes baixados, o tempo decorrido e uma estimativa do tempo restante.
5. O pacote é conferido pelo SHA-256; se não bater, é descartado.
6. A versão nova é aplicada sozinha alguns segundos depois do download, assim que a pessoa não estiver digitando (o app recarrega na versão nova). Também dá para tocar em **Atualizar agora**; em segundo plano, ela é aplicada ao voltar para o app.
7. Sem internet e sem servidor local, o app continua com a última versão baixada.
8. Com o app em segundo plano ou fechado, uma tarefa do Android (WorkManager, plugin `AtualizacaoFundo` em `app/nativo/android/`) verifica a cada 15 minutos no mínimo e mostra uma notificação quando há versão nova; ao tocar, o app abre e atualiza sozinho. O app também notifica quando uma versão é instalada. A partir do APK da v21; no Android 13+ pede a permissão de notificações.

### Aba Atualizações

- **Versão instalada** e situação atual (em dia, disponível, baixando, pronta, exige APK, sem internet ou erro).
- **Atualizações aplicadas neste aparelho:** de qual versão para qual, data, tamanho, tempo de download e tempo de aplicação (últimas 20).
- **Versões publicadas:** as 10 mais recentes, com data, tamanho, notas e se exigem APK.

A versão em uso aparece no topo de todas as telas, por exemplo "v3". A aba Atualizações mostra se a última verificação foi pelo servidor local ou pela internet. Quando há versão pronta, um aviso com o botão "Atualizar agora" aparece também na tela inicial, e a aba Atualizações ganha um ponto de destaque.

### Manifesto (`latest.json`)

Gerado pelo pipeline a partir do registro de auditoria. Campos: `version`, `data`, `tamanho` (bytes), `checksum` (SHA-256), `url`, `exige_apk`, `apk_url`, `apk_sha256`, `apk_tamanho`, `notas` (mensagens dos commits da versão) e `historico` (10 versões mais recentes, com os mesmos campos).

Quando `exige_apk` é verdadeiro, a versão depende de partes nativas que só chegam pelo APK. A partir do APK da v10, o próprio app baixa o APK (servidor local primeiro, GitHub como plano B, com a mesma regra do Wi-Fi), confere o SHA-256 (`apk_sha256` no manifesto) e mostra **Instalar agora**, que abre a instalação do Android; a pessoa só confirma. Na primeira vez, o Android pede para permitir que o app instale apps. Em APKs anteriores, o app mostra **Baixar APK no navegador**, que leva à página da Release.

## O que chega sozinho e o que exige novo APK

| Tipo de mudança | Entrega |
|---|---|
| Telas, textos, regras, consultas ao banco (`app/src/**`, `app/index.html`) | Automática |
| Novos plugins, dependências nativas, permissões (`app/package.json`, `app/capacitor.config.ts`, `app/android/**`, ajustes em `app/nativo/**`) | Novo APK |

O registro de auditoria de cada versão indica qual dos dois casos se aplica.

## Ciclo de publicação

Todo commit na branch `main` que altere `app/**` ou o workflow dispara o pipeline `.github/workflows/build.yml`:

1. Compila a camada web. O APK só é compilado (e assinado) quando há mudança nativa desde a última release (`app/package.json`, `app/capacitor.config.ts`, `app/nativo/` ou o próprio pipeline); senão, reaproveita o APK da release anterior, que recebe as telas novas pela atualização automática. As dependências do Gradle ficam em cache entre execuções.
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

## Atualização pela rede local

O servidor de sincronização (`api/src/atualizacoes.js`) funciona como espelho das atualizações:

1. Ao iniciar e a cada 10 minutos (ajustável por `ATUALIZACOES_INTERVALO_MIN` no `.env`), se tiver internet, ele baixa o `latest.json` e o pacote da versão publicada no GitHub Pages, confere o SHA-256 e guarda no volume `atualizacoes`.
2. Os aparelhos com esse servidor configurado baixam a versão dele, pela rede local, sem precisar de internet. Com internet, a versão mais nova é sempre a do GitHub; o servidor local só define a versão quando não há internet. Se o download pelo servidor local falhar (por exemplo, servidor reiniciando), o app tenta na hora pelo GitHub, com o mesmo checksum. A aba Atualizações mostra se a verificação foi pela internet ou pelo servidor local e, em cada atualização aplicada, de onde veio o download.
3. A versão, o pacote e o checksum são os mesmos do GitHub; a numeração e a auditoria continuam vindo do pipeline.

Assim, basta o notebook do servidor ter internet de vez em quando. Estado do espelho: `http://SERVIDOR/api/atualizacoes/status`.

O servidor também espelha o APK da versão atual (`apk_local`), para os aparelhos instalarem versões que exigem APK sem internet.

**Download pela rede local exige o APK a partir da v8.** O download do pacote é feito pela parte nativa do Android, que bloqueia `http://` sem criptografia a menos que o APK permita (`android:usesCleartextTraffic`, aplicado por `app/nativo/ajustar-android.sh`). Em APKs anteriores, o download local falha; por isso o manifesto do espelho mantém `url` apontando para o GitHub e põe o pacote local em `url_local`, que o app tenta primeiro e, se falhar, usa o GitHub.

## Limitações

- O servidor de atualizações não sabe quais aparelhos já atualizaram; ele só publica arquivos. Para acompanhar isso, seria preciso que o app reportasse a versão a um servidor.
- As atualizações são públicas enquanto o repositório for público, porque o GitHub Pages gratuito exige repositório público. Ao tornar o repositório privado, será preciso outro local para os pacotes (ver DT-03 em [decisoes.md](decisoes.md)).
- O cache do GitHub Pages pode levar alguns minutos para refletir uma publicação; o app contorna isso com um parâmetro anti-cache na consulta.
