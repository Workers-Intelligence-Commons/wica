// What pays for a Wicamarade (ADR 0089): the person's own key or one of the banks they can spend
// from, chosen in its settings; and what pays for what others ask of it, chosen as it is shared.

import type { BanksView, PayerView } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import { handleOf } from '../people/people.ts'
import { useBusy } from '../ui/busy.ts'
import { Choice, Help } from '../ui/kit.tsx'
import { WebView } from '../ui/web.ts'
import { useBanks } from './banks.ts'
import { amount } from './words.ts'

const KEY = ''

/** Two banks of one name are told apart by whose they are. */
const optionsOf = ({ banks, lent, people }: BanksView) => [
  { value: KEY, label: 'My own key' },
  ...banks.map(({ id, name }) => ({ value: id, label: name })),
  ...lent.map(({ id, name, owner }) => {
    const whose = people.find((it) => it.id === owner)
    return { value: id, label: whose === undefined ? name : `${name}, of ${handleOf(whose)}` }
  }),
]

const leftWords = (paid: PayerView, name: string): string =>
  paid.gone
    ? `The bank that paid for ${name} is gone, so nothing pays now. Choose what does.`
    : paid.bank === null
      ? `Your own access to models pays for ${name}.`
      : `${amount(paid.bank.left)} left for you there. ${name} answers with the models of that bank.`

/**
 * What pays for a Wicamarade of the person; nothing where they have no bank to choose, unless they
 * came for it: `always`.
 */
export function Payer(props: {
  readonly room: string
  readonly name: string
  readonly always?: boolean
}) {
  const { room, name } = props
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const banks = useBanks()
  const paid = useResource((c) => c.payer(room), room)
  if (paid.state !== 'ready' || banks.state !== 'ready') return null
  const options = optionsOf(banks.value)
  if (props.always !== true && options.length === 1 && !paid.value.gone && paid.value.bank === null)
    return null
  const choose = (bank: string) =>
    void busy.run(bank, async () => {
      const chosen = await client.choosePayer(room, bank === KEY ? null : bank)
      if (!chosen.ok) notice({ text: describe(chosen.failure), warn: true })
      await Promise.all([paid.reload(), banks.reload()])
    })
  return (
    <WebView>
      <Choice
        label="What pays for it"
        options={options}
        value={paid.value.gone ? null : (paid.value.bank?.id ?? KEY)}
        onChange={choose}
        disabled={busy.any}
      />
      <Help>{leftWords(paid.value, name)}</Help>
    </WebView>
  )
}

/** What pays for what others ask, on the way to sharing: `null` is the person's own access. */
export function PaysForOthers(props: {
  /** What pays without a bank, in words. */
  readonly words: string
  /** The provider of the model it answers with; left out where there are several. */
  readonly provider?: string | undefined
  readonly value: string | null
  readonly onChange: (bank: string | null) => void
}) {
  const banks = useBanks()
  const own = banks.state === 'ready' ? banks.value.banks : []
  const chosen = own.find(({ id }) => id === props.value)
  if (own.length === 0)
    return (
      <Help>
        {`${props.words} To say how much they may spend, `}
        <Link to={{ page: 'spending', of: null, bank: null }}>make a bank</Link>.
      </Help>
    )
  return (
    <>
      <Choice
        label="What pays"
        labelHidden
        options={[
          { value: KEY, label: 'My own access' },
          ...own.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        value={props.value ?? KEY}
        onChange={(bank) => props.onChange(bank === KEY ? null : bank)}
      />
      <Help>
        {chosen === undefined
          ? props.words
          : `${amount(chosen.left)} left in it${chosen.perPerson === null ? '' : `, ${amount(chosen.perPerson)} at most for each person`}.${
              props.provider === undefined || props.provider === chosen.provider.id
                ? ''
                : ` It answers them with a model of ${chosen.provider.name}, which this bank is on.`
            } When it runs out, their work stops and you are asked for more.`}
      </Help>
    </>
  )
}
