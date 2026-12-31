// The people around the person and what they share (ADR 0085), as the pages use them: who someone
// is, who else has a room, and the rooms of others beside the person's own, in one list.

import type { AgentRow, ChannelRow } from '@workers-intelligence-commons/wica-client'
import type {
  AroundView,
  ConversationView,
  Mentionable,
  PersonView,
  SharedRoomView,
  SheetView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  useAccount,
  useAgents,
  useAround,
  useChannels,
  useSession,
  useSheets,
  useWayIn,
} from '@workers-intelligence-commons/wica-react'
import { useMemo } from 'react'
import { say } from '../language/i18n.ts'

/** Someone the page no longer finds, such as who just left. */
const GONE = (id: string, name: string = say('people:someone')): PersonView => ({
  id,
  name,
  username: null,
})

export type People = {
  /** Whether Wica said who is around. */
  readonly known: boolean
  readonly me: PersonView | null
  /** Who someone is; `name`: what they were called, for one who is around no more. */
  readonly personOf: (id: string, name?: string) => PersonView
  readonly contacts: readonly PersonView[]
  /** Whom the person asked, and who asks them. */
  readonly asked: readonly PersonView[]
  readonly asks: readonly PersonView[]
  readonly blocked: ReadonlySet<string>
  /** The rooms that several people have, by id. */
  readonly rooms: ReadonlyMap<string, SharedRoomView>
  /** The Wicamarades met in these rooms, by id. */
  readonly met: ReadonlyMap<string, AroundView['agents'][number]>
}

/** The name Wica gives whoever comes by a link, which only the interface can translate. */
const GUEST = 'Guest' // no translation: the name as Wica stores it
const named = (person: PersonView): PersonView =>
  person.username === null && person.name === GUEST
    ? { ...person, name: say('shell:guest') }
    : person

export function peopleIn(view: AroundView | null): People {
  const byId = new Map(
    [...(view?.people ?? []), ...(view ? [view.me] : [])].map((p) => [p.id, named(p)]),
  )
  const personOf = (id: string, name?: string) => byId.get(id) ?? named(GONE(id, name))
  const byName = (ids: readonly string[] | undefined) =>
    (ids ?? []).map((id) => personOf(id)).toSorted((a, b) => a.name.localeCompare(b.name))
  const blocked = new Set(view?.blocked)
  return {
    known: view !== null,
    me: view === null ? null : named(view.me),
    personOf,
    contacts: byName(view?.contacts.filter((id) => !blocked.has(id))),
    asked: byName(view?.asked),
    asks: byName(view?.asks),
    blocked,
    rooms: new Map(view?.rooms.map((room) => [room.id, room])),
    met: new Map(view?.agents.map((agent) => [agent.id, agent])),
  }
}

/** Every row and door asks the same of one answer of Wica: it is worked out once. */
const worked = new WeakMap<AroundView, People>()
const NOBODY = peopleIn(null)

export function usePeople(): People {
  const { around } = useAround()
  if (around === null) return NOBODY
  const kept = worked.get(around)
  if (kept !== undefined) return kept
  const made = peopleIn(around)
  worked.set(around, made)
  return made
}

export const firstNameOf = ({ name }: Pick<PersonView, 'name'>) => name.trim().split(/\s+/u)[0]!

/** How the interface names someone: by their username, or by their name for who has none. */
export const handleOf = ({ username, name }: Pick<PersonView, 'username' | 'name'>) =>
  username === null ? name : `@${username}`

/** The room as its owner calls it, for someone it is shared with. */
export const useSharedRoom = (id: string): SharedRoomView | undefined => usePeople().rooms.get(id)

/** Whether the person may share the room: it is theirs, or they manage it. */
export const mayShare = (room: SharedRoomView | undefined) =>
  room === undefined || room.level === null || room.level === 'manage'

/** The rows below are of the person's own list, in the space where they may find them. */
const spaceOf = (view: ConversationView, mine: ReadonlySet<string>) =>
  view.organizationId !== null && mine.has(view.organizationId) ? view.organizationId : null

