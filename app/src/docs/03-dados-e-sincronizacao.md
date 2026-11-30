# Dados e sincronização
> Onde os dados ficam e o caminho de cada alteração.

## Modelo de dados

| Tabela | Onde | Padrão |
|---|---|---|
| `produtos` | Aparelho + servidor | Editável; exclusão lógica (`excluido_em`) |
| `movimentacoes` | Aparelho + servidor | Só inserção; exclusão lógica; saldo = soma |
| `auditoria` | Servidor | Gravada por gatilhos do banco; nunca apagada |
| `sincronizacoes` | Servidor | Envios/recebimentos dos aparelhos (180 dias) |
| `sync_rejeicoes` | Servidor | Alterações recusadas e o motivo |

IDs são UUID gerados no aparelho: registros criados offline não colidem.

## Caminho de uma alteração

```fluxo
Tela | Usuário registra uma entrada
repo.ts | Grava no SQLite local (o saldo já muda na tela)
Fila do PowerSync | ps_crud guarda a operação
> com conexão
connector.uploadData | POST /api/upload (lote de operações)
upload.js | Regras de conflito → PostgreSQL
Gatilho | Grava a linha em auditoria
PowerSync | Lê o WAL do PostgreSQL (replicação lógica)
> stream /powersync
Outros aparelhos | Recebem a mudança no SQLite local
```

## Regras de conflito

| Situação | Resultado |
|---|---|
| Campos diferentes do mesmo registro | Mescla por campo |
| Mesmo campo | Vale o último que chegar |
| Movimentos offline em vários aparelhos | Todos aceitos |
| Produto excluído | Movimentos ativos saem junto |
| Reenvio da mesma operação | Ignorado (idempotente) |
| Operação inválida | Recusada, registrada e revertida no aparelho |

## Autenticação

```fluxo
Aparelho | APP_KEY + id do aparelho
POST /api/auth/token | Token JWT (HS256, 12 h)
API e PowerSync | Validam o mesmo segredo (JWT_SECRET)
```

## Histórico de sincronizações

```fluxo
connector / statusChanged | Cada envio e recebimento, com bytes
historicoSync.ts | Guarda 200 no aparelho, com id único
POST /api/sincronizacoes | A cada evento (3 s) e a cada minuto
Auditoria › Sincronizações | Todos os aparelhos, com totais
```
