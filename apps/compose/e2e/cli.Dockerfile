# The computers of the end-to-end suite's person: the `wica` command line as a person installs it,
# the one program `bun build --compile` makes for this system (apps/cli/scripts/build.ts), here
# without the interface's web build, which only the local server serves. The build context is the
# repository root, submodules included. It has no system keychain, so the machine keeps its key in
# a file (packages/machine). Bun stays, for the suite's stand-in of a browser.

FROM oven/bun:1.4.5
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --filter @workers-intelligence-commons/wica-cli --ignore-scripts \
  && bun apps/cli/scripts/build.ts --target host --no-web --outdir /opt/wica \
  && install -m 755 /opt/wica/wica-linux-* /usr/local/bin/wica \
  && rm -r /opt/wica
USER bun
WORKDIR /home/bun
CMD ["sleep", "infinity"]
