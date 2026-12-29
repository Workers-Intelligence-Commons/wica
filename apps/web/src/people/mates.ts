// Who else is in a room, as its row, its door and its wall show them: people, Wicamarades, and
// whoever has its link. Pure.

import type { PersonView, SharedRoomView } from '@workers-intelligence-commons/wica-client/api'
import { listed } from '../language/format.ts'
import { say } from '../language/i18n.ts'
import { firstNameOf, handleOf, type People } from './people.ts'

export type Mate =
  | {
      readonly kind: 'person'
      readonly person: PersonView
      /** Whose room it is, when it is not the person's. */
      readonly owns: boolean
    }
  | {
      readonly kind: 'crab'
      readonly id: string
      readonly name: string
      /** Whose it is, when it is not the person's. */
      readonly owner: PersonView | null
      readonly working: boolean
    }
  | { readonly kind: 'link'; readonly guests: number }

export const keyOfMate = (mate: Mate) =>
  mate.kind === 'person' ? mate.person.id : mate.kind === 'crab' ? mate.id : 'link'

/** Those who are here, or at work. */
export const isAlive = (mate: Mate) =>
  mate.kind === 'person' ? mate.person.here === true : mate.kind === 'crab' && mate.working

const rank = (mate: Mate) =>
  mate.kind === 'link' ? 3 : mate.kind === 'person' && mate.owns ? 0 : isAlive(mate) ? 1 : 2

/**
 * The same, whose room it is first and then those who are here or at work: for where nobody presses
 * them one by one, since they move.
 */
export const livelyFirst = (mates: readonly Mate[]): readonly Mate[] =>
  mates.toSorted((a, b) => rank(a) - rank(b))

/** Who else is in a room, whose it is first; nobody in one the person keeps for themselves. */
export function matesIn(
  room: SharedRoomView | undefined,
  members: readonly string[],
  people: People,
  own: ReadonlyMap<string, string>,
  worksThere: (agent: string) => boolean = () => false,
): readonly Mate[] {
  const theirs = room !== undefined && room.level !== null
  const persons = (room?.people ?? [])
    .filter((id) => !people.blocked.has(id))
    .map((id): Mate => {
      const owns = theirs && id === room.owner
      return { kind: 'person', person: people.personOf(id), owns }
    })
  const crabs = members.flatMap((id): Mate[] => {
    const other = people.met.get(id)
    const name = own.get(id) ?? other?.name
    if (name === undefined) return []
    const owner = own.has(id) || other === undefined ? null : people.personOf(other.owner)
    const working = worksThere(id) || room?.working?.includes(id) === true
    return [{ kind: 'crab', id, name, owner, working }]
  })
  const link: Mate[] =
    room !== undefined && (room.link || room.guests > 0)
      ? [{ kind: 'link', guests: room.guests }]
      : []
  return [...persons, ...crabs, ...link]
}

export const crabWords = (name: string, owner: PersonView | null) =>
  owner === null ? name : say('people:crabOf', { name, owner: handleOf(owner) })

const wordsOf = (mate: Mate) => {
  if (mate.kind === 'link')
    return mate.guests === 0
      ? say('people:anyoneWithLink')
      : say('people:withLink', { count: mate.guests })
  const name = mate.kind === 'crab' ? crabWords(mate.name, mate.owner) : firstNameOf(mate.person)
  if (!isAlive(mate)) return name
  return say(mate.kind === 'crab' ? 'people:crabAtWork' : 'people:personHere', { name })
}

/** What a screen reader hears of a room's people, and what the tooltip says in full. */
export const matesWords = (mates: readonly Mate[]) =>
  mates.length === 0 ? '' : say('people:with', { names: mates.map(wordsOf).join(', ') })

export const MATES_SHOWN = 4

/** Those shown: one more than fits takes the place its count would. */
export const shownOf = (mates: readonly Mate[], most = MATES_SHOWN) =>
  mates.length === most + 1 ? mates : mates.slice(0, most)

/** The line that says who answers in a channel now, whole whatever the width. */
export function answeringWords(mates: readonly Mate[]): string {
  const names = mates.flatMap((mate) =>
    mate.kind === 'crab' && mate.working ? [crabWords(mate.name, mate.owner)] : [],
  )
  if (names.length === 0) return ''
  if (names.length === 1) return say('people:answering', { name: names[0]! })
  return say('people:answeringMany', { names: listed(names) })
}
