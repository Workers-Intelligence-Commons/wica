// The closed space in which the programs an agent asks for run on the computer of a local Wica
// (ADR 0056), so that none of them reaches Wica's own files: those that hold its rules, its keys and
// the way into it. bubblewrap, a program of the computer, makes the space from what this file
// decides is in it. Nothing here runs a program: the commands and the Local servers do, each in the
// one file that starts it.
//
// In the space, the whole computer can be read except what is hidden, and only the exposed folders,
// the caches of package managers and a temporary folder can be written. A program outside could act
// for one inside, so the space also holds no other process, and none of the sockets such a program
// listens on, but for those that only sign, such as an SSH agent's.

import { access, constants, mkdir, mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { Policy } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'

/** A program and its arguments. */
export type CommandLine = { readonly command: string; readonly args: readonly string[] }

/**
 * Why this computer cannot keep a program away from Wica's files now, and what would change it, in
 * words for the person.
 */
export type NotKept = { readonly _tag: 'NotKept'; readonly why: string }

export interface ClosedSpace {
  /**
   * `line` as it runs in the space under `policy`, or why this computer cannot keep it there. The
   * space is made again for each program, from what the computer holds at that moment.
   */
  wrap(line: CommandLine, policy: Policy): Promise<Result<CommandLine, NotKept>>
  /**
   * The process group of the program that `pid`, the process a wrapped line started, runs inside:
   * a signal there reaches the program and leaves it the time to end. `null` when it has none yet.
   */
  groupOf(pid: number): Promise<number | null>
  /** Removes the temporary folder the programs shared. */
  close(): Promise<void>
}

/**
 * What a program does where the computer cannot keep it in the space: wait for the person each
 * time, as on the computer of a local Wica (ADR 0056), or run as it would without the space.
 */
export type WhenNotKept = 'ask' | 'run'

/** How a program starts: closed in the space, or as it is, and then why the person is asked. */
export type Placed = {
  readonly line: CommandLine
  readonly closed: boolean
  /** Why the person is asked each time; absent when they are not. */
  readonly eachTime?: string
}

/** Where `line` starts under `policy`: in `space` when the computer can keep it there. */
export async function placed(
  space: ClosedSpace | undefined,
  whenNotKept: WhenNotKept,
  line: CommandLine,
  policy: Policy,
): Promise<Placed> {
  const wrapped = await space?.wrap(line, policy)
  if (wrapped === undefined) return { line, closed: false }
  if (wrapped.ok) return { line: wrapped.value, closed: true }
  return whenNotKept === 'ask'
    ? { line, closed: false, eachTime: wrapped.failure.why }
    : { line, closed: false }
}

export type ClosedSpaceOptions = {
  /** Wica's own folders and files, as real paths, which no program in the space reaches. */
  readonly hidden: readonly string[]
  readonly home: string
  readonly env: Readonly<Record<string, string | undefined>>
  /** Runs a program to its end: its exit code, and the first line it wrote as an error. */
  readonly runs: (line: CommandLine) => Promise<{ readonly code: number | null; error: string }>
  readonly os?: NodeJS.Platform
}

const PROGRAM = 'bwrap'

const STOPPING = 'Wica is stopping on this computer, so it asks you about what still comes.'
const ONLY_LINUX =
  'Wica cannot keep it away from its own files, because it can only do so on Linux, with the program bubblewrap. So on this system it asks you each time.'
const NOT_INSTALLED =
  'Wica cannot keep it away from its own files, because the program bubblewrap is not on this computer, so it asks you each time. Install bubblewrap with the software manager of your system to be asked less.'
const notWorking = (error: string) =>
  `Wica cannot keep it away from its own files, because the program bubblewrap does not work on this computer${error === '' ? '' : ` (it says: ${error})`}, so it asks you each time. Often, this system does not let ordinary programs use user namespaces: allow them to be asked less.`
const startsThings = (folder: string) =>
  `Wica cannot keep it away from its own files, because your settings let agents write in ${folder}, which holds what runs by itself, such as what your terminal reads when it opens. So Wica asks you each time. Expose only the folders your agents need to be asked less.`
const OPEN_DESKTOP =
  'Wica cannot keep it away from its own files, because the display of this computer lets any program type in your windows, so it asks you each time. To be asked less, remove with the program xhost what that display lets in without its password.'
const OPEN_SESSION =
  'Wica cannot keep it away from its own files, because your session lets any program on this computer start others, so it asks you each time.'

/**
 * What would let a program act as the person in Wica: the files of their browsers, which hold a
 * sign-in to it, and the password of the display, with which a program types in their windows.
 */
const SIGNED_IN = [
  '.Xauthority',
  '.mozilla',
  '.librewolf',
  '.waterfox',
  '.zen',
  '.config/BraveSoftware',
  '.config/chromium',
  '.config/google-chrome',
  '.config/google-chrome-beta',
  '.config/google-chrome-unstable',
  '.config/microsoft-edge',
  '.config/mozilla',
  '.config/net.imput.helium',
  '.config/opera',
  '.config/vivaldi',
  '.var/app',
  'snap',
]

/**
 * What the computer runs by itself, or the person without looking, from the home folder: a program
 * that could write there would run outside the space later.
 */
const STARTS = [
  '.bash_profile',
  '.bashrc',
  '.config/autostart',
  '.config/environment.d',
  '.config/fish',
  '.config/systemd',
  '.local/bin',
  '.local/share/applications',
  '.local/share/systemd',
  '.profile',
  '.ssh',
  '.zshenv',
  '.zshrc',
]

/**
 * What each package manager writes outside a project: `in` its folder, which is in the home folder
 * unless its variable names another, and `cached` in the folder the programs of the person share
 * for what they can make again. The rest of that folder is not written, since some terminals run
 * what they find there.
 */
const CACHES: Readonly<
  Record<
    string,
    {
      readonly folder?: string
      readonly variable?: string
      readonly in?: readonly string[]
      readonly cached?: readonly string[]
    }
  >
> = {
  bun: { folder: '.bun', variable: 'BUN_INSTALL', in: ['install/cache'] },
  cargo: { folder: '.cargo', variable: 'CARGO_HOME', in: ['registry', 'git'] },
  ccache: { cached: ['ccache'] },
  composer: { cached: ['composer'] },
  deno: { cached: ['deno'] },
  dotnet: { folder: '.nuget', in: ['packages'] },
  go: { folder: 'go', variable: 'GOPATH', in: ['pkg'], cached: ['go-build'] },
  gradle: {
    folder: '.gradle',
    variable: 'GRADLE_USER_HOME',
    in: ['caches', 'daemon', 'native', 'wrapper'],
  },
  mvn: { folder: '.m2', in: ['repository'] },
  npm: {
    folder: '.npm',
    variable: 'npm_config_cache',
    in: ['.'],
    cached: ['node', 'node-gyp', 'electron', 'ms-playwright', 'typescript'],
  },
  pnpm: { folder: '.local', in: ['share/pnpm/store', 'state/pnpm'], cached: ['pnpm'] },
  poetry: { cached: ['pypoetry'] },
  python3: { cached: ['pip'] },
  sccache: { cached: ['sccache'] },
  uv: { cached: ['uv'] },
  yarn: { folder: '.yarn', in: ['berry'], cached: ['yarn'] },
}

/** What a program finds under `/run`, which is otherwise empty: names, and where programs are. */
const RUN = [
  '/run/NetworkManager/resolv.conf',
  '/run/current-system',
  '/run/nscd',
  '/run/opengl-driver',
  '/run/opengl-driver-32',
  '/run/resolvconf',
  '/run/systemd/resolve',
]

/** The devices that compute, besides the ordinary ones every program has. */
const DEVICES = [
  '/dev/dri',
  '/dev/kfd',
  '/dev/kvm',
  '/dev/nvidia0',
  '/dev/nvidiactl',
  '/dev/nvidia-modeset',
  '/dev/nvidia-uvm',
  '/dev/nvidia-uvm-tools',
]

/** The sockets of a GnuPG agent, which signs and starts nothing it is told to. */
const SIGNS = /^S\.(?:gpg-agent(?:\.(?:ssh|extra|browser))?|keyboxd|dirmngr|scdaemon)$/u

const within = (path: string, folder: string): boolean => {
  const from = relative(folder, path)
  return from === '' || (from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from))
}
const real = (path: string): Promise<string | null> => realpath(path).catch(() => null)
const isFolder = (path: string): Promise<boolean> =>
  stat(path).then(
    (it) => it.isDirectory(),
    () => false,
  )

