// The windows of the application's own pages. They are served from inside the application at an
// address no page of a Wica can open, because it exists in their session alone.

import { readFile } from 'node:fs/promises'
import { join, normalize, sep } from 'node:path'
import { BrowserWindow, protocol, session } from 'electron'
import { getMimeType } from 'hono/utils/mime'
import { CHANNELS } from '../bridge.ts'
import { say } from '../language.ts'

const SCHEME = 'wica-application'
const ORIGIN = `${SCHEME}://pages`
const PARTITION = 'application'

/** Call it before the application is ready. */
export const registerPages = () =>
  protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true } },
  ])

export type PageName = 'choose' | 'settings' | 'question' | 'microphone' | 'quit'

const SIZES: Readonly<Record<PageName, { width: number; height: number }>> = {
  choose: { width: 1080, height: 760 },
  settings: { width: 820, height: 780 },
  question: { width: 640, height: 560 },
  microphone: { width: 640, height: 480 },
  quit: { width: 560, height: 400 },
}
const titleOf = (page: PageName): string => {
  switch (page) {
    case 'choose':
      return 'Wica'
    case 'settings':
      return say('desktop', 'settings')
    case 'question':
      return say('desktop', 'asksTitle')
    case 'microphone':
      return say('desktop', 'microphoneTitle')
    case 'quit':
      return say('desktop', 'quitTitle')
  }
}

const POLICY =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

export type Pages = {
  readonly open: (page: PageName, options?: { readonly quiet?: boolean }) => void
  readonly close: (page: PageName) => void
  readonly isOpen: (page: PageName) => boolean
  /** Whether `event` comes from a page of the application itself. */
  readonly asks: (event: Electron.IpcMainInvokeEvent) => boolean
  readonly tell: (channel: string, value: unknown) => void
}

export function applicationPages(options: {
  readonly folder: string
  readonly preload: string
  readonly icon: string
  /** Hears that a window opens. */
  readonly opened: (page: PageName) => void
  /** Hears that a window went, whoever closed it. */
  readonly closed: (page: PageName) => void
}): Pages {
  const folder = normalize(options.folder) + sep
  const own = session.fromPartition(PARTITION)
  own.protocol.handle(SCHEME, async (request) => {
    const { pathname } = new URL(request.url)
    const wanted = normalize(join(folder, decodeURIComponent(pathname)))
    const path =
      wanted.startsWith(folder) && /[.]\w+$/.test(wanted) ? wanted : `${folder}index.html`
    const body = await readFile(path).catch(() => null)
    return body === null
      ? new Response('Not found', { status: 404 })
      : new Response(body, {
          headers: {
            'content-type': getMimeType(path) ?? 'application/octet-stream',
            'content-security-policy': POLICY,
          },
        })
  })
  own.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
  const windows = new Map<PageName, BrowserWindow>()

  return {
    open(page, { quiet = false } = {}) {
      const open = windows.get(page)
      if (open !== undefined) {
        if (!quiet) {
          open.show()
          open.focus()
          open.webContents.send(CHANNELS.shown)
        }
        return
      }
      const window = new BrowserWindow({
        ...SIZES[page],
        minWidth: 360,
        minHeight: 320,
        title: titleOf(page),
        icon: options.icon,
        show: false,
        autoHideMenuBar: true,
        webPreferences: {
          partition: PARTITION,
          preload: options.preload,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      })
      windows.set(page, window)
      options.opened(page)
      window.webContents.on('will-navigate', (event) => event.preventDefault())
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      // A question comes while the person works elsewhere: it never takes what they type.
      window.once('ready-to-show', () => {
        if (window.isDestroyed()) return
        if (quiet) {
          window.showInactive()
          window.flashFrame(true)
        } else window.show()
        window.webContents.send(CHANNELS.shown)
      })
      window.on('closed', () => {
        windows.delete(page)
        options.closed(page)
      })
      void window.loadURL(`${ORIGIN}/${page}`)
    },
    close: (page) => windows.get(page)?.close(),
    isOpen: (page) => windows.has(page),
    asks: (event) =>
      event.senderFrame !== null &&
      event.senderFrame === event.sender.mainFrame &&
      event.senderFrame.origin === ORIGIN &&
      [...windows.values()].some((it) => it.webContents === event.sender),
    tell(channel, value) {
      for (const window of windows.values()) window.webContents.send(channel, value)
    },
  }
}
