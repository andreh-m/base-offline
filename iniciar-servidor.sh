#!/usr/bin/env bash
# Sobe o servidor de teste (macOS/Linux): banco, sincronização, API e versão web do app.
set -euo pipefail
cd "$(dirname "$0")"

echo "== Servidor de teste do Estoque =="
command -v docker >/dev/null || { echo "Docker não encontrado. Instale o Docker Desktop e rode de novo."; exit 1; }
docker info >/dev/null 2>&1 || { echo "O Docker não está em execução. Abra-o e rode de novo."; exit 1; }

if [ ! -f .env ]; then
  {
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)"
    echo "JWT_SECRET=$(openssl rand -base64 48 | tr '+/' '-_' | tr -d '=\n')"
    echo "APP_KEY=$(openssl rand -hex 8)"
    echo "SITE_ADDRESS=:80"
    echo "PORTA=80"
  } > .env
  echo "Arquivo .env criado com segredos novos."
fi
PORTA=$(grep -E '^PORTA=' .env | cut -d= -f2 || true); PORTA=${PORTA:-80}
APP_KEY=$(grep -E '^APP_KEY=' .env | cut -d= -f2)
SUFIXO=$([ "$PORTA" = "80" ] && echo "" || echo ":$PORTA")

echo "Subindo os serviços (a primeira vez demora alguns minutos)..."
docker compose up -d --build || { echo "Falha ao subir. Se a porta $PORTA ou a 443 estiver ocupada, troque PORTA ou PORTA_HTTPS no .env (ex.: 8090 e 8443)."; exit 1; }

echo "Aguardando o servidor responder..."
for _ in $(seq 1 90); do
  curl -fs "http://localhost$SUFIXO/api/health" >/dev/null && break
  sleep 2
done
curl -fs "http://localhost$SUFIXO/api/health" >/dev/null || { echo "O servidor não respondeu. Veja: docker compose logs"; exit 1; }

IP=$( (ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}') || true)
echo
echo "Servidor no ar."
echo "  Simulador de aparelhos:  http://localhost$SUFIXO/simulador.html"
echo "  App na versão web:       http://localhost$SUFIXO"
[ -n "$IP" ] && echo "  Endereço para o celular: http://$IP$SUFIXO   (mesma rede Wi-Fi)"
echo "  Chave do app (APP_KEY):  $APP_KEY"
PORTA_BANCO=$(grep -E '^PORTA_BANCO=' .env | cut -d= -f2 || true)
echo "  Banco de dados (Adminer): http://localhost:${PORTA_BANCO:-8091}   (só neste computador; senha = POSTGRES_PASSWORD do .env)"
echo
echo "Para desligar: docker compose down (os dados ficam guardados)."
URL="http://localhost$SUFIXO/simulador.html?chave=$APP_KEY"
(command -v open >/dev/null && open "$URL") || (command -v xdg-open >/dev/null && xdg-open "$URL") || true
