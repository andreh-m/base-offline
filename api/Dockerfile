FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY src ./src
EXPOSE 6060
# Pasta do espelho de atualizações (volume no docker-compose.yml), gravável pelo usuário node
RUN mkdir -p /data/atualizacoes && chown node:node /data/atualizacoes
USER node
CMD ["node", "src/server.js"]
