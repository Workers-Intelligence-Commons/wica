# Images of Wica on Compose. The build context is the repository root, submodules included.
# `wica` runs Wica on Node; `proxy` is Caddy with the web build of the interface, which it serves
# itself, passing Wica's paths on to `wica`.

FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile \
  && bun run --filter @workers-intelligence-commons/wica-compose build \
  && bun run --filter @workers-intelligence-commons/wica-web build

FROM node:24-slim AS wica
ENV NODE_ENV=production
WORKDIR /app
# The bundle is split in chunks: in one file, Bun's bundler leaves zod's initialisation out of the
# Model Context Protocol SDK's, and Wica stops at its start with "ZodLazy is not a constructor".
COPY --from=build /app/apps/compose/dist/ ./
COPY --from=build /app/packages/wica/migrations/postgres ./migrations
USER node
EXPOSE 3000
CMD ["node", "main.js"]

FROM caddy:2.10 AS proxy
COPY apps/compose/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
