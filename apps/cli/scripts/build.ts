// Builds `wica` as one program per system with `bun build --compile`: the Bun runtime and the
// command line in a single file, which a person downloads and runs with nothing else installed.
//
//   bun scripts/build.ts [--target <system>]... [--outdir <folder>]
//
// The systems are linux-x64, linux-arm64, darwin-x64, darwin-arm64 and windows-x64, all of them by
// default, or `host` for this computer's. The screens draw through a library of each system, which
// `bun install` brings for this computer alone: the others need it installed for them first, with
// `bun install --os=<os> --cpu=<cpu>`. Each program is written to <folder>/wica-<system>, with
// `.exe` on Windows; the folder is `packaging/binaries` by default (ADR 0044).

import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const CLI = join(ROOT, 'apps/cli')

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

export async function build(options: {
  readonly systems: readonly System[]
  readonly outdir: string
}): Promise<string[]> {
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
      define: {
        WICA_VERSION: JSON.stringify(version),
        // The library of the screens for a Linux without glibc is not taken: Bun needs glibc too.
        'process.env.OPENTUI_LIBC': '"glibc"',
      },
      sourcemap: 'none',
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
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--outdir' && args[i + 1]) outdir = resolve(args[++i] as string)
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
  })
  for (const path of built) console.log(path)
}
