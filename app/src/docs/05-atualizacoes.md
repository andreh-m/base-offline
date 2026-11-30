# Atualizações e publicação

## Pelo GitHub (oficial)

Cada push na `main` roda o pipeline (`.github/workflows/build.yml`):

1. Compila a camada web (versão = número da execução).
2. Se mudou algo nativo, compila e assina o APK.
3. Empacota `bundle-N.zip` **sem os arquivos `.wasm`** (o SQLite em WebAssembly só serve ao navegador; no Android o banco é nativo). O pacote fica cerca de 70% menor.
4. `scripts/auditoria.py` gera o registro da versão e o `latest.json`.
5. `scripts/assinar-manifesto.mjs` **assina** o manifesto (segredo `ATUALIZACAO_CHAVE_PRIVADA`).
6. Publica no GitHub Pages e na Release.

## Pelo servidor local (sem GitHub)

```
node scripts/publicar-local.mjs "nota da versão"
```

Compila, empacota sem `.wasm`, **assina** com `.chaves/atualizacao-privada.pem` e grava no espelho do container `api`. A versão ganha um decimal (32 → 32.1 → 32.2…); a próxima versão do GitHub (33) passa na frente. Só para mudanças da camada web.

## Como o app decide

1. Lê o manifesto do servidor local. Ele só vale se a **assinatura** conferir com a chave pública embutida no app.
2. Se for mais novo que a versão instalada, baixa pelo servidor local.
3. Senão, consulta o GitHub (https). Se o servidor local tiver a mesma versão e checksum, baixa por ele mesmo assim (rede local, sem internet).
4. Confere o SHA-256 do pacote; o plugin recusa se não bater.

O APK v32+ permite baixar do servidor local por http (`httpsOnly: false` no Capgo). A assinatura do manifesto impede que alguém na rede se passe pelo servidor e entregue outro pacote.

## Chave de assinatura

- Pública: em `app/src/atualizacao.ts` (`CHAVE_PUBLICA`).
- Privada: `.chaves/atualizacao-privada.pem` no notebook (fora do git) e o segredo `ATUALIZACAO_CHAVE_PRIVADA` no GitHub (Settings › Secrets › Actions), com o mesmo conteúdo.
- Sem o segredo no GitHub, o manifesto oficial sai sem assinatura: continua valendo pelo GitHub (https), mas o servidor local não decide versões sozinho (por exemplo, sem internet).
- Trocar a chave exige publicar uma versão com a nova chave pública antes.