const agentRow = (view: ConversationView, mine: ReadonlySet<string>): AgentRow => ({
  id: view.id,
  kind: 'agent',
  name: view.title,
  model: view.model,
  ...(view.reasoning === null ? {} : { reasoning: view.reasoning }),
  organizationId: spaceOf(view, mine),
  stopped: view.stopped,
  hasWebhook: false,
  journal: view.journal,
  earlier: view.earlier,
  branches: view.branches,
  createdAt: view.createdAt,
  deletedAt: view.deletedAt,
  ...(view.look === undefined ? {} : { look: view.look }),
})

const channelRow = (view: ConversationView, mine: ReadonlySet<string>): ChannelRow => ({
  id: view.id,
  title: view.title,
  members: view.members ?? [],
  between: view.between ?? false,
  ...(view.wiconseil === undefined ? {} : { wiconseil: view.wiconseil }),
  // They wait for its owner, on whose Home it shows.
  held: false,
  organizationId: spaceOf(view, mine),
  stopped: view.stopped,
  journal: view.journal,
  earlier: view.earlier,
  branches: view.branches,
  createdAt: view.createdAt,
  deletedAt: view.deletedAt,
})

const byAge = (a: { readonly createdAt: string }, b: { readonly createdAt: string }) =>
  a.createdAt.localeCompare(b.createdAt)

export type Rooms = {
  /** The Wicamarades and the channels of the person and those shared with them, oldest first. */
  readonly agents: readonly AgentRow[]
  readonly channels: readonly ChannelRow[]
  /** The name of a Wicamarade, whoever it belongs to. */
  readonly nameOf: (id: string) => string | undefined
  readonly isLoading: boolean
}

/** Every room the person can open, in one list whoever made it. */
export function useRooms(): Rooms {
  const { agents, isLoading } = useAgents()
  const { channels } = useChannels()
  const account = useAccount()
  const { rooms, met } = usePeople()
  const organizations = account.state === 'ready' ? account.value.organizations : null
  return useMemo(() => {
    const mine = new Set(organizations?.map(({ id }) => id))
    const theirs = [...rooms.values()].flatMap(({ kind, room }) => (room ? [{ kind, room }] : []))
    const of = (wanted: 'agent' | 'channel') =>
      theirs.flatMap(({ kind, room }) => (kind === wanted ? [room] : []))
    const everyAgent = [...agents, ...of('agent').map((view) => agentRow(view, mine))]
    const names = new Map([
      ...[...met.values()].map(({ id, name }) => [id, name] as const),
      ...everyAgent.map(({ id, name }) => [id, name] as const),
    ])
    return {
      agents: everyAgent.toSorted(byAge),
      channels: [...channels, ...of('channel').map((view) => channelRow(view, mine))].toSorted(
        byAge,
      ),
      nameOf: (id: string) => names.get(id),
      isLoading,
    }
  }, [agents, channels, rooms, met, organizations, isLoading])
}

/** The sheet on the wall of a room (ADR 0102), the person's own or one shared with them. */
export function useSheet(room: string): SheetView | null {
  const own = useSheets().find(({ conversationId }) => conversationId === room)
  const { rooms } = usePeople()
  return own?.sheet ?? rooms.get(room)?.room?.sheet ?? null
}

/** The Wicamarades of a channel as a message names them, with whose they are. */
export function useMentionable(members: readonly string[]): readonly Mentionable[] {
  const { agents } = useAgents()
  const { met, me, personOf } = usePeople()
  const who = members.join(' ')
  return useMemo(
    () =>
      who.split(' ').flatMap((id): Mentionable[] => {
        const other = met.get(id)
        const own = agents.find((agent) => agent.id === id)
        if (own !== undefined)
          return [{ id, name: own.name, owner: me?.id ?? '', ownerName: me?.username }]
        return other === undefined
          ? []
          : [
              {
                id,
                name: other.name,
                owner: other.owner,
                ownerName: personOf(other.owner).username,
              },
            ]
      }),
    [who, agents, met, me, personOf],
  )
}

/** Whether the person came by a link and has no account yet (ADR 0087). */
export function useIsGuest(): boolean {
  const session = useSession()
  return session.state === 'ready' && session.session.kind === 'guest'
}

/** Whether this Wica runs for the person alone, who has nobody to share with. */
export function useAlone(): boolean {
  const way = useWayIn()
  return way.state === 'ready' && way.value.mode === 'single-person'
}
