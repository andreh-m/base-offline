# Servidor de sincronização (opcional)

Necessário apenas para sincronizar dados entre aparelhos. O app funciona sem ele.

## Componentes

| Serviço | Função |
|---|---|
| `db` (PostgreSQL 18) | Banco central, com replicação lógica habilitada |
| `powersync` | Transmite as mudanças do banco para os aparelhos |
| `api` (Node.js 22) | Emite tokens e aplica as regras de conflito (`api/src/upload.js`) |
| `caddy` | Ponto de entrada único; HTTPS automático quando há domínio |

## Instalação

Requisitos: Docker com Compose 2.20 ou superior.

```bash
cp .env.example .env    # preencha senha, JWT_SECRET e APP_KEY
docker compose up -d --build
curl http://localhost/api/health   # {"ok":true}
```

No app, abra **Sincronização** e informe o endereço do servidor (ex.: `http://192.168.0.10`) e a `APP_KEY`.

**Nuvem:** em uma VPS, defina `SITE_ADDRESS` no `.env` com o domínio, aponte o DNS e libere as portas 80 e 443.

## Adicionar uma tabela sincronizada

1. Criar a tabela no PostgreSQL (`id uuid PRIMARY KEY`; se editável, também `versao`, `atualizado_em` e `excluido_em`).
2. Incluir em `powersync/sync-config.yaml` e reiniciar o serviço `powersync`.
3. Declarar campos aceitos e validações em `REGRAS` (`api/src/upload.js`).
4. Declarar a tabela em `app/src/db/schema.ts`.

## Antes de uso real

- Substituir a `APP_KEY` única por login de usuários.
- Fixar a versão da imagem do PowerSync no `docker-compose.yml`.
- Configurar backup do PostgreSQL.
- Criar um usuário de replicação dedicado.

## Problemas comuns

- **App não conecta:** a tela Sincronização mostra o erro; confirme que `http://IP/api/health` abre no navegador do celular.
- **PowerSync reinicia em loop:** `docker compose logs powersync`; geralmente erro no `sync-config.yaml` ou banco sem `wal_level=logical`.
- **Mudanças em `db/init` sem efeito:** o script só roda num volume novo; `docker compose down -v` recria do zero e **apaga os dados**.
