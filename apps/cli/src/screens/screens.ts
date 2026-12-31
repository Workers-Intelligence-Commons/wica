// The screens of `wica`: they connect this computer to a Wica step by step, then say how the
// connection stands and change what it offers.

import { hostname } from 'node:os'
import {
  type Answer,
  openOffer,
  type PairingPrompt,
  type SettingsAddition,
} from '@workers-intelligence-commons/wica-machine'
import { startFailure } from '@workers-intelligence-commons/wica-machine/programs'
import { type Computer, join, offerFailure, placeAt, settled } from '../commands.ts'
import type { OpenedFolder } from '../config.ts'
import { shown as readable } from '../confirm.ts'
import {
  type Connection,
  holdConnection,
  type Standing,
  standing,
  standingLine,
} from '../connection.ts'
import { line, request, say } from '../language/language.ts'
import { type Back, BACK, type Live, type Stage } from './stage.ts'

/** How often the screens look at a connection that another process holds. */
const LOOK_EVERY_MS = 500

/** A value whose readers hear of each change. */
function watched<T>(first: T) {
  let value = first
  const readers = new Set<() => void>()
  return {
    get: () => value,
    set(next: T) {
      value = next
      for (const reader of readers) reader()
    },
    lines: (written: (value: T) => readonly string[]): Live => ({
      now: () => written(value),
      watch(changed) {
        readers.add(changed)
        return () => readers.delete(changed)
      },
    }),
  }
}

const without = (folders: readonly OpenedFolder[], path: string) =>
  folders.filter((it) => it.path !== path)

const folderName = ({ path, write }: OpenedFolder) =>
  say('screens', write ? 'folderChange' : 'folderRead', { path })

/** What a lasting answer covers, as the settings will say it. */
const covers = (added: readonly SettingsAddition[]) =>
  added
    .map(({ value }) => (typeof value === 'string' ? value : JSON.stringify(value)))
    .map(readable)
    .join(say('screens', 'and'))

