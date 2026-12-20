# Backend image. Build context is the repository root (needs shared/).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

# Backend has zero runtime dependencies; copy manifests first for caching.
COPY backend/package.json ./backend/package.json
COPY backend/src ./backend/src
COPY shared ./shared

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "backend/src/server.js"]
