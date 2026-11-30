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
Aplica quando ninguém está digitando | O app recarrega na versão nova
Confirma a abertura (notifyAppReady) | Sem isso, o Capgo volta à versão anterior
```

## Notificação de progresso

| Etapa | Notificação |
|---|---|
| Baixando | Barra com a porcentagem |
| Baixada | "Versão vN baixada" |
| Instalando | Barra contínua, "O app vai reiniciar" |
| Instalada | "Estoque atualizado · Versão vN instalada" |
| Falha | Mensagem de erro (pode dispensar) |

A barra exige o APK v34+; antes disso aparece só a mensagem final.

## Segurança

| Camada | Garante |
|---|---|
| Assinatura ECDSA P-256 do manifesto | O servidor local não pode inventar versões |
| SHA-256 do pacote no manifesto | O pacote é exatamente o publicado |
| GitHub por HTTPS | O manifesto oficial vale mesmo sem assinatura |
| `httpsOnly: false` (Capgo) | Permite baixar do servidor local (http) |

Chave pública: `atualizacao.ts` (`CHAVE_PUBLICA`). Privada: `.chaves/` (notebook) e segredo `ATUALIZACAO_CHAVE_PRIVADA` (GitHub).
