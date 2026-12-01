# Nuvem
> Um servidor central na internet para vários aparelhos.

## Topologia

```camadas
## Aparelhos (qualquer rede)
Aparelho A | Offline primeiro; envia quando há internet
Aparelho B | Idem
Aparelho C | Idem
= HTTPS (certificado automático do Caddy)
## VM na nuvem
caddy | :443 e :80 (redireciona para HTTPS)
api | AUTENTICACAO=usuario, TOKEN_HORAS=1
powersync | Repassa as mudanças a todos
db + backup | PostgreSQL e cópia diária
```

## Local × nuvem

| | Rede local | Nuvem |
|---|---|---|
| Compose | `docker-compose.yml` | + `docker-compose.nuvem.yml` |
| Endereço | `http://IP:8090` (descoberta automática) | `https://domínio` (informado no app) |
| Autenticação | Chave do app (`APP_KEY`) compartilhada | **Usuário e senha**, acesso por aparelho |
| Token | 12 h | 1 h |
| Adminer | Ligado (só no notebook) | Desligado (`--profile admin` para subir) |
| Atualizações | Servidor local primeiro, depois GitHub | GitHub |

## Login por usuário

```fluxo
Usuário e senha | Digitados uma vez em Sincronização › Configurar servidor
> POST /api/auth/login
Acesso do aparelho | Servidor cria um acesso e devolve uma chave de renovação
O aparelho guarda a chave | Nunca a senha (config: renovacao)
> a cada hora
POST /api/auth/token | Chave de renovação → token de 1 h
Revogado? | O app pede login de novo; os dados locais continuam
```

| Proteção | Como |
|---|---|
| Senha | scrypt com sal, na tabela `usuarios` |
| Chave de renovação | Só o SHA-256 fica no banco (`acessos`) |
| Força bruta | 5 falhas → 15 min bloqueado (por IP e por usuário) |
| Aparelho perdido | `revogar` corta aquele acesso; os outros seguem |
| Pessoa saiu | `desativar` bloqueia login e todos os acessos |

## Gerenciar usuários

```
docker compose exec api node src/usuarios.js criar maria
docker compose exec api node src/usuarios.js listar
docker compose exec api node src/usuarios.js acessos maria
docker compose exec api node src/usuarios.js revogar maria
docker compose exec api node src/usuarios.js senha maria
docker compose exec api node src/usuarios.js desativar maria
```

## Subir na nuvem

```fluxo
VM Linux com Docker | 1 vCPU / 2 GB já atendem
DNS | Registro A do domínio → IP da VM
Firewall | Abrir só 80 e 443 (e 22 para SSH)
.env | Copiar de .env.nuvem.example e trocar segredos e domínio
> docker compose -f docker-compose.yml -f docker-compose.nuvem.yml up -d --build
Criar usuários | src/usuarios.js criar
Aparelhos | Endereço https://domínio + usuário e senha
```

## Cuidados

- **Backup fora da VM**: copie `backups/` para um armazenamento de objetos do provedor (por exemplo, com `rclone` num cron da VM).
- **Atualizações da VM**: ative as atualizações automáticas de segurança do sistema.
- **Sem VM?** O túnel do notebook (tópico Túnel) dá o mesmo acesso pela internet, com o notebook ligado.
- **Um servidor por aparelho**: cada aparelho sincroniza com um servidor por vez; servidores locais e a nuvem não se replicam entre si.
