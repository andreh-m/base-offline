# Atualizações
> Como uma versão é gerada, escolhida e instalada.

## Duas origens

```camadas
## Oficial: GitHub
git push | Dispara o pipeline
Pipeline | Web + APK (se nativo mudou) + pacote sem .wasm + manifesto assinado
Pages / Releases | latest.json, bundle-N.zip, APK
= o servidor espelha a cada 10 min
## Local: servidor
publicar-local.mjs | Versão N.1, N.2…, assinada com .chaves/
Espelho da API | /api/atualizacoes: manifesto, pacote, APK
```

## Como o app escolhe

```fluxo
Lê o manifesto do servidor local | /api/atualizacoes/latest.json
> assinatura confere e versão é maior?
Sim: baixa pela rede local | Sem internet
> senão
Lê o manifesto do GitHub (https) | Se o local tiver a mesma versão e checksum, baixa pelo local
Confere o SHA-256 | O Capgo recusa pacote diferente
Aplica sozinha | Em segundo plano: na hora · Na tela: quando ninguém está digitando
Confirma a abertura (notifyAppReady) | Sem isso, o Capgo volta à versão anterior
```

## Aviso pelo servidor

```fluxo
Versão publicada | publicar-local ou espelho do GitHub grava o latest.json
vigiarVersao (API) | Confere o latest.json a cada 3 s
Tabela versoes | Uma linha (id 'atual'): versão, exige_apk, notas
PowerSync | Entrega a linha aos aparelhos conectados em segundos
avisoVersao.ts | Versão maior que a instalada → verificarAtualizacao()
```

Com o app aberto, a versão nova chega pelo canal de sincronização, sem esperar a próxima verificação. Com o app fechado continua valendo o worker (15 min). Só web: funciona no APK atual.

## Quando instala

| Situação do app | O que acontece |
|---|---|
| Na tela | Verifica, baixa e aplica quando ninguém está digitando (recarrega) |
| Indo para segundo plano | Verifica de novo; versão pronta é aplicada na hora, sem aparecer |
| Fechado | `VerificadorWorker` (a cada 15 min) avisa e acende o badge; ao abrir, instala sozinho |

O Android não deixa o pacote web ser trocado com o app fechado: o WebView precisa estar aberto para baixar e aplicar.

## Badge no ícone

```fluxo
Versão nova que não instala sozinha agora | APK a confirmar, Wi-Fi exigido, ou detectada com o app fechado
avisarDisponivel | Notificação id 1, setNumber(1): ponto ou número no ícone, conforme o launcher
> app na versão mais nova
limparAviso | Tira a notificação e o badge
```

Versões com decimal (34.6, só no servidor local) são comparadas por partes também no worker. Exige APK com o plugin atualizado.

## Notificação de progresso

| Etapa | Notificação |
|---|---|
| Baixando | Barra com a porcentagem |
| Baixada | "Versão vN baixada" |
| Instalando | Barra contínua, "O app vai reiniciar" |
| Instalada | "Auto Sync atualizado · Versão vN instalada" |
| Falha | Mensagem de erro (pode dispensar) |

A barra exige o APK v34+; antes disso aparece só a mensagem final.

## O que mudou na notificação

| Notificação | Recolhida | Expandida |
|---|---|---|
| Atualização disponível (badge) | Versão e "atualiza sozinha" | + notas da versão, uma por linha (• …) |
| Baixada / APK baixado / Instalada | Mensagem da etapa | + notas da versão |

As notas vêm do manifesto (`notas`); o worker também as lê com o app fechado. Texto completo ao expandir (BigTextStyle): exige APK novo; no APK atual aparece só a primeira linha.

## Segurança

| Camada | Garante |
|---|---|
| Assinatura ECDSA P-256 do manifesto | O servidor local não pode inventar versões |
| SHA-256 do pacote no manifesto | O pacote é exatamente o publicado |
| GitHub por HTTPS | O manifesto oficial vale mesmo sem assinatura |
| `httpsOnly: false` (Capgo) | Permite baixar do servidor local (http) |

Chave pública: `atualizacao.ts` (`CHAVE_PUBLICA`). Privada: `.chaves/` (notebook) e segredo `ATUALIZACAO_CHAVE_PRIVADA` (GitHub).
