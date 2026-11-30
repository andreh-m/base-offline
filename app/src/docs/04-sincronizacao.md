# Sincronização e dados

## Onde ficam os dados

Tudo fica num **SQLite no aparelho** (PowerSync). O app lê e grava sempre nele, com ou sem servidor. Os identificadores são UUID gerados no aparelho, então registros criados offline em aparelhos diferentes não colidem.

| Tabela | Padrão |
|---|---|
| `produtos` | Cadastro editável, exclusão lógica (`excluido_em`) |
| `movimentacoes` | Só inserção e exclusão lógica; o saldo é a soma |

## Caminho de uma alteração

1. A gravação local entra na fila do PowerSync.
2. Com conexão, a fila vai para `POST /api/upload`; `api/src/upload.js` aplica as regras de conflito e grava no PostgreSQL.
3. O serviço PowerSync lê as mudanças do PostgreSQL (replicação lógica) e transmite a todos os aparelhos.

## Regras de conflito

| Situação | Resultado |
|---|---|
| Campos diferentes do mesmo registro | As duas edições ficam (mesclagem por campo) |
| Mesmo campo | Vale a última que chegar ao servidor |
| Movimentos offline em vários aparelhos | Todos aceitos; o saldo é a soma |
| Produto excluído | Os movimentos ativos saem junto |
| Reenvio da mesma alteração | Ignorado |
| Alteração inválida | Recusada, registrada em `sync_rejeicoes` e revertida no aparelho |

## Auditoria no servidor

Gatilhos do PostgreSQL gravam na tabela `auditoria` toda criação, edição, exclusão e restauração, com antes/depois, aparelho e horário. Alterações feitas direto no banco aparecem sem aparelho. A trilha não é apagada.

## Histórico de sincronizações

Cada envio e recebimento é registrado no aparelho (200 mais recentes) e enviado ao servidor (tabela `sincronizacoes`; o id gerado no aparelho evita duplicar). O servidor guarda por `RETENCAO_SINCRONIZACOES_DIAS` (padrão 180).

## Medições de rede

- **Ping do servidor**: `GET /api/health`.
- **Ping da internet**: `HEAD` no manifesto do GitHub Pages.
- **Dados trafegados**: `trafego.ts` envolve `fetch` e `WebSocket` e soma corpo, endereço e cabeçalhos (aproximado: sem o que TLS/TCP acrescentam). No navegador (simulador) a sincronização roda num worker e não entra na conta.
- Históricos: por segundo (memória, 15 min), por minuto (24 h) e por hora (31 dias), no IndexedDB do aparelho.
