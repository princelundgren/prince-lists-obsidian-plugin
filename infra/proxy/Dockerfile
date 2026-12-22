FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

WORKDIR /app

COPY package.json ./
COPY src/ ./src/

USER node

ENV PORT=8080
EXPOSE 8080

CMD ["node", "src/server.ts"]
