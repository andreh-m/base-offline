# Estrutura do código
> Pastas, módulos e quem chama quem.

## Repositório

```
base-offline/
├─ app/                  aplicativo (Vite + TypeScript + Capacitor)
│  ├─ src/               camada web
│  │  ├─ ui/             telas
│  │  ├─ db/             banco local e conexão
│  │  └─ docs/           esta documentação
│  ├─ nativo/android/    plugins Java próprios
│  └─ capacitor.config.ts
├─ api/src/              API do servidor
├─ powersync/            regras de sincronização
├─ db/                   esquema inicial e backup
├─ scripts/              auditoria, assinatura, publicação local, túnel
├─ docker-compose.yml    serviços do servidor
└─ .github/workflows/    pipeline
```

## Camada web (`app/src`)

```camadas
## Entrada
main.ts | Ordem de abertura: tráfego → banco → armazém → telas → sincronização → atualizações
## Telas (ui/)
ui.ts | Roteador (#/rota) e inicialização
base.ts | Utilitários, ícones, topo, abas
estoque.ts | Produtos e movimentos
sync.ts | Abas da Sincronização; monta os módulos de ui/sync/
sync/servidor.ts | Aba Servidor: estado, configuração e busca do servidor
sync/monitor.ts | Aba Monitor: barra de período e os módulos abaixo
sync/conexao.ts | Monitor: pings e tráfego em tempo real (gráfico)
sync/trafego.ts | Monitor: volume por categoria e por dia no período
sync/historico.ts | Dentro do Tráfego: envios e recebimentos (aparelho ou servidor)
conexao.ts | Ping, métricas, desenho do gráfico, zoom
auditoria.ts | Alterações, lixeira, tabelas, dados registrados
atualizacoes.ts | Versões e APK
docs.ts | Documentação
## Serviços
repo.ts | Produtos e movimentos no SQLite
db/database.ts | Banco local, conectar, chamadas à API
db/connector.ts | Token e envio da fila
atualizacao.ts | Verificar, conferir assinatura, baixar, aplicar
avisoVersao.ts | Versão nova avisada pelo servidor (sincronização)
descoberta.ts | Procurar o servidor na rede
## Infraestrutura
trafego.ts | Conta bytes de todo fetch/WebSocket, por categoria
trafegoDetalhe.ts | Tráfego por categoria e hora (31 dias)
voltar.ts | Botão voltar do Android
nativo/android InstalacaoApk | Instala APK pelo PackageInstaller (silencioso quando o Android permite)
nativo/android/res | Ícone do app (vetor adaptativo), copiado pelo ajustar-android.sh
historicoSync.ts | Log de envios e recebimentos
armazem.ts | Históricos no IndexedDB
config.ts | Preferências do aparelho (localStorage)
rede.ts · conexao.ts | Wi-Fi, ping da internet, online/offline
```

## Abertura do app

```fluxo
trafego.ts | Envolve fetch e WebSocket antes de qualquer requisição
> main.ts
db.init() | Abre o SQLite; daqui em diante o app funciona offline
carregarArmazem() | Lê os históricos do IndexedDB
iniciarUI() | Monta topo e abas, roteia, liga ping e medições
conectar() | Liga a sincronização se houver servidor e chave
iniciarAtualizacoes() | Confirma a versão e procura versões novas
```

## Plugins nativos

| Plugin | Responsabilidade |
|---|---|
| `WifiInfo` | SSID, sinal, velocidade e IP do Wi-Fi |
| `InstaladorApk` | Baixa, confere (SHA-256) e abre a instalação do APK |
| `AtualizacaoFundo` | Verificação em segundo plano e notificações (com barra de progresso) |
| App (`@capacitor/app`) | Botão voltar: tela anterior; na inicial, confirma antes de sair |
| Capgo (`@capgo/capacitor-updater`) | Troca o pacote web com rollback se a versão não abrir |
