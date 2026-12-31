# Images of Wica on Docker Compose. The build context is the repository root, submodules included.
# `wica` runs Wica on Node; `proxy` is Caddy with the web build of the interface, which it serves
# itself, passing Wica's paths on to `wica`. Both carry the version of Wica (ADR 0037) as their
# label, from the build argument WICA_VERSION, which `bun run compose` and the end-to-end suite set
# from the repository's package.json.

ARG WICA_VERSION

FROM oven/bun:1.4.5 AS build
ARG WICA_VERSION
WORKDIR /app
COPY . .
# A label that differs from the version of the sources would name the wrong release.
RUN expected="$(bun -e 'console.log(require("./package.json").version)')" \
  && if [ "$WICA_VERSION" != "$expected" ]; then \
    echo "WICA_VERSION is '$WICA_VERSION', but the repository's package.json says $expected: build with bun run compose build." >&2; \
    exit 1; \
  fi
RUN bun install --frozen-lockfile \
  && bun run --filter @workers-intelligence-commons/wica-server build \
  && bun run --filter @workers-intelligence-commons/wica-web build

FROM node:24-slim AS wica
ARG WICA_VERSION
LABEL org.opencontainers.image.version=$WICA_VERSION
ENV NODE_ENV=production
WORKDIR /app
# The bundle is split in chunks: in one file, Bun's bundler leaves zod's initialisation out of the
# Model Context Protocol SDK's, and Wica stops at its start with "ZodLazy is not a constructor".
COPY --from=build /app/apps/server/dist/ ./
COPY --from=build /app/packages/core/migrations/postgres ./migrations
# A volume mounted here takes this owner, so that Wica writes the files it keeps (ADR 0072).
RUN mkdir -p /data/files && chown node:node /data/files
USER node
EXPOSE 3000
CMD ["node", "main.js"]

FROM caddy:2.10 AS proxy
ARG WICA_VERSION
LABEL org.opencontainers.image.version=$WICA_VERSION
COPY packaging/docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
