# syntax=docker/dockerfile:1
FROM ghcr.io/pnpm/pnpm:12.25.1 AS pnpm

FROM node:26.15.0-trixie-slim AS base
COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm
WORKDIR /app

FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Husky is a local-only concern and is absent from production installs.
RUN npm pkg delete scripts.prepare

FROM manifests AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm run build

FROM manifests AS prod-deps
RUN pnpm install --frozen-lockfile --prod

FROM node:26.15.0-trixie-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY src/database/migrations ./src/database/migrations
COPY package.json ./
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]