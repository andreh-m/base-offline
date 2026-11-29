# Estoque — app offline-first com atualização automática

Aplicativo Android de controle de estoque que funciona sem internet, guarda os dados no próprio aparelho e recebe novas funcionalidades automaticamente, sem reinstalar. Opcionalmente, sincroniza dados entre vários aparelhos por meio de um servidor.

> **Status:** projeto de teste. O repositório é público e a chave de assinatura de teste está versionada em `.signing/`. Veja os riscos em [docs/decisoes.md](docs/decisoes.md#dt-04--repositório-público-e-chave-de-teste-versionada).

## Instalação

Baixe o `estoque.apk` em **[Releases › Latest](https://github.com/andreh-m/base-offline/releases/latest)** e instale no Android. A instalação é feita uma única vez; as atualizações seguintes chegam sozinhas.

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/arquitetura.md](docs/arquitetura.md) | Componentes, fluxo de dados, armazenamento local e sincronização |
| [docs/atualizacoes.md](docs/atualizacoes.md) | Como o app se atualiza, ciclo de publicação e como reverter uma versão |
| [docs/auditoria.md](docs/auditoria.md) | O que é registrado em cada build e como auditar mudanças |
| [docs/decisoes.md](docs/decisoes.md) | Registro das decisões técnicas e seus riscos |
| [docs/servidor.md](docs/servidor.md) | Servidor opcional de sincronização: instalação, deploy e manutenção |
| [CHANGELOG.md](CHANGELOG.md) | Histórico de mudanças por versão |
| [auditoria/INDICE.md](auditoria/INDICE.md) | Registro automático de cada build (tamanho, duração, arquivos alterados) |

## Estrutura do repositório

```
app/                 aplicativo (Capacitor + TypeScript + SQLite via PowerSync)
api/                 API do servidor de sincronização (Node.js)
db/init/             esquema do banco PostgreSQL
powersync/           configuração do serviço de sincronização
scripts/             automações do build (auditoria)
auditoria/           trilha de auditoria gerada pelo build (não editar à mão)
docs/                documentação técnica
.github/workflows/   pipeline de build, publicação e auditoria
.signing/            chave de assinatura de TESTE (ver docs/decisoes.md)
```
