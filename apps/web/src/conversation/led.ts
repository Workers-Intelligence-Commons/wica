// What sets apart a conversation that a crab of Wica leads, setup with the house crab (ADR 0068) and
// the making of a new Wicamarade (ADR 0074), from a room's: who stands beside what is said, the
// answers offered as buttons under a question Wica wrote, and what stands where the composer would
// while nobody can answer.

import type { Item } from '@workers-intelligence-commons/wica-client'
import type { SendBody } from '@workers-intelligence-commons/wica-client/api'
import type { State } from '@workers-intelligence-commons/wica-crab'
import type { ReactNode } from 'react'
import type { Request } from './view.ts'

/** The answers a question offers: a click sends one as the person's message. */
export type Answers = {
  /** What they are, for a screen reader, such as "Languages". */
  readonly label: string
  readonly choices: readonly string[]
  /** What the message field offers besides. */
  readonly placeholder: string
}

export type Led = {
  /** The crab beside each turn, by what it does. */
  readonly figure: (state: State) => ReactNode
  /** The class of the turns, by which the stylesheet sets what the crab says. */
  readonly look: string
  /** The answers that stand under the last thing said, `null` when it offers none. */
  readonly answersTo: (last: Item) => Answers | null
  /** In place of the composer, at the end of the conversation, while nobody can answer. */
  readonly instead: ReactNode | null
  /** Above the composer, for as long as it is so. */
  readonly note?: ReactNode
  /** Above the composer, until the person has written something. */
  readonly before?: ReactNode
  /**
   * Whether the work of a turn stays folded while a request waits, as in a talk of a few questions,
   * where what the crab did on the way is not what the person reads.
   */
  readonly folds?: boolean
  /**
   * The sheet of a request that has one of its own here, with what the crab said as it asked;
   * `null` for any other. `onShown` hears what the sheet shows, with what the person changed on it,
   * which a sentence they write instead of its button takes along; `null` once it is gone.
   */
  readonly sheet?: (
    request: Request,
    said: string | null,
    onShown: (answers: SendBody['answers'] | null) => void,
  ) => ReactNode | null
  /** Hears that Wica refused what the person did here, and answers whether the page now says why. */
  readonly onRefused?: () => Promise<boolean>
}
