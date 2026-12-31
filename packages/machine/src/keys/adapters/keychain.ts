// Keys in the system keychain, reached through its command-line tool: `secret-tool` for the Secret
// Service on Linux, `security` for the macOS keychain. The key never appears in a command's
// arguments, which other users of the machine can see; it goes through standard input.

import { spawn } from 'node:child_process'
import { fromBase64Url, toBase64Url } from '@workers-intelligence-commons/wica-core/protocol'
import { fail, ok } from '../../result.ts'
import type { KeyStore } from '../port.ts'

export type CommandOutput = {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

/** Runs a program; it throws when the program cannot be started. */
export type CommandRunner = (argv: readonly string[], stdin?: string) => Promise<CommandOutput>

export const spawnRunner: CommandRunner = (argv, stdin) =>
  new Promise((resolve, reject) => {
    const [program, ...args] = argv
    if (program === undefined) return reject(new Error('no program to run'))
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')))
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }))
    child.stdin.end(stdin ?? '')
  })

const SERVICE = 'wica'
/** A key identifier, checked: it goes into a command line. */
function account(id: string): string {
  if (!/^[\w-]+$/.test(id)) throw new Error(`a key identifier is letters, digits, - and _: ${id}`)
  return id
}

const attributes = (id: string) => ['application', SERVICE, 'key', account(id)]

const failed = (what: string, output: CommandOutput) =>
  fail({
    _tag: 'KeyStoreUnavailable' as const,
    cause: new Error(`${what} exited with ${output.code}: ${output.stderr.trim()}`),
  })

async function attempt<A>(run: () => Promise<A>) {
  try {
    return await run()
  } catch (cause) {
    return fail({ _tag: 'KeyStoreUnavailable' as const, cause })
  }
}

const decode = (text: string) => {
  const bytes = fromBase64Url(text.trim())
  return bytes === null
    ? fail({ _tag: 'KeyStoreUnavailable' as const, cause: new Error('the keychain holds no key') })
    : ok(bytes as Uint8Array)
}

/** The Secret Service of Linux desktops (GNOME Keyring, KWallet), through `secret-tool`. */
export function secretToolKeyStore(run: CommandRunner = spawnRunner): KeyStore {
  return {
    kind: 'keychain',
    put: (id, key) =>
      attempt(async () => {
        const argv = [
          'secret-tool',
          'store',
          '--label',
          `Wica machine key ${id}`,
          ...attributes(id),
        ]
        const out = await run(argv, toBase64Url(key))
        return out.code === 0 ? ok(undefined) : failed('secret-tool store', out)
      }),
    get: (id) =>
      attempt(async () => {
        const out = await run(['secret-tool', 'lookup', ...attributes(id)])
        if (out.code === 0) return decode(out.stdout)
        // secret-tool says nothing and exits with 1 when no item matches.
        if (out.code === 1 && out.stderr.trim() === '') return ok(null)
        return failed('secret-tool lookup', out)
      }),
    remove: (id) =>
      attempt(async () => {
        const out = await run(['secret-tool', 'clear', ...attributes(id)])
        return out.code === 0 || (out.code === 1 && out.stderr.trim() === '')
          ? ok(undefined)
          : failed('secret-tool clear', out)
      }),
  }
}

/** `security` exits with this code when no item matches. */
const MAC_NOT_FOUND = 44

/** The macOS keychain, through `security`. Storing goes through its interactive mode's input. */
export function macKeychainKeyStore(run: CommandRunner = spawnRunner): KeyStore {
  return {
    kind: 'keychain',
    put: (id, key) =>
      attempt(async () => {
        const line = `add-generic-password -U -s ${SERVICE} -a ${account(id)} -w ${toBase64Url(key)}\n`
        const out = await run(['security', '-i'], line)
        return out.code === 0 && out.stderr.trim() === ''
          ? ok(undefined)
          : failed('security add-generic-password', out)
      }),
    get: (id) =>
      attempt(async () => {
        const argv = ['security', 'find-generic-password', '-s', SERVICE, '-a', account(id), '-w']
        const out = await run(argv)
        if (out.code === 0) return decode(out.stdout)
        if (out.code === MAC_NOT_FOUND) return ok(null)
        return failed('security find-generic-password', out)
      }),
    remove: (id) =>
      attempt(async () => {
        const out = await run([
          'security',
          'delete-generic-password',
          '-s',
          SERVICE,
          '-a',
          account(id),
        ])
        return out.code === 0 || out.code === MAC_NOT_FOUND
          ? ok(undefined)
          : failed('security delete-generic-password', out)
      }),
  }
}
