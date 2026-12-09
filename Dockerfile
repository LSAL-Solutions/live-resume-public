# The live résumé: Astro with the Node adapter (standalone). Pages are prerendered; POST /api/ask runs on the
# server and calls the harness model gateway with HARNESS_GATEWAY_KEY (from Secret live-resume, envFrom).
# Build:  docker build -t registry.local:5000/personal/live-resume:<tag> .
# Runs as uid 1000 (node) on a read-only filesystem; nothing about visitors is stored.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Inlined at build time; production defaults to https://quantlay.world/ (docs/DEPLOY.md).
ARG PUBLIC_QUANTLAY_EMBED=
ENV PUBLIC_QUANTLAY_EMBED=${PUBLIC_QUANTLAY_EMBED}
RUN npm run build

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER 1000:1000
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]
