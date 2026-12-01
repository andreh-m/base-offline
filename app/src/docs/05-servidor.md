# Servidor
> Serviços do Docker, rotas e operação.

## Serviços

```camadas
## Entrada (porta 8090)
caddy | Roteia, comprime, registra acessos (:8081 interno para o túnel)
= `/api/*` · `/powersync/*` · versão web
## Aplicação
api | Node/Express :6060
powersync | 1.29.1 (fixo) :8080
## Dados
db | PostgreSQL 18, replicação lógica
backup | pg_dump diário em ./backups (14 dias)
adminer | Administração do banco (:8091, só local)
tunel | cloudflared, opcional (perfil `tunel`; ver Túnel)
```

## Rotas da API

| Rota | Auth | Uso |
|---|---|---|
| `GET /api/health` | — | Ping |
| `GET /api/descoberta` | — | Identificação na rede |
| `POST /api/auth/login` | Usuário e senha | Login do aparelho (modo usuario) |
| `POST /api/auth/token` | APP_KEY ou renovação | Token do aparelho |
| `POST /api/upload` | Token | Fila de alterações |
| `GET /api/auditoria` | Token | Trilha de alterações |
| `POST/GET /api/sincronizacoes` | Token | Histórico de sincronizações |
| `GET /api/atualizacoes/*` | — | Espelho de versões |

## Variáveis (`.env`)

| Variável | Padrão | Uso |
|---|---|---|
| `POSTGRES_PASSWORD`, `JWT_SECRET`, `APP_KEY` | — | Obrigatórias |
| `PORTA` | 80 | Porta do Caddy |
| `ATUALIZACOES_INTERVALO_MIN` | 10 | Espelhamento do GitHub |
| `RETENCAO_SINCRONIZACOES_DIAS` | 180 | Histórico de sincronizações |
| `BACKUP_DIAS` | 14 | Backups guardados |
| `AUTENTICACAO` | chave | `chave` (rede local), `usuario` (nuvem) ou `misto` (túnel) |
| `TOKEN_HORAS` | 12 | Validade do token de sincronização |
| `TOKEN_HORAS_LOGIN` | 1 no misto | Validade do token de quem entrou com usuário |
| `COMPOSE_PROFILES` | — | `tunel` ou `tunel-fixo` (gravado por `scripts/tunel.mjs`) |
| `TUNEL_TOKEN` | — | Token do túnel fixo da Cloudflare |

## Operação

```
docker compose up -d --build          # subir / atualizar
docker compose logs -f api caddy      # acompanhar
```

Restaurar backup:

```
docker compose stop api powersync
docker compose exec -T db pg_restore -U postgres -d app --clean --if-exists < backups/ARQUIVO.dump
docker compose start api powersync
```
