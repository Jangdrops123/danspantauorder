FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS runtime
# pg_dump/pg_restore untuk alat/cadangan-pg.js (versi 17, sama dengan server postgres:17 di docker-compose.yml)
RUN apk add --no-cache postgresql17-client
ENV NODE_ENV=production \
    PORT=3400 \
    DATA_DIR=/data \
    PG_BIN=/usr/bin
WORKDIR /app
COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json server.js ./
COPY --chown=node:node src ./src
COPY --chown=node:node alat ./alat
COPY --chown=node:node public ./public
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3400
VOLUME ["/data"]
CMD ["node", "server.js"]
