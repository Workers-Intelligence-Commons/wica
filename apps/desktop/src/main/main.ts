// The application (ADR 0091): it lets the person choose their Wica, keeps the engine that runs it
// or joins this computer to it, and shows its interface in a window. It stays near the clock until
// the person quits.

import { appendFileSync, existsSync, mkdirSync, statSync, renameSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { firstSpoken } from '@workers-intelligence-commons/wica-client/api'
import {
  ONLINE,
  type PlaceFailure,
  type WicaPlace,
  wicaAt,
} from '@workers-intelligence-commons/wica-machine/programs'
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification } from 'electron'
import {
  appRequest,
  type AppRequest,
  type AppState,
  CHANNELS,
  type Chosen,
  type Application,
  type Done,
  wicaRequest,
} from '../bridge.ts'
import { choicesFile } from '../choices.ts'
import { readCommand } from '../command/command.ts'
import type { EngineConfig, OfferChange } from '../engine/port.ts'
import { say, speak, spoken } from '../language.ts'
import { desktopPaths } from '../paths.ts'
import { linkedAddress } from './addresses.ts'
import { applicationAt, installedApplications } from './applications.ts'
import { engineKeeper } from './engine.ts'
import { notifications } from './notifications.ts'
import { applicationPages, registerPages } from './pages.ts'
import { relayed, withoutAppImage } from './relay.ts'
import { HIDDEN, setStartsWithComputer } from './startup.ts'
import { trayIcon } from './tray.ts'
import { inWords, linkInWords, questionInWords } from './words.ts'
import { type Interface, type Microphone, type WicaWindow, wicaWindow } from './wica-window.ts'

/** What the answers about a Wica elsewhere are kept by. */
const addressOf = (chosen: Chosen | null) =>
  chosen?.kind === 'elsewhere' ? new URL(chosen.server).origin : null

/** Set by the build from the version of the repository. */
declare const WICA_VERSION: string

const { env } = process
withoutAppImage(env)
const home = env.HOME ?? homedir()
const paths = desktopPaths(env, home)
const built = app.getAppPath()
const from = (...path: string[]) => join(built, 'dist', ...path)
const icon = from('assets', 'icon.png')
/** What uses the applications of this computer, where the build of this system carries it. */
const driver = from('computer', process.platform === 'win32' ? 'cua-driver.exe' : 'cua-driver')

/** What was asked on the command line, after the program and, from the sources, its folder. */
const args = process.argv.slice(
  app.isPackaged ? 1 : process.argv.findIndex((it, i) => i > 0 && !it.startsWith('-')) + 1,
)
const command = readCommand(args)

const leadsTo = ({ page, server }: WicaPlace, link: string) =>
  [page, server].some((it) => new URL(it).origin === new URL(link).origin)

mkdirSync(paths.windows, { recursive: true, mode: 0o700 })
// Before anything else, so that nothing is kept elsewhere, and so that the one application that
// runs at a time is the one of these files.
app.setPath('userData', paths.windows)
app.setPath('sessionData', paths.windows)
app.setName('Wica')
// A command runs beside the application, whether or not it runs.
if (command !== null) void relayed(from('command', 'main.js'), args).then((code) => app.exit(code))
else if (!app.requestSingleInstanceLock()) app.exit(0)
// Not awaited: the application is ready only once this module has been read whole.
else void run()

