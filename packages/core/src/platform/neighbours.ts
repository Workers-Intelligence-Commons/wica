// How the objects that keep each person's agents reach one another on Cloudflare (ADR 0082): each
// question of a neighbour is one request to the object of its person, whose answer is JSON.

import { and, gt, lt, ne } from 'drizzle-orm'
import { rooms } from '../agents/adapters/sqlite/schema.ts'
import type { Elsewhere, Neighbour } from '../agents/elsewhere.ts'
import type { AgentFailure, Conversation } from '../agents/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { SqliteDatabase } from '../storage.ts'
import { ownerOfRoom } from './rooms-apart.ts'

/** Where another person's object asks something of the agents of this one, by its name. */
export const NEIGHBOUR_PATH = '/.wica/neighbour/'

const QUESTIONS = [
  'look',
  'welcome',
  'hand',
  'seat',
  'doing',
  'answer',
  'order',
  'say',
  'unanswered',
  'accessChanged',
  'leave',
  'creditCame',
] as const
type Question = (typeof QUESTIONS)[number]

const unreached = (cause: unknown): Result<never, AgentFailure> =>
  fail({ _tag: 'StorageUnavailable', cause })

/** A conversation as JSON carried it, with its dates. */
const revived = (kept: Conversation): Conversation => ({
  ...kept,
  createdAt: new Date(kept.createdAt),
  deletedAt: kept.deletedAt === null ? null : new Date(kept.deletedAt),
})

/** The object of a person, which `send` reaches, as the neighbour of this one. */
function neighbourAt(send: (request: Request) => Promise<Response>): Neighbour {
  const ask = async <A>(
    question: Question,
    ...given: readonly unknown[]
  ): Promise<Result<A, AgentFailure>> => {
    const request = new Request(`https://wica.invalid${NEIGHBOUR_PATH}${question}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(given),
    })
    try {
      const answer = await send(request)
      if (!answer.ok) return unreached(answer.status)
      return (await answer.json()) as Result<A, AgentFailure>
    } catch (cause) {
      return unreached(cause)
    }
  }
  return {
    async look(id) {
      const found = await ask<Conversation | null>('look', id)
      return found.ok && found.value !== null ? ok(revived(found.value)) : found
    },
    welcome: (joining) => ask('welcome', joining),
    hand: (channel, agentId, wake) => ask('hand', channel, agentId, wake),
    seat: (id, said) => ask('seat', id, said),
    doing: (id, seen) => ask('doing', id, seen),
    answer: (id, writer, seen) => ask('answer', id, writer, seen),
    order: (id, order) => ask('order', id, order),
    say: (channelId, said) => ask('say', channelId, said),
    unanswered: (channelId, said, agentId) => ask('unanswered', channelId, said, agentId),
    accessChanged: (id) => ask('accessChanged', id),
    leave: (channelId, agentId) => ask('leave', channelId, agentId),
    creditCame: (id) => ask('creditCame', id),
  }
}

/** Answers the question of another person's object; `null` when the request asks none. */
export async function answerNeighbour(
  request: Request,
  neighbour: Neighbour,
): Promise<Response | null> {
  const { pathname } = new URL(request.url)
  if (request.method !== 'POST' || !pathname.startsWith(NEIGHBOUR_PATH)) return null
  const question = QUESTIONS.find((it) => it === pathname.slice(NEIGHBOUR_PATH.length))
  if (question === undefined) return new Response(null, { status: 404 })
  const given = (await request.json()) as readonly unknown[]
  const answer = neighbour[question] as (
    ...given: readonly unknown[]
  ) => Promise<Result<unknown, AgentFailure>>
  const answered = await answer(...given)
  if (answered.ok) return Response.json({ ok: true, value: answered.value ?? null })
  const { failure } = answered
  // What went wrong inside a storage may not be readable as JSON.
  return Response.json(
    failure._tag === 'StorageUnavailable' ? unreached(String(failure.cause)) : answered,
  )
}

/** The agents of everyone but `person`, each in the object `forward` reaches. */
export function agentsApart(options: {
  /** The common database, which says whose each room is. */
  readonly db: SqliteDatabase
  readonly person: string
  readonly forward: (personId: string, request: Request) => Promise<Response>
  readonly soon: () => Promise<void>
}): Elsewhere {
  const { db, person, forward, soon } = options
  return {
    person,
    ownerOf: (id) => ownerOfRoom(db, id),
    of: (personId) => neighbourAt((request) => forward(personId, request)),
    async seatsOf(channelId) {
      try {
        const found = await db
          .select({ id: rooms.id, owner: rooms.personId })
          .from(rooms)
          // The seats of a channel are named after it (`seatId`), and `;` follows `:`.
          .where(
            and(
              gt(rooms.id, `${channelId}:`),
              lt(rooms.id, `${channelId};`),
              ne(rooms.personId, person),
            ),
          )
        return ok(found.flatMap(({ id, owner }) => (owner === null ? [] : [{ id, owner }])))
      } catch (cause) {
        return unreached(cause)
      }
    },
    soon,
  }
}
