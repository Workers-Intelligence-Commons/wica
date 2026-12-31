import { access, constants } from 'node:fs/promises'
import { arch, hostname, platform, release } from 'node:os'
import { delimiter, join } from 'node:path'
import type { MachineDescription } from '@workers-intelligence-commons/wica-core/protocol'

/** Programs an agent commonly reaches for, which the machine reports when it finds them. */
export const KNOWN_PROGRAMS = [
  'bash',
  'bun',
  'cargo',
  'deno',
  'docker',
  'gcc',
  'gh',
  'git',
  'go',
  'java',
  'make',
  'node',
  'npm',
  'pnpm',
  'podman',
  'python3',
  'rg',
  'rustc',
  'uv',
  'zsh',
] as const

async function onPath(program: string, path: string): Promise<boolean> {
  for (const folder of path.split(delimiter).filter(Boolean)) {
    try {
      await access(join(folder, program), constants.X_OK)
      return true
    } catch {
      // Not in this folder.
    }
  }
  return false
}

/** The machine's system, architecture, and the known programs found on `PATH`. */
export async function describeMachine(
  path: string = process.env.PATH ?? '',
): Promise<MachineDescription> {
  const found = await Promise.all(
    KNOWN_PROGRAMS.map(async (p) => ((await onPath(p, path)) ? p : null)),
  )
  return {
    os: platform(),
    arch: arch(),
    release: release(),
    hostname: hostname(),
    programs: found.filter((p): p is (typeof KNOWN_PROGRAMS)[number] => p !== null),
  }
}
