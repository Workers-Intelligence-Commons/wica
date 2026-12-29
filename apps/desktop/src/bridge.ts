// What a page may ask of the application, and nothing else (ADR 0092). Two kinds of pages ask: those
// of the application itself, and those of a Wica, which ask far less. The application checks who
// asks and what each request holds; what a page sends is never trusted for its type.

import type { Answer, ComputerUse } from '@workers-intelligence-commons/wica-machine'
import type { Language } from '@workers-intelligence-commons/wica-client/api'
import type { EngineFailure, Link, Offer, Question } from './engine/port.ts'

/** The Wica the person chose. */
export type Chosen =
  | { readonly kind: 'here' }
  /** `page`: where its interface is; `server`: where it answers, which may be another address. */
  | { readonly kind: 'elsewhere'; readonly server: string; readonly page: string }

/** What the application's own pages show. */
export type AppState = {
  /** The language the application speaks. */
  readonly language: Language
  readonly chosen: Chosen | null
  readonly status:
    | { readonly state: 'none' | 'starting' | 'running' }
    | { readonly state: 'failed'; readonly failure: EngineFailure }
  readonly link: Link
  /** The name of this computer. */
  readonly computer: string
  readonly offer: Offer | null
  /** Whether this application can let agents use the applications of this computer. */
  readonly usesApplications: boolean
  /** The applications of this computer the person can choose; `null` when they pick one's file. */
  readonly applications: readonly Application[] | null
  readonly startsWithComputer: boolean
  /** Where the copy of an earlier database is, when this start made one. */
  readonly copy: string | null
  readonly question: Question | null
  /** The address of the Wica a link leads to, while the person has not chosen it. */
  readonly linked: string | null
  /** The Wica elsewhere, and whether it may use the microphone; `null` until the person said. */
  readonly microphone: { readonly from: string; readonly allowed: boolean | null } | null
  readonly version: string
}

/** `id`: as the settings write it. */
export type Application = { readonly id: string; readonly name: string }

/** What the pages of the application may ask. */
export type AppRequest =
  | { readonly do: 'choose-online' }
  | { readonly do: 'choose-here' }
  | { readonly do: 'choose-address'; readonly address: string }
  | { readonly do: 'open-wica' }
  /** Shows the first page again, to choose another Wica. */
  | { readonly do: 'show-choice' }
  | { readonly do: 'start-with-computer'; readonly on: boolean }
  | { readonly do: 'pair' }
  /** The person picks the folder in a window of the system. */
  | { readonly do: 'open-folder'; readonly write: boolean }
  | { readonly do: 'close-folder'; readonly path: string }
  | { readonly do: 'shell'; readonly open: boolean }
  | { readonly do: 'use-computer'; readonly use: ComputerUse['use'] }
  | { readonly do: 'allow-application'; readonly id: string }
  /** The person picks the application in a window of the system. */
  | { readonly do: 'pick-application' }
  | { readonly do: 'refuse-application'; readonly id: string }
  | { readonly do: 'answer'; readonly id: string; readonly answer: Answer }
  /** Lets the Wica at `from` use the microphone, or no longer. */
  | { readonly do: 'microphone'; readonly from: string; readonly allow: boolean }
  | { readonly do: 'quit'; readonly yes: boolean }

/** What a request answers: a sentence for the person when it could not be done. */
export type Done = { readonly problem: string | null }

/** What the pages of a Wica may ask. */
export type WicaRequest =
  /** Shows the settings of the application, where only the person acts. */
  | { readonly do: 'show-settings' }
  /** The identifier this Wica knows this computer by, or `null`. */
  | { readonly do: 'computer' }

export const CHANNELS = {
  app: 'app:request',
  state: 'app:state',
  changed: 'app:changed',
  shown: 'app:shown',
  wica: 'wica:request',
  connected: 'wica:connected',
} as const

const ANSWERS: readonly string[] = ['once', 'always', 'not-now', 'never'] satisfies Answer[]

const USES: readonly string[] = ['none', 'apps', 'all'] satisfies ComputerUse['use'][]

type Fields = Readonly<Record<string, 'string' | 'boolean'>>
const APP_REQUESTS: Readonly<Record<AppRequest['do'], Fields>> = {
  'choose-online': {},
  'choose-here': {},
  'choose-address': { address: 'string' },
  'open-wica': {},
  'show-choice': {},
  'start-with-computer': { on: 'boolean' },
  pair: {},
  'open-folder': { write: 'boolean' },
  'close-folder': { path: 'string' },
  shell: { open: 'boolean' },
  'use-computer': { use: 'string' },
  'allow-application': { id: 'string' },
  'pick-application': {},
  'refuse-application': { id: 'string' },
  answer: { id: 'string', answer: 'string' },
  microphone: { from: 'string', allow: 'boolean' },
  quit: { yes: 'boolean' },
}
const WICA_REQUESTS: Readonly<Record<WicaRequest['do'], Fields>> = {
  'show-settings': {},
  computer: {},
}
/** Longer than any path or address a person gives. */
const LONGEST = 4096

/** `value` as one of `requests`, with its own fields and no other, or `null`. */
function read(requests: Readonly<Record<string, Fields>>, value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return null
  const given = value as Readonly<Record<string, unknown>>
  const name = given['do']
  if (typeof name !== 'string' || !Object.hasOwn(requests, name)) return null
  const fields = Object.entries(requests[name] ?? {})
  const taken: Record<string, unknown> = { do: name }
  for (const [field, type] of fields) {
    const it = given[field]
    if (typeof it !== type || (typeof it === 'string' && it.length > LONGEST)) return null
    taken[field] = it
  }
  return taken
}

export function appRequest(value: unknown): AppRequest | null {
  const request = read(APP_REQUESTS, value) as AppRequest | null
  if (request?.do === 'answer' && !ANSWERS.includes(request.answer)) return null
  if (request?.do === 'use-computer' && !USES.includes(request.use)) return null
  return request
}

export const wicaRequest = (value: unknown): WicaRequest | null =>
  read(WICA_REQUESTS, value) as WicaRequest | null
