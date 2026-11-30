# Servidor

Roda em Docker (`docker-compose.yml`), num computador da rede local.

| Serviço | Papel |
|---|---|
| `db` | PostgreSQL 18 (replicação lógica ligada) |
| `powersync` | Serviço de sincronização, **versão fixa** (1.29.1) |
| `api` | API Node/Express (porta interna 6060) |
| `caddy` | Entrada única: `/api/*`, `/powersync/*` e a versão web; com **registro de acessos** |
| `backup` | `pg_dump` diário em `./backups` |
| `adminer` | Administração do banco (só no notebook, porta 8091) |

## Subir e atualizar

```
docker compose up -d --build
docker compose logs -f api caddy
```

Endereço do app: `http://<IP do computador>:8090` (`PORTA` no `.env`).

## Variáveis (`.env`)

| Variável | Uso |
|---|---|
| `POSTGRES_PASSWORD`, `JWT_SECRET`, `APP_KEY` | Senhas e chave do app (obrigatórias) |
| `PORTA`, `PORTA_HTTPS` | Portas do Caddy (padrão 80/443; aqui 8090/8453) |
| `ATUALIZACOES_INTERVALO_MIN` | De quanto em quanto tempo espelhar o GitHub (10) |
| `RETENCAO_SINCRONIZACOES_DIAS` | Quanto guardar do histórico de sincronizações (180; 0 = tudo) |
| `BACKUP_DIAS` | Quantos dias de backup manter (14) |

## Backup

Uma cópia por dia em `./backups/app-AAAAMMDD-HHMM.dump`. Para restaurar (sobrescreve o banco):

```
docker compose stop api powersync
docker compose exec -T db pg_restore -U postgres -d app --clean --if-exists < backups/ARQUIVO.dump
docker compose start api powersync
```

Copie a pasta `backups` para outro lugar (nuvem, disco externo) de tempos em tempos: se o disco do notebook falhar, os backups vão junto.

## Atualizar o PowerSync

A imagem está fixa por tag e digest. Para atualizar: troque a tag em `docker-compose.yml`, rode `docker compose up -d powersync` e confira se os aparelhos sincronizam.

## Diagnóstico

- `docker compose logs caddy`: cada requisição (aparelho, caminho, status).
- `GET /api/atualizacoes/status`: versão espelhada e último erro.
- Docker Desktop travado (erro 500 no engine): reiniciar o Docker Desktop.
