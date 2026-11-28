# Base offline-first com sincronização de duas vias

App Android (Capacitor) que funciona sem conexão, guarda tudo em SQLite no aparelho e sincroniza com um servidor Postgres quando houver rede. O exemplo é um controle de estoque simples, escolhido porque mostra os dois padrões de conflito que você vai reutilizar:

- **Cadastro editável** (`produtos`): mesclagem por campo. Duas pessoas editando campos diferentes do mesmo produto não se atrapalham.
- **Movimentos** (`movimentacoes`): só inserção. Entradas e saídas nunca conflitam, e o saldo é a soma.

```
 Aparelho (offline-first)                         Servidor (Docker)
┌───────────────────────┐                 ┌──────────────────────────────┐
│ UI (Vite + TypeScript)│                 │ Caddy :80/:443               │
│        │              │   /api/*  ───►  │   ├─ api  (Node) ──┐         │
│ SQLite local          │                 │   │  token + regras│         │
│ (PowerSync SDK)       │   resto   ───►  │   └─ powersync ◄───┤ Postgres│
└───────────────────────┘ ◄── stream ───  │                    └────────►│
                                          └──────────────────────────────┘
```

O aparelho grava no SQLite local na hora. O PowerSync enfileira as alterações e envia para a `api`, que aplica as regras e grava no Postgres. O PowerSync lê as mudanças do Postgres e as transmite para todos os aparelhos.

## 1. Subir o servidor

Requisitos: Docker com Compose 2.20 ou superior.

```bash
cp .env.example .env
# edite o .env: senha, JWT_SECRET (comando de geração está no arquivo) e APP_KEY
docker compose up -d --build
docker compose logs -f powersync   # espere aparecer que a replicação iniciou
curl http://localhost/api/health   # {"ok":true}
```

Na rede local, o endereço do servidor para o app é `http://IP-DA-MAQUINA` (ex.: `http://192.168.0.10`). Fixe esse IP no roteador.

## 2. Rodar o app no navegador (desenvolvimento)

```bash
cd app
npm install
npm run dev
```

Abra o endereço que aparecer, vá em Configuração, informe o servidor e a `APP_KEY`. Abra em duas abas ou em dois aparelhos para ver a sincronização. Para testar o modo offline, pare o servidor (`docker compose stop`), faça alterações e suba de novo.

## 3. Gerar o APK

### Pelo GitHub (sem instalar nada)

1. Crie a chave de assinatura **uma única vez** e guarde o arquivo e a senha em lugar seguro. Toda atualização precisa ser assinada com a mesma chave, senão o Android não instala por cima e você teria que desinstalar o app, perdendo os dados locais.
   ```bash
   keytool -genkeypair -v -keystore estoque.jks -alias estoque -keyalg RSA -keysize 2048 -validity 10000
   base64 -w0 estoque.jks > estoque.jks.b64   # no macOS: base64 -i estoque.jks -o estoque.jks.b64
   ```
2. Suba o projeto para um repositório **privado** no GitHub.
3. Em **Settings > Secrets and variables > Actions**, crie `KEYSTORE_BASE64` (conteúdo do `.b64`) e `KEYSTORE_PASSWORD`.
4. Em **Actions > Gerar APK > Run workflow**, rode o build. Em uns 5 minutos, o `estoque.apk` aparece em *Artifacts* para download.

No celular, permita instalar apps de fontes desconhecidas para o navegador ou gerenciador de arquivos.

### Pelo Android Studio

Requisitos: Android Studio e JDK 21.

```bash
cd app
npx cap add android      # só na primeira vez
npm run android          # build + sync + abre o Android Studio
```

No Android Studio, use **Build > Build App Bundle(s) / APK(s) > Build APK(s)**. Antes do primeiro APK, troque o `appId` em `capacitor.config.ts`, porque ele não pode mudar depois.

O app roda em `http://localhost` dentro do APK (`androidScheme: 'http'`), o que permite falar com o servidor por `http://` na rede local. Se o seu servidor sempre tiver HTTPS, você pode trocar para `'https'`.

## 4. Deploy na nuvem

O mesmo `docker-compose.yml` roda numa VPS. No `.env`, coloque o domínio em `SITE_ADDRESS` (ex.: `app.suaempresa.com.br`), aponte o DNS para a VPS e libere as portas 80 e 443. O Caddy emite o certificado HTTPS sozinho.

