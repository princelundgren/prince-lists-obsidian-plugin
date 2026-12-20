FROM node:26-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389

WORKDIR /app

COPY package.json ./
COPY src/ ./src/

USER node

ENV PORT=8080
EXPOSE 8080

CMD ["node", "src/server.ts"]
