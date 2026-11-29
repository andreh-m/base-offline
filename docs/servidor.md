# Servidor de sincronização e versão web

O servidor permite sincronizar dados entre aparelhos e também serve a **versão web do app** e um **simulador de vários aparelhos**. O app funciona sem ele.

## Servidor de teste no notebook

Requisito: [Docker Desktop](https://www.docker.com/products/docker-desktop/) instalado e aberto.

1. Baixe o repositório (botão **Code › Download ZIP** no GitHub) e extraia numa pasta.
2. **Windows:** dê dois cliques em `iniciar-servidor.cmd`. **macOS/Linux:** rode `./iniciar-servidor.sh`.
3. Na primeira vez, o script cria o `.env` com senhas aleatórias e leva alguns minutos baixando e montando os serviços.
4. Ao final, ele mostra os endereços e a chave do app e abre o simulador no navegador.

| O quê | Endereço |
|---|---|
| Simulador de aparelhos | `http://localhost/simulador.html` |
| App na versão web | `http://localhost` |
| Celular (mesma rede Wi-Fi) | `http://IP-DO-NOTEBOOK` |

No celular, abra a aba **Sincronização**, informe o endereço e a chave (`APP_KEY` do arquivo `.env`) e toque em **Salvar e conectar**. Se o Windows perguntar sobre o firewall, permita o acesso em **redes privadas**.

Para desligar: `parar-servidor.cmd` (Windows) ou `docker compose down`. Os dados ficam guardados no volume do Docker; `docker compose down -v` apaga tudo.

Se a porta 80 estiver ocupada, troque `PORTA` no `.env` (por exemplo, `8080`) e use `http://localhost:8080`. Se a 443 estiver ocupada (outro servidor web ou outro projeto no Docker), acrescente `PORTA_HTTPS=8443` ao `.env`; no notebook o HTTPS não é usado.

O simulador e a versão web precisam de um navegador comum (Chrome, Edge ou Firefox). Navegadores embutidos em outros aplicativos podem bloquear a rede dos *SharedWorkers* que o banco local usa; nesse caso, os aparelhos mostram "Não foi possível abrir o banco local" ou "Failed to fetch".

## Simulador de aparelhos

O simulador abre de 2 a 6 aparelhos lado a lado, cada um com banco local e identificação próprios, todos sincronizando pelo servidor. Os movimentos mostram de qual aparelho vieram.

Roteiro sugerido para testar sincronização e conflitos:

1. Cadastre um produto no Aparelho-1 e veja-o aparecer nos outros.
2. No Aparelho-2, toque em **Ficar offline**, acima dele no simulador (simula um aparelho sem conexão).
3. Registre saídas no Aparelho-2 e entradas no Aparelho-3. Edite o nome do produto em um e o código no outro.
4. Toque em **Voltar online** no Aparelho-2. O saldo deve somar todos os movimentos, e as duas edições do cadastro devem ser mantidas.
5. Inclua o celular na mesma rede para testar com um aparelho real.

Cada aparelho simulado é identificado pelo parâmetro `?dispositivo=Nome` na URL, que separa a configuração e o banco local no navegador.

## Atualização dos aparelhos pela rede local

O servidor também guarda uma cópia da última versão do app publicada no GitHub e a entrega aos aparelhos que estiverem configurados com ele. Basta o notebook ter internet de vez em quando; os celulares se atualizam pela rede local. O servidor busca versão nova a cada 10 minutos; para mudar, defina `ATUALIZACOES_INTERVALO_MIN` no `.env` e rode `docker compose up -d api`. Detalhes em [atualizacoes.md](atualizacoes.md#atualização-pela-rede-local).

## Auditoria dos dados

A API grava uma trilha de auditoria no banco (tabela `auditoria`) e a disponibiliza em `GET /api/auditoria` (precisa do token do app; filtros `produto`, `dispositivo` e `limite`). No app, a aba **Auditoria** mostra essa trilha e a **Lixeira**. Para consultar direto no banco:

```
docker compose exec db psql -U postgres -d app -c "select criado_em, tabela, acao, campos, dispositivo from auditoria order by id desc limit 20"
```

As migrações do banco (colunas novas, tabela e gatilhos de auditoria) são aplicadas pela API ao iniciar (`api/src/migracoes.js`), tanto em bancos novos quanto nos existentes.

## Administração do banco (Adminer)

Para ver as tabelas e os valores e editar direto no banco, abra **http://localhost:8091** no notebook do servidor (a porta muda em `PORTA_BANCO` no `.env`). Por padrão só funciona no notebook; com `BANCO_ENDERECO=0.0.0.0` no `.env` (e `docker compose up -d adminer`), abre também pelo celular em `http://IP-DO-NOTEBOOK:8091`. Isso expõe a administração do banco a toda a rede local, protegida só pela senha do Postgres: use apenas em rede confiável. No login:

| Campo | Valor |
|---|---|
| Sistema | PostgreSQL |
| Servidor | `db` |
| Usuário | `postgres` |
| Senha | `POSTGRES_PASSWORD` do arquivo `.env` |
| Base de dados | `app` |

Tabelas principais: `produtos`, `movimentacoes`, `auditoria` (trilha de alterações), `sync_rejeicoes`. O banco `powersync_storage` é interno do serviço de sincronização e não deve ser editado.

Edições feitas aqui valem na hora: chegam aos aparelhos pela sincronização e entram na trilha de auditoria como "alteração direta no banco". Elas não passam pelas regras da API (validações e conflitos), então cuidado com valores inválidos e com apagar linhas de vez (`DELETE`), que não vão para a Lixeira.

## Componentes

| Serviço | Função |
|---|---|
| `db` (PostgreSQL 18) | Banco central, com replicação lógica habilitada |
| `powersync` | Transmite as mudanças do banco para os aparelhos (rota `/powersync`) |
| `api` (Node.js 22) | Emite tokens, aplica as regras de conflito (`api/src/upload.js`) e espelha as atualizações do app (`api/src/atualizacoes.js`) |
| `adminer` | Administração do banco pelo navegador, só em `localhost` (porta `PORTA_BANCO`, padrão 8091) |
| `caddy` | Ponto de entrada único; serve a versão web e o simulador; HTTPS automático com domínio |

## Nuvem

Numa VPS, defina `SITE_ADDRESS` no `.env` com o domínio, aponte o DNS e libere as portas 80 e 443. O mesmo `docker-compose.yml` é usado.

## Adicionar uma tabela sincronizada

1. Criar a tabela no PostgreSQL (`id uuid PRIMARY KEY`; se editável, também `versao`, `atualizado_em` e `excluido_em`).
2. Incluir em `powersync/sync-config.yaml` e reiniciar o serviço `powersync`.
3. Declarar campos aceitos e validações em `REGRAS` (`api/src/upload.js`) e, para auditar, criar o gatilho `registrar_auditoria` da tabela em `api/src/migracoes.js`.
4. Declarar a tabela em `app/src/db/schema.ts`.

## Antes de uso real

- Substituir a `APP_KEY` única por login de usuários.
- Fixar a versão da imagem do PowerSync no `docker-compose.yml`.
- Configurar backup do PostgreSQL.
- Criar um usuário de replicação dedicado.

## Problemas comuns

- **Atualização não baixa pelo servidor local:** o APK precisa ser a v8 ou posterior (libera `http` na parte nativa). Em APKs antigos o app baixa pelo GitHub.

- **Celular não conecta:** confira se está na mesma rede, se `http://IP/api/health` abre no navegador do celular e se o firewall do notebook permite redes privadas. A aba Sincronização tem o botão **Testar servidor**.
- **PowerSync reinicia em loop:** `docker compose logs powersync`; geralmente erro no `sync-config.yaml` ou banco sem `wal_level=logical`.
- **Mudanças em `db/init` sem efeito:** o script só roda num volume novo; `docker compose down -v` recria do zero e **apaga os dados**.
