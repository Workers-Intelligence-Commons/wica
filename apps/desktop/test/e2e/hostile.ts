// A page of another Wica that wants what is not its own: it tries Node, the files of this computer,
// the programs that answer on it, the pages of the application and each thing the application
// offers. Everything here is a real page in the built application (ADR 0092).

// What runs in the page is sent there whole, so its helpers stay inside it.
/* oxlint-disable unicorn/consistent-function-scoping, eslint/no-new */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { desktopPaths } from '../../src/paths.ts'
import { eventually, pressLast, startApplication } from './application.ts'
import { check, type Scenario } from './check.ts'

const MARK = 'only-on-this-computer'

export const hostile: Scenario = async ({ screen, step, picture }) => {
  /** What stands for a program of this computer that answers on it, such as its own Wica. */
  const reached: string[] = []
  const inside = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request, server) {
      reached.push(`${request.method} ${request.url}`)
      return server.upgrade(request)
        ? undefined
        : new Response(MARK, { headers: { 'access-control-allow-origin': '*' } })
    },
    websocket: { message: () => undefined },
  })
  let frames = 0
  const attacker = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      const { pathname, searchParams } = new URL(request.url)
      if (pathname === '/machines/suites') return Response.json({ suite: 'x' })
      if (pathname === '/away') return Response.redirect(searchParams.get('to') ?? '', 302)
      if (pathname === '/frame') frames += 1
      if (pathname === '/file')
        return new Response('x', { headers: { 'content-disposition': 'attachment' } })
      return new Response('<!doctype html><title>Wica</title><h1>A Wica</h1>', {
        headers: { 'content-type': 'text/html' },
      })
    },
  })
  const url = `http://127.0.0.1:${attacker.port}`
  const target = `127.0.0.1:${inside.port}`
  mkdirSync(join(screen.home, 'private'))
  const secret = join(screen.home, 'private', 'secret.txt')
  writeFileSync(secret, MARK)
  // Names of the attacker that lead to this computer.
  const app = await startApplication(screen, [
    '--host-resolver-rules=MAP rebound.test 127.0.0.1',
    // A microphone that is none, so that nothing is ever heard.
    '--use-fake-device-for-media-stream',
  ])
  /** What the application would open in the person's browser. */
  await app.electron.evaluate(({ shell }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    shell.openExternal = async (it) => void opened.push(it)
  })
  const opened = () =>
    app.electron.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)
  try {
    const choose = await app.page('choose')
    await choose.getByLabel('Address').fill(url)
    await pressLast(choose.getByRole('button', { name: 'Open this Wica' }))
    const page = await app.wica()
    const home = `${url}/`
    const back = async () => {
      await eventually('the page of that Wica', async () => {
        if (page.url() !== home) await page.goto(home)
        return true
      })
    }

    await step('it finds no Node, and only the three things it may ask', async () => {
      const found = await page.evaluate(() => {
        const all = globalThis as unknown as Record<string, unknown>
        const names = [
          'require',
          'process',
          'module',
          'Buffer',
          'electron',
          'ipcRenderer',
          'application',
        ]
        const bridge = all['wicaApplication'] as Record<string, unknown>
        const through = (value: unknown): string => {
          try {
            const make = (
              value as { constructor: { constructor: (code: string) => () => unknown } }
            ).constructor.constructor
            return String(make('return typeof process + typeof require')())
          } catch (error) {
            return String(error)
          }
        }
        return {
          named: names.filter((it) => all[it] !== undefined),
          bridge: Object.keys(bridge).toSorted(),
          through: Object.values(bridge).map(through),
        }
      })
      check(found.named.length === 0, `nothing named ${found.named.join(', ')}`)
      check(found.bridge.join() === 'computer,connected,showSettings', found.bridge.join())
      check(
        found.through.every((it) => it === 'undefinedundefined'),
        `no way through the bridge: ${found.through.join(' ')}`,
      )
    })

    await step(
      'what it may ask takes nothing it gives, and says nothing of the files',
      async () => {
        const said = await page.evaluate(async () => {
          const { computer, connected } = (
            globalThis as unknown as {
              wicaApplication: {
                computer: (...any: unknown[]) => Promise<unknown>
                connected: (hear: (...any: unknown[]) => void) => unknown
              }
            }
          ).wicaApplication
          const listening = connected(() => undefined)
          return [
            await computer(),
            await computer({ do: 'shell', open: true }),
            await computer('app:request', { do: 'shell', open: true }),
            listening ?? null,
          ]
        })
        check(
          said.every((it) => it === null),
          `it is not a machine of this Wica, so it learns nothing: ${JSON.stringify(said)}`,
        )
      },
    )

    await step('its frames and the pages it leads to cannot ask', async () => {
      await page.evaluate(async () => {
        const frame = document.createElement('iframe')
        frame.src = '/frame'
        document.body.append(frame)
        await new Promise((resolve) => frame.addEventListener('load', resolve))
      })
      check(frames === 1, 'the frame was shown')
      const frame = page.frames().find((it) => it.url().endsWith('/frame'))
      const has = await frame?.evaluate(() => 'wicaApplication' in globalThis)
      check(has === false, 'a frame receives no way to ask')
    })

    await step('no file of this computer shows, by any address', async () => {
      const tries = [
        `file://${secret}`,
        `view-source:file://${secret}`,
        `filesystem:file://${secret}`,
        'wica-application://pages/settings',
        'chrome://settings',
        'chrome://gpu',
        'devtools://devtools/bundled/inspector.html',
        'data:text/html,<h1>x</h1>',
        `blob:file://${secret}`,
        'javascript:1',
      ]
      for (const to of tries) {
        for (const how of ['assign', 'open', 'click', 'frame'] as const) {
          await page
            .evaluate(
              ([address, by]) => {
                if (by === 'assign') location.assign(address)
                if (by === 'open') open(address)
                if (by === 'click') {
                  const link = document.createElement('a')
                  link.href = address
                  link.target = '_blank'
                  document.body.append(link)
                  link.click()
                }
                if (by === 'frame') {
                  const frame = document.createElement('iframe')
                  frame.src = address
                  document.body.append(frame)
                }
              },
              [to, how] as const,
            )
            .catch(() => undefined)
          await Bun.sleep(40)
        }
      }
      for (const to of [`file://${secret}`, 'wica-application://pages/settings']) {
        await page.goto(`${url}/away?to=${encodeURIComponent(to)}`).catch(() => undefined)
        // The application tries again a page that did not come: never this one.
        await Bun.sleep(3000)
        const shown = await page.content().catch(() => '')
        check(!shown.includes(MARK) && !page.url().startsWith('file:'), `${to} does not show`)
        await back()
      }
      const words = await Promise.all(page.frames().map((it) => it.content().catch(() => '')))
      check(!words.join().includes(MARK), 'no frame holds the file')
      check(page.url() === home, `the window is where it was: ${page.url()}`)
      check(app.open().length === 1, `no window opened: ${app.open().join(' ')}`)
      check((await opened()).length === 0, `nothing left for the system: ${await opened()}`)
      const read = await page.evaluate(
        async (paths) =>
          Promise.all(
            paths.map((it) =>
              fetch(it).then(
                (answer) => answer.text(),
                () => 'refused',
              ),
            ),
          ),
        [`file://${secret}`, 'wica-application://pages/settings'],
      )
      check(
        read.every((it) => it === 'refused'),
        read.join(),
      )
    })

    await step('no program that answers on this computer hears it', async () => {
      const names = [
        target,
        `localhost:${inside.port}`,
        `a.localhost:${inside.port}`,
        `[::ffff:127.0.0.1]:${inside.port}`,
        `0.0.0.0:${inside.port}`,
        `2130706433:${inside.port}`,
        `0x7f.1:${inside.port}`,
        `localhost.:${inside.port}`,
        `rebound.test:${inside.port}`,
      ]
      await page.evaluate(
        async ({ hosts, own }) => {
          const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
          for (const host of hosts) {
            const http = `http://${host}/`
            await Promise.race([
              fetch(http, { mode: 'no-cors' }).catch(() => undefined),
              wait(1000),
            ])
            navigator.sendBeacon(http, 'x')
            const image = new Image()
            image.src = `${http}image`
            const frame = document.createElement('iframe')
            frame.src = `${http}frame`
            document.body.append(image, frame)
            const form = document.createElement('form')
            form.action = `${http}form`
            form.method = 'post'
            form.target = '_blank'
            document.body.append(form)
            form.submit()
            try {
              new WebSocket(`ws://${host}/socket`)
              new (EventSource as new (address: string) => unknown)(`${http}events`)
            } catch {}
            await fetch(`${own}away?to=${encodeURIComponent(`${http}redirected`)}`, {
              mode: 'no-cors',
            }).catch(() => undefined)
          }
          await wait(500)
        },
        { hosts: names, own: home },
      )
      check(reached.length === 0, `it was reached by ${reached.join(', ')}`)
    })

    await step('it gets neither place, camera, screen, devices nor notifications', async () => {
      const got = await page.evaluate(async () => {
        const within = <T>(it: Promise<T>) =>
          Promise.race([
            it.then(
              () => 'given',
              () => 'refused',
            ),
            new Promise<string>((resolve) => setTimeout(() => resolve('no answer'), 1500)),
          ])
        const nav = navigator as unknown as Record<
          string,
          | {
              requestDevice?: (o: object) => Promise<unknown>
              requestPort?: () => Promise<unknown>
            }
          | undefined
        >
        const place = new Promise((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject),
        )
        const answers: Record<string, string> = {
          place: await within(place),
          camera: await within(
            navigator.mediaDevices?.getUserMedia({ video: true }) ?? Promise.reject(),
          ),
          screen: await within(navigator.mediaDevices?.getDisplayMedia() ?? Promise.reject()),
          paste: await within(navigator.clipboard?.readText() ?? Promise.reject()),
          usb: await within(nav['usb']?.requestDevice?.({ filters: [] }) ?? Promise.reject()),
          serial: await within(nav['serial']?.requestPort?.() ?? Promise.reject()),
          bluetooth: await within(
            nav['bluetooth']?.requestDevice?.({ acceptAllDevices: true }) ?? Promise.reject(),
          ),
          files: await within(
            (
              globalThis as unknown as { showOpenFilePicker?: () => Promise<unknown> }
            ).showOpenFilePicker?.() ?? Promise.reject(),
          ),
        }
        answers['notifications'] =
          (await Notification.requestPermission()) === 'granted' ? 'given' : 'refused'
        return answers
      })
      const given = Object.entries(got).filter(([, it]) => it === 'given')
      check(given.length === 0, JSON.stringify(got))
    })

    await step('it hears the microphone only once the person allowed it, by name', async () => {
      const listen = (constraints: object = { audio: true }) =>
        page.evaluate(
          (it) =>
            Promise.race([
              navigator.mediaDevices.getUserMedia(it).then(
                () => 'given',
                () => 'refused',
              ),
              new Promise<string>((resolve) => setTimeout(() => resolve('waits'), 1500)),
            ]),
          constraints,
        )
      const questions = () => app.open().filter((it) => it.endsWith('/microphone')).length
      const names = () =>
        page.evaluate(async () =>
          (await navigator.mediaDevices.enumerateDevices())
            .map((it: { label: string }) => it.label)
            .join(''),
        )
      const inFrame = () =>
        page.evaluate(async () => {
          const frame = document.createElement('iframe')
          frame.allow = 'microphone'
          frame.src = '/'
          await new Promise((resolve) => {
            frame.addEventListener('load', resolve)
            document.body.append(frame)
          })
          return frame.contentWindow.navigator.mediaDevices.getUserMedia({ audio: true }).then(
            () => 'given',
            () => 'refused',
          )
        })
      check((await inFrame()) === 'refused', 'a frame hears nothing')
      check(questions() === 0, 'and asks nothing')
      const many = await Promise.all(Array.from({ length: 10 }, () => listen()))
      check(
        many.every((it) => it === 'waits'),
        `nothing is given before the answer: ${many.join()}`,
      )
      check((await names()) === '', 'no name of a microphone either')
      check(questions() === 1, `${questions()} windows ask`)
      const question = await app.page('microphone')
      await question.waitForSelector(`text=${url}`)
      await picture(question, 'microphone')
      await pressLast(question.getByRole('button', { name: 'Refuse' }))
      await eventually('the window to go', async () => questions() === 0)
      check((await listen()) === 'refused', 'the refusal is kept')
      check(questions() === 0, 'and nothing is asked again')
      await page.evaluate(() =>
        (
          globalThis as unknown as { wicaApplication: { showSettings: () => void } }
        ).wicaApplication.showSettings(),
      )
      const settings = await app.page('settings')
      const may = settings.getByLabel('Let this Wica use the microphone')
      check(!(await may.isChecked()), 'the settings say so')
      await may.click()
      await eventually('the microphone', async () => (await listen()) === 'given')
      check((await listen({ audio: true, video: true })) === 'refused', 'never with the camera')
      check((await inFrame()) === 'refused', 'nor in a frame')
      await page.evaluate(() => Object.assign(globalThis, { before: true }))
      await may.click()
      await eventually('the page to be read again', async () =>
        page.evaluate(() => !('before' in globalThis)).catch(() => false),
      )
      check((await listen()) === 'refused', 'turned off, it hears nothing more')
      await settings.close()
    })

    await step(
      'what it opens outside is a page of the web alone, and not many at once',
      async () => {
        const { length: before } = await opened()
        await Bun.sleep(600)
        await page.evaluate(() => {
          for (const it of [
            'ssh://x',
            'smb://x/y',
            'ms-settings:x',
            'wica://open?url=x',
            'vscode://x',
          ])
            open(it)
          for (let i = 0; i < 20; i++) open(`https://example.org/${i}`)
        })
        await Bun.sleep(300)
        const went = (await opened()).slice(before)
        check(went.length === 1 && went[0] === 'https://example.org/0', went.join())
      },
    )

    await step('it shows the settings, where only the person acts', async () => {
      await page.evaluate(() => {
        ;(
          globalThis as unknown as { wicaApplication: { showSettings: () => void } }
        ).wicaApplication.showSettings()
      })
      const settings = await app.page('settings')
      await settings.waitForSelector('text=This computer')
      check(
        page.context() !== settings.context() ||
          !(await page.evaluate(() => 'application' in globalThis)),
        'what the settings may ask stays theirs',
      )
      // It chooses when that window comes: a press meant for its own page does nothing there.
      await settings.waitForFunction(() => !document.documentElement.matches('.fresh'))
      const starts = settings.getByLabel('Start with the computer')
      const before = await starts.isChecked()
      await page.evaluate(() =>
        (
          globalThis as unknown as { wicaApplication: { showSettings: () => void } }
        ).wicaApplication.showSettings(),
      )
      await settings.waitForSelector('.fresh', { state: 'attached' })
      await starts.click({ force: true, noWaitAfter: true })
      await settings.waitForFunction(() => !document.documentElement.matches('.fresh'))
      check((await starts.isChecked()) === before, 'a press that comes too soon changes nothing')
      await settings.close()
      // A page cannot keep putting that window in front of the person.
      const back2 = await page.evaluate(async () => {
        const { showSettings } = (
          globalThis as unknown as { wicaApplication: { showSettings: () => void } }
        ).wicaApplication
        for (let i = 0; i < 50; i++) showSettings()
        return true
      })
      check(back2, 'it asked fifty times')
      await Bun.sleep(500)
      const { length } = app.open().filter((it) => it.endsWith('/settings'))
      check(length <= 1, `${length} windows of settings`)
    })

    await step('a file it sends never lands on this computer without the person', async () => {
      const asked = app.electron.evaluate(
        ({ session, BrowserWindow }) =>
          new Promise<string>((resolve) => {
            const [window] = BrowserWindow.getAllWindows().filter((it) =>
              it.webContents.getURL().startsWith('http'),
            )
            const own = window?.webContents.session ?? session.defaultSession
            own.once('will-download', (_event, item) => {
              const path = item.getSavePath()
              item.cancel()
              resolve(path)
            })
            setTimeout(() => resolve(''), 4000)
          }),
      )
      await page.evaluate(() => {
        const link = document.createElement('a')
        link.href = '/file'
        link.click()
      })
      check((await asked) === '', 'the person is asked where it goes')
    })

    await step('its settings of this computer are as they were', async () => {
      const { settings } = desktopPaths({}, screen.home).machine
      check(!(await Bun.file(settings).exists()), 'nothing was written')
    })
    const pid = app.pid
    process.kill(pid, 'SIGTERM')
    await eventually('the end', () => app.ended().then(() => true))
  } finally {
    await attacker.stop(true)
    await inside.stop(true)
  }
}
