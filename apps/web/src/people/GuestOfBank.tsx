// Someone who came by the link of a bank (ADR 0089) has a Wica of their own without an account: their
// Wicamarades, which the bank pays for. One calm line on every page says who pays and what is left,
// and offers the account that keeps all of it. What needs an account is not shown to them.

import { useResource } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useRef, useState } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { PageTitle } from '../shell/title.tsx'
import { SignIn } from '../screens/SignIn.tsx'
import { useBanks } from '../spending/banks.ts'
import { amount } from '../spending/words.ts'
import { Standalone, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { useOwnAccountRequest } from './account-requests.ts'
import { AskAccount } from './AskAccount.tsx'
import { handleOf } from './people.ts'

/**
 * The pages of a guest: `whole`, those of a person, for one a bank pays for or paid for, who has
 * Wicamarades of their own; `only`, the conversation they came for, for any other.
 */
export function GuestEntry(props: { readonly whole: ReactNode; readonly only: ReactNode }) {
  const t = useWords()
  const banks = useBanks()
  const own = useResource((client) => client.listAgents())
  // A bank that closes under them ends what they spend, not the page they are on.
  const had = useRef(false)
  if (banks.state === 'ready' && banks.value.lent.length > 0) had.current = true
  if (own.state === 'ready' && own.value.agents.length > 0) had.current = true
  if (had.current) return props.whole
  if (banks.state === 'loading' || own.state === 'loading')
    return <Skeleton lines={6} label={t('people:loading')} />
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
export function PaidLine(props: {
  readonly onSign: (how: 'new' | 'known', email?: string) => void
}) {
  const t = useWords()
  const banks = useBanks()
  const own = useOwnAccountRequest()
  if (banks.state !== 'ready') return null
  const [bank] = banks.value.lent
  const owner = bank && banks.value.people.find(({ id }) => id === bank.owner)
  const who = owner === undefined ? t('people:someone') : handleOf(owner)
  return (
    <WebView style={classes('wica-keep wica-paid')}>
      <WebText role="status" style={classes('wica-keep-words')}>
        {bank === undefined
          ? t('people:paidNobody')
          : bank.left <= 0
            ? t(bank.asked ? 'people:paidEmptyAsked' : 'people:paidEmpty', { who })
            : t('people:paidLeft', { who, amount: amount(bank.left) })}
      </WebText>
      <WebView style={classes('wica-paid-ways')}>
        {own.state === 'ready' ? (
          <AskAccount
            own={own.value}
            onAsked={own.reload}
            onCreate={(email) => props.onSign('new', email)}
          />
        ) : null}
        <Button
          variant="quiet"
          onClick={() => props.onSign('known')}
          label={t('people:haveAccount')}
        />
      </WebView>
    </WebView>
  )
}

/** The pages, or the way to an account once the guest asked for it. */
export function useSigning() {
  const [signing, setSigning] = useState<'new' | 'known' | null>(null)
  /** The address an administrator accepted. */
  const [accepted, setAccepted] = useState<string | undefined>(undefined)
  return {
    sign: (how: 'new' | 'known', email?: string) => {
      setAccepted(email)
      setSigning(how)
    },
    page:
      signing === null ? null : (
        <>
          <PageTitle route={{ page: 'sign-in', error: null }} />
          <SignIn
            error={null}
            joining={{
              isNew: signing === 'new',
              made: true,
              onBack: () => setSigning(null),
              ...(accepted === undefined ? {} : { email: accepted }),
            }}
            onSignedIn={() => location.reload()}
          />
        </>
      ),
  }
}