async function run() {
  registerPages()

  const LOG_MAX = 1_000_000
  /** Keeps what happened in a file the person can send; it holds no word of a conversation. */
  const log = (line: string) => {
    try {
      if ((statSync(paths.log, { throwIfNoEntry: false })?.size ?? 0) > LOG_MAX)
        renameSync(paths.log, `${paths.log}.old`)
      appendFileSync(paths.log, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 })
    } catch {}
    if (!app.isPackaged) console.error(line)
  }

  const later: string[] = process.argv.filter((it) => it.startsWith('wica:'))
  let openLink = (link: string): void => {
    later.push(link)
  }
  app.on('open-url', (event, link) => {
    event.preventDefault()
    openLink(link)
  })

  const choices = await choicesFile(paths.choices)
  await app.whenReady()
  speak(firstSpoken(app.getPreferredSystemLanguages()))

  let shown: WicaWindow | null = null
  /** A link to a Wica the person has not chosen, followed once they choose it. */
  let linked: string | null = null
  /** Whether the person confirmed that everything stops. */
  let quitting = false

  const pages = applicationPages({
    opened(page) {
      if (page === 'settings') void nameApplications()
    },
    folder: from('pages'),
    preload: from('preload', 'app.cjs'),
    icon,
    closed(page) {
      // A question closed without an answer refuses this time.
      if (page === 'question')
        for (const { id } of keeper.now().questions) keeper.answer(id, 'not-now')
      // The page would ask again at once: it is told no until the person changes it.
      const asking = microphoneNow()
      if (page === 'microphone' && listeners.length > 0 && asking !== null && !quitting)
        void letListen(asking.from, false)
    },
  })

  const mayListen = (address: string): boolean | null => {
    const { microphones } = choices.now()
    return Object.hasOwn(microphones, address) ? (microphones[address] ?? null) : null
  }
  /** The microphone, for the settings and the question about it; the Wica here needs no leave. */
  function microphoneNow(): AppState['microphone'] {
    const address = addressOf(choices.now().chosen)
    return address === null ? null : { from: address, allowed: mayListen(address) }
  }
  /** The requests of the page that wait for the person. */
  const listeners: ((may: boolean) => void)[] = []
  const answerListeners = (may: boolean) => {
    for (const answer of listeners.splice(0)) answer(may)
    pages.close('microphone')
  }
  function microphoneOf(chosen: Chosen): Microphone {
    const address = addressOf(chosen)
    if (address === null) return { allowed: () => true, ask: async () => true }
    return {
      allowed: () => mayListen(address) === true,
      async ask() {
        const said = mayListen(address)
        if (said !== null) return said
        if (microphoneNow()?.from !== address) return false
        return new Promise((resolve) => {
          listeners.push(resolve)
          pages.open('microphone', { quiet: true })
        })
      },
    }
  }
  async function letListen(address: string, allow: boolean) {
    const kept = choices.set({ microphones: { ...choices.now().microphones, [address]: allow } })
    pages.tell(CHANNELS.changed, appState())
    const waited = listeners.length > 0
    answerListeners(allow)
    // What it already listens to ends with its page.
    if (!allow && !waited) shown?.reload()
    await kept
  }

  const statusLine = (): string => {
    const { status, link } = keeper.now()
    const { chosen } = choices.now()
    if (chosen === null) return say('desktop', 'statusNone')
    if (status.state === 'failed') return say('desktop', 'statusFailed')
    if (status.state !== 'running') return say('desktop', 'statusStarting')
    if (chosen.kind === 'here') return say('desktop', 'statusHere')
    const { host } = new URL(chosen.page)
    if (link.state === 'connected') return say('desktop', 'statusConnected', { host })
    if (link.state === 'connecting' || link.state === 'disconnected')
      return say('desktop', 'statusTrying', { host })
    return say('desktop', 'statusNotConnected', { host })
  }

  let applications: readonly Application[] | null = null
  const nameApplications = async () => {
    applications = await installedApplications(env, home)
    pages.tell(CHANNELS.changed, appState())
  }

  const appState = (): AppState => {
    const { status, link, offer, copy, questions } = keeper.now()
    const { chosen, startsWithComputer } = choices.now()
    const [question] = questions
    return {
      language: spoken(),
      chosen,
      status,
      link: linkInWords(link),
      computer: hostname(),
      offer,
      usesApplications: existsSync(driver),
      applications,
      startsWithComputer,
      copy,
      question: question === undefined ? null : questionInWords(question),
      linked: linked === null ? null : new URL(linked).origin,
      microphone: microphoneNow(),
      version: WICA_VERSION,
    }
  }

  /** Where the interface of the chosen Wica is now, or `null` while its address is not known. */
  function interfaceNow(): Interface | null {
    const { chosen } = choices.now()
    if (chosen === null) return null
    if (chosen.kind === 'elsewhere')
      return { chosen, page: chosen.page, server: chosen.server, launch: null }
    const { launch } = keeper.now()
    if (launch === null) return null
    const { origin } = new URL(launch)
    return { chosen, page: origin, server: origin, launch }
  }

  /** Whether the person asked to see Wica before it was ready. */
  let awaited: string | true | null = null

  /** The window of the chosen Wica, which may not show; `null` while its address is not known. */
  function wicaNow(): WicaWindow | null {
    const at = interfaceNow()
    if (at === null) return null
    shown ??= wicaWindow({
      at,
      preload: from('preload', 'wica.cjs'),
      icon,
      microphone: microphoneOf(at.chosen),
      closed() {
        answerListeners(false)
        void tellItStays()
      },
    })
    return shown
  }

  const told = await notifications({
    icon,
    told: paths.told,
    inFront: () => shown?.isInFront() === true,
    open: (path) => openWica(path),
  })
  /** What came while this computer was away or off is told, or taken back, once it is connected. */
  async function catchUp(machineId: string) {
    const waiting = await wicaNow()?.waiting(machineId)
    if (waiting != null && keeper.now().machineId === machineId) told.caughtUp(waiting)
  }

  function openWica(path?: string) {
    const { chosen } = choices.now()
    if (chosen === null) return pages.open('choose')
    if (keeper.now().status.state === 'failed') return pages.open('settings')
    const wica = wicaNow()
    if (wica === null) {
      awaited = path ?? true
      return
    }
    awaited = null
    wica.show(path)
  }

  async function tellItStays() {
    if (quitting || choices.now().toldItStays || choices.now().chosen === null) return
    await choices.set({ toldItStays: true })
    if (Notification.isSupported())
      new Notification({
        title: say('desktop', 'staysTitle'),
        body: say('desktop', 'staysText'),
        icon,
      }).show()
  }

  const keeper = engineKeeper({
    program: from('engine', 'main.js'),
    log,
    changed(state, message) {
      tray.say(statusLine())
      pages.tell(CHANNELS.changed, appState())
      if (message?.t === 'question') pages.open('question', { quiet: true })
      if (state.questions.length === 0) pages.close('question')
      if (message?.t === 'ready') {
        const at = interfaceNow()
        if (at !== null) {
          if (at.chosen.kind === 'here') void choices.set({ port: Number(new URL(at.server).port) })
          shown?.moved(at)
        }
        if (awaited !== null) openWica(awaited === true ? undefined : awaited)
      }
      if (message?.t === 'notify') told.take(message.message)
      if (message?.t === 'link' && message.link.state === 'connected' && message.machineId) {
        shown?.connected()
        void catchUp(message.machineId)
      }
      if (message?.t === 'failed' && !startedHidden) pages.open('settings')
      // The person approves this computer in Wica itself, where they are signed in.
      if (message?.t === 'link' && message.link.state === 'code') {
        openWica()
        shown?.go(message.link.url)
      }
    },
  })
  const tray = trayIcon({
    icon,
    open: () => openWica(),
    settings: () => pages.open('settings'),
    quit: () => askToQuit(),
  })

  function engineConfig(chosen: Chosen): EngineConfig {
    const kept = ['XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'WICA_INTERFACE_URL']
    return {
      wica:
        chosen.kind === 'here'
          ? { kind: 'here', port: choices.now().port }
          : { kind: 'elsewhere', url: chosen.server },
      home,
      env: Object.fromEntries(kept.map((name) => [name, env[name]])),
      keychain: env.WICA_KEYCHAIN !== 'file',
      computerDriver: existsSync(driver)
        ? {
            program: driver,
            // The windows of Wica are where the person answers their agents.
            notThese: [process.pid],
            session: { ...env, HOME: home },
          }
        : null,
      files: {
        migrations: from('migrations'),
        web: from('web'),
        // It reads its own program, and Node refuses it every other file, process and thread.
        scripts: [
          process.execPath,
          '--permission',
          `--allow-fs-read=${from('engine')}`,
          from('engine', 'script-process.js'),
        ],
      },
    }
  }

  async function choose(chosen: Chosen) {
    const before = choices.now().chosen
    if (JSON.stringify(before) !== JSON.stringify(chosen)) {
      shown?.close()
      shown = null
      told.clear()
    }
    await choices.set({ chosen })
    await setStartsWithComputer(choices.now().startsWithComputer, home)
    await keeper.run(() => engineConfig(chosen))
    openWica()
    const link = linked
    linked = null
    if (link !== null && chosen.kind === 'elsewhere' && leadsTo(chosen, link)) shown?.go(link)
    pages.close('choose')
  }

  const PLACE_PROBLEMS = {
    'not-an-address': 'notAnAddress',
    unreachable: 'unreachable',
    'not-wica': 'notWica',
  } as const satisfies Readonly<Record<PlaceFailure, string>>
  const NOTHING: Done = { problem: null }
  const changed = async (change: OfferChange): Promise<Done> => {
    const problem = await keeper.change(change)
    return { problem: problem === null ? null : inWords(problem) }
  }

  async function chooseAt(address: string): Promise<Done> {
    const found = await wicaAt(address, (url, init) => fetch(url, init))
    if (!found.ok) return { problem: say('desktop', PLACE_PROBLEMS[found.failure]) }
    await choose({ kind: 'elsewhere', ...found.value })
    return NOTHING
  }

  async function useComputer(
    request: Extract<
      AppRequest,
      { do: 'use-computer' | 'allow-application' | 'refuse-application' }
    >,
  ): Promise<Done> {
    const now = keeper.now().offer?.computer ?? { use: 'none', apps: [] }
    const apps = now.apps.filter((id) => !('id' in request) || id !== request.id)
    const computer =
      request.do === 'use-computer'
        ? { ...now, use: request.use }
        : { ...now, apps: request.do === 'allow-application' ? [...apps, request.id] : apps }
    return changed({ kind: 'computer', computer })
  }

  async function act(request: AppRequest, window: BrowserWindow | null): Promise<Done> {
    switch (request.do) {
      case 'choose-online':
        return chooseAt(ONLINE.server)
      case 'choose-here':
        await choose({ kind: 'here' })
        return NOTHING
      case 'choose-address':
        return chooseAt(request.address)
      case 'open-wica':
        pages.close('choose')
        openWica()
        return NOTHING
      case 'show-choice':
        pages.open('choose')
        return NOTHING
      case 'start-with-computer':
        await setStartsWithComputer(request.on, home)
        await choices.set({ startsWithComputer: request.on })
        pages.tell(CHANNELS.changed, appState())
        return NOTHING
      case 'pair':
        keeper.pair()
        return NOTHING
      case 'open-folder': {
        const properties: Electron.OpenDialogOptions['properties'] = [
          'openDirectory',
          'createDirectory',
        ]
        const picked = await (window
          ? dialog.showOpenDialog(window, { properties })
          : dialog.showOpenDialog({ properties }))
        const path = picked.filePaths[0]
        if (picked.canceled || path === undefined) return NOTHING
        return changed({ kind: 'open-folder', path, write: request.write })
      }
      case 'close-folder':
        return changed({ kind: 'close-folder', path: request.path })
      case 'shell':
        return changed({ kind: 'shell', open: request.open })
      case 'allow-application':
        // Only one Wica found itself: a page names none.
        if (!applications?.some(({ id }) => id === request.id))
          return { problem: say('desktop', 'applicationGone') }
        return useComputer(request)
      case 'use-computer':
      case 'refuse-application':
        return useComputer(request)
      case 'pick-application': {
        const picked = await dialog.showOpenDialog({ properties: ['openFile'] })
        const path = picked.filePaths[0]
        if (picked.canceled || path === undefined) return NOTHING
        const id = await applicationAt(path)
        return id === null
          ? { problem: say('desktop', 'notAnApplication') }
          : useComputer({ do: 'allow-application', id })
      }
      case 'answer':
        keeper.answer(request.id, request.answer)
        return NOTHING
      case 'microphone':
        // An answer is about the Wica it named, which may have changed since.
        if (microphoneNow()?.from === request.from) await letListen(request.from, request.allow)
        return NOTHING
      case 'quit':
        pages.close('quit')
        if (request.yes) await quit()
        return NOTHING
    }
  }

  ipcMain.handle(CHANNELS.state, (event) => (pages.asks(event) ? appState() : null))
  ipcMain.handle(CHANNELS.app, async (event, value: unknown): Promise<Done> => {
    const request = pages.asks(event) ? appRequest(value) : null
    if (request === null) return { problem: say('desktop', 'cannotDo') }
    return act(request, BrowserWindow.fromWebContents(event.sender))
  })
  ipcMain.handle(CHANNELS.wica, (event, value: unknown) => {
    const request = shown?.asks(event) ? wicaRequest(value) : null
    if (request?.do === 'show-settings') pages.open('settings')
    return request?.do === 'computer' ? keeper.now().machineId : null
  })

  function askToQuit() {
    // Nothing runs before the first choice: nothing is lost.
    if (choices.now().chosen === null) return void quit()
    pages.open('quit')
  }

  async function quit() {
    if (quitting) return
    quitting = true
    told.clear()
    await keeper.stop()
    app.exit(0)
  }

  openLink = (link) => {
    const to = linkedAddress(link)
    if (to === null) return openWica()
    const at = interfaceNow()
    if (at !== null && leadsTo(at, to)) {
      openWica()
      return shown?.go(to)
    }
    linked = to
    pages.tell(CHANNELS.changed, appState())
    pages.open('choose')
  }

  const startedHidden = process.argv.includes(HIDDEN)
  app.on('second-instance', (_event, argv) => {
    const link = argv.find((it) => it.startsWith('wica:'))
    if (link !== undefined) openLink(link)
    else if (!argv.includes(HIDDEN)) openWica()
  })
  app.on('activate', () => openWica())
  // Wica stays near the clock when its last window closes.
  app.on('window-all-closed', () => undefined)
  app.on('before-quit', (event) => {
    if (quitting) return
    event.preventDefault()
    askToQuit()
  })
  // The session ends, or a terminal stops it: nobody is there to answer.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => void quit())

  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
      : null,
  )
  tray.say(statusLine())

  const { chosen } = choices.now()
  if (chosen !== null) void keeper.run(() => engineConfig(chosen))
  for (const link of later) openLink(link)
  if (!startedHidden && later.length === 0) openWica()
}
