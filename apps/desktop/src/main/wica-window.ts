// The window of the Wica the person chose: its interface as a browser shows it, with no access to
// this computer beyond what `bridge.ts` lists (ADR 0092). Each Wica has a session of its own, so
// none reads what another left.

import { networkInterfaces } from 'node:os'
import { BrowserWindow, powerMonitor, session, type Session, shell } from 'electron'
import { apiPaths, type NotificationSettings } from '@workers-intelligence-commons/wica-client/api'
import { CHANNELS, type Chosen } from '../bridge.ts'
import { goesTo, mayReach, type Network, originsOf } from './addresses.ts'

/** Where the interface is, and the session that keeps its cookies. */
export type Interface = {
  readonly chosen: Chosen
  /** Its address; the one on this computer has another when its port was taken. */
  readonly page: string
  readonly server: string
  /** The address that signs the person in at the first page; absent, they sign in themselves. */
  readonly launch: string | null
}

const partitionOf = ({ chosen, server }: Interface) =>
  chosen.kind === 'here' ? 'persist:here' : `persist:${new URL(server).host}`

/** What a page of a Wica may use of the browser: to copy, and to fill the screen. */
const PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen'])

/** Whether this Wica may use the microphone, to dictate. */
export type Microphone = {
  readonly allowed: () => boolean
  /** Asks the person, unless they answered before. */
  readonly ask: () => Promise<boolean>
}

/** A person who touched nothing for this long is not in front of the window. */
const AWAY_SECONDS = 60

export type WicaWindow = {
  /** Shows the window, at `path` of the interface when one is given. */
  readonly show: (path?: string) => void
  /** Shows `url`, an address of this Wica. */
  readonly go: (url: string) => void
  /** Closes the window, whatever its place. */
  readonly close: () => void
  readonly isOpen: () => boolean
  /** Whether the person works in this window now. */
  readonly isInFront: () => boolean
  /** What still waits for the person here, as this Wica says it; `null` when it does not say. */
  readonly waiting: (computer: string) => Promise<readonly string[] | null>
  /** Reads the page again after the Wica on this computer started at another address. */
  readonly moved: (next: Interface) => void
  /** Whether `event` comes from a page of this Wica, not from one it led to. */
  readonly asks: (event: Electron.IpcMainInvokeEvent) => boolean
  /** Tells the page that this computer is connected to its Wica. */
  readonly connected: () => void
  /** Reads the page again, which ends what it was using. */
  readonly reload: () => void
  readonly session: Session
}

/** One at a time, so that a page cannot fill the person's browser. */
const EVERY_MS = 500
let lastOpened = 0
const outside = (url: string) => {
  if (!/^(https?|mailto):/i.test(url) || Date.now() - lastOpened < EVERY_MS) return
  lastOpened = Date.now()
  void shell.openExternal(url)
}

