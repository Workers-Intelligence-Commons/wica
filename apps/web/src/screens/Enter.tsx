// What a link Wica gave opens (ADR 0081): it lets someone in, or confirms the address of the person
// signed in. A press on this page uses it up, not the opening of the page, since the programs that
// check emails open their links too.

import type { LinkView } from '@workers-intelligence-commons/wica-client'
import { useSession, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { forgetHere } from '../forget.ts'
import { LinkButton } from '../Link.tsx'
import { pathOf, type Route } from '../navigation.ts'
import { Form, nameWrong, useFields, useFirstField } from '../signing/form.tsx'
import {
  Failure,
  Heading,
  P,
  Row,
  Standalone,
  submitOnEnter,
  Unread,
  WicaMark,
} from '../ui/kit.tsx'
import { cameIn } from './Arrival.tsx'
import { InApplication } from './InApplication.tsx'

type Read =
  | { readonly state: 'loading' }
  | { readonly state: 'ended' }
  | { readonly state: 'failed'; readonly text: string }
  | { readonly state: 'ready'; readonly token: string; readonly link: LinkView }

const SIGN_IN: Route = { page: 'sign-in', error: null }
const YOUR_WAYS: Route = { page: 'settings', place: { group: 'you', section: 'sign-in' } }

export function Enter() {
  const client = useWicaClient()
  const way = useWayIn()
  const bySso =
    way.state === 'ready' ? way.value.mode === 'sign-in' && way.value.way === 'sso' : null
  const [read, setRead] = useState<Read>({ state: 'loading' })
  const look = useCallback(async () => {
    if (bySso === null) return
    const token = decodeURIComponent(location.hash.slice(1))
    if (token === '') return setRead({ state: 'ended' })
    setRead({ state: 'loading' })
    const link = await (bySso ? client.readTie(token) : client.readLink(token))
    setRead(
      link.ok
        ? { state: 'ready', token, link: link.value }
        : link.failure._tag === 'LinkEnded'
          ? { state: 'ended' }
          : { state: 'failed', text: describe(link.failure) },
    )
  }, [client, bySso])
  // Another link pasted in the same tab changes only what follows the `#`.
  useEffect(() => {
    void look()
    window.addEventListener('hashchange', look)
    return () => window.removeEventListener('hashchange', look)
  }, [look])
  const ended = () => setRead({ state: 'ended' })
  return (
    <Standalone>
      <WicaMark height={56} />
      {read.state === 'loading' ? (
        <Skeleton lines={3} label="Reading the link" />
      ) : read.state === 'failed' ? (
        <>
          <Heading>Come in</Heading>
          <Unread onRetry={look}>{read.text}</Unread>
        </>
      ) : read.state === 'ended' ? (
        <>
          <Heading>This link no longer works</Heading>
          <P>
            It was used already, it is too old, or a newer change replaced it.{' '}
            {bySso
              ? 'Ask an administrator of this Wica for a new one.'
              : 'Ask for a new one on the sign-in page.'}
          </P>
          <Row>
            <LinkButton look="primary" to={SIGN_IN} label="Go to sign-in" />
          </Row>
        </>
      ) : read.link.kind === 'tie' ? (
        <Tie token={read.token} name={read.link.name ?? ''} onEnded={ended} />
      ) : read.link.kind === 'confirm' ? (
        <ConfirmAddress token={read.token} email={read.link.email ?? ''} onEnded={ended} />
      ) : (
        <ComeIn token={read.token} link={read.link} onEnded={ended} />
      )}
      {read.state === 'ready' ? <InApplication /> : null}
    </Standalone>
  )
}

function ComeIn(props: {
  readonly token: string
  readonly link: LinkView
  readonly onEnded: () => void
}) {
  const client = useWicaClient()
  const session = useSession()
  const { link } = props
  const isNew = link.name === null
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const fields = useFields()
  useFirstField(fields.box, isNew, 'name')
  const enter = async () => {
    if (busy || (isNew && !fields.check({ name: nameWrong(name) }))) return
    setBusy(true)
    setFailure(null)
    const entered = await client.enterByLink(props.token, isNew ? name.trim() : undefined)
    if (!entered.ok) {
      setBusy(false)
      if (entered.failure._tag === 'LinkEnded') return props.onEnded()
      return setFailure(describe(entered.failure))
    }
    // Whoever was signed in here before leaves nothing to the person who comes in.
    if (session.state === 'ready' && session.session.kind === 'person') await forgetHere()
    cameIn()
    location.replace(pathOf({ page: 'home' }))
  }
  return (
    <Form box={fields.box}>
      <Heading>{isNew ? 'Welcome to Wica' : `Welcome back, ${link.name}`}</Heading>
      {isNew ? (
        <>
          <P>Your address {link.email} is confirmed. What should Wica call you?</P>
          <TextInput
            label="Your name"
            autoComplete="name"
            value={name}
            error={fields.wrong.name}
            onChange={(e) => {
              fields.mend('name')
              setName(e.target.value)
            }}
            maxLength={100}
            required
            {...submitOnEnter(() => void enter())}
          />
        </>
      ) : (
        <P>This link brings you in to your account in this browser.</P>
      )}
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant="primary"
          busy={busy}
          onClick={() => void enter()}
          label={isNew ? 'Create my account' : 'Come in'}
        />
      </Row>
    </Form>
  )
}

/** Ties an account from before to whom the SSO says this person is, by going there once. */
function Tie(props: {
  readonly token: string
  readonly name: string
  readonly onEnded: () => void
}) {
  const client = useWicaClient()
  const way = useWayIn()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const sso =
    way.state === 'ready' && way.value.mode === 'sign-in' && way.value.way === 'sso'
      ? way.value.name
      : ''
  const go = async () => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    const next = await client.followTie(props.token)
    if (next.ok) return location.assign(next.value.to)
    setBusy(false)
    if (next.failure._tag === 'LinkEnded') return props.onEnded()
    setFailure(describe(next.failure))
  }
  return (
    <>
      <Heading>{`Welcome back, ${props.name}`}</Heading>
      <P>
        This Wica now lets people in through {sso}. Sign in there with your own account: it opens
        your account here from then on, with everything you had.
      </P>
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant="primary"
          busy={busy}
          onClick={() => void go()}
          label={`Continue to ${sso}`}
        />
      </Row>
    </>
  )
}

