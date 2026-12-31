// The arguments of `wica` as a person types them: every command takes its help and the version,
// asking for help never runs the command, and a mistake is one line that points to the help.

import { describe, expect, test } from 'bun:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readCommand, UsageError, usageLine, VERSION } from '../src/config.ts'

const COMMANDS = ['pair', 'machine', 'status', 'folders', 'startup', 'login', 'acp'] as const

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
    expect(readCommand(['help', 'pair'])).toEqual({ name: 'help', of: 'pair' })
    expect(readCommand(['-h'])).toEqual({ name: 'help', of: null })
  })

  test('--version gives the version, alone or after a command', () => {
    expect(readCommand(['--version'])).toEqual({ name: 'version' })
    expect(readCommand(['pair', '--version'])).toEqual({ name: 'version' })
  })

  test('reads each command and its options, in both forms of a value', () => {
    expect(readCommand([])).toEqual({ name: 'screens' })
    expect(readCommand(['pair', 'wica.example'])).toEqual({
      name: 'pair',
      address: 'https://wica.example',
      machineName: null,
      folders: [],
      startup: false,
      browser: true,
    })
    expect(
      readCommand([
        'pair',
        'http://wica.test',
        '--name=build-server',
        '--folder',
        '~/a',
        '--write-folder',
        '/srv/b',
        '--folder=/srv/c',
        '--startup',
        '--no-browser',
      ]),
    ).toEqual({
      name: 'pair',
      address: 'http://wica.test',
      machineName: 'build-server',
      folders: [
        { path: '~/a', write: false },
        { path: '/srv/b', write: true },
        { path: '/srv/c', write: false },
      ],
      startup: true,
      browser: false,
    })
    expect(readCommand(['status', '--json'])).toEqual({ name: 'status', json: true })
    expect(readCommand(['folders'])).toEqual({ name: 'folders', change: null })
    expect(readCommand(['folders', 'add', '~/a', '--write'])).toEqual({
      name: 'folders',
      change: { do: 'add', path: '~/a', write: true },
    })
    expect(readCommand(['folders', 'remove', '~/a'])).toEqual({
      name: 'folders',
      change: { do: 'remove', path: '~/a' },
    })
    expect(readCommand(['startup'])).toEqual({ name: 'startup', on: null })
    expect(readCommand(['startup', 'off'])).toEqual({ name: 'startup', on: false })
    expect(readCommand(['login', 'https://wica.example', '--no-browser'])).toEqual({
      name: 'login',
      address: 'https://wica.example',
      browser: false,
    })
    expect(readCommand(['acp'])).toEqual({ name: 'acp', address: null })
    expect(readCommand(['acp', '--server', 'https://wica.example'])).toEqual({
      name: 'acp',
      address: 'https://wica.example',
    })
  })

  test('a mistake is one line that says what is wrong and points to the help', () => {
    for (const [args, problem, help] of [
      // The command line holds no Wica of its own: nothing starts one.
      [['start'], 'there is no command start', ''],
      [['logn', 'http://wica.test'], 'there is no command logn', ''],
      [['pair'], '', ' pair'],
      [['pair', 'my wica'], '', ' pair'],
      [['pair', 'http://wica.test', '--name'], '--name', ' pair'],
      [['pair', 'http://wica.test', '--port', '1'], '--port', ' pair'],
      [['machine', 'now'], 'now', ' machine'],
      [['startup', 'maybe'], 'maybe', ' startup'],
      [['folders', 'add'], '', ' folders'],
      [['folders', 'open', '~/a'], 'open', ' folders'],
    ] as const) {
      const said = mistake([...args])
      expect(said).toStartWith('wica: ')
      expect(said).toContain(problem)
      expect(said).toEndWith(`See: wica help${help}`)
      expect(said.split('\n')).toHaveLength(1)
    }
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
      expect(ran.stdout).toStartWith(`Usage: wica ${name}`)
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
    const ran = await wica(['pair', '--prot', '3000'])
    expect(ran).toMatchObject({
      code: 2,
      stdout: '',
      stderr: 'wica: wica pair has no option --prot. See: wica help pair\n',
      files: [],
    })
  })
})
