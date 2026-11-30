# Código

Repositório `base-offline`:

| Pasta | Conteúdo |
|---|---|
| `app/` | Aplicativo (Vite + TypeScript + Capacitor) |
| `app/src/` | Camada web (tudo que a atualização automática substitui) |
| `app/nativo/` | Plugins Android próprios e o ajuste do projeto nativo (`ajustar-android.sh`) |
| `api/` | API em Node/Express: tokens, envio de alterações, auditoria, espelho de atualizações |
| `powersync/` | Configuração e regras de sincronização do PowerSync |
| `db/` | Esquema inicial do PostgreSQL e o script de backup |
| `scripts/` | Auditoria de build, assinatura do manifesto e publicação local |
| `docs/` | Documentação do repositório |
| `auditoria/` | Registro automático de cada versão (métricas, arquivos) |

## Camada web (`app/src`)

| Arquivo | Papel |
|---|---|
| `main.ts` | Abertura: contador de tráfego, banco local, armazém, interface, sincronização e atualizações |
| `ui.ts` e `ui/` | Telas, topo, abas, cartão Conexão, Auditoria, Documentação |
| `config.ts` | Configuração do aparelho (servidor, chave, intervalos, tema), no localStorage |
| `db/schema.ts` | Tabelas locais (PowerSync) |
| `db/database.ts` | Banco local, conexão com o servidor, chamadas à API |
| `db/connector.ts` | Token, envio da fila (`/api/upload`) e registro do envio no histórico |
| `repo.ts` | Leitura e gravação de produtos e movimentos |
| `atualizacao.ts` | Verificação, assinatura, download e aplicação de versões; APK |
| `descoberta.ts` | Procura do servidor na rede local |
| `trafego.ts` | Conta os bytes de todo `fetch` e WebSocket do app |
| `historicoSync.ts` | Log de envios/recebimentos e envio dele ao servidor |
| `armazem.ts` | Históricos do gráfico no IndexedDB |
| `rede.ts` | Wi-Fi (plugin nativo) e ping da internet |
| `conexao.ts` | Online/offline e tipo de rede |
| `docs/` | Esta documentação (Markdown embutido no app) |

## Plugins nativos (`app/nativo/android`)

| Plugin | Faz |
|---|---|
| `WifiInfo` | Nome, sinal, velocidade e IP do Wi-Fi |
| `InstaladorApk` | Baixa (servidor local primeiro), confere e instala o APK |
| `AtualizacaoFundo` + `VerificadorWorker` | Verifica versões com o app fechado e notifica |

## API (`api/src`)

| Rota | Uso |
|---|---|
| `GET /api/health` | Ping do servidor |
| `GET /api/descoberta` | Identificação para a descoberta automática |
| `POST /api/auth/token` | Chave do app + aparelho → token (12 h) |
| `POST /api/upload` | Fila de alterações; regras de conflito em `upload.js` |
| `GET /api/auditoria` | Trilha de alterações |
| `POST/GET /api/sincronizacoes` | Histórico de sincronizações |
| `GET /api/atualizacoes/*` | Espelho local das versões (manifesto, pacotes, APK) |

Migrações em `api/src/migracoes.js`, aplicadas ao iniciar a API (idempotentes).

## Como compilar

```
cd app
npm install
npm run build        # gera app/dist
npx tsc --noEmit     # confere os tipos
```
