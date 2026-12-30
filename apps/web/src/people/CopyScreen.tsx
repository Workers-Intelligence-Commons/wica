// What the link that gives a copy of a Wicamarade opens (ADR 0109): who gives it, what it is for and
// the whole text it follows, which someone else wrote, before the person makes one of their own. It
// is read without an account; making the copy needs one, so whoever has none signs in and comes back.

import type { CopyOfferView } from '@workers-intelligence-commons/wica-client/api'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { Crab } from '@workers-intelligence-commons/wica-crab'
import { useCallback, useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { LinkButton } from '../Link.tsx'
import { pathOf } from '../navigation.ts'
import { SignIn } from '../screens/SignIn.tsx'
import { useBusy } from '../ui/busy.ts'
import { Failure, Heading, Help, P, Row, Standalone, Unread, WicaMark } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { forgetCopy, keepCopy } from './kept.ts'
import { useIsGuest } from './people.ts'
import { Part } from './ShareWindow.tsx'

type State =
  | { readonly at: 'opening' | 'ended' | 'crowded' }
  | { readonly at: 'failed'; readonly text: string }
  | { readonly at: 'offered'; readonly token: string; readonly offer: CopyOfferView }

export function CopyScreen() {
  const t = useWords()
  const client = useWicaClient()
  const guest = useIsGuest()
  const [state, setState] = useState<State>({ at: 'opening' })
  const [signing, setSigning] = useState(false)
  const open = useCallback(async () => {
    // Whoever was sent back here after signing in is here.
    forgetCopy()
    const token = location.hash.slice(1)
    if (token === '') return setState({ at: 'ended' })
    setState({ at: 'opening' })
    const read = await client.copyOffer(token)
    if (read.ok) return setState({ at: 'offered', token, offer: read.value })
    setState(
      read.failure._tag === 'LinkEnded'
        ? { at: 'ended' }
        : read.failure._tag === 'TooManyTries'
          ? { at: 'crowded' }
          : { at: 'failed', text: describe(read.failure) },
    )
  }, [client])
  // Another link pasted in the same tab changes only what follows the `#`.
  useEffect(() => {
    void open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [open])
  if (state.at === 'opening') return <Skeleton lines={6} label={t('people:opening')} />
  if (state.at === 'offered' && signing)
    return (
      <SignIn
        error={null}
        {...(guest ? { joining: { isNew: false, onBack: () => setSigning(false) } } : {})}
        onSignedIn={() => location.reload()}
      />
    )
  if (state.at === 'offered')
    return (
      <Offer
        {...state}
        onSign={() => {
          // An email, or the page of an SSO, comes back elsewhere.
          keepCopy(state.token)
          setSigning(true)
        }}
        onEnded={() => setState({ at: 'ended' })}
      />
    )
  return (
    <Standalone>
      <WicaMark height={56} />
      {state.at === 'failed' ? (
        <>
          <Heading>{t('people:offerUnread')}</Heading>
          <Unread onRetry={open}>{state.text}</Unread>
        </>
      ) : state.at === 'crowded' ? (
        <>
          <Heading>{t('people:offerUnread')}</Heading>
          <P>{t('people:offerCrowded')}</P>
        </>
      ) : (
        <>
          <Heading>{t('people:linkClosed')}</Heading>
          <P>{t('people:offerClosed')}</P>
        </>
      )}
      {state.at === 'failed' ? null : (
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label={t('people:toWica')} />
        </Row>
      )}
    </Standalone>
  )
}

function Offer(props: {
  readonly token: string
  readonly offer: CopyOfferView
  readonly onSign: () => void
  readonly onEnded: () => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const busy = useBusy()
  const { offer, token } = props
  const { by } = offer
  const [failure, setFailure] = useState<string | null>(null)
  /** Every press on this page asks for the same copy. */
  const [action] = useState(() => crypto.randomUUID())
  const who =
    by.username === null ? by.name : t('people:offerWho', { name: by.name, username: by.username })
  const take = () =>
    busy.run('take', async () => {
      setFailure(null)
      const made = await client.takeCopy(token, action)
      if (made.ok) return location.replace(pathOf({ page: 'agent', agentId: made.value.id }))
      if (made.failure._tag === 'LinkEnded') return props.onEnded()
      setFailure(describe(made.failure))
    })
  return (
    <Standalone>
      {/* Nobody yet, so it is the white crab. */}
      <WebView aria-hidden>
        <Crab blank size={96} state="rest" />
      </WebView>
      <Heading>{t('people:offerTitle', { name: offer.name })}</Heading>
      <P>{offer.mine ? t('people:offerMine') : t('people:offerFrom', { who })}</P>
      {offer.about === '' ? null : (
        <Part title={t('people:offerAbout')}>
          <P>{offer.about}</P>
        </Part>
      )}
      <Part title={t('people:offerText')}>
        {offer.mine || offer.instructions === '' ? null : (
          <Help>{t('people:offerTextHint', { name: by.name })}</Help>
        )}
        <WebText style={classes('wica-gifted')} selectable>
          {offer.instructions === '' ? t('people:offerNoText') : offer.instructions}
        </WebText>
      </Part>
      {offer.needs.length === 0 ? null : (
        <Part title={t('people:offerNeeds')}>
          <P>{offer.needs.join(', ')}</P>
        </Part>
      )}
      {offer.skills.length === 0 ? null : (
        <Part title={t('people:offerSkills')}>
          <P>{offer.skills.join(', ')}</P>
        </Part>
      )}
      <P>{t('people:offerYours')}</P>
      <Failure>{failure}</Failure>
      <Row>
        {offer.takes ? (
          <Button
            variant="primary"
            busy={busy.on('take')}
            onClick={() => void take()}
            label={t('people:takeCopy')}
          />
        ) : (
          <Button variant="primary" onClick={props.onSign} label={t('people:signToTakeCopy')} />
        )}
        {/* An installed Wica has no way back of its own. */}
        <LinkButton look="quiet" to={{ page: 'home' }} label={t('people:toWica')} />
      </Row>
    </Standalone>
  )
}
