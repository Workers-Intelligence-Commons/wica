# The computer of the end-to-end suite's person: the `wica` command line, run from the repository's
# sources as `bun apps/cli/src/main.ts`. The build context is the repository root, submodules
# included. It has no system keychain, so the machine keeps its key in a file (packages/machine).

FROM oven/bun:1.4.5
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --filter @workers-intelligence-commons/wica-cli --ignore-scripts \
  && printf '#!/bin/sh\nexec bun /app/apps/cli/src/main.ts "$@"\n' > /usr/local/bin/wica \
  && chmod 755 /usr/local/bin/wica
USER bun
WORKDIR /home/bun
CMD ["sleep", "infinity"]
