# Túnel do notebook
> O servidor da rede local na internet, com HTTPS e sem abrir portas no roteador.

## Topologia

```camadas
## Aparelhos na rede local
Aparelho A | http://IP:8090 · chave do app
= site :80 do Caddy (apaga X-Origem)
## Aparelhos fora (4G, outra rede)
Aparelho B | https://….trycloudflare.com · usuário e senha
= Cloudflare → cloudflared (conexão de saída) → site :8081 do Caddy
## Notebook (Docker)
caddy | :80 rede local · :8081 só para o túnel (marca X-Origem: tunel)
api | AUTENTICACAO=misto: decide o modo por pedido
powersync · db · backup | Os mesmos dados para os dois lados
```

## Modo misto

| Chegou por | `/api/descoberta` | Token aceito com | Validade |
|---|---|---|---|
| Rede local (`:80`) | `chave` | `APP_KEY` ou chave de renovação | 12 h (`TOKEN_HORAS`) |
| Túnel (`:8081`) | `usuario` | Só chave de renovação (login) | 1 h (`TOKEN_HORAS_LOGIN`) |

```fluxo
Pedido pelo túnel | Cloudflare informa o IP real em Cf-Connecting-Ip
caddy :8081 | X-Origem: tunel · X-Cliente-Ip: IP real
api | modoDoPedido(req) → usuario; limite de tentativas pelo IP real
```

O site `:80` apaga `X-Origem` e `X-Cliente-Ip`, então ninguém na rede local se passa pelo túnel. A porta 8081 não é publicada: só o container `cloudflared` alcança.

## Ligar e desligar

```
node scripts/tunel.mjs            # liga e mostra o endereço https://
node scripts/tunel.mjs endereco   # endereço atual
node scripts/tunel.mjs parar      # volta a só rede local
docker compose exec api node src/usuarios.js criar maria
```

| `ligar` grava no `.env` | Efeito |
|---|---|
| `COMPOSE_PROFILES=tunel` | Todo `docker compose up -d` mantém o túnel |
| `AUTENTICACAO=misto` | Login pela internet, chave na rede local |

## Rápido × fixo

| | Rápido (padrão) | Fixo |
|---|---|---|
| Conta | Nenhuma | Cloudflare (grátis) + domínio próprio |
| Endereço | `*.trycloudflare.com`, **muda ao reiniciar** | O seu, permanente |
| Serviço | `tunel` | `tunel-fixo` |
| Configuração | — | `TUNEL_TOKEN` no `.env` |
| Uso | Testes | Uso contínuo |

Endereço fixo: no painel Zero Trust da Cloudflare, *Networks › Tunnels › Create*, copie o token para `TUNEL_TOKEN` e crie um *public hostname* apontando para `http://caddy:8081`. Depois, `node scripts/tunel.mjs`.

## No app

```fluxo
Sincronização › Configurar servidor | Endereço https:// do túnel
/api/descoberta | Responde usuario → o app mostra usuário e senha
Login | Igual à nuvem (ver Nuvem)
Descoberta automática | Desligada para endereços https (não troca pelo IP local)
```

## Limites

- O notebook precisa ficar **ligado e com internet**; desligado, os aparelhos seguem offline e enviam depois.
- Um aparelho usa um endereço por vez. Configurado com o túnel, ele passa pela internet mesmo dentro da rede local.
- Túnel rápido: sem garantia de disponibilidade e com endereço novo a cada reinício (os aparelhos precisam do endereço novo).
- Atualizações: o espelho do notebook também atende pelo túnel; versões publicadas só no servidor local (`publicar-local`) chegam aos aparelhos de fora.
