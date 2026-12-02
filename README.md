# Auto Sync — app offline-first com atualização automática

Aplicativo Android de controle de estoque que funciona sem internet, guarda os dados no próprio aparelho e recebe novas funcionalidades automaticamente, sem reinstalar. Opcionalmente, sincroniza dados entre vários aparelhos por meio de um servidor.

> **Status:** em teste. O repositório está público durante os testes e a chave de assinatura está versionada em `.signing/`. Antes do uso interno, ele deve ficar privado e a chave deve ser trocada; veja [docs/decisoes.md](docs/decisoes.md).

## Instalação

Baixe o `estoque.apk` em **[Releases › Latest](https://github.com/andreh-m/base-offline/releases/latest)** e instale no Android. A instalação é feita uma única vez; as atualizações seguintes chegam sozinhas.

## Servidor de teste no notebook

Com o Docker Desktop aberto, dê dois cliques em `iniciar-servidor.cmd` (Windows) ou rode `./iniciar-servidor.sh` (macOS/Linux). O script sobe o servidor, mostra o endereço e a chave para o celular e abre o **simulador de vários aparelhos** no navegador. Detalhes em [docs/servidor.md](docs/servidor.md).

Para os aparelhos sincronizarem **fora da rede local**, `node scripts/tunel.mjs` publica esse servidor na internet por um túnel da Cloudflare (HTTPS, grátis, sem abrir portas). Pela internet o app pede usuário e senha. Detalhes no tópico Túnel da documentação interna.

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/arquitetura.md](docs/arquitetura.md) | Componentes, fluxo de dados, armazenamento local e sincronização |
| [docs/atualizacoes.md](docs/atualizacoes.md) | Como o app se atualiza, ciclo de publicação e como reverter uma versão |
| [docs/auditoria.md](docs/auditoria.md) | O que é registrado em cada build e como auditar mudanças |
| [docs/decisoes.md](docs/decisoes.md) | Registro das decisões técnicas e seus riscos |
| [docs/servidor.md](docs/servidor.md) | Servidor de sincronização, versão web e simulador de aparelhos |
| [CHANGELOG.md](CHANGELOG.md) | Histórico de mudanças por versão |
| [auditoria/INDICE.md](auditoria/INDICE.md) | Registro automático de cada build (tamanho, duração, arquivos alterados) |

## Estrutura do repositório

```
app/                 aplicativo (Capacitor + TypeScript + SQLite via PowerSync)
api/                 API do servidor de sincronização (Node.js)
web/                 imagem do Caddy com a versão web do app
db/init/             esquema do banco PostgreSQL
powersync/           configuração do serviço de sincronização
scripts/             auditoria do build, assinatura do manifesto, publicação só no servidor local
auditoria/           trilha de auditoria gerada pelo build (não editar à mão)
docs/                documentação técnica
app/src/docs/        documentação interna, embutida no app (menu do perfil › Documentação)
backups/             cópias diárias do banco (container backup; fora do git)
.chaves/             chave privada de assinatura das atualizações (fora do git)
.github/workflows/   pipeline de build, publicação e auditoria
.signing/            chave de assinatura de TESTE (ver docs/decisoes.md)
```
