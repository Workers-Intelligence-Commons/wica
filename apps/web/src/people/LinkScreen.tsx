// What a link opens (ADR 0087): the room of a Wicamarade or a channel, at once and without a form, for
// someone signed in as for someone who has no account; or Home, once a bank pays for them (ADR 0089).

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { pathOf } from '../navigation.ts'
import { Heading, P, Row, Standalone, Unread, WicaMark } from '../ui/kit.tsx'

type State =
  | { readonly at: 'opening' | 'ended' | 'crowded' }
  | { readonly at: 'failed'; readonly text: string }

export function LinkScreen() {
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
  if (state.at === 'opening') return <Skeleton lines={6} label="Opening the conversation" />
  return (
    <Standalone>
      <WicaMark height={56} />
      {state.at === 'failed' ? (
        <>
          <Heading>Come in</Heading>
          <Unread onRetry={open}>{state.text}</Unread>
        </>
      ) : state.at === 'crowded' ? (
        <>
          <Heading>Many people are coming in</Heading>
          <P>
            Wica lets only so many people in at a time by a link. Try again in a quarter of an hour,
            or sign in if you have an account.
          </P>
        </>
      ) : (
        <LinkIsClosed />
      )}
      {state.at === 'failed' ? null : (
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label="Go to Wica" />
        </Row>
      )}
    </Standalone>
  )
}

/** The title of a page whose room ended for whoever had it open. */
export const NO_LONGER_SHARED = 'This is no longer shared with you'

/** What a guest reads when the room they had open ends for them: its link closed, or they were removed. */
export const HasEnded = () => (
  <>
    <Heading>{NO_LONGER_SHARED}</Heading>
    <P>
      You could open this conversation by a link, and this ended. Ask whoever sent it for a new one,
      or sign in if they shared with your account.
    </P>
  </>
)

/** Why a link leads nowhere, whoever ended it. */
export const LinkIsClosed = () => (
  <>
    <Heading>This link is closed</Heading>
    <P>
      Whoever sent it closed it, or part of its address is missing. Ask them for a new one, or sign
      in if they shared with your account.
    </P>
  </>
)
