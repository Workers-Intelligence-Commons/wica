// state.json: what the machine writes for itself. It holds a reference to the private key, never
// the key itself.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fail, ok, type Result } from '../result.ts'

/** Where a private key lives, and the suite that created it. */
export type KeyRef = {
  readonly store: 'keychain' | 'file'
  readonly id: string
  readonly suite: string
}

export type MachineState = {
  /** Wica's address, such as `https://wica.example`. */
  readonly wica: string
  readonly machineId: string
  readonly key: KeyRef
  /**
   * A key the machine is moving to. It is written before Wica hears of it, so that when the
   * machine stops between Wica's acceptance and this file's update, the next connection still
   * finds the key Wica now holds.
   */
  readonly nextKey?: KeyRef
}

export type StateFailure =
  | { readonly _tag: 'StateUnreadable'; readonly path: string; readonly cause: unknown }
  | { readonly _tag: 'StateInvalid'; readonly path: string }
  | { readonly _tag: 'StateUnwritable'; readonly path: string; readonly cause: unknown }

const isKeyRef = (value: unknown): value is KeyRef => {
  const v = value as Record<string, unknown> | null
  return (
    typeof v === 'object' &&
    v !== null &&
    (v.store === 'keychain' || v.store === 'file') &&
    typeof v.id === 'string' &&
    typeof v.suite === 'string'
  )
}

/**
 * The state at `path`, or `null` for a machine that never paired. A state written before Wica was
 * its only name (ADR 0025) names its server `hub`; that one field moves to `wica` once, when it is
 * read, so a person who updates keeps their pairing.
 */
export async function readState(path: string): Promise<Result<MachineState | null, StateFailure>> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (cause) {
    if ((cause as { code?: string }).code === 'ENOENT') return ok(null)
    return fail({ _tag: 'StateUnreadable', path, cause })
  }
  try {
    const v = JSON.parse(text) as Record<string, unknown>
    if (
      typeof v.wica === 'string' &&
      typeof v.machineId === 'string' &&
      isKeyRef(v.key) &&
      (v.nextKey === undefined || isKeyRef(v.nextKey))
    ) {
      // A stray old field beside a valid new one is dropped, not trusted and not kept.
      if (v.hub === undefined) return ok(v as MachineState)
      const clean = {
        wica: v.wica,
        machineId: v.machineId,
        key: v.key,
        ...(v.nextKey === undefined ? {} : { nextKey: v.nextKey }),
      } as MachineState
      const rewritten = await writeState(path, clean)
      if (!rewritten.ok) return rewritten
      return ok(clean)
    }
    if (
      v.wica === undefined &&
      typeof v.hub === 'string' &&
      typeof v.machineId === 'string' &&
      isKeyRef(v.key)
    ) {
      const { hub: address, ...rest } = v
      const moved: MachineState = { wica: address, ...rest } as MachineState
      const written = await writeState(path, moved)
      if (!written.ok) return written
      return ok(moved)
    }
  } catch {
    // Falls through to the invalid state below.
  }
  return fail({ _tag: 'StateInvalid', path })
}

/** Writes the state aside and renames it, so the file is always whole. */
export async function writeState(
  path: string,
  state: MachineState,
): Promise<Result<void, StateFailure>> {
  try {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    const temporary = `${path}.${crypto.randomUUID()}.tmp`
    await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
    await rename(temporary, path)
    return ok(undefined)
  } catch (cause) {
    return fail({ _tag: 'StateUnwritable', path, cause })
  }
}
