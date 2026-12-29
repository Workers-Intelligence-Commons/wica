// What the person chose in the application, kept in one file of theirs: which Wica it opens, and
// whether it starts with the computer.

import { isRecord, readJson, writeJson } from '@workers-intelligence-commons/wica-machine/programs'
import type { Chosen } from './bridge.ts'

export type Choices = {
  readonly chosen: Chosen | null
  readonly startsWithComputer: boolean
  /** The port the Wica on this computer had last, which it takes again. */
  readonly port: number
  /** Whether the person was told that closing the window leaves Wica running. */
  readonly toldItStays: boolean
  /** Whether each Wica elsewhere that asked for the microphone may use it, by its address. */
  readonly microphones: Readonly<Record<string, boolean>>
}

const NONE: Choices = {
  chosen: null,
  startsWithComputer: true,
  port: 0,
  toldItStays: false,
  microphones: {},
}

const web = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\//.test(value) && URL.canParse(value)

/** The Wica a file says the person chose. */
export function chosenIn(value: unknown): Chosen | null {
  if (!isRecord(value)) return null
  if (value['kind'] === 'here') return { kind: 'here' }
  const { server, page } = value
  return value['kind'] === 'elsewhere' && web(server) && web(page)
    ? { kind: 'elsewhere', server, page }
    : null
}

export type ChoicesFile = {
  readonly now: () => Choices
  /** Changes what `change` names; the file follows, one write after the other. */
  readonly set: (change: Partial<Choices>) => Promise<void>
}

/** The choices in the file at `path`; one that is missing or damaged holds none. */
export async function choicesFile(path: string): Promise<ChoicesFile> {
  const read = await readJson(path)
  const kept = read.ok && isRecord(read.value) ? read.value : {}
  const { startsWithComputer, port, toldItStays, microphones } = kept
  let choices: Choices = {
    chosen: chosenIn(kept['chosen']),
    startsWithComputer: startsWithComputer !== false,
    port:
      typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65_536 ? port : 0,
    toldItStays: toldItStays === true,
    microphones: Object.fromEntries(
      Object.entries(isRecord(microphones) ? microphones : {}).filter(
        (it): it is [string, boolean] => typeof it[1] === 'boolean',
      ),
    ),
  }
  let writing: Promise<unknown> = Promise.resolve()
  return {
    now: () => choices,
    async set(change) {
      choices = { ...NONE, ...choices, ...change }
      const written = choices
      writing = writing.then(() => writeJson(path, written))
      await writing
    },
  }
}
