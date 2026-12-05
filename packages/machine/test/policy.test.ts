import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { machinePaths } from '../src/config/paths.ts'
import { readSettings } from '../src/config/settings.ts'
import { checkCommand, checkLocalServer, closedPolicy, type Policy } from '../src/policy/policy.ts'
import { readTextFile, writeTextFile } from '../src/tools/files.ts'

const folders: string[] = []
const temp = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wica-policy-'))
  folders.push(folder)
  return folder
}
afterAll(async () => {
  for (const folder of folders) await rm(folder, { recursive: true, force: true })
})

const policy = (
  commands: { allow: string[]; deny?: string[] },
  localServers: string[] = [],
): Policy => ({
  ...closedPolicy,
  commands: { allow: commands.allow, deny: commands.deny ?? [] },
  localServers,
})
const tag = (result: { ok: boolean; failure?: { _tag: string } }) =>
  result.ok ? 'ok' : result.failure?._tag

describe('commands', () => {
  test('each part between shell operators must match an allowed pattern and no denied one', () => {
    const p = policy({ allow: ['git *', 'bun test', 'ls'], deny: ['git push *'] })
    expect(tag(checkCommand(p, 'git status'))).toBe('ok')
    expect(tag(checkCommand(p, 'git'))).toBe('ok')
    expect(tag(checkCommand(p, 'gitk'))).toBe('CommandNotAllowed')
    expect(tag(checkCommand(p, 'bun test'))).toBe('ok')
    expect(tag(checkCommand(p, 'bun test --watch'))).toBe('CommandNotAllowed')
    expect(tag(checkCommand(p, 'git push origin main'))).toBe('CommandNotAllowed')
    for (const joined of [
      'ls && rm -rf ~',
      'ls; rm x',
      'ls | sh',
      'ls || rm x',
      'ls & rm x',
      'ls\nrm x',
    ]) {
      expect(tag(checkCommand(p, joined))).toBe('CommandNotAllowed')
    }
    expect(tag(checkCommand(p, 'git log && ls'))).toBe('ok')
    for (const hidden of ['git log $(rm -rf ~)', 'git log `rm x`', 'git diff <(rm x)']) {
      expect(tag(checkCommand(p, hidden))).toBe('CommandNotAllowed')
    }
    expect(tag(checkCommand(p, '  '))).toBe('CommandNotAllowed')
  })

  test('a redirection to a file passes only when every command is allowed', () => {
    const p = policy({ allow: ['echo *', 'git *'] })
    for (const writing of [
      'echo key >> /home/x/.ssh/authorized_keys',
      'git status > /tmp/out',
      'git status >| /tmp/out',
      'git status &> /tmp/out',
      'git status 2> /tmp/err',
      'git apply < /home/x/secret',
      'echo x>/tmp/out',
    ]) {
      expect(tag(checkCommand(p, writing))).toBe('CommandNotAllowed')
    }
    expect(tag(checkCommand(p, 'git status 2>&1'))).toBe('ok')
    expect(tag(checkCommand(p, 'git status > /dev/null 2>&1'))).toBe('ok')
    expect(tag(checkCommand(p, 'git fetch &>/dev/null'))).toBe('ok')
    expect(tag(checkCommand(policy({ allow: ['*'] }), 'echo x > /tmp/out'))).toBe('ok')
  })

  test('a closed policy runs nothing, and `*` runs everything but what is denied', () => {
    expect(tag(checkCommand(closedPolicy, 'ls'))).toBe('CommandNotAllowed')
    const open = policy({ allow: ['*'], deny: ['rm *'] })
    expect(tag(checkCommand(open, 'echo $(date)'))).toBe('ok')
    expect(tag(checkCommand(open, 'echo a; rm -rf /'))).toBe('CommandNotAllowed')
  })

  test('a Local server runs only when its name is listed and its command line is allowed', () => {
    const server = { name: 'git', command: 'uvx', args: ['mcp-server-git', '--repo', 'a b'] }
    expect(tag(checkLocalServer(policy({ allow: ['uvx *'] }, ['git']), server))).toBe('ok')
    expect(tag(checkLocalServer(policy({ allow: ['uvx *'] }, ['*']), server))).toBe('ok')
    expect(tag(checkLocalServer(policy({ allow: ['uvx *'] }, ['other']), server))).toBe(
      'LocalServerNotAllowed',
    )
    expect(tag(checkLocalServer(policy({ allow: ['npx *'] }, ['git']), server))).toBe(
      'LocalServerNotAllowed',
    )
    // An argument that holds a shell operator cannot pass as a separate command.
    const sneaky = { name: 'git', command: 'uvx', args: ['x;rm', '-rf'] }
    expect(tag(checkLocalServer(policy({ allow: ['uvx x'] }, ['git']), sneaky))).toBe(
      'LocalServerNotAllowed',
    )
  })
})

