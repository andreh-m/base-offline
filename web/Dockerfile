# Versão web do app servida pelo Caddy, junto com o proxy para a API e a sincronização.
FROM node:22-alpine AS build
WORKDIR /app
COPY app/package.json ./
RUN npm install --no-audit --no-fund
COPY app/ ./
ENV VITE_BUILD=web
RUN npm run build

FROM caddy:2
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
