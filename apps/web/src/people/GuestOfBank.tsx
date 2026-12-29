// Someone who came by the link of a bank (ADR 0089) has a Wica of their own without an account: their
// Wicamarades, which the bank pays for. One calm line on every page says who pays and what is left,
// and offers the account that keeps all of it. What needs an account is not shown to them.

import { useResource } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useRef, useState } from 'react'
import { describe } from '../failures.ts'
import { PageTitle } from '../shell/title.tsx'
import { SignIn } from '../screens/SignIn.tsx'
import { useBanks } from '../spending/banks.ts'
import { amount } from '../spending/words.ts'
import { P, Row, Standalone, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { handleOf, useRooms } from './people.ts'

/**
 * The pages of a guest: `whole`, those of a person, for one a bank pays for or paid for, who has
 * Wicamarades of their own; `only`, the conversation they came for, for any other.
 */
export function GuestEntry(props: { readonly whole: ReactNode; readonly only: ReactNode }) {
  const banks = useBanks()
  const own = useResource((client) => client.listAgents())
  // A bank that closes under them ends what they spend, not the page they are on.
  const had = useRef(false)
  if (banks.state === 'ready' && banks.value.lent.length > 0) had.current = true
  if (own.state === 'ready' && own.value.agents.length > 0) had.current = true
  if (had.current) return props.whole
  if (banks.state === 'loading' || own.state === 'loading')
    return <Skeleton lines={6} label="Loading" />
  const failed = banks.state === 'failed' ? banks : own.state === 'failed' ? own : null
  if (failed !== null)
    return (
      <Standalone saysReach>
        <PageTitle route={null} />
        <Unread onRetry={failed.reload}>{describe(failed.failure)}</Unread>
      </Standalone>
    )
  return props.only
}

/** Who pays for the guest, how much is left, and the account that keeps what they made. */
export function PaidLine(props: { readonly onSign: (how: 'new' | 'known') => void }) {
  const banks = useBanks()
  const { agents } = useRooms()
  const [warned, setWarned] = useState(false)
  if (banks.state !== 'ready') return null
  const [bank] = banks.value.lent
  const owner = bank && banks.value.people.find(({ id }) => id === bank.owner)
  const who = owner === undefined ? 'Someone' : handleOf(owner)
  return (
    <WebView role="status" style={classes('wica-keep wica-paid')}>
      <WebText style={classes('wica-keep-words')}>
        {bank === undefined
          ? 'Nobody pays for your Wicamarades any more. With an account you keep them, and your own key can pay.'
          : bank.left <= 0
            ? `${who} pays for you, and nothing is left${bank.asked ? '. They were asked for more.' : '.'}`
            : `${who} pays for you: ${amount(bank.left)} left. An account keeps what you make here.`}
      </WebText>
      <WebView style={classes('wica-paid-ways')}>
        <Button variant="ink" onClick={() => props.onSign('new')} label="Create an account" />
        <Button
          variant="quiet"
          onClick={() => (agents.length === 0 ? props.onSign('known') : setWarned(true))}
          label="I have an account"
        />
      </WebView>
      <Dialog open={warned} title="Your Wicamarades stay here" onClose={() => setWarned(false)}>
        <WebView style={classes('wica-share')}>
          <P>
            What you made here does not follow you to an account you already have. The bank does, so
            you can go on there. To keep these Wicamarades, create an account instead.
          </P>
          <Row>
            <Button
              variant="primary"
              onClick={() => props.onSign('new')}
              label="Create an account"
            />
            <Button variant="ink" onClick={() => props.onSign('known')} label="Sign in anyway" />
          </Row>
        </WebView>
      </Dialog>
    </WebView>
  )
}

/** The pages, or the way to an account once the guest asked for it. */
export function useSigning() {
  const [signing, setSigning] = useState<'new' | 'known' | null>(null)
  return {
    sign: setSigning,
    page:
      signing === null ? null : (
        <>
          <PageTitle route={{ page: 'sign-in', error: null }} />
          <SignIn
            error={null}
            joining={{ isNew: signing === 'new', onBack: () => setSigning(null) }}
            onSignedIn={() => location.reload()}
          />
        </>
      ),
  }
}
