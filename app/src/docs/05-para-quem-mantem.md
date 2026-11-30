# Para quem mantém o app
> Código, servidor e publicação de versões, no essencial.

## Como funciona, em uma frase

O celular grava tudo num **banco próprio** (SQLite) e, quando alcança o servidor, **troca as mudanças** com ele. O servidor repassa para os outros celulares.

## As duas partes do app

| Parte | Muda como |
|---|---|
| **Telas e regras** (pasta `app/src`) | Atualização automática, sem reinstalar |
| **Parte nativa** (APK: `app/nativo`, `app/android`, `capacitor.config.ts`, `package.json`) | Só instalando um APK novo |

Prefira mudar só as telas e regras: chega sozinho nos celulares.

## Onde está cada coisa

| Pasta | O que tem |
|---|---|
| `app/src/ui/` | Telas (estoque, sincronização, auditoria, conexão…) |
| `app/src/db/` | Banco local e envio ao servidor |
| `app/src/atualizacao.ts` | Atualização automática |
| `app/src/docs/` | Esta documentação |
| `api/` | Servidor (API) |
| `docker-compose.yml` | Serviços do servidor |

## Publicar uma versão

| Jeito | Comando | Quando usar |
|---|---|---|
| Oficial | `git push` | Vai para todos (pelo GitHub). Gera APK se precisar |
| Só na rede local | `node scripts/publicar-local.mjs "nota"` | Testar sem passar pelo GitHub |

As versões são **assinadas**: o celular só aceita o que veio do pipeline ou do notebook com a chave (`.chaves/`).

## Servidor

```
docker compose up -d --build
```

- Endereço: `http://IP-DO-COMPUTADOR:8090`
- **Backup** automático todo dia em `backups/`. Copie essa pasta para outro lugar de vez em quando.
- Ver o que está acontecendo: `docker compose logs -f api caddy`

## Restaurar um backup

```
docker compose stop api powersync
docker compose exec -T db pg_restore -U postgres -d app --clean --if-exists < backups/ARQUIVO.dump
docker compose start api powersync
```

## Mais detalhes

Pasta `docs/` do repositório e o `CHANGELOG.md`.
