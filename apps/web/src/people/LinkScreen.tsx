// What a link opens (ADR 0087): the room of a Wicamarade or a channel, at once and without a form, for
// someone signed in as for someone who has no account; or Home, once a bank pays for them (ADR 0089).

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { people as english } from '../language/en/people.ts'
import { useWords } from '../language/i18n.ts'
import { LinkButton } from '../Link.tsx'
import { pathOf } from '../navigation.ts'
import { Heading, P, Row, Standalone, Unread, WicaMark } from '../ui/kit.tsx'

type State =
  | { readonly at: 'opening' | 'ended' | 'crowded' }
  | { readonly at: 'failed'; readonly text: string }

export function LinkScreen() {
  const t = useWords()
  const client = useWicaClient()
  const [state, setState] = useState<State>({ at: 'opening' })
  const open = useCallback(async () => {
    const token = location.hash.slice(1)
    if (token === '') return setState({ at: 'ended' })
    setState({ at: 'opening' })
    const opened = await client.openLink(token)
    if (!opened.ok)
      return setState(
        opened.failure._tag === 'LinkEnded'
          ? { at: 'ended' }
          : opened.failure._tag === 'TooManyTries'
            ? { at: 'crowded' }
            : { at: 'failed', text: describe(opened.failure) },
      )
    const { kind, id } = opened.value
    // The page loads anew, as the guest Wica has just made.
    location.replace(
      pathOf(
        kind === 'bank'
          ? { page: 'home' }
          : kind === 'agent'
            ? { page: 'agent', agentId: id }
            : { page: 'conversation', conversationId: id },
      ),
    )
  }, [client])
  // Another link pasted in the same tab changes only what follows the `#`.
  useEffect(() => {
    void open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [open])
  if (state.at === 'opening') return <Skeleton lines={6} label={t('people:opening')} />
  return (
    <Standalone>
      <WicaMark height={56} />
      {state.at === 'failed' ? (
        <>
          <Heading>{t('people:comeIn')}</Heading>
          <Unread onRetry={open}>{state.text}</Unread>
        </>
      ) : state.at === 'crowded' ? (
        <>
          <Heading>{t('people:crowded')}</Heading>
          <P>{t('people:crowdedExplained')}</P>
        </>
      ) : (
        <LinkIsClosed />
      )}
      {state.at === 'failed' ? null : (
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label={t('people:toWica')} />
        </Row>
      )}
    </Standalone>
  )
}

/**
 * The title of a page whose room ended for whoever had it open, in English alone: a page says
 * `people:noLongerShared` instead, and this leaves once the page of a conversation does too.
 */
export const NO_LONGER_SHARED = english.noLongerShared

/** What a guest reads when the room they had open ends for them: its link closed, or they were removed. */
export function HasEnded() {
  const t = useWords()
  return (
    <>
      <Heading>{t('people:noLongerShared')}</Heading>
      <P>{t('people:endedExplained')}</P>
    </>
  )
}

/** Why a link leads nowhere, whoever ended it. */
export function LinkIsClosed() {
  const t = useWords()
  return (
    <>
      <Heading>{t('people:linkClosed')}</Heading>
      <P>{t('people:linkClosedExplained')}</P>
    </>
  )
}
