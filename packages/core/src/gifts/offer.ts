// What the link of a copy shows to whoever opens it (ADR 0109): the one reading both the page and the
// agents' tool go through, so that a link opens, or does not, in the same way for both.

import type { CopyOfferView, GrantableView } from '@workers-intelligence-commons/wica-client/api'
import type { Principal } from '../auth/port.ts'
import { chosenBy, Refusal, writtenBy } from '../services/port.ts'
import type { Gift, GiftStore } from './port.ts'

export type OfferOptions = {
  readonly store: Pick<GiftStore, 'byToken' | 'opensTo'>
  /** How whoever gives it is called; `null` when that cannot be read. */
  readonly giver: (personId: string) => Promise<CopyOfferView['by'] | null>
  /** Which of these skills the person may use; `null` when that cannot be read. */
  readonly usable: (
    personId: string,
    skills: readonly string[],
  ) => Promise<readonly GrantableView[] | null>
  /** Whether the principal may make a Wicamarade; `null` when that cannot be read. */
  readonly makes: (principal: Principal) => Promise<boolean | null>
}

const ENDED = 'This link is closed. Ask whoever sent it for a new one.'
export const ended = () => new Refusal('LinkEnded', ENDED)
const unavailable = () => new Refusal('StorageUnavailable')

export type Opened = {
  readonly gift: Gift
  readonly by: CopyOfferView['by']
  /** The skills it names that the person may use; none for someone not signed in. */
  readonly skills: readonly GrantableView[]
}

/** What the link gives `personId`, `null` for someone not signed in, or why it gives nothing. */
export async function opened(
  { store, giver, usable }: OfferOptions,
  token: string,
  personId: string | null,
): Promise<Opened | Refusal> {
  const found = await store.byToken(token)
  if (!found.ok) return unavailable()
  const gift = found.value
  if (gift === null) return ended()
  const opens = await store.opensTo(gift.id, personId)
  if (!opens.ok) return unavailable()
  if (!opens.value) return ended()
  const { skills } = gift.parts
  const [by, names] = await Promise.all([
    giver(gift.madeBy),
    personId === null || skills === null || skills.length === 0 ? [] : usable(personId, skills),
  ])
  return by === null || names === null ? unavailable() : { gift, by, skills: names }
}

/** The same, as they read it. */
export async function offer(
  options: OfferOptions,
  token: string,
  principal: Principal | null,
): Promise<CopyOfferView | Refusal> {
  const found = await opened(options, token, principal?.personId ?? null)
  if (found instanceof Refusal) return found
  const takes = principal === null ? false : await options.makes(principal)
  if (takes === null) return unavailable()
  const { madeBy, parts } = found.gift
  const { name, about, instructions, needs } = parts
  const view = chosenBy(
    {
      name,
      about,
      instructions,
      needs,
      by: chosenBy(found.by, { owner: madeBy }),
      mine: madeBy === principal?.personId,
      skills: found.skills.map((skill) => skill.name),
      takes,
    },
    { owner: madeBy },
  )
  return writtenBy(view, [madeBy])
}
