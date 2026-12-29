// The links that open a Wicamarade or a channel, as services (ADR 0056, 0085). A link gives the same
// as sharing by name does, to whoever has it, so making one says so first. Closing it ends the
// access of everyone who came by it.

import { type ReachView, sharingWords } from '@workers-intelligence-commons/wica-client/api'
import type { Result } from '../result.ts'
import {
  type AccessStore,
  isLinked,
  type LinkedKind,
  type SharedKind,
  type SharedThing,
} from '../authz/port.ts'
import { newOpenToken } from '../auth/port.ts'
import {
  type Input,
  object,
  oneOf,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import { LINK_LEVELS, type LinkLevel, type LinkStore, linkView } from './port.ts'

/** The open links one room may have: each is an address to keep track of. */
const LINKS_MAX = 20

type Shared = { readonly kind: SharedKind; readonly id: string; readonly thing: SharedThing }

export type LinkServicesOptions = {
  readonly links: LinkStore
  readonly access: Pick<AccessStore, 'through'>
  /** The thing a call names, once its caller may share it. */
  readonly shareable: (call: ServiceCall, input: Input) => Promise<Shared | Refusal>
  /** Whether the caller shares it by an access of theirs, which the link then follows. */
  readonly fromAccess: (call: ServiceCall, shared: Shared) => Promise<boolean | Refusal>
  /** What a Wicamarade can reach; `null` for a channel. */
  readonly reachOf: (id: string) => Promise<Result<ReachView | null, { readonly _tag: string }>>
  /** Closes what whoever made it may no longer share. */
  readonly settle: (shared: Shared) => Promise<Refusal | null>
  /** Called once who a room is shared with changed, so that it holds at once. */
  readonly changed: (kind: SharedKind, id: string) => Promise<void>
  readonly now: () => Date
  readonly newId: () => string
}

const unavailable = () => new Refusal('StorageUnavailable')

const ROOM = {
  type: 'object',
  description: 'What the link opens: a Wicamarade, as `agent`, or a `channel`, by its id.',
  properties: { kind: { type: 'string', enum: ['agent', 'channel'] }, id: { type: 'string' } },
  required: ['kind', 'id'],
  additionalProperties: false,
} as const

const refusalOf = (found: object | Refusal) => (found instanceof Refusal ? found : null)

export function linkServices(options: LinkServicesOptions): readonly Service[] {
  const { links, access, now, shareable, fromAccess } = options

  async function room(call: ServiceCall, input: Input) {
    const found = await shareable(call, input)
    if (found instanceof Refusal) return found
    const { kind } = found
    if (!isLinked(kind))
      return new Refusal('InvalidRequest', 'A link opens a Wicamarade or a channel.')
    // Who they came from an access of theirs may not always share further.
    const from = await fromAccess(call, found)
    return from instanceof Refusal ? from : { ...found, kind: kind as LinkedKind, from }
  }
  const making = async (call: ServiceCall, input: Input) => {
    const found = await room(call, input)
    if (found instanceof Refusal) return found
    const level = LINK_LEVELS.find((it) => it === input.level)
    return level === undefined
      ? new Refusal('InvalidRequest', 'By a link, people read, or read and talk.')
      : { ...found, level: level as LinkLevel }
  }
  const closing = async (call: ServiceCall, input: Input) => {
    const found = await shareable(call, input)
    if (found instanceof Refusal) return found
    if (typeof input.link !== 'string') return new Refusal('InvalidRequest')
    const [link, came] = await Promise.all([links.get(input.link), access.through(input.link)])
    if (!link.ok || !came.ok) return unavailable()
    return link.value === null || link.value.roomId !== found.id
      ? new Refusal('NotFound')
      : { ...found, link: link.value, came: came.value.length }
  }

  return [
    {
      name: 'make_link',
      kind: 'permission',
      right: async (call, input) => refusalOf(await making(call, input)),
      description:
        'Make a link that opens a Wicamarade or a channel to anyone who has it, even without an account: to read it, `see`, or to talk there too, `use`. It gives as much as sharing it by name.',
      input: object({ thing: ROOM, level: oneOf(LINK_LEVELS, 'What it lets people do.') }, [
        'thing',
        'level',
      ]),
      async says(call, input) {
        const made = await making(call, input)
        if (made instanceof Refusal) return made
        const reach = await options.reachOf(made.id)
        if (!reach.ok) return unavailable()
        const { name } = made.thing
        return `Make a link to ${quoted(name)}. ${sharingWords('Anyone with the link', name, made.level, reach.value)}`
      },
      async run(call, input) {
        const made = await making(call, input)
        if (made instanceof Refusal) return made
        const { id: roomId, kind, level, from } = made
        const open = await links.of([roomId])
        if (!open.ok) return unavailable()
        // One of theirs that does the same is the one they mean.
        const same = open.value.find((it) => it.madeBy === call.person && it.level === level)
        if (same) {
          const came = await access.through(same.id)
          return came.ok ? linkView(same, came.value.length) : unavailable()
        }
        if (open.value.length >= LINKS_MAX)
          return new Refusal('InvalidRequest', 'It has too many links. Close one first.')
        const link = {
          id: options.newId(),
          token: newOpenToken(),
          roomId,
          kind,
          level,
          madeBy: call.person,
          fromAccess: from,
          createdAt: now(),
        }
        const kept = await links.make(link)
        if (!kept.ok)
          return kept.failure._tag === 'NotFound' ? new Refusal('NotFound') : unavailable()
        // The right to share it may have ended since it was asked.
        const left = await options.settle(made)
        const still = await links.get(link.id)
        if (left || !still.ok) return left ?? unavailable()
        if (still.value === null) return new Refusal('Forbidden')
        return linkView(link, 0)
      },
    },
    {
      name: 'close_link',
      kind: 'permission',
      right: async (call, input) => refusalOf(await closing(call, input)),
      description:
        'Close a link read_access lists: it opens nothing any more, and everyone who came by it loses access, except those it was shared with otherwise.',
      input: object({ thing: ROOM, link: text('The id of the link.') }, ['thing', 'link']),
      async says(call, input) {
        const found = await closing(call, input)
        if (found instanceof Refusal) return found
        const { came } = found
        const who =
          came === 0
            ? 'Nobody came by it.'
            : `${came === 1 ? 'The person' : `The ${came} people`} who came by it can no longer open it.`
        return `Close the link to ${quoted(found.thing.name)}. ${who}`
      },
      async run(call, input) {
        const found = await closing(call, input)
        if (found instanceof Refusal) return found
        const closed = await links.close(found.link.id)
        if (!closed.ok) return unavailable()
        await options.changed(found.kind, found.id)
        return closed.value ? null : new Refusal('NotFound')
      },
    },
  ]
}