**Rede local e nuvem juntas.** Esta base usa um servidor central. As duas formas mais simples de combinar os dois ambientes são:

- **Nuvem como central:** os aparelhos funcionam offline e sincronizam sempre que tiverem internet, estejam onde estiverem. É a opção mais simples.
- **Servidor local como central:** a nuvem recebe uma réplica só de leitura do Postgres (replicação lógica ou backup periódico) para consultas e relatórios.

Sincronizar dois servidores entre si nos dois sentidos é bem mais complexo e fica fora desta base.

## 5. Atualizar o app sem reinstalar

Instale o APK uma vez e envie as atualizações da parte web pelo ar com o [Capgo](https://capgo.app):

```bash
cd app
npm install @capgo/capacitor-updater
npx cap sync
```

Depois, chame `CapacitorUpdater.notifyAppReady()` logo no início de `src/main.ts` e siga a documentação do Capgo para publicar versões (pelo serviço deles ou com servidor próprio). Mudanças nativas, como um plugin novo ou uma permissão, ainda exigem um APK novo.

## 6. Adicionar uma tabela

1. **Postgres:** crie a tabela com `id uuid PRIMARY KEY`. Se for editável, inclua `versao integer NOT NULL DEFAULT 1`, `atualizado_em timestamptz NOT NULL DEFAULT now()` e `excluido_em timestamptz`. Como o script de `db/init` só roda na criação do volume, aplique a mudança com `docker compose exec db psql -U postgres -d app`.
2. **Sincronização:** acrescente `SELECT * FROM nova_tabela` em `powersync/sync-config.yaml` e rode `docker compose restart powersync`.
3. **API:** em `api/src/upload.js`, adicione a tabela em `REGRAS` com os campos aceitos e as validações. Depois, `docker compose up -d --build api`.
4. **App:** declare a tabela em `app/src/db/schema.ts` e use em `repo.ts`.

Para filtrar o que cada aparelho baixa (por loja, por usuário), use parâmetros nas Sync Streams. Veja a [documentação](https://docs.powersync.com/sync/streams/overview).

## Regras de conflito

| Situação | O que acontece |
|---|---|
| Dois aparelhos editam campos diferentes | As duas edições são mantidas |
| Dois aparelhos editam o mesmo campo | Vale a que chegar por último ao servidor |
| Movimentos registrados offline em vários aparelhos | Todos entram, e o saldo é a soma |
| Reenvio da mesma alteração | Ignorado (`ON CONFLICT DO NOTHING`) |
| Alteração inválida | Recusada, registrada em `sync_rejeicoes` e revertida no aparelho no próximo sync |
| Exclusão | Lógica (`excluido_em`), para não perder histórico |

Saldo negativo não é recusado de propósito: o movimento já aconteceu no mundo real enquanto o aparelho estava offline. O app destaca o saldo em vermelho.

Se algum registro precisar de revisão manual em caso de conflito, a coluna `versao` já existe. O aparelho pode enviar a versão que editou, e o servidor recusa e registra em `sync_rejeicoes` quando ela estiver desatualizada.

## Antes de ir para produção

- **Login de usuários:** hoje qualquer aparelho com a `APP_KEY` sincroniza tudo. Troque `/api/auth/token` por um login e use o id do usuário nas Sync Streams.
- **Versão fixa do PowerSync:** troque `journeyapps/powersync-service:latest` por uma versão específica no `docker-compose.yml`.
- **Backup do Postgres:** por exemplo, `pg_dump` diário do volume `pgdata`.
- **Usuário de replicação dedicado** em vez do `postgres`. Veja a [documentação](https://docs.powersync.com/configuration/source-db/setup).

## Problemas comuns

- **O app não conecta:** abra a tela Configuração, que mostra o erro. Confira se o celular está na mesma rede e se `http://IP/api/health` abre no navegador do celular.
- **PowerSync reinicia em loop:** veja `docker compose logs powersync`. Normalmente é erro no `sync-config.yaml` ou o Postgres sem `wal_level=logical`.
- **Mudei o `db/init` e nada aconteceu:** ele só roda num volume novo. Para recomeçar do zero, use `docker compose down -v`, que **apaga os dados**.
