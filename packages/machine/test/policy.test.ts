import { afterAll, describe, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { machinePaths } from '../src/config/paths.ts'
import { readSettings } from '../src/config/settings.ts'
import { parseAddress } from '../src/policy/addresses.ts'
import {
  checkCommand,
  checkDestination,
  checkLocalServer,
  closedPolicy,
  type Decision,
  parseDestination,
  type Policy,
} from '../src/policy/policy.ts'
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
/** `ok`, or whether the settings deny the request or leave it to the person, and with what refusal. */
const decided = (decision: Decision) =>
  decision.kind === 'allow' ? 'ok' : `${decision.kind}:${decision.refusal._tag}`

describe('commands', () => {
  test('each part between shell operators must match an allowed pattern and no denied one', () => {
    const p = policy({ allow: ['git *', 'bun test', 'ls'], deny: ['git push *'] })
    expect(decided(checkCommand(p, 'git status'))).toBe('ok')
    expect(decided(checkCommand(p, 'git'))).toBe('ok')
    // A part no pattern names is left to the person; a part a denied pattern names is refused.
    expect(decided(checkCommand(p, 'gitk'))).toBe('ask:CommandNotAllowed')
    expect(decided(checkCommand(p, 'bun test'))).toBe('ok')
    expect(decided(checkCommand(p, 'bun test --watch'))).toBe('ask:CommandNotAllowed')
    expect(decided(checkCommand(p, 'git push origin main'))).toBe('deny:CommandNotAllowed')
    for (const joined of [
      'ls && rm -rf ~',
      'ls; rm x',
      'ls | sh',
      'ls || rm x',
      'ls & rm x',
      'ls\nrm x',
    ]) {
      expect(decided(checkCommand(p, joined))).toBe('ask:CommandNotAllowed')
    }
    expect(decided(checkCommand(p, 'ls && git push x'))).toBe('deny:CommandNotAllowed')
    expect(decided(checkCommand(p, 'git log && ls'))).toBe('ok')
    for (const hidden of ['git log $(rm -rf ~)', 'git log `rm x`', 'git diff <(rm x)']) {
      expect(decided(checkCommand(p, hidden))).toBe('deny:CommandNotAllowed')
    }
    expect(decided(checkCommand(p, '  '))).toBe('deny:CommandNotAllowed')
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
      expect(decided(checkCommand(p, writing))).toBe('deny:CommandNotAllowed')
    }
    expect(decided(checkCommand(p, 'git status 2>&1'))).toBe('ok')
    expect(decided(checkCommand(p, 'git status > /dev/null 2>&1'))).toBe('ok')
    expect(decided(checkCommand(p, 'git fetch &>/dev/null'))).toBe('ok')
    expect(decided(checkCommand(policy({ allow: ['*'] }), 'echo x > /tmp/out'))).toBe('ok')
  })

  test('a closed policy runs nothing, and `*` runs everything but what is denied', () => {
    expect(decided(checkCommand(closedPolicy, 'ls'))).toBe('ask:CommandNotAllowed')
    const open = policy({ allow: ['*'], deny: ['rm *'] })
    expect(decided(checkCommand(open, 'echo $(date)'))).toBe('ok')
    expect(decided(checkCommand(open, 'echo a; rm -rf /'))).toBe('deny:CommandNotAllowed')
  })

  test('a Local server runs only when its name is listed and its command line is allowed', () => {
    const server = { name: 'git', command: 'uvx', args: ['mcp-server-git', '--repo', 'a b'] }
    expect(decided(checkLocalServer(policy({ allow: ['uvx *'] }, ['git']), server))).toBe('ok')
    expect(decided(checkLocalServer(policy({ allow: ['uvx *'] }, ['*']), server))).toBe('ok')
    expect(decided(checkLocalServer(policy({ allow: ['uvx *'] }, ['other']), server))).toBe(
      'ask:LocalServerNotAllowed',
    )
    expect(decided(checkLocalServer(policy({ allow: ['npx *'] }, ['git']), server))).toBe(
      'ask:LocalServerNotAllowed',
    )
    expect(
      decided(
        checkLocalServer(
          { ...policy({ allow: ['*'] }, ['*']), deniedLocalServers: ['git'] },
          server,
        ),
      ),
    ).toBe('deny:LocalServerNotAllowed')
    expect(
      decided(checkLocalServer(policy({ allow: ['*'], deny: ['uvx *'] }, ['git']), server)),
    ).toBe('deny:LocalServerNotAllowed')
    // An argument that holds a shell operator cannot pass as a separate command.
    const sneaky = { name: 'git', command: 'uvx', args: ['x;rm', '-rf'] }
    expect(decided(checkLocalServer(policy({ allow: ['uvx x'] }, ['git']), sneaky))).toBe(
      'ask:LocalServerNotAllowed',
    )
    const asked = checkLocalServer(policy({ allow: ['uvx x'] }, ['git']), sneaky)
    // Accepting it for always adds each part as written, quotes and all, and nothing wider.
    expect(asked.kind === 'ask' && asked.allow).toEqual([
      { list: ['commands', 'allow'], value: "uvx 'x" },
      { list: ['commands', 'allow'], value: "rm' -rf" },
    ])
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
        programs: ['zed'],
      }),
    )
    expect(await readSettings(file, home)).toEqual({
      ok: true,
      value: {
        folders: [
          { path: join(home, 'real'), readOnly: false },
          { path: join(home, 'real'), readOnly: true },
        ],
        deniedFolders: [],
        commands: { allow: ['git *'], deny: [] },
        confirm: ['write'],
        localServers: ['git'],
        deniedLocalServers: [],
        programs: ['zed'],
        deniedPrograms: [],
        destinations: { allow: [], deny: [] },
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
        'confirm holds "fly", which is none of read, write, command, process, local-server, forward, program',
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

const address = (text: string) => {
  const parsed = parseAddress(text)
  if (parsed === null) throw new Error(`not an address: ${text}`)
  return parsed
}

const rules = (written: string[]) =>
  written.map((w) => {
    const parsed = parseDestination(w)
    if (parsed === null) throw new Error(`not a destination: ${w}`)
    return parsed
  })

const decide = (allow: string[], deny: string[], url: string, addresses: string[]) =>
  decided(
    checkDestination(
      { ...closedPolicy, destinations: { allow: rules(allow), deny: rules(deny) } },
      new URL(url),
      addresses.map(address),
    ),
  )

describe('destinations', () => {
  test('a rule by name holds its name, with any port and either scheme unless it names them', () => {
    expect(decide(['api.example.com'], [], 'https://api.example.com/v1', ['93.184.216.34'])).toBe(
      'ok',
    )
    expect(decide(['api.example.com'], [], 'http://api.example.com:8080/', ['93.184.216.34'])).toBe(
      'ok',
    )
    expect(
      decide(['https://api.example.com'], [], 'http://api.example.com/', ['93.184.216.34']),
    ).toBe('ask:DestinationNotAllowed')
    expect(
      decide(['api.example.com:443'], [], 'https://api.example.com:8443/', ['93.184.216.34']),
    ).toBe('ask:DestinationNotAllowed')
    expect(decide(['*.example.com'], [], 'https://a.b.example.com/', ['93.184.216.34'])).toBe('ok')
    expect(decide(['*.example.com'], [], 'https://example.org/', ['93.184.216.34'])).toBe(
      'ask:DestinationNotAllowed',
    )
  })

  test('a rule by address holds a name only when every address it resolves to is in it', () => {
    expect(decide(['10.0.0.0/8'], [], 'http://nas.lan/', ['10.1.2.3'])).toBe('ok')
    expect(decide(['10.0.0.0/8'], [], 'http://nas.lan/', ['10.1.2.3', '192.168.1.2'])).toBe(
      'ask:DestinationNotAllowed',
    )
    expect(decide(['[fd00::]/8'], [], 'http://[fd12::1]/', ['fd12::1'])).toBe('ok')
  })

  test('a deny rule wins over an allow rule, and holds when any address is in it', () => {
    expect(
      decide(['*.example.com'], ['admin.example.com'], 'https://admin.example.com/', ['1.2.3.4']),
    ).toBe('deny:DestinationNotAllowed')
    expect(
      decide(['*.example.com'], ['127.0.0.0/8'], 'https://a.example.com/', [
        '1.2.3.4',
        '127.0.0.1',
      ]),
    ).toBe('deny:DestinationNotAllowed')
    // An IPv4 address written inside IPv6 is the same address.
    expect(
      decide(['*.example.com'], ['127.0.0.0/8'], 'https://a.example.com/', ['::ffff:127.0.0.1']),
    ).toBe('deny:DestinationNotAllowed')
  })

  test('a link-local address is never reached, whatever the rules say', () => {
    expect(
      decide(['169.254.0.0/16'], [], 'http://169.254.169.254/latest/', ['169.254.169.254']),
    ).toBe('deny:DestinationNotAllowed')
    expect(decide(['metadata.cloud'], [], 'http://metadata.cloud/', ['169.254.169.254'])).toBe(
      'deny:DestinationNotAllowed',
    )
    expect(decide(['[fe80::]/10'], [], 'http://[fe80::1]/', ['fe80::1'])).toBe(
      'deny:DestinationNotAllowed',
    )
    expect(decide(['x.test'], [], 'http://x.test/', ['::ffff:169.254.1.1'])).toBe(
      'deny:DestinationNotAllowed',
    )
  })

  test('a metadata address reached over IPv6 or NAT64 is never reached either', () => {
    // AWS serves the metadata on fd00:ec2::254 too, and NAT64 carries an IPv4 address in IPv6.
    for (const at of ['fd00:ec2::254', '64:ff9b::a9fe:a9fe', '64:ff9b::169.254.0.1'])
      expect(decide(['[::]/0', 'x.test'], [], 'http://x.test/', [at])).toBe(
        'deny:DestinationNotAllowed',
      )
    // The rest of NAT64 and of fd00:ec2::/32 is the person's to allow.
    expect(decide(['x.test'], [], 'http://x.test/', ['64:ff9b::a00:1'])).toBe('ok')
    expect(decide(['x.test'], [], 'http://x.test/', ['fd00:ec2::1'])).toBe('ok')
  })

  test('only HTTP is forwarded, and an undecided destination asks with its scheme, name and port', () => {
    expect(decide(['files.example.com'], [], 'ftp://files.example.com/', ['1.2.3.4'])).toBe(
      'deny:DestinationNotAllowed',
    )
    const asked = checkDestination(closedPolicy, new URL('https://api.example.com/v1'), [
      address('1.2.3.4'),
    ])
    expect(asked.kind === 'ask' && asked.allow).toEqual([
      { list: ['destinations', 'allow'], value: 'https://api.example.com:443' },
    ])
    expect(asked.kind === 'ask' && asked.deny).toEqual([
      { list: ['destinations', 'deny'], value: 'https://api.example.com:443' },
    ])
  })

  test('a rule that is not a destination is not read', () => {
    for (const written of [
      '',
      'http://',
      'a b',
      'example.com/path',
      'example.com:0',
      'example.com:70000',
      'ftp://x.com',
    ])
      expect(parseDestination(written)).toBeNull()
  })
})