export function screens(computer: Computer, stage: Stage, note: (line: string) => void) {
  const { paths, startup: system } = computer
  const now = watched<Standing>({ state: 'unpaired' })
  /** The connection these screens hold, when the computer does not start it by itself. */
  let held: Connection | null = null
  let stopped = false

  const looking = setInterval(() => {
    if (held === null) void look()
  }, LOOK_EVERY_MS)

  async function look() {
    const found = await standing(paths)
    if (held === null) now.set(found)
  }

  async function hold(): Promise<void> {
    if (held !== null || stopped) return
    const made = await holdConnection({
      ...computer,
      changed: (it) => now.set(it),
      log: () => undefined,
      ask: ({ summary, always, never }) => asked(summary, always, never),
      confirm: async ({ summary }) => {
        const answer = await asked(summary, [], [])
        return answer === 'once'
      },
    })
    if (made.ok) held = made.value
    // Another process holds it: the screens say how it stands.
    else if (made.failure._tag === 'NotStarted') note(line(made.failure.why))
  }

  async function release(): Promise<void> {
    const connection = held
    held = null
    await connection?.stop()
    await look()
  }

  /** One request of an agent that the settings of this computer leave to the person (ADR 0048). */
  async function asked(
    summary: string,
    always: readonly SettingsAddition[],
    never: readonly SettingsAddition[],
  ): Promise<Answer> {
    const answer = await stage.choose<Answer>({
      title: say('screens', 'askedTitle'),
      text: [say('screens', 'asked', { request: readable(request(summary)) })],
      back: say('screens', 'backRefuse'),
      sudden: true,
      start: 'not-now',
      choices: [
        { name: say('screens', 'refuse'), value: 'not-now' },
        { name: say('screens', 'allowOnce'), value: 'once' },
        ...(always.length > 0
          ? [
              {
                name: say('screens', 'allowAlways', { what: covers(always) }),
                value: 'always' as const,
              },
              {
                name: say('screens', 'refuseAlways', { what: covers(never) }),
                value: 'never' as const,
              },
            ]
          : []),
      ],
    })
    return answer === BACK ? 'not-now' : answer
  }

  /** Changes a list of folders until the person is done; `false` when they go back. */
  async function chooseFolders(options: {
    readonly list: () => readonly OpenedFolder[]
    readonly open: (folder: OpenedFolder) => Promise<string | null>
    readonly close: (path: string) => Promise<string | null>
    readonly done: string
  }): Promise<boolean> {
    let problem: string | null = null
    for (;;) {
      const open = options.list()
      const picked: 'done' | 'add' | OpenedFolder | Back = await stage.choose<
        'done' | 'add' | OpenedFolder
      >({
        title: say('screens', 'foldersTitle'),
        text: [say('screens', 'foldersText'), ...(problem === null ? [] : [problem])],
        back: say('screens', 'goBack'),
        start: open.length === 0 ? 'add' : 'done',
        choices: [
          ...open.map((folder) => ({ name: folderName(folder), value: folder })),
          { name: say('screens', 'addFolder'), value: 'add' as const },
          { name: options.done, value: 'done' as const },
        ],
      })
      problem = null
      if (picked === BACK) return false
      if (picked === 'done') return true
      if (picked === 'add') {
        const added = await addFolder()
        if (added !== null) problem = await options.open(added)
        continue
      }
      const change: 'read' | 'write' | 'close' | Back = await stage.choose<
        'read' | 'write' | 'close'
      >({
        title: picked.path,
        text: [say('screens', 'folderAsk')],
        back: say('screens', 'goBack'),
        start: picked.write ? 'write' : 'read',
        choices: [
          { name: say('screens', 'read'), value: 'read' },
          { name: say('screens', 'readChange'), value: 'write' },
          { name: say('screens', 'takeOff'), value: 'close' },
        ],
      })
      if (change === BACK) continue
      problem = await (change === 'close'
        ? options.close(picked.path)
        : options.open({ path: picked.path, write: change === 'write' }))
    }
  }

  async function addFolder(): Promise<OpenedFolder | null> {
    let path = '~/'
    for (;;) {
      const written = await stage.write({
        title: say('screens', 'addFolder'),
        text: [say('screens', 'addFolderText')],
        back: say('screens', 'goBack'),
        value: path,
        check: async (it) => {
          const offer = await openOffer(computer)
          if (!offer.ok) return line(startFailure(offer.failure))
          const found = await offer.value.folder(it)
          return found.ok ? null : offerFailure(found.failure)
        },
      })
      if (written === BACK) return null
      path = written
      const write = await stage.choose<boolean>({
        title: path,
        text: [say('screens', 'folderAsk')],
        back: say('screens', 'goBack'),
        choices: [
          { name: say('screens', 'read'), value: false },
          { name: say('screens', 'readChange'), value: true },
        ],
      })
      if (write !== BACK) return { path, write }
    }
  }

  /** The steps that make this computer a machine of a Wica; `false` when the person goes back. */
  async function connect(first: boolean): Promise<boolean> {
    let address = ''
    let wica = ''
    let name = hostname()
    let folders: readonly OpenedFolder[] = []
    let starts = true
    let step = 0
    const steps: readonly (() => Promise<boolean>)[] = [
      async () => {
        const written = await stage.write({
          title: say('screens', 'connectTitle'),
          text: [say('screens', 'connectText'), say('screens', 'connectAddress')],
          back: first ? null : say('screens', 'goBack'),
          value: address,
          placeholder: 'wica.app',
          check: async (it) => {
            const place = await placeAt(it === '' ? 'wica.app' : it)
            if (!place.ok) return place.why
            wica = place.value.server
            return null
          },
        })
        if (written === BACK) return false
        address = written
        return true
      },
      async () => {
        const written = await stage.write({
          title: say('screens', 'nameTitle'),
          text: [say('screens', 'nameText')],
          back: say('screens', 'goBack'),
          value: name,
          check: async (it) => (it === '' ? say('screens', 'nameMissing') : null),
        })
        if (written === BACK) return false
        name = written
        return true
      },
      () => {
        return chooseFolders({
          list: () => folders,
          open: async (folder) => {
            folders = [...without(folders, folder.path), folder]
            return null
          },
          close: async (path) => {
            folders = without(folders, path)
            return null
          },
          done: say('screens', 'goOn'),
        })
      },
      async () => {
        if ((await system.state()) === 'unavailable') {
          starts = false
          return true
        }
        const chosen = await stage.choose<boolean>({
          title: say('screens', 'startTitle'),
          text: [say('screens', 'startAsk')],
          back: say('screens', 'goBack'),
          start: starts,
          choices: [
            { name: say('screens', 'yes'), value: true },
            { name: say('screens', 'noOnlyOpen'), value: false },
          ],
        })
        if (chosen === BACK) return false
        starts = chosen
        return true
      },
      async () => {
        const why = await approve({ wica, name, folders })
        if (why === null) return true
        const again = await stage.choose<'again' | 'back'>({
          title: say('screens', 'notConnected'),
          text: [why],
          back: say('screens', 'goBack'),
          choices: [
            { name: say('screens', 'tryAgain'), value: 'again' },
            { name: say('screens', 'backToAddress'), value: 'back' },
          ],
        })
        // Either way the steps go on from a place that asks nothing twice.
        if (again === 'back') step = 1
        else if (again === 'again') step = 5
        return false
      },
    ]
    while (step < steps.length) {
      const went = await (steps[step] as () => Promise<boolean>)()
      if (went) step++
      else if (step === 0) return false
      else step--
      // The question about the start of the computer is not asked where it cannot hold.
      if (!went && step === 3 && !starts && (await system.state()) === 'unavailable') step--
    }
    await release()
    if (starts) await startWithComputer(true)
    else await hold()
    return true
  }

  /** Asks for a code and waits for its approval; `null` once done, or why it is not. */
  async function approve(options: {
    readonly wica: string
    readonly name: string
    readonly folders: readonly OpenedFolder[]
  }): Promise<string | null> {
    const prompt = watched<PairingPrompt | null>(null)
    const controller = new AbortController()
    return stage.wait({
      title: say('screens', 'approveTitle'),
      text: prompt.lines((it) =>
        it === null
          ? [say('screens', 'approveAsking', { wica: options.wica })]
          : [
              say('screens', 'approveOpen'),
              it.url,
              say('screens', 'approveCheck', { code: it.code }),
              say('screens', 'approveAlone'),
            ],
      ),
      back: say('screens', 'backStop'),
      stop: () => controller.abort(),
      until: join(computer, {
        wica: options.wica,
        machineName: options.name,
        folders: options.folders,
        show: prompt.set,
        browser: false,
        signal: controller.signal,
        again: 'try again',
      }),
    })
  }

  /** Says what the person has to know before going on. */
  const tell = (title: string, what: string) =>
    stage.choose({
      title,
      text: [what],
      back: null,
      choices: [{ name: say('screens', 'goOn'), value: null }],
    })

  async function startWithComputer(on: boolean): Promise<void> {
    if (on) await release()
    const done = await stage.wait({
      title: say('screens', 'momentTitle'),
      text: [on ? say('screens', 'connects') : say('screens', 'stops')],
      back: null,
      stop: () => undefined,
      until: (async () => {
        const changed = await (on ? system.on() : system.off())
        if (changed.ok && on) await settled(paths)
        return changed
      })(),
    })
    if (!done.ok) await tell(say('screens', 'startFailed'), done.why)
    else if (done.note !== null) await tell(say('screens', 'startTitle'), done.note)
    await look()
    if (!on || !done.ok) await hold()
  }

  /** How the connection stands, and what the person can change. */
  async function home(): Promise<'leave' | 'again'> {
    const starts = (await system.state()) === 'on'
    if (!starts) await hold()
    await look()
    const offer = await openOffer(computer)
    if (!offer.ok) {
      const next = await stage.choose<'leave' | 'again'>({
        title: say('screens', 'settingsUnread'),
        text: [line(startFailure(offer.failure))],
        back: null,
        choices: [
          { name: say('screens', 'lookAgain'), value: 'again' },
          { name: say('screens', 'leave'), value: 'leave' },
        ],
      })
      return next === BACK ? 'again' : next
    }
    const { folders, shell, account } = offer.value.view()
    const picked = await stage.choose<'folders' | 'starts' | 'shell' | 'other' | 'leave'>({
      title: say('screens', 'homeTitle'),
      text: now.lines((it) => [
        standingLine(it),
        ...(held === null
          ? starts
            ? [say('screens', 'homeByItself')]
            : []
          : [say('screens', 'homeLeaving')]),
      ]),
      back: null,
      start: 'leave',
      choices: [
        {
          name: say('screens', 'folders'),
          detail:
            folders.length === 0
              ? say('screens', 'foldersNone')
              : folders.map(({ path }) => path).join(', '),
          value: 'folders',
        },
        {
          name: say('screens', starts ? 'startsYes' : 'startsNo'),
          detail: say('screens', starts ? 'startsStop' : 'startsBegin'),
          value: 'starts',
        },
        {
          name: say('screens', shell ? 'commandsYes' : 'commandsNo'),
          detail: say('screens', shell ? 'commandsStop' : 'commandsBegin'),
          value: 'shell',
        },
        { name: say('screens', 'another'), detail: say('screens', 'anotherText'), value: 'other' },
        { name: say('screens', 'leave'), detail: '', value: 'leave' },
      ],
    })
    // A change goes through the running connection when these screens hold it.
    const changing = held?.offer ?? offer.value
    switch (picked) {
      case 'folders':
        await chooseFolders({
          list: () => changing.view().folders,
          open: async ({ path, write }) => {
            const done = await changing.openFolder(path, write)
            return done.ok ? null : offerFailure(done.failure)
          },
          close: async (path) => {
            const done = await changing.closeFolder(path)
            return done.ok ? null : offerFailure(done.failure)
          },
          done: say('screens', 'done'),
        })
        return 'again'
      case 'starts':
        await startWithComputer(!starts)
        return 'again'
      case 'shell': {
        const open =
          !shell &&
          (await stage.choose<boolean>({
            title: say('screens', 'shellTitle'),
            text: [
              account === null
                ? say('screens', 'shellTextUnknown')
                : say('screens', 'shellText', { account }),
            ],
            back: say('screens', 'goBack'),
            choices: [
              { name: say('screens', 'no'), value: false },
              { name: say('screens', 'yesLet'), value: true },
            ],
          })) === true
        if (shell || open) {
          const done = await changing.setShell(open)
          if (!done.ok) await tell(say('screens', 'nothingChanged'), offerFailure(done.failure))
        }
        return 'again'
      }
      case 'other':
        await connect(false)
        return 'again'
      default:
        return 'leave'
    }
  }

  async function run(): Promise<void> {
    await look()
    if (now.get().state === 'unpaired') await connect(true)
    for (;;) if (stopped || (await home()) === 'leave') return
  }

  return {
    /** Ends once the person leaves. */
    done: run(),
    async stop() {
      stopped = true
      clearInterval(looking)
      await release()
    },
  }
}
