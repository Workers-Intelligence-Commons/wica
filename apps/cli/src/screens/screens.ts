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
    lines: (say: (value: T) => readonly string[]): Live => ({
      now: () => say(value),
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
  `${path}, to ${write ? 'read and change' : 'read'}`

/** What a lasting answer covers, as the settings will say it. */
const covers = (added: readonly SettingsAddition[]) =>
  added
    .map(({ value }) => (typeof value === 'string' ? value : JSON.stringify(value)))
    .map(readable)
    .join(' and ')

export function screens(computer: Computer, stage: Stage, say: (line: string) => void) {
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
    else if (made.failure._tag === 'NotStarted') say(made.failure.why)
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
      title: 'A Wicamarade asks to use this computer',
      text: [`It wants to ${readable(summary)}.`],
      back: 'refuse',
      sudden: true,
      start: 'not-now',
      choices: [
        { name: 'Refuse', value: 'not-now' },
        { name: 'Allow this time', value: 'once' },
        ...(always.length > 0
          ? [
              { name: `Always allow ${covers(always)}`, value: 'always' as const },
              { name: `Always refuse ${covers(never)}`, value: 'never' as const },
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
        title: 'Folders of this computer',
        text: [
          'Your Wicamarades open only the folders you list here. You can change the list later.',
          ...(problem === null ? [] : [problem]),
        ],
        back: 'go back',
        start: open.length === 0 ? 'add' : 'done',
        choices: [
          ...open.map((folder) => ({ name: folderName(folder), value: folder })),
          { name: 'Add a folder', value: 'add' as const },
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
        text: ['What may your Wicamarades do there?'],
        back: 'go back',
        start: picked.write ? 'write' : 'read',
        choices: [
          { name: 'Read it', value: 'read' },
          { name: 'Read and change it', value: 'write' },
          { name: 'Nothing: take it off the list', value: 'close' },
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
        title: 'Add a folder',
        text: ['Write where it is on this computer. ~ is your home folder.'],
        back: 'go back',
        value: path,
        check: async (it) => {
          const offer = await openOffer(computer)
          if (!offer.ok) return startFailure(offer.failure)
          const found = await offer.value.folder(it)
          return found.ok ? null : offerFailure(found.failure)
        },
      })
      if (written === BACK) return null
      path = written
      const write = await stage.choose<boolean>({
        title: path,
        text: ['What may your Wicamarades do there?'],
        back: 'go back',
        choices: [
          { name: 'Read it', value: false },
          { name: 'Read and change it', value: true },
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
          title: 'Connect this computer to Wica',
          text: [
            'Your Wicamarades will be able to work here: open the folders you choose, and nothing else.',
            'What is the address of your Wica? It is the one you open in a browser.',
          ],
          back: first ? null : 'go back',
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
          title: 'The name of this computer',
          text: ['You and your Wicamarades will know it by this name.'],
          back: 'go back',
          value: name,
          check: async (it) => (it === '' ? 'Write a name.' : null),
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
          done: 'Go on',
        })
      },
      async () => {
        if ((await system.state()) === 'unavailable') {
          starts = false
          return true
        }
        const chosen = await stage.choose<boolean>({
          title: 'Start with the computer',
          text: ['Should this computer connect to Wica by itself each time it starts?'],
          back: 'go back',
          start: starts,
          choices: [
            { name: 'Yes', value: true },
            { name: 'No, only while these screens are open', value: false },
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
          title: 'This computer is not connected',
          text: [why],
          back: 'go back',
          choices: [
            { name: 'Try again', value: 'again' },
            { name: 'Go back to the address', value: 'back' },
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
      title: 'Approve this computer in Wica',
      text: prompt.lines((it) =>
        it === null
          ? [`Asking ${options.wica} for a code.`]
          : [
              'Open this address in a browser where you use Wica, on any device:',
              it.url,
              `Check that it shows the code ${it.code}, then accept.`,
              'These screens go on by themselves once you did.',
            ],
      ),
      back: 'stop',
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
  const tell = (title: string, line: string) =>
    stage.choose({ title, text: [line], back: null, choices: [{ name: 'Go on', value: null }] })

  async function startWithComputer(on: boolean): Promise<void> {
    if (on) await release()
    const done = await stage.wait({
      title: 'One moment',
      text: [on ? 'This computer connects to Wica.' : 'The connection stops.'],
      back: null,
      stop: () => undefined,
      until: (async () => {
        const changed = await (on ? system.on() : system.off())
        if (changed.ok && on) await settled(paths)
        return changed
      })(),
    })
    if (!done.ok) await tell('It does not start with the computer', done.why)
    else if (done.note !== null) await tell('Start with the computer', done.note)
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
        title: 'The settings of this computer cannot be read',
        text: [startFailure(offer.failure)],
        back: null,
        choices: [
          { name: 'Look again', value: 'again' },
          { name: 'Leave', value: 'leave' },
        ],
      })
      return next === BACK ? 'again' : next
    }
    const { folders, shell, account } = offer.value.view()
    const picked = await stage.choose<'folders' | 'starts' | 'shell' | 'other' | 'leave'>({
      title: 'This computer and Wica',
      text: now.lines((it) => [
        standingLine(it),
        ...(held === null
          ? starts
            ? ['It connects by itself, also when these screens are closed.']
            : []
          : ['Leaving these screens disconnects it.']),
      ]),
      back: null,
      start: 'leave',
      choices: [
        {
          name: 'Folders',
          detail:
            folders.length === 0
              ? 'None is open to your Wicamarades'
              : folders.map(({ path }) => path).join(', '),
          value: 'folders',
        },
        {
          name: `Start with the computer: ${starts ? 'yes' : 'no'}`,
          detail: starts ? 'Stop connecting by itself' : 'Connect by itself each time it starts',
          value: 'starts',
        },
        {
          name: `Commands: ${shell ? 'yes' : 'no'}`,
          detail: shell
            ? 'Stop letting your Wicamarades run commands'
            : 'Let your Wicamarades run commands here',
          value: 'shell',
        },
        { name: 'Another Wica', detail: 'Connect this computer elsewhere instead', value: 'other' },
        { name: 'Leave', detail: '', value: 'leave' },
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
          done: 'Done',
        })
        return 'again'
      case 'starts':
        await startWithComputer(!starts)
        return 'again'
      case 'shell': {
        const open =
          !shell &&
          (await stage.choose<boolean>({
            title: 'Let your Wicamarades run commands',
            text: [
              `They can then do all that the account ${account ?? 'of this session'} can: read, change or delete any of its files, those of Wica included.`,
            ],
            back: 'go back',
            choices: [
              { name: 'No', value: false },
              { name: 'Yes, let them', value: true },
            ],
          })) === true
        if (shell || open) {
          const done = await changing.setShell(open)
          if (!done.ok) await tell('Nothing changed', offerFailure(done.failure))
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
