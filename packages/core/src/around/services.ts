// Everyone and everything of others around a person (ADR 0085), read in one go: the rooms shared
// with them, who else has each of theirs, whose Wicamarades they meet there, and who asks to know
// them. The list of the person holds only what is theirs, so the interface reads the rest here.

import type {
  AroundView,
  ConversationView,
  PersonView,
  SharedRoomView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  type AccessLevel,
  type AccessStore,
  isPaid,
  levelFor,
  type PaidKind,
  type SharedThing,
  wider,
} from '../authz/port.ts'
import type { PeopleStore } from '../auth/port.ts'
import type { ContactStore, Knowing } from '../contacts/port.ts'
import type { LinkStore } from '../links/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import { chosenBy, inList, NOTHING, Refusal, type Service } from '../services/port.ts'

/** A Wicamarade met in a room, with whose it is. */
export type MetAgent = AroundView['agents'][number]

export type AroundOptions = {
  readonly access: Pick<AccessStore, 'sharedWith' | 'ofAll'>
  readonly links: Pick<LinkStore, 'of'>
  readonly contacts: Pick<ContactStore, 'circle' | 'here'>
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly people: Pick<PeopleStore, 'isGuest'>
  readonly knows: Pick<Knowing, 'views'>
  /** The Wicamarades and the channels of the person that are not in the trash. */
  readonly roomsOf: (
    personId: string,
  ) => Promise<Result<readonly ConversationView[], { readonly _tag: string }>>
  readonly thingOf: (
    kind: PaidKind,
    id: string,
  ) => Promise<Result<SharedThing | null, { readonly _tag: string }>>
  readonly now: () => Date
}

const unavailable = () => new Refusal('StorageUnavailable')

