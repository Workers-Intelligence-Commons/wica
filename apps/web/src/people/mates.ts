// Who else is in a room, as its row, its door and its wall show them: people, Wicamarades, and
// whoever has its link. Pure.

import type { PersonView, SharedRoomView } from '@workers-intelligence-commons/wica-client/api'
import { firstNameOf, handleOf, type People } from './people.ts'

export type Mate =
  | { readonly kind: 'person'; readonly person: PersonView }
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

const livelyFirst = (mates: readonly Mate[]) =>
  mates.toSorted((a, b) => Number(isAlive(b)) - Number(isAlive(a)))

/** Who else is in a room; nobody in one the person keeps for themselves. */
export function matesIn(
  room: SharedRoomView | undefined,
  members: readonly string[],
  people: People,
  own: ReadonlyMap<string, string>,
  worksThere: (agent: string) => boolean = () => false,
): readonly Mate[] {
  const persons = (room?.people ?? [])
    .filter((id) => !people.blocked.has(id))
    .map((id): Mate => ({ kind: 'person', person: people.personOf(id) }))
  // Whose room it is stands first, whoever else moves.
  const theirs = room !== undefined && room.level !== null
  const [first, ...others] = theirs ? persons : []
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
  return [
    ...(first ? [first] : []),
    ...livelyFirst([...(theirs ? others : persons), ...crabs]),
    ...link,
  ]
}

export const crabWords = (name: string, owner: PersonView | null) =>
  owner === null ? name : `${name} of ${handleOf(owner)}`

const wordsOf = (mate: Mate) => {
  if (mate.kind === 'link')
    return mate.guests === 0
      ? 'anyone with the link'
      : `${mate.guests} ${mate.guests === 1 ? 'person' : 'people'} with the link`
  return mate.kind === 'crab'
    ? `${crabWords(mate.name, mate.owner)}${mate.working ? ' (at work)' : ''}`
    : `${firstNameOf(mate.person)}${mate.person.here ? ' (here)' : ''}`
}

/** What a screen reader hears of a room's people, and what the tooltip says in full. */
export const matesWords = (mates: readonly Mate[]) =>
  mates.length === 0 ? '' : `With ${mates.map(wordsOf).join(', ')}`

export const MATES_SHOWN = 4

/** Those shown: one more than fits takes the place its count would. */
export const shownOf = (mates: readonly Mate[]) =>
  mates.length === MATES_SHOWN + 1 ? mates : mates.slice(0, MATES_SHOWN)

/** The line that says who answers in a channel now, whole whatever the width. */
export function answeringWords(mates: readonly Mate[]): string {
  const names = mates.flatMap((mate) =>
    mate.kind === 'crab' && mate.working ? [crabWords(mate.name, mate.owner)] : [],
  )
  if (names.length === 0) return ''
  if (names.length === 1) return `${names[0]} is answering`
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are answering`
}