/** The absolute path of `program` among the folders of `PATH`. */
async function onPath(program: string, path: string): Promise<string | null> {
  for (const folder of path.split(delimiter).filter((it) => isAbsolute(it))) {
    const found = join(folder, program)
    if (
      await access(found, constants.X_OK).then(
        () => true,
        () => false,
      )
    )
      return real(found)
  }
  return null
}

/** The sockets some program listens on now: those at a path, and those with only a name. */
async function listening(): Promise<{ paths: string[]; names: string[] }> {
  const text = await readFile('/proc/net/unix', 'utf8')
  const all = text.split('\n').flatMap((line) => {
    // Num RefCount Protocol Flags Type St Inode Path; this flag says that it accepts connections.
    const [, flags, path] = /^\S+ \S+ \S+ (\S+) \S+ \S+ +\S+ (.+)$/u.exec(line) ?? []
    return path !== undefined && flags === '00010000' ? [path] : []
  })
  return {
    paths: [...new Set(all.filter((it) => it.startsWith('/')))],
    names: [...new Set(all.filter((it) => it.startsWith('@')))],
  }
}

/** Whether the X server at the socket `name` lets in a program that shows it no password. */
const letsAnyoneIn = (name: string): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ path: `\0${name.slice(1)}` })
    const end = (open: boolean) => {
      socket.destroy()
      resolve(open)
    }
    // A server that says nothing has not refused.
    socket.setTimeout(1000, () => end(true))
    socket.once('error', () => end(false))
    socket.once('close', () => end(false))
    socket.once('connect', () =>
      socket.write(Buffer.from([0x6c, 0, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    )
    socket.once('data', (answer) => end(answer[0] !== 0))
  })

/** Why a program on this computer would act for one in the space through a socket with no path. */
async function openDoor(names: readonly string[]): Promise<string | null> {
  if (names.some((name) => /dbus/iu.test(name))) return OPEN_SESSION
  const displays = names.filter((name) => name.startsWith('@/tmp/.X11-unix/'))
  return (await Promise.all(displays.map(letsAnyoneIn))).includes(true) ? OPEN_DESKTOP : null
}

const notKept = (why: string) => fail<NotKept>({ _tag: 'NotKept', why })

export async function closedSpace(options: ClosedSpaceOptions): Promise<ClosedSpace> {
  const { env, runs } = options
  const home = (await real(options.home)) ?? options.home
  const linux = (options.os ?? process.platform) === 'linux'
  /** What listened before any command of this run: a program of the person's, not an agent's. */
  const before = new Set(linux ? (await listening()).paths : [])
  /** The spaces being made, which `close` waits for, so that none leaves a folder behind. */
  const making = new Set<Promise<unknown>>()
  let works = false
  let ended = false
  let temporary: Promise<string> | null = null

  const sharedTemporary = () => (temporary ??= mkdtemp(join(tmpdir(), 'wica-commands-')))

  /** The caches of the package managers this computer has, each made when it is not there yet. */
  async function caches(): Promise<string[]> {
    const path = env.PATH ?? ''
    const shared = env.XDG_CACHE_HOME || join(home, '.cache')
    const found: string[] = []
    for (const [program, cache] of Object.entries(CACHES)) {
      if ((await onPath(program, path)) === null) continue
      const named = cache.variable === undefined ? undefined : env[cache.variable]
      const own = named || (cache.folder === undefined ? null : join(home, cache.folder))
      if (own !== null) found.push(...(cache.in ?? []).map((it) => join(own, it)))
      found.push(...(cache.cached ?? []).map((it) => join(shared, it)))
    }
    const made = await Promise.all(
      found.map(async (folder) => {
        await mkdir(folder, { recursive: true }).catch(() => undefined)
        return real(folder)
      }),
    )
    return made.filter((it) => it !== null && !within(home, it)) as string[]
  }

  /** The first folder agents can write that holds what runs by itself, if any. */
  async function startsFrom(policy: Policy): Promise<string | null> {
    const starts = await Promise.all(
      STARTS.map(async (it) => [join(home, it), (await real(join(home, it))) ?? join(home, it)]),
    )
    const holds = (folder: string) =>
      starts.flat().some((it) => within(it, folder) || within(folder, it))
    return policy.folders.find((it) => !it.readOnly && holds(it.path))?.path ?? null
  }

  /** The sockets of the agents that sign for the person, such as the one `git push` uses. */
  async function signers(): Promise<string[]> {
    const config = await readFile(join(home, '.ssh/config'), 'utf8').catch(() => '')
    const named = [...config.matchAll(/^\s*IdentityAgent[\s=]+"?([^"\n]+?)"?\s*$/gimu)]
      .map(([, path = '']) => path.replace(/^(?:~|%d)(?=\/)/u, home))
      .concat(env.SSH_AUTH_SOCK ?? '')
      .filter((path) => isAbsolute(path))
    return (await Promise.all(named.map(real))).filter((it) => it !== null)
  }

  /** The arguments that make the space under `policy`. */
  async function argumentsOf(policy: Policy, sockets: readonly string[]): Promise<string[]> {
    const shared = await sharedTemporary()
    const signedIn = await Promise.all(SIGNED_IN.map((it) => real(join(home, it))))
    const named = [...options.hidden, ...signedIn.filter((it) => it !== null)]
    const hidden = named.filter((it) => !named.some((other) => other !== it && within(it, other)))
    const isHidden = (path: string) => hidden.some((it) => within(path, it))
    const signing = await signers()
    const signs = (path: string) => signing.includes(path) || SIGNS.test(path.split(sep).at(-1)!)

    // Each folder of the space with whether it can be written, the outer ones first.
    const places = new Map<string, boolean>()
    for (const folder of await caches()) places.set(folder, true)
    for (const { path, readOnly } of policy.folders)
      // One that became a link since the settings were read would open another place.
      if ((await real(path)) === path) places.set(path, !readOnly)
    const writableAt = (path: string) =>
      [...places]
        .filter(([folder]) => within(path, folder))
        .toSorted(([a], [b]) => b.length - a.length)[0]?.[1] === true
    for (const path of policy.deniedFolders)
      if (!isHidden(path) && writableAt(path) && (await isFolder(path))) places.set(path, false)

    const masked: string[] = []
    for (const path of sockets) {
      const at = await real(path)
      if (at === null || isHidden(at) || signs(at) || at.startsWith('/run/')) continue
      const exposed = policy.folders.some((folder) => within(at, folder.path))
      // `/tmp` in the space is another folder, but for what is exposed in it. A socket in an
      // exposed folder may be that of a server another command started, unless it was there before.
      if (exposed ? before.has(path) : !within(at, '/tmp')) masked.push(at)
    }

    // A folder that can be written could be renamed away with what is hidden in it, and another one
    // put in its place: a folder something is mounted on cannot, so each one above is mounted too.
    for (const path of [...hidden, ...masked])
      for (
        let above = dirname(path);
        writableAt(above) && !places.has(above);
        above = dirname(above)
      )
        places.set(above, true)

    const args = ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc']
    for (const device of DEVICES) args.push('--dev-bind-try', device, device)
    args.push('--bind', shared, '/tmp', '--bind', shared, '/var/tmp', '--tmpfs', '/run')
    for (const path of RUN) args.push('--ro-bind-try', path, path)
    for (const path of sockets)
      if (path.startsWith('/run/') && signs((await real(path)) ?? path))
        args.push('--ro-bind-try', path, path)
    for (const [path, writable] of [...places].toSorted(([a], [b]) => a.length - b.length))
      args.push(writable ? '--bind' : '--ro-bind', path, path)
    for (const path of hidden)
      if (await isFolder(path)) args.push('--tmpfs', path, '--remount-ro', path)
      else if ((await real(path)) !== null) args.push('--ro-bind', '/dev/null', path)
    for (const path of masked) args.push('--ro-bind', '/dev/null', path)
    if (env.TMPDIR) args.push('--setenv', 'TMPDIR', '/tmp')
    // No other process, no session of a terminal, and no way to gain a right.
    args.push('--unshare-user', '--unshare-pid', '--unshare-ipc', '--new-session')
    args.push('--die-with-parent', '--cap-drop', 'ALL', '--')
    return args
  }

  async function make(line: CommandLine, policy: Policy): Promise<Result<CommandLine, NotKept>> {
    if (ended) return notKept(STOPPING)
    if (!linux) return notKept(ONLY_LINUX)
    const program = await onPath(PROGRAM, env.PATH ?? '')
    if (program === null) return notKept(NOT_INSTALLED)
    const starting = await startsFrom(policy)
    if (starting !== null) return notKept(startsThings(starting))
    const { paths, names } = await listening()
    const open = await openDoor(names)
    if (open !== null) return notKept(open)
    const args = await argumentsOf(policy, paths)
    if (!works) {
      const tried = await runs({ command: program, args: [...args, 'true'] })
      if (tried.code !== 0) return notKept(notWorking(tried.error))
      works = true
    }
    return ok({ command: program, args: [...args, line.command, ...line.args] })
  }

  return {
    wrap(line, policy) {
      const made = make(line, policy).finally(() => making.delete(made))
      making.add(made)
      return made
    },

    async groupOf(pid) {
      // The first process of the space leads the group of the program it starts, and the system does
      // not let a signal that asks for an end reach that first process itself.
      const text = await readFile(`/proc/${pid}/task/${pid}/children`, 'utf8').catch(() => '')
      return Number(text.trim().split(' ')[0]) || null
    },

    async close() {
      ended = true
      await Promise.allSettled(making)
      if (temporary !== null) await rm(await temporary, { recursive: true, force: true })
      temporary = null
    },
  }
}
