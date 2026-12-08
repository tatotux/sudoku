FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY public ./public
COPY server ./server
COPY scripts ./scripts
RUN node scripts/build.mjs && mkdir -p /data && chown -R node:node /app /data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 DATABASE_PATH=/data/nueve.sqlite
USER node
EXPOSE 4173
CMD ["node", "server/server.mjs"]
