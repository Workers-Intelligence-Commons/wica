// Builds `wica` as one program per system with `bun build --compile`: the Bun runtime, the
// command line, Wica's SQLite migrations and the interface's web build in a single file, which a
// person downloads and runs with nothing else installed.
//
//   bun scripts/build.ts [--target <system>]... [--outdir <folder>] [--no-web]
//
// The systems are linux-x64, linux-arm64, darwin-x64, darwin-arm64 and windows-x64, all of them
// by default, or `host` for this computer's. Without --no-web, the web build must exist: build it
// first with `bun run --filter @workers-intelligence-commons/wica-web build`. Each program is
// written to <folder>/wica-<system>, with `.exe` on Windows; the folder is `packaging/binaries`
// by default (ADR 0044).

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const CLI = join(ROOT, 'apps/cli')
const MIGRATIONS = join(ROOT, 'packages/wica/migrations/sqlite')
const WEB = join(ROOT, 'apps/web/dist')

/** Each system, as Bun names the runtime it compiles for. */
export const TARGETS = {
  'linux-x64': 'bun-linux-x64',
  'linux-arm64': 'bun-linux-arm64',
  'darwin-x64': 'bun-darwin-x64',
  'darwin-arm64': 'bun-darwin-arm64',
  'windows-x64': 'bun-windows-x64',
} as const
export type System = keyof typeof TARGETS

/** The system of this computer, as `TARGETS` names it. */
export const hostSystem = (): System => {
  const system = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`
  if (!(system in TARGETS)) throw new Error(`wica is not built for ${system}`)
  return system as System
}

/** Every file under `folder`, by its path inside it with `/` between folders. */
function filesOf(folder: string): Record<string, string> {
  const found: Record<string, string> = {}
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name)
      if (statSync(path).isDirectory()) walk(path)
      else found[relative(folder, path).split('\\').join('/')] = path
    }
  }
  walk(folder)
  return found
}

/** The module `src/embedded.ts` becomes in the program: every file it carries, as a file import. */
function embeddedModule(web: boolean): string {
  const lines: string[] = []
  const entries = (files: Record<string, string>, prefix: string) =>
    Object.entries(files).map(([name, path], i) => {
      lines.push(`import ${prefix}${i} from ${JSON.stringify(path)} with { type: 'file' }`)
      return `${JSON.stringify(name)}: ${prefix}${i}`
    })
  const migrations = entries(filesOf(MIGRATIONS), 'm')
  const webFiles = web ? entries(filesOf(WEB), 'w') : []
  return `${lines.join('\n')}
export const embedded = {
  migrations: { ${migrations.join(', ')} },
  web: { ${webFiles.join(', ')} },
}
`
}

export async function build(options: {
  readonly systems: readonly System[]
  readonly outdir: string
  readonly web: boolean
}): Promise<string[]> {
  if (options.web && !existsSync(join(WEB, 'index.html')))
    throw new Error(
      `The web build is missing in ${WEB}: build it with bun run --filter @workers-intelligence-commons/wica-web build, or pass --no-web.`,
    )
  const contents = embeddedModule(options.web)
  // The version comes from the repository's package.json only; the program carries it as a constant.
  const { version } = (await Bun.file(join(ROOT, 'package.json')).json()) as { version: string }
  const built: string[] = []
  for (const system of options.systems) {
    const outfile = join(
      options.outdir,
      `wica-${system}${system.startsWith('windows') ? '.exe' : ''}`,
    )
    const result = await Bun.build({
      entrypoints: [join(CLI, 'src/main.ts')],
      compile: { target: TARGETS[system], outfile },
      minify: true,
      define: { WICA_VERSION: JSON.stringify(version) },
      sourcemap: 'none',
      plugins: [
        {
          name: 'wica-embedded-files',
          setup(builder) {
            builder.onLoad({ filter: /[\\/]apps[\\/]cli[\\/]src[\\/]embedded\.ts$/ }, () => ({
              loader: 'ts',
              contents,
            }))
          },
        },
      ],
    })
    if (!result.success)
      throw new Error(`wica did not build for ${system}:\n${result.logs.join('\n')}`)
    built.push(outfile)
  }
  return built
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const systems: System[] = []
  let outdir = join(ROOT, 'packaging/binaries')
  let web = true
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--no-web') web = false
    else if (arg === '--outdir' && args[i + 1]) outdir = resolve(args[++i] as string)
    else if (arg === '--target' && args[i + 1]) {
      const name = args[++i] as string
      if (name === 'host') systems.push(hostSystem())
      else if (name in TARGETS) systems.push(name as System)
      else
        throw new Error(
          `no system ${name}: the systems are ${Object.keys(TARGETS).join(', ')}, or host`,
        )
    } else throw new Error(`build.ts has no option ${arg}`)
  }
  const built = await build({
    systems: systems.length > 0 ? systems : (Object.keys(TARGETS) as System[]),
    outdir,
    web,
  })
  for (const path of built) console.log(path)
}
