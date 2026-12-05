// Fakes of the keychain command-line tools, which hold their items in memory. They answer as the
// real tools do for the commands the adapters send, as their manuals describe; what they leave
// unchecked is the real keychain's own behavior, such as a locked keyring.

import type { CommandOutput, CommandRunner } from '../../src/keys/adapters/keychain.ts'

const done = (code: number, stdout = '', stderr = ''): CommandOutput => ({ code, stdout, stderr })

/** `secret-tool store|lookup|clear` over attribute pairs. */
export function fakeSecretTool(): CommandRunner {
  const items = new Map<string, string>()
  return async (argv, stdin) => {
    const [program, verb, ...rest] = argv
    if (program !== 'secret-tool') throw Object.assign(new Error('not found'), { code: 'ENOENT' })
    const pairs = verb === 'store' ? rest.slice(2) : rest
    const key = pairs.join('\u0000')
    switch (verb) {
      case 'store':
        if (rest[0] !== '--label') return done(2, '', 'usage: secret-tool store --label=...')
        items.set(key, stdin ?? '')
        return done(0)
      case 'lookup': {
        const value = items.get(key)
        return value === undefined ? done(1) : done(0, value)
      }
      case 'clear':
        items.delete(key)
        return done(0)
      default:
        return done(2, '', 'usage')
    }
  }
}

const option = (args: readonly string[], flag: string) => args[args.indexOf(flag) + 1]

/** `security -i` reading `add-generic-password`, and `find-` and `delete-generic-password`. */
export function fakeMacSecurity(): CommandRunner {
  const items = new Map<string, string>()
  return async (argv, stdin) => {
    const [program, ...args] = argv
    if (program !== 'security') throw Object.assign(new Error('not found'), { code: 'ENOENT' })
    if (args[0] === '-i') {
      const words = (stdin ?? '').trim().split(/\s+/)
      if (words[0] !== 'add-generic-password' || !words.includes('-U')) return done(1, '', 'bad')
      items.set(`${option(words, '-s')}/${option(words, '-a')}`, option(words, '-w') ?? '')
      return done(0)
    }
    const id = `${option(args, '-s')}/${option(args, '-a')}`
    if (args[0] === 'find-generic-password') {
      const value = items.get(id)
      return value === undefined ? done(44, '', 'not found') : done(0, `${value}\n`)
    }
    if (args[0] === 'delete-generic-password') {
      return items.delete(id) ? done(0) : done(44, '', 'not found')
    }
    return done(1, '', 'unknown command')
  }
}

/** A runner for a machine where the tool is not installed. */
export const missingTool: CommandRunner = async () => {
  throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })
}