export function aroundServices(options: AroundOptions): readonly Service[] {
  const { access, links, contacts, orgs, people, knows, now } = options
  return [
    {
      name: 'read_around',
      kind: 'read',
      right: 'conversation.see',
      description:
        'Read what the person has with others: the Wicamarades and the channels shared with them, who else has each of theirs, whose Wicamarades are in those channels, their contacts, and who asks to be one.',
      input: NOTHING,
      async run({ person, from }) {
        const [viewer, guest, own] = await Promise.all([
          orgs.viewer(person),
          people.isGuest(person),
          options.roomsOf(person),
        ])
        if (!viewer.ok || !guest.ok || !own.ok) return unavailable()
        if (from === undefined && !guest.value) {
          const here = await contacts.here(person, now())
          if (!here.ok) return unavailable()
        }
        const [shared, circle] = await Promise.all([
          access.sharedWith({
            personId: person,
            organizationIds: [...viewer.value.organizations.keys()],
          }),
          contacts.circle(person),
        ])
        if (!shared.ok || !circle.ok) return unavailable()

        const levels = new Map<string, { kind: PaidKind; level: AccessLevel }>()
        const { organizations } = viewer.value
        for (const { kind, id, ...given } of shared.value) {
          const level = levelFor({ guest: guest.value, organizations }, given)
          if (!isPaid(kind) || level === null) continue
          levels.set(id, { kind, level: wider(levels.get(id)?.level ?? null, level) ?? level })
        }
        for (const { id } of own.value) levels.delete(id)
        const found = await Promise.all(
          [...levels].map(async ([id, { kind, level }]) => ({
            id,
            kind,
            level,
            thing: await options.thingOf(kind, id),
          })),
        )
        const ownRooms = await Promise.all(
          own.value.map(async (view) => {
            const kind: PaidKind = view.agent === 'channel' ? 'channel' : 'agent'
            // Only the members of a channel may be someone else's.
            const thing = kind === 'channel' ? await options.thingOf(kind, view.id) : null
            const { members = [], working = [] } = (thing?.ok && thing.value) || {}
            return { id: view.id, kind, view, members, working }
          }),
        )
        const theirs = found.flatMap(({ id, kind, level, thing }) => {
          if (!thing.ok || thing.value?.view === undefined) return []
          const { view, members = [], working = [], resource } = thing.value
          const { owner } = resource.placement
          return view.deletedAt === null && owner.kind === 'person'
            ? [{ id, kind, level, view, members, working, owner: owner.personId }]
            : []
        })
        if (found.some(({ thing }) => !thing.ok)) return unavailable()

        const ids = (kind: PaidKind) =>
          [...ownRooms, ...theirs].filter((it) => it.kind === kind).map(({ id }) => id)
        const [agents, channels, open] = await Promise.all([
          access.ofAll('agent', ids('agent')),
          access.ofAll('channel', ids('channel')),
          links.of([...ids('agent'), ...ids('channel')]),
        ])
        if (!agents.ok || !channels.ok || !open.ok) return unavailable()
        const linked = new Set(open.value.map(({ roomId }) => roomId))

        const met = new Map<string, MetAgent>()
        const known = new Set<string>([person])
        /** Each room, with those who came by its link: who they are is read with everyone. */
        const gathered: { readonly room: SharedRoomView; readonly byLink: readonly string[] }[] = []
        const add = (
          room: {
            id: string
            kind: PaidKind
            members: readonly MetAgent[]
            working: readonly string[]
          },
          owner: string,
          view: ConversationView,
          level: AccessLevel | null,
        ) => {
          const given = (room.kind === 'agent' ? agents : channels).value.get(room.id) ?? []
          const byName = new Set<string>()
          const byLink = new Set<string>()
          for (const { to, link } of given)
            if (to.kind === 'person') (link === undefined ? byName : byLink).add(to.personId)
          for (const id of byName) byLink.delete(id)
          const { members } = room
          const others = [...new Set([owner, ...byName, ...members.map((it) => it.owner)])].filter(
            (id) => id !== person,
          )
          // A stranger who came by a link learns whose the room is, and nobody else.
          const shown = guest.value ? others.filter((id) => id === owner) : others
          if (level === null && others.length === 0 && byLink.size === 0 && !linked.has(room.id))
            return
          for (const id of shown) known.add(id)
          if (room.kind === 'agent') {
            const wears = view.look?.wears
            met.set(room.id, {
              id: room.id,
              name: view.title,
              owner,
              ...(wears === undefined ? {} : { wears }),
            })
          }
          for (const member of members) {
            met.set(member.id, member)
            if (!guest.value) known.add(member.owner)
          }
          const mine = given.find(
            ({ to, link }) => link === undefined && to.kind === 'person' && to.personId === person,
          )
          const gave = guest.value
            ? []
            : given.flatMap(({ to, link, givenBy }) =>
                link === undefined && to.kind === 'person' && givenBy === person
                  ? [to.personId]
                  : [],
              )
          const came = guest.value ? [] : [...byLink].filter((id) => id !== person)
          const kept: SharedRoomView = {
            id: room.id,
            kind: room.kind,
            owner,
            level,
            people: shown,
            guests: 0,
            gave: [...new Set(gave)],
            link: linked.has(room.id) && !guest.value,
            agents: room.kind === 'agent' ? [room.id] : (view.members ?? []),
            ...(room.working.length === 0 ? {} : { working: room.working }),
            // How its owner arranged it is theirs alone.
            ...(level === null
              ? {}
              : { room: { ...view, folder: null, favorite: false, hidden: false } }),
            ...(mine === undefined
              ? {}
              : { given: { by: mine.givenBy, at: mine.givenAt.toISOString() } }),
          }
          gathered.push({ room: kept, byLink: came })
        }
        for (const room of ownRooms) add(room, person, room.view, null)
        for (const room of theirs) add(room, room.owner, room.view, room.level)

        const { asks, blocked, contacts: friends, asked } = circle.value
        const asking = asks.filter((id) => !blocked.includes(id))
        for (const id of [...friends, ...asked, ...asking, ...blocked]) known.add(id)
        const came = gathered.flatMap(({ byLink }) => byLink)
        const seen = await knows.views([...new Set([...known, ...came])])
        const me = seen?.get(person)
        if (seen === null || me === undefined) return unavailable()
        // Whoever made an account since they came by a link is someone like the others there; only a
        // guest, who has no username, is counted and not named.
        const rooms = gathered.map(({ room, byLink }): SharedRoomView => {
          const named = byLink.filter((id) => seen.get(id)?.username != null)
          for (const id of named) known.add(id)
          return {
            ...room,
            people: [...new Set([...room.people, ...named])],
            guests: byLink.length - named.length,
          }
        })
        const strangers = new Set([...asked, ...asking, ...blocked])
        const view = ({ here, ...rest }: PersonView): PersonView =>
          here && !strangers.has(rest.id) ? { ...rest, here } : rest
        return inList({
          me,
          people: [...seen.values()].filter(({ id }) => id !== person && known.has(id)).map(view),
          agents: [...met.values()].map((agent) =>
            chosenBy(agent, {
              owner: agent.owner,
              things: [{ kind: 'agent', id: agent.id, level: 'manage' }],
            }),
          ),
          rooms,
          contacts: friends,
          asked,
          asks: asking,
          blocked,
        } satisfies AroundView)
      },
    },
  ]
}
