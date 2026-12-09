// The arguments of `wica` as a person types them: every command takes its help and the version,
// asking for help never runs the command, and a mistake is one line that points to the help.

import { describe, expect, test } from 'bun:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readCommand, UsageError, usageLine, VERSION } from '../src/config.ts'

const COMMANDS = ['start', 'acp', 'login', 'pair', 'machine'] as const

const mistake = (args: string[]) => {
  try {
    readCommand(args)
  } catch (error) {
    if (error instanceof UsageError) return usageLine(error)
    throw error
  }
  throw new Error(`${args.join(' ')} was taken`)
}

describe('the arguments', () => {
  test('-h and --help anywhere give the help of the command, whatever else is there', () => {
    for (const name of COMMANDS)
      for (const help of ['-h', '--help'])
        for (const args of [
          [name, help],
          [name, '--bogus', help],
          [name, help, 'extra'],
        ])
          expect(readCommand(args)).toEqual({ name: 'help', of: name })
    expect(readCommand(['--no-browser', '--help'])).toEqual({ name: 'help', of: 'start' })
    expect(readCommand(['help', 'pair'])).toEqual({ name: 'help', of: 'pair' })
    expect(readCommand(['-h'])).toEqual({ name: 'help', of: null })
  })

  test('--version gives the version, alone or after a command', () => {
    expect(readCommand(['--version'])).toEqual({ name: 'version' })
    expect(readCommand(['pair', '--version'])).toEqual({ name: 'version' })
  })

  test('reads each command and its options, in both forms of a value', () => {
    expect(readCommand([])).toEqual({ name: 'start', port: 0, browser: true })
    expect(readCommand(['--no-browser', '--port', '3000'])).toEqual({
      name: 'start',
      port: 3000,
      browser: false,
    })
    expect(readCommand(['start', '--port=8080'])).toEqual({
      name: 'start',
      port: 8080,
      browser: true,
    })
    expect(readCommand(['login', 'https://wica.example/x', '--no-browser'])).toEqual({
      name: 'login',
      wica: 'https://wica.example',
      browser: false,
    })
    expect(readCommand(['pair', 'http://wica.test', '--name', 'build-server'])).toEqual({
      name: 'pair',
      wica: 'http://wica.test',
      machineName: 'build-server',
      browser: true,
    })
    expect(readCommand(['acp', '--server', 'https://wica.example'])).toEqual({
      name: 'acp',
      wica: 'https://wica.example',
    })
  })

  test('a mistake is one line that says what is wrong and points to the help', () => {
    expect(mistake(['start', '--prot', '3000'])).toBe(
      'wica: wica start has no option --prot. See: wica help start',
    )
    // Options alone mean `start`: an unknown one never starts the server silently.
    expect(mistake(['--prot', '3000', '--no-browser'])).toBe(
      'wica: wica start has no option --prot. See: wica help start',
    )
    expect(mistake(['--no-browser', '--port', '3000', 'extra'])).toBe(
      'wica: wica start takes no argument extra. See: wica help start',
    )
    expect(mistake(['logn', 'http://wica.test'])).toBe(
      'wica: there is no command logn. See: wica help',
    )
    expect(mistake(['login'])).toBe(
      'wica: wica login needs the address of a server, such as https://wica.example. See: wica help login',
    )
    expect(mistake(['login', 'wica.test'])).toBe(
      'wica: wica.test is not the address of a server: write it with http:// or https://, such as https://wica.test. See: wica help login',
    )
    expect(mistake(['pair', 'http://wica.test', '--name'])).toBe(
      'wica: --name needs a value. See: wica help pair',
    )
    expect(mistake(['start', '--port', 'abc'])).toBe(
      'wica: --port takes a port number from 0 to 65535, not abc. See: wica help start',
    )
    expect(mistake(['machine', 'now'])).toBe(
      'wica: wica machine takes no argument now. See: wica help machine',
    )
  })
})

/** Runs `wica` with a temporary home, so that nothing it might do touches the person's files. */
async function wica(args: string[]) {
  const home = await mkdtemp(join(tmpdir(), 'wica-args-'))
  try {
    const child = Bun.spawn(['bun', new URL('../src/main.ts', import.meta.url).pathname, ...args], {
      env: {
        PATH: process.env.PATH ?? '',
        HOME: home,
        XDG_CONFIG_HOME: join(home, 'config'),
        XDG_STATE_HOME: join(home, 'state'),
        // No keychain reachable, in case a command ran.
        DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent',
      },
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => child.kill(), 10_000)
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])
    clearTimeout(timer)
    // Bun may keep its own cache in the home; Wica's files would be in config and state.
    const files = (await readdir(home)).filter((name) => name !== '.bun')
    return { stdout, stderr, code, files }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

describe('wica as a program', () => {
  test('--help prints the help of the command and runs nothing', async () => {
    for (const name of COMMANDS) {
      const ran = await wica([name, '--help'])
      expect(ran.code).toBe(0)
      expect(ran.stdout).toStartWith(`Usage: wica ${name === 'start' ? '[start]' : name}`)
      expect(ran.stderr).toBe('')
      // Nothing was written: no state, no database, no key.
      expect(ran.files).toEqual([])
    }
  }, 60_000)

  test('--version prints the version', async () => {
    const ran = await wica(['--version'])
    expect(ran).toMatchObject({ code: 0, stdout: `wica ${VERSION}\n`, stderr: '' })
  })

  test('a mistake prints one line on standard error and exits with 2, running nothing', async () => {
    const ran = await wica(['--prot', '3000'])
    expect(ran).toMatchObject({
      code: 2,
      stdout: '',
      stderr: 'wica: wica start has no option --prot. See: wica help start\n',
      files: [],
    })
  })
})