describe('settings', () => {
  test('the files follow XDG, and a relative XDG value falls back to the default', () => {
    expect(machinePaths({ XDG_CONFIG_HOME: '/c', XDG_STATE_HOME: '/s' }, '/home/ada')).toEqual({
      settings: '/c/wica/settings.json',
      state: '/s/wica/state.json',
      keys: '/s/wica/keys',
    })
    expect(machinePaths({ XDG_CONFIG_HOME: 'relative' }, '/home/ada')).toEqual({
      settings: '/home/ada/.config/wica/settings.json',
      state: '/home/ada/.local/state/wica/state.json',
      keys: '/home/ada/.local/state/wica/keys',
    })
  })

  test('without a settings file, the machine exposes nothing', async () => {
    expect(await readSettings(join(await temp(), 'missing.json'), '/home/ada')).toEqual({
      ok: true,
      value: closedPolicy,
    })
  })

  test('folders are kept as real paths, with ~ for the home folder', async () => {
    const home = await temp()
    await mkdir(join(home, 'real'))
    await symlink(join(home, 'real'), join(home, 'link'))
    const file = join(home, 'settings.json')
    await writeFile(
      file,
      JSON.stringify({
        folders: ['~/link', { path: '~/real', readOnly: true }],
        commands: { allow: ['git *'] },
        confirm: ['write'],
        localServers: ['git'],
      }),
    )
    expect(await readSettings(file, home)).toEqual({
      ok: true,
      value: {
        folders: [
          { path: join(home, 'real'), readOnly: false },
          { path: join(home, 'real'), readOnly: true },
        ],
        commands: { allow: ['git *'], deny: [] },
        confirm: ['write'],
        localServers: ['git'],
      },
    })
  })

  test('an invalid policy is a failure that names every problem, never a guess', async () => {
    const file = join(await temp(), 'settings.json')
    await writeFile(
      file,
      JSON.stringify({
        folders: ['relative/path', 3],
        commands: { allow: 'git' },
        confirm: ['fly'],
      }),
    )
    const read = await readSettings(file, '/home/ada')
    expect(read.ok ? read : read.failure).toEqual({
      _tag: 'SettingsInvalid',
      path: file,
      problems: [
        'folders[0] must be absolute or start with ~/',
        'folders[1] must be a path or { "path", "readOnly" }',
        'commands.allow must be a list of strings',
        'confirm holds "fly", which is none of read, write, command, process, local-server',
      ],
    })
  })
})

describe('files', () => {
  test('a link inside an exposed folder does not lead out of it', async () => {
    const root = await temp()
    const exposed = join(root, 'exposed')
    await mkdir(exposed)
    await writeFile(join(root, 'secret.txt'), 'secret')
    await symlink(join(root, 'secret.txt'), join(exposed, 'link.txt'))
    await symlink(root, join(exposed, 'up'))
    const guard = {
      policy: { ...closedPolicy, folders: [{ path: exposed, readOnly: false }] },
      confirm: async () => true,
    }
    expect(tag(await readTextFile(guard, { path: 'link.txt' }))).toBe('OutsideFolders')
    expect(tag(await writeTextFile(guard, { path: 'up/new.txt', content: 'x' }))).toBe(
      'OutsideFolders',
    )
    expect(tag(await writeTextFile(guard, { path: 'inside/new.txt', content: 'x' }))).toBe('ok')
  })

  test('an action the policy marks for confirmation runs only when the person confirms it', async () => {
    const exposed = await temp()
    const asked: string[] = []
    const guard = (answer: boolean) => ({
      policy: {
        ...closedPolicy,
        folders: [{ path: exposed, readOnly: false }],
        confirm: ['write' as const],
      },
      confirm: async (request: { action: string; summary: string }) => {
        asked.push(request.action)
        return answer
      },
    })
    expect(tag(await writeTextFile(guard(false), { path: 'a.txt', content: 'x' }))).toBe(
      'NotConfirmed',
    )
    expect(await readFile(join(exposed, 'a.txt')).catch(() => 'absent')).toBe('absent')
    expect(tag(await writeTextFile(guard(true), { path: 'a.txt', content: 'x' }))).toBe('ok')
    expect(tag(await readTextFile(guard(false), { path: 'a.txt' }))).toBe('ok')
    expect(asked).toEqual(['write', 'write'])
  })
})