function ConfirmAddress(props: {
  readonly token: string
  readonly email: string
  readonly onEnded: () => void
}) {
  const client = useWicaClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [end, setEnd] = useState<'done' | 'signed-out' | 'other' | null>(null)
  const confirm = async () => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    const confirmed = await client.confirmEmail(props.token)
    setBusy(false)
    if (confirmed.ok) return setEnd('done')
    const { _tag } = confirmed.failure
    if (_tag === 'LinkEnded') return props.onEnded()
    if (_tag === 'Unauthenticated') return setEnd('signed-out')
    if (_tag === 'OtherPerson') return setEnd('other')
    setFailure(describe(confirmed.failure))
  }
  if (end === 'done')
    return (
      <>
        <Heading>Your address is confirmed</Heading>
        <P>
          From now on, Wica emails you a link at {props.email} whenever you need one to come in.
        </P>
        <Row>
          <LinkButton look="primary" to={YOUR_WAYS} label="Go on" />
        </Row>
      </>
    )
  if (end !== null)
    return (
      <>
        <Heading>{end === 'other' ? 'Another account is open here' : 'Sign in first'}</Heading>
        <P>
          {end === 'other'
            ? 'This link confirms the address of another account than the one signed in here. Sign out, sign in with the account that asked for it, then open the link again.'
            : 'Sign in with the account that asked for this link, in this browser, then open the link again.'}
        </P>
        <Row>
          {end === 'other' ? (
            <LinkButton look="primary" to={{ page: 'home' }} label="Go to Home" />
          ) : (
            <LinkButton look="primary" to={SIGN_IN} label="Go to sign-in" />
          )}
        </Row>
      </>
    )
  return (
    <>
      <Heading>Is this your address?</Heading>
      <P>Wica will use {props.email} for your account, to email you a link when you need one.</P>
      <Failure>{failure}</Failure>
      <Row>
        <Button variant="primary" busy={busy} onClick={() => void confirm()} label="Yes, use it" />
      </Row>
    </>
  )
}
