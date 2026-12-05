# Images of the hub on Compose. The build context is the repository root, submodules included.
# `hub` runs the hub on Node; `proxy` is Caddy with the web build of the interface, which it serves
# itself, passing the hub's paths on to `hub`.

FROM oven/bun:1.4.5 AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile \
  && bun run --filter @workers-intelligence-commons/wica-compose build \
  && bun run --filter @workers-intelligence-commons/wica-web build

FROM node:24-slim AS hub
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/apps/compose/dist/main.js ./main.js
COPY --from=build /app/packages/hub/migrations/postgres ./migrations
USER node
EXPOSE 3000
CMD ["node", "main.js"]

FROM caddy:2.10 AS proxy
COPY apps/compose/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
