// Where the conversations of each person are in a database of their own, as in a Durable Object, two
// databases name the same people and rooms. A foreign key holds inside one database only, so each one
// has the rows its own rows name (ADR 0082): the common database learns every room, and the person's
// one learns the people and organizations it names.

import { and, eq, inArray, sql } from 'drizzle-orm'
import type { AgentStore, Place } from '../agents/port.ts'
import { people } from '../auth/adapters/sqlite/schema.ts'
import { organizations } from '../orgs/adapters/sqlite/schema.ts'
import { fail, ok, type Result } from '../result.ts'
import { conversations, rooms } from '../agents/adapters/sqlite/schema.ts'
import type { AgentsStorage } from '../runtime.ts'
import type { SeenStore } from '../seen/port.ts'
import { chunks, type SqliteDatabase, type SqliteSyncDatabase } from '../storage.ts'

type Unavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Rows of rooms one statement writes: D1 binds at most 100 values. */
const ROOMS_AT_ONCE = 45

async function attempt(run: () => unknown): Promise<Result<void, Unavailable>> {
  try {
    await run()
    return ok(undefined)
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

/** What keeps the rows both databases name, over the common one and the own one of `personId`. */
export function partedRooms(common: SqliteDatabase, own: SqliteSyncDatabase, personId: string) {
  const person = (id: string) =>
    own
      .insert(people)
      .values({ id, name: '', createdAt: new Date(0) })
      .onConflictDoNothing()
      .run()
  const organization = (id: string | null | undefined) => {
    if (id == null) return
    own
      .insert(organizations)
      .values({ id, name: '', createdAt: new Date(0) })
      .onConflictDoNothing()
      .run()
  }
  /** Says to the common database whose the rooms are. */
  const announce = async (found: readonly { readonly id: string; readonly personId: string }[]) => {
    for (const some of chunks(found, ROOMS_AT_ONCE))
      await common
        .insert(rooms)
        .values([...some])
        .onConflictDoUpdate({ target: rooms.id, set: { personId: sql`excluded.person_id` } })
  }

  /**
   * Refuses to a channel, whose place was `before`, an agent that no database has, which the foreign
   * key of one cannot tell.
   */
  const members = async (place: Place | null | undefined, before?: Place | null) => {
    if (place?.kind !== 'channel') return
    const there = before?.kind === 'channel' ? before.members : []
    const ids = place.members.filter((id) => !there.includes(id))
    if (ids.length === 0) return
    const here = own
      .select({ id: conversations.id })
      .from(conversations)
      .where(inArray(conversations.id, ids))
      .all()
    const away = ids.filter((id) => !here.some((it) => it.id === id))
    for (const some of chunks(away)) {
      const known = await common
        .select({ id: rooms.id })
        .from(rooms)
        .where(inArray(rooms.id, [...some]))
      if (known.length < some.length) throw new Error('an agent of the channel is nowhere')
    }
  }

  const store = (agents: AgentStore): AgentStore => ({
    ...agents,
    async openRoom(id, owner) {
      const known = await attempt(async () => {
        person(owner)
        await announce([{ id, personId: owner }])
      })
      return known.ok ? agents.openRoom(id, owner) : known
    },
    async createConversation(conversation, first) {
      const { id, owner, organizationId } = conversation
      const known = await attempt(async () => {
        person(owner)
        organization(organizationId)
        await members(conversation.place)
        await announce([{ id, personId: owner }])
      })
      return known.ok ? agents.createConversation(conversation, first) : known
    },
    async updateConversation(id, change) {
      const known = await attempt(async () => {
        organization(change.organizationId)
        if (change.place?.kind !== 'channel') return
        const before = await agents.conversation(id)
        await members(change.place, before.ok ? before.value?.place : null)
      })
      return known.ok ? agents.updateConversation(id, change) : known
    },
    async setTimer(timer) {
      const known = await attempt(() =>
        timer.askedBy === null ? undefined : person(timer.askedBy),
      )
      return known.ok ? agents.setTimer(timer) : known
    },
    async addCheck(check, most) {
      const known = await attempt(() =>
        check.askedBy === null ? undefined : person(check.askedBy),
      )
      return known.ok ? agents.addCheck(check, most) : known
    },
    async erase(ids) {
      const erased = await agents.erase(ids)
      if (!erased.ok) return erased
      return attempt(async () => {
        // A room that already moved to someone else stays theirs.
        for (const some of chunks(ids))
          await common
            .delete(rooms)
            .where(and(eq(rooms.personId, personId), inArray(rooms.id, [...some])))
      })
    },
  })
  const seen = (marks: SeenStore): SeenStore => ({
    ...marks,
    async mark(reader, given) {
      const known = await attempt(() => person(reader))
      return known.ok ? marks.mark(reader, given) : known
    },
  })

  return {
    storage: (storage: AgentsStorage): AgentsStorage => ({
      ...storage,
      store: store(storage.store),
      seen: seen(storage.seen),
    }),
    /**
     * Gives the person's database the person, and the common one the rooms it does not have yet or
     * does not know the person of, such as those made before it had any.
     */
    async meet(): Promise<Result<void, Unavailable>> {
      return attempt(async () => {
        person(personId)
        const mine = own.select({ id: rooms.id, personId: rooms.personId }).from(rooms).all()
        const known = await common
          .select({ id: rooms.id })
          .from(rooms)
          .where(eq(rooms.personId, personId))
        const there = new Set(known.map(({ id }) => id))
        await announce(
          mine.flatMap(({ id, personId: whose }) =>
            whose === null || there.has(id) ? [] : [{ id, personId: whose }],
          ),
        )
      })
    },
  }
}
