// The banks of the person and those others let them spend from (ADR 0089), kept current while the
// page is in sight: someone may wait for credit at any moment. Every place that shows them reads
// them from one provider.

import type {
  BanksView,
  BankView,
  CreditAskView,
  PersonView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Resource, useResource } from '@workers-intelligence-commons/wica-react'
import { createContext, createElement, type ReactNode, useContext, useEffect } from 'react'
import { dollars } from '../language/format.ts'
import { say } from '../language/i18n.ts'
import { useAlone } from '../people/people.ts'

const NONE: BanksView = { banks: [], lent: [], keys: [], people: [] }
/** How often they are read again: no stream says that someone else spent. */
const EVERY_MS = 10_000

const BanksContext = createContext<Resource<BanksView>>({
  state: 'ready',
  value: NONE,
  reload: async () => {},
})
export const useBanks = () => useContext(BanksContext)

export function BanksProvider(props: { readonly children?: ReactNode }) {
  // On a Wica of one person there is nobody to lend to.
  const alone = useAlone()
  const read = useResource(
    async (client) => (alone ? ({ ok: true, value: NONE } as const) : client.banks()),
    String(alone),
    'banks',
  )
  const { reload } = read
  useEffect(() => {
    if (alone) return
    const again = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    const timer = setInterval(again, EVERY_MS)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [alone, reload])
  return createElement(BanksContext.Provider, { value: read }, props.children)
}

/** Someone who waits for credit, as a story of the hall and the page of the bank show it. */
export type CreditAsk = {
  readonly bank: Pick<BankView, 'id' | 'name' | 'left'>
  readonly ask: CreditAskView
  readonly person: PersonView
}

export const creditAsks = (view: BanksView): readonly CreditAsk[] =>
  view.banks.flatMap((bank) =>
    bank.asks.map((ask) => ({
      bank,
      ask,
      person: view.people.find(({ id }) => id === ask.person) ?? {
        id: ask.person,
        name: say('people:someone'),
        username: null,
      },
    })),
  )

const round = dollars({ maximumFractionDigits: 0 })
const exact = dollars({ useGrouping: false })
/** A round amount without its cents, such as "$5". */
export const money = (value: number) => (Number.isInteger(value) ? round(value) : exact(value))

/** An amount someone typed, in dollars; `null` for what is none. */
export function moneyIn(typed: string): number | null {
  const clean = typed.replace(/[$\s]/gu, '').replace(',', '.')
  const value = Number(clean)
  return clean === '' || !Number.isFinite(value) || value < 0.01 || value > 10_000
    ? null
    : Math.round(value * 100) / 100
}
export const wrongAmount = () => say('spending:wrongAmount')

/** Why they wait, and what one press does about it. */
export function askWords({ bank, ask, person }: CreditAsk): {
  readonly why: string
  readonly gives: number
} {
  const own = ask.more > 0
  return {
    why: own
      ? say('spending:askOwn', { person: person.name, bank: bank.name })
      : say('spending:askEmpty', { person: person.name, bank: bank.name }),
    gives: own ? Math.max(ask.more, ask.credit) : ask.credit,
  }
}
