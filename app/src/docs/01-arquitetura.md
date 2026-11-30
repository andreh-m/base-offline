# Arquitetura
> As três partes do sistema e como conversam.

## Visão geral

```camadas
## Aparelho Android (APK)
Camada web | Telas e regras (TypeScript). Trocada pela atualização automática
Camada nativa | Capacitor 8, plugins próprios, Capgo. Só muda com APK
SQLite local | Todos os dados. O app lê e grava só aqui
= HTTP na rede local: sincronização, API, atualizações
## Servidor (Docker)
Caddy | Porta 8090: roteia /api, /powersync e a versão web
API | Node/Express: tokens, envio de alterações, auditoria
PowerSync | Replica o PostgreSQL para os aparelhos
PostgreSQL | Fonte da verdade compartilhada
= HTTPS: versões oficiais
## GitHub
Pipeline | Compila, assina e publica cada push
Pages | latest.json + bundle-N.zip
Releases | APK
```

## Princípios

| Princípio | Como aparece no código |
|---|---|
| **Offline primeiro** | Toda leitura e gravação vai ao SQLite local; o servidor é opcional |
| **Sincronização eventual** | Fila local → API → PostgreSQL → PowerSync → todos os aparelhos |
| **Atualização sem reinstalar** | Só a camada web muda; APK só quando algo nativo muda |
| **Nada se perde** | Exclusão lógica, trilha de auditoria no banco, backup diário |
| **Confiança nas versões** | Manifesto assinado + SHA-256 do pacote |

## Camada web × camada nativa

| | Camada web | Camada nativa |
|---|---|---|
| Onde | `app/src` | `app/nativo`, `app/android`, `capacitor.config.ts`, `package.json` |
| Como chega | Pacote zip (≈0,35 MB) baixado pelo app | APK instalado pelo usuário |
| Quando | Qualquer push ou publicação local | Só quando esses arquivos mudam (o pipeline detecta) |