export function wicaWindow(options: {
  readonly at: Interface
  readonly preload: string
  readonly icon: string
  readonly microphone: Microphone
  readonly closed: () => void
}): WicaWindow {
  let at = options.at
  let window: BrowserWindow | null = null
  const kept = session.fromPartition(partitionOf(at))
  const isWicas = (url: string) =>
    originsOf(at).includes(URL.canParse(url) ? new URL(url).origin : '')
  kept.setPermissionRequestHandler((_contents, permission, answer, details) => {
    if (!isWicas(details.requestingUrl)) return answer(false)
    if (permission !== 'media') return answer(PERMISSIONS.has(permission))
    const asked = ('mediaTypes' in details && details.mediaTypes) || []
    if (!details.isMainFrame || asked.length === 0 || asked.some((it) => it !== 'audio'))
      return answer(false)
    options.microphone.ask().then(answer, () => answer(false))
  })
  kept.setPermissionCheckHandler((_contents, permission, origin, details) => {
    if (!isWicas(origin)) return false
    return permission === 'media'
      ? details.isMainFrame && details.mediaType === 'audio' && options.microphone.allowed()
      : PERMISSIONS.has(permission)
  })
  // Nothing a page elsewhere loads reaches a program of this computer, such as its own Wica.
  const network: Network = {
    addressesOf: async (host) =>
      (await kept.resolveHost(host).catch(() => null))?.endpoints.map((it) => it.address) ?? [],
    own: () =>
      Object.values(networkInterfaces()).flatMap((it) => it?.map(({ address }) => address) ?? []),
  }
  kept.webRequest.onBeforeRequest((details, answer) => {
    mayReach(at, details.url, network).then(
      (may) => answer({ cancel: !may }),
      () => answer({ cancel: true }),
    )
  })

  /** What this Wica answers the person signed in here at `path`. */
  async function read(path: string): Promise<unknown> {
    const answer = await kept.fetch(new URL(path, at.server).href)
    return answer.ok ? answer.json() : null
  }

  /** Whether the page shown is one of this Wica, rather than one that signs the person in. */
  const onWica = () => window !== null && isWicas(window.webContents.getURL())

  function open(url: string) {
    const made = new BrowserWindow({
      width: 1360,
      height: 880,
      minWidth: 360,
      minHeight: 480,
      title: 'Wica',
      icon: options.icon,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        session: kept,
        preload: options.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: true,
      },
    })
    window = made
    const { webContents } = made
    webContents.on('will-navigate', (event) => {
      const where = goesTo(at, { from: webContents.getURL(), to: event.url })
      if (where === 'here') return
      event.preventDefault()
      if (where === 'browser') outside(event.url)
    })
    webContents.setWindowOpenHandler(({ url: to }) => {
      if (isWicas(to)) void webContents.loadURL(to)
      else outside(to)
      return { action: 'deny' }
    })
    made.once('ready-to-show', () => {
      if (!made.isDestroyed()) made.show()
    })
    let again: ReturnType<typeof setTimeout> | undefined
    // The Wica may be out of reach: the page is asked for again until it comes.
    webContents.on('did-fail-load', (_event, code, _words, failed, mainFrame) => {
      const ABORTED = -3
      if (!mainFrame || code === ABORTED) return
      if (!made.isVisible()) made.show()
      // A page may lead to an address that never opens: the application opens only those of Wica.
      if (!isWicas(failed)) return
      again = setTimeout(() => {
        if (!made.isDestroyed()) void webContents.loadURL(failed).catch(() => undefined)
      }, 2000)
    })
    webContents.on('did-navigate', () => clearTimeout(again))
    made.on('closed', () => {
      if (window === made) window = null
      options.closed()
    })
    void webContents.loadURL(url).catch(() => undefined)
  }

  const addressOf = (path: string) => `${at.page.replace(/\/+$/, '')}${path}`
  function reveal() {
    if (window?.isMinimized()) window.restore()
    window?.show()
    window?.focus()
  }

  return {
    show(path) {
      if (window === null) {
        open(at.launch ?? addressOf(path ?? '/'))
        // The address that signs in leads to the hall: the place asked for comes after it.
        if (at.launch !== null && path !== undefined)
          window!.webContents.once('did-finish-load', () => {
            void window?.webContents.loadURL(addressOf(path)).catch(() => undefined)
          })
        return
      }
      if (path !== undefined)
        void window.webContents.loadURL(addressOf(path)).catch(() => undefined)
      reveal()
    },
    go(url) {
      if (!isWicas(url)) return
      if (window === null) open(url)
      else {
        void window.webContents.loadURL(url).catch(() => undefined)
        reveal()
      }
    },
    close: () => window?.destroy(),
    isOpen: () => window !== null,
    isInFront: () =>
      window?.isFocused() === true && powerMonitor.getSystemIdleTime() < AWAY_SECONDS,
    async waiting(computer) {
      try {
        const settings = (await read(apiPaths.notifications())) as NotificationSettings | null
        const here = settings?.targets.find(
          (it) => it.channel === 'computer' && it.endpoint === computer,
        )
        if (here?.channel !== 'computer' || here.off) return null
        const said = (await read(apiPaths.notificationsWaiting())) as { waiting?: unknown } | null
        return Array.isArray(said?.waiting)
          ? said.waiting.filter((it): it is string => typeof it === 'string')
          : null
      } catch {
        // Signed out, or a Wica that answers something else.
        return null
      }
    },
    moved(next) {
      const before = at
      at = next
      if (window === null || before.page === next.page) return
      if (next.launch !== null) void window.webContents.loadURL(next.launch).catch(() => undefined)
    },
    asks: (event) =>
      window !== null &&
      event.sender === window.webContents &&
      event.senderFrame !== null &&
      event.senderFrame === event.sender.mainFrame &&
      onWica() &&
      isWicas(event.senderFrame.url),
    connected() {
      if (onWica()) window?.webContents.send(CHANNELS.connected)
    },
    reload: () => window?.webContents.reload(),
    session: kept,
  }
}
