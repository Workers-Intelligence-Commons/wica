// Runs `docker compose` on packaging/docker/docker-compose.yml with the arguments it is given, such as
// `bun run compose up --build --detach`, and with WICA_VERSION set to the version of Wica, which
// the images take as their tag and their label (ADR 0037).

import { fileURLToPath } from 'node:url'

/** The version of Wica: the "version" of the repository's package.json, the one place it is set. */
export async function wicaVersion(): Promise<string> {
  const root = (await Bun.file(new URL('../../../package.json', import.meta.url)).json()) as {
    version: string
  }
  return root.version
}

export const COMPOSE_FILE = fileURLToPath(new URL('../docker-compose.yml', import.meta.url))

if (import.meta.main) {
  const child = Bun.spawn(['docker', 'compose', '-f', COMPOSE_FILE, ...process.argv.slice(2)], {
    env: { ...process.env, WICA_VERSION: await wicaVersion() },
    stdio: ['inherit', 'inherit', 'inherit'],
  })
  process.exit(await child.exited)
}
