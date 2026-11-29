# Arquitetura

## Visão geral

```
┌──────────────────────── Aparelho Android ────────────────────────┐
│  APK (instalado uma vez)                                         │
│  ├─ Camada nativa: Capacitor 8, SQLite, plugin de atualização    │
│  └─ Camada web (substituível por atualização automática)         │
│       ├─ Interface (TypeScript, sem framework)                   │
│       ├─ Repositório de dados → SQLite local (PowerSync SDK)     │
│       └─ Verificador de atualização (src/atualizacao.ts)         │
└──────────────────────────────────────────────────────────────────┘
          │ HTTPS (opcional)                  │ HTTPS (ao abrir)
          ▼                                   ▼
  Servidor de sincronização          GitHub Pages
  (Docker, opcional)                 latest.json + bundle-N.zip
```

O app é dividido em duas camadas. A **camada nativa** só muda quando um novo APK é instalado. A **camada web**, que contém toda a interface e as regras do app, é substituída pela atualização automática. Detalhes em [atualizacoes.md](atualizacoes.md).

## Armazenamento de dados

Todos os dados ficam num banco **SQLite no próprio aparelho**, gerenciado pelo PowerSync SDK. O app lê e grava sempre nesse banco, com ou sem internet. Não há dependência de servidor para funcionar.

| Tabela | Padrão | Observações |
|---|---|---|
| `produtos` | Cadastro editável | Exclusão lógica (`excluido_em`); `versao` incrementada pelo servidor |
| `movimentacoes` | Inserção e exclusão lógica | Quantidade positiva (entrada) ou negativa (saída); o saldo é a soma dos não excluídos. O valor nunca muda; excluir grava `excluido_em` e `excluido_por` |

Os identificadores são UUID v4 gerados no aparelho, para que registros criados offline em aparelhos diferentes nunca colidam.

**Limitação:** os dados existem só no aparelho enquanto a sincronização estiver desativada. Desinstalar o app ou perder o aparelho apaga os dados.

## Interface

Tocar no sinal do topo abre um balão com o servidor, o ping com gráfico e média (últimas 60 medições), o Wi-Fi conectado (nome, sinal, velocidade e frequência, pelo plugin nativo `WifiInfo` em `app/nativo/android/`) e a qualidade da internet (latência até o GitHub e a estimativa do Android). Quatro abas fixas na parte de baixo: **Estoque** (produtos, busca e movimentos), **Sincronização** (estado, servidor, pausa, ping e teste de conexão), **Auditoria** (trilha de alterações do servidor e lixeira com restauração) e **Atualizações** (versões, download e histórico). No topo ficam a versão do app, o alternador de tema (automático, claro ou escuro, guardado por aparelho) e dois indicadores: o sinal do servidor (barras pelo tempo de resposta, medido a cada 1 s por padrão, ajustável por aparelho na aba Sincronização; tocar mostra o ping em ms) ou, sem servidor, a conexão com a internet (Wi-Fi, dados móveis ou sem internet) e o ícone de sincronização, que muda de cor conforme o estado (desativada, pausada, sem servidor, sincronizando, sincronizado ou erro) e mostra quantas alterações aguardam envio.

## Sincronização (opcional)

Quando o endereço de um servidor é informado na tela **Sincronização**, o app passa a trocar alterações com ele nos dois sentidos:

1. Cada gravação local entra numa fila do PowerSync.
2. Com conexão, a fila é enviada para `POST /api/upload`, onde `api/src/upload.js` aplica as regras de conflito e grava no PostgreSQL.
3. O serviço PowerSync lê as mudanças do PostgreSQL (replicação lógica) e as transmite a todos os aparelhos.

### Regras de conflito

| Situação | Resultado |
|---|---|
| Aparelhos editam campos diferentes do mesmo registro | As duas edições são mantidas (mesclagem por campo) |
| Aparelhos editam o mesmo campo | Prevalece a alteração que chegar por último ao servidor |
| Movimentos registrados offline em vários aparelhos | Todos são aceitos; o saldo é a soma |
| Movimento excluído em um aparelho | Sai do saldo em todos; excluir de novo não muda nada |
| Produto excluído | Os movimentos ativos dele são excluídos junto (marcados com `excluido_com_produto`), na mesma transação |
| Produto restaurado pela Lixeira | Volta com os movimentos escolhidos na tela de restaurar (por padrão, os excluídos junto com ele) |
| Movimento restaurado pela Lixeira | Volta em todos os aparelhos; se o produto estiver excluído, restaura-se pelo produto |
| Reenvio da mesma alteração | Ignorado (operação idempotente) |
| Alteração inválida | Recusada, registrada em `sync_rejeicoes` e revertida no aparelho |

### Auditoria

Toda criação, edição, exclusão e restauração de `produtos` e `movimentacoes` no PostgreSQL é registrada na tabela `auditoria` por gatilhos do próprio banco (função `registrar_auditoria`, em `api/src/migracoes.js`): ação, campos alterados, valores antes e depois, aparelho e horário. O aparelho vem do token de quem enviou o lote; alterações feitas direto no banco aparecem sem aparelho. A trilha fica só no servidor e é consultada pela aba **Auditoria** (`GET /api/auditoria`, com filtro por produto e aparelho). A **Lixeira**, na mesma aba, lista os itens excluídos a partir dos dados locais e funciona offline.

O servidor e sua operação estão descritos em [servidor.md](servidor.md).

## Componentes e versões

| Componente | Tecnologia | Onde |
|---|---|---|
| App | Capacitor 8, TypeScript, Vite | `app/` |
| Banco local | SQLite via `@powersync/capacitor` | aparelho |
| Atualização automática | `@capgo/capacitor-updater` (modo manual) | `app/src/atualizacao.ts` |
| Hospedagem das atualizações | GitHub Pages | `andreh-m.github.io/base-offline` |
| Build e publicação | GitHub Actions | `.github/workflows/build.yml` |
| Indicador de internet | `@capacitor/network` | `app/src/conexao.ts` |
| Servidor (opcional) | PostgreSQL 18, PowerSync, Node.js 22, Caddy | `docker-compose.yml` |
| Versão web e simulador | O mesmo app, servido pelo Caddy | `web/Dockerfile`, `app/public/simulador.html` |
