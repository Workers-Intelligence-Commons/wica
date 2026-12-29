// What this computer offers its agents, as its person changes it from the page of a local Wica
// (ADR 0071): the folders its file tools reach, the shell, and the use of its applications. The machine alone writes its
// settings, and checks each folder again when it opens it.

import { isAbsolute, resolve } from 'node:path'
import { checkPath, type ComputerUse, sameAccount } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  folderAt,
  folderNear,
  homePath,
  type LiveSettings,
  realFolder,
  type SettingsWriteFailure,
  writtenPath,
} from './settings.ts'

export type OfferView = {
  /** The account this machine runs under; `null` when the system does not name it. */
  readonly account: string | null
  /** Whether agents run commands here, with the rights of that account. */
  readonly shell: boolean
  readonly folders: readonly { readonly path: string; readonly write: boolean }[]
  /** Which applications agents may use. */
  readonly computer: ComputerUse
}

export type OfferFailure =
  | SettingsWriteFailure
  /** `near`: the folder the path most likely means, when one has almost its name. */
  | { readonly _tag: 'NotAFolder'; readonly path: string; readonly near: string | null }
  /** The path goes through a link: only the folder it leads to, `real`, can be opened. */
  | { readonly _tag: 'LinkedFolder'; readonly path: string; readonly real: string }
  /** The settings never expose this folder, such as Wica's own. */
  | { readonly _tag: 'DeniedFolder'; readonly path: string }
  | { readonly _tag: 'AccountUnknown' }

export type MachineOffer = {
  readonly view: () => OfferView
  /** The folder `path` names, as an absolute path that goes through no link, or why it cannot open. */
  readonly folder: (path: string) => Promise<Result<string, OfferFailure>>
  /** Opens a folder to the file tools, to read, and to write too when `write`. */
  readonly openFolder: (path: string, write: boolean) => Promise<Result<void, OfferFailure>>
  readonly closeFolder: (path: string) => Promise<Result<void, OfferFailure>>
  /** Opens the shell to the account the machine runs under, or closes it to every account. */
  readonly setShell: (open: boolean) => Promise<Result<void, OfferFailure>>
  readonly setComputer: (computer: ComputerUse) => Promise<Result<void, OfferFailure>>
}

const pathOf = (entry: unknown): string | null => {
  const path =
    typeof entry === 'object' && entry !== null ? (entry as { path?: unknown }).path : entry
  return typeof path === 'string' ? path : null
}

export function machineOffer(settings: LiveSettings, account: () => string | null): MachineOffer {
  const folder: MachineOffer['folder'] = async (path) => {
    const named = homePath(path, settings.home)
    const real = isAbsolute(named) ? await folderAt(named) : null
    const opens = (at: string) => checkPath(settings.policy, at, 'read').kind !== 'deny'
    if (real === null) {
      const near = isAbsolute(named) ? await folderNear(resolve(named)) : null
      return fail({ _tag: 'NotAFolder', path, near: near !== null && opens(near) ? near : null })
    }
    // What the person accepts is what opens: a link could lead elsewhere once they agreed.
    if (real !== resolve(named)) return fail({ _tag: 'LinkedFolder', path, real })
    return opens(real) ? ok(real) : fail({ _tag: 'DeniedFolder', path: real })
  }
  /** The entries of `folders` as written, without those that name `real`. */
  const without = async (entries: unknown, real: string): Promise<unknown[]> => {
    const kept: unknown[] = []
    for (const entry of Array.isArray(entries) ? entries : []) {
      const path = pathOf(entry)
      if (path === null || (await realFolder(path, settings.home)) !== real) kept.push(entry)
    }
    return kept
  }
  return {
    view: () => {
      const running = account()
      const { shell, folders, computer } = settings.policy
      return {
        account: running,
        shell: shell !== null && running !== null && sameAccount(shell, running),
        folders: folders.map((f) => ({ path: f.path, write: !f.readOnly })),
        computer,
      }
    },
    folder,
    openFolder: async (path, write) => {
      const found = await folder(path)
      if (!found.ok) return found
      return settings.set('folders', async (entries) => [
        ...(await without(entries, found.value)),
        { path: writtenPath(found.value, settings.home), readOnly: !write },
      ])
    },
    closeFolder: async (path) => {
      const real = await realFolder(path, settings.home)
      if (real === null) return fail({ _tag: 'NotAFolder', path, near: null })
      return settings.set('folders', (entries) => without(entries, real))
    },
    setShell: async (open) => {
      const running = account()
      if (open && running === null) return fail({ _tag: 'AccountUnknown' })
      return settings.set('shell', async () => (open ? running : null))
    },
    setComputer: ({ use, apps }) =>
      settings.set('computer', async () => ({ use, apps: [...new Set(apps)] })),
  }
}
