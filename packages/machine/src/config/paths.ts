import { isAbsolute, join } from 'node:path'

/** Where the machine keeps its files, following the XDG Base Directory specification. */
export type MachinePaths = {
  /** The person's settings, which hold the local policy and no secret. */
  readonly settings: string
  /** What the machine writes for itself: the hub, its identifier, a reference to its key. */
  readonly state: string
  /** The folder of private keys, when no system keychain holds them. */
  readonly keys: string
}

/**
 * The paths for an environment and a home folder. The specification says to ignore an XDG
 * variable that holds a relative path, so such a value falls back to the default.
 */
export function machinePaths(env: Readonly<Record<string, string | undefined>>, home: string) {
  const base = (variable: string, fallback: string) => {
    const value = env[variable]
    return value && isAbsolute(value) ? value : join(home, fallback)
  }
  const config = join(base('XDG_CONFIG_HOME', '.config'), 'wica')
  const state = join(base('XDG_STATE_HOME', join('.local', 'state')), 'wica')
  return {
    settings: join(config, 'settings.json'),
    state: join(state, 'state.json'),
    keys: join(state, 'keys'),
  } satisfies MachinePaths
}
