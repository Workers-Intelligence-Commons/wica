// A screen nobody sees, for the application under test: a compositor without a display, a session bus
// where no program of the system starts, and a home folder of its own. Nothing the application does
// reaches the desktop, the keychain or the settings of the person who runs the tests.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BUS = (
  folder: string,
) => `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:path=${folder}/bus</listen>
  <auth>EXTERNAL</auth>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>
`

export type Shown = { readonly title: string; readonly body: string }

export type Screen = {
  /** The folder of everything the application keeps. */
  readonly home: string
  /** The whole environment of a program on this screen. */
  readonly env: Record<string, string>
  /** The words of the icon's menu, or `null` when no icon shows. */
  readonly tray: () => Promise<readonly string[] | null>
  readonly clickTray: () => Promise<void>
  readonly chooseInTray: (label: string) => Promise<void>
  readonly notifications: () => Promise<readonly Shown[]>
  readonly clickNotification: (title: string) => Promise<void>
  /** Lets programs read and use the windows of others, as assistive technology does. */
  readonly accessible: () => Promise<void>
  readonly close: () => Promise<void>
}

/** Waits for a file of the screen to exist. */
const there = async (path: string) => {
  for (let tries = 0; tries < 200; tries++) {
    if (
      await Bun.file(path)
        .stat()
        .then(
          () => true,
          () => false,
        )
    )
      return
    await Bun.sleep(50)
  }
  throw new Error(`${path} never came`)
}

/** `x11`: also shows programs that speak X11 alone. */
export async function openScreen(
  folder: string,
  options: { readonly x11?: boolean } = {},
): Promise<Screen> {
  rmSync(folder, { recursive: true, force: true })
  const at = (name: string) => {
    mkdirSync(join(folder, name), { recursive: true, mode: 0o700 })
    return join(folder, name)
  }
  const [home, run, none] = [at('home'), at('run'), at('none')]
  const env: Record<string, string> = {
    PATH: '/usr/bin:/bin',
    HOME: home,
    LANG: 'C.UTF-8',
    XDG_RUNTIME_DIR: run,
    // No file of the system adds a program to this session, such as an on-screen keyboard.
    XDG_CONFIG_DIRS: none,
    DBUS_SESSION_BUS_ADDRESS: `unix:path=${run}/bus`,
    XDG_CURRENT_DESKTOP: 'KDE',
    XDG_SESSION_TYPE: 'wayland',
  }
  writeFileSync(join(folder, 'bus.xml'), BUS(run))
  const log = Bun.file(join(folder, 'screen.txt'))
  const bus = Bun.spawn(['dbus-daemon', `--config-file=${folder}/bus.xml`, '--nofork'], {
    env,
    stdout: 'ignore',
    stderr: 'ignore',
  })
  await there(join(run, 'bus'))
  const compositor = Bun.spawn(
    [
      'kwin_wayland',
      '--virtual',
      '--width',
      '1600',
      '--height',
      '1000',
      '--no-lockscreen',
      '--no-global-shortcuts',
      '--socket',
      'wica-test',
      ...(options.x11 ? ['--xwayland'] : []),
    ],
    { env, stdout: 'ignore', stderr: log },
  )
  await there(join(run, 'wica-test'))
  env['WAYLAND_DISPLAY'] = 'wica-test'
  const services = Bun.spawn(['python3', join(import.meta.dir, 'services.py')], {
    env,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
  })
  const lines = services.stdout.pipeThrough(new TextDecoderStream()).getReader()
  let kept = ''
  const line = async () => {
    while (!kept.includes('\n')) {
      const { value, done } = await lines.read()
      if (done) throw new Error('The services of the screen stopped')
      kept += value
    }
    const end = kept.indexOf('\n')
    const said = JSON.parse(kept.slice(0, end)) as { ok?: unknown; error?: string }
    kept = kept.slice(end + 1)
    if (said.error !== undefined) throw new Error(said.error)
    return said.ok
  }
  await line()
  let turn: Promise<unknown> = Promise.resolve()
  const ask = <T>(command: string): Promise<T> => {
    const asked = turn.then(async () => {
      services.stdin.write(`${command}\n`)
      services.stdin.flush()
      return (await line()) as T
    })
    turn = asked.catch(() => undefined)
    return asked
  }
  const more: Bun.Subprocess[] = []
  const quiet = { stdout: 'ignore', stderr: 'ignore' } as const
  return {
    home,
    env,
    async accessible() {
      more.push(
        Bun.spawn(['/usr/lib/at-spi-bus-launcher', '--launch-immediately'], { env, ...quiet }),
      )
      const asked = 'gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus'
      let address: string | undefined
      for (let tries = 0; address === undefined && tries < 100; tries++) {
        await Bun.sleep(50)
        const { stdout } = Bun.spawnSync(
          [...asked.split(' '), '--method', 'org.a11y.Bus.GetAddress'],
          { env },
        )
        address = /'([^']+)'/.exec(stdout.toString())?.[1]
      }
      if (address === undefined) throw new Error('No program can read the windows of this screen')
      more.push(
        Bun.spawn(['/usr/lib/at-spi2-registryd'], {
          env: { ...env, DBUS_SESSION_BUS_ADDRESS: address, AT_SPI_BUS_ADDRESS: address },
          ...quiet,
        }),
      )
      await Bun.sleep(300)
    },
    tray: () => ask('tray'),
    clickTray: () => ask('tray-click'),
    chooseInTray: (label) => ask(`tray-choose ${label}`),
    notifications: () => ask('notifications'),
    clickNotification: (title) => ask(`notification-click ${title}`),
    async close() {
      for (const it of [...more, services, compositor, bus]) it.kill()
      await Promise.all([services.exited, compositor.exited, bus.exited])
    },
  }
}
