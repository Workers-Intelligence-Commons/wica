// Coming in to Wica, by the one way its server chose (ADR 0081): Wica itself, with a passkey, a link
// by email or a password, or the sign-in page of an SSO. A single-person instance has no sign-in:
// the command line opens the interface already signed in (ADR 0003).

import type { ClientResult, WayInView } from '@workers-intelligence-commons/wica-client'
import {
  useAccount,
  useSession,
  useWayIn,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Button,
  CurrentPasswordField,
  NewPasswordField,
  Notice,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useBusy } from '../ui/busy.ts'
import { describe, SIGN_UP_CLOSED } from '../failures.ts'
import { LinkButton, OutButton } from '../Link.tsx'
import {
  emailWrong,
  Form,
  nameWrong,
  newPasswordWrong,
  PASSWORD_HINT,
  PASSWORD_MAX,
  PASSWORD_MIN,
  useFields,
  useFirstField,
} from '../signing/form.tsx'
import {
  enterWithPasskey,
  offerInField,
  type PasskeyEnd,
  passkeyUsedHere,
  takesPasskeys,
} from '../signing/passkeys.ts'
import {
  Failure,
  Heading,
  Ledger,
  P,
  Row,
  Standalone,
  submitOnEnter,
  Unread,
  WicaMark,
} from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { cameIn } from './Arrival.tsx'
import { InApplication } from './InApplication.tsx'

/** What Wica's `?error=` after a failed sign-in through the SSO means. */
const SIGN_IN_ERRORS: Record<string, string> = {
  AccessDenied: 'The sign-in was refused there. Try again, or ask whoever manages your accounts.',
  FlowExpired: 'The sign-in took too long, or began in another browser. Start it again.',
  ProofRefused: 'Wica could not check what came back from there. Start again.',
  SsoUnreachable:
    'The server that signs people in does not answer. Try again in a moment, or tell your administrator.',
  StorageUnavailable: 'Wica could not do this right now. Try again in a moment.',
  PersonDeactivated:
    'This account has no access to this Wica any more. Ask an administrator of this Wica.',
  SignUpClosed: `${SIGN_UP_CLOSED} If you already used this Wica, your account is still there: ask for the link that ties it to you.`,
  NotInDirectory:
    'Your company did not tell this Wica who you are, so it cannot let you in. Ask an administrator of this Wica.',
  LinkEnded:
    'The link that ties your account was used already, or is too old. Ask an administrator for a new one.',
  OtherAccount:
    'You already have another account on this Wica, so the link could not give you this one. If you do not need the other one, sign in, delete it in Settings under Your data, then open the link again.',
  // The session ended while the person was on a page of the settings.
  SessionEnded: 'You were signed out. Sign in again to continue.',
}

type Wica = Extract<WayInView, { readonly way: 'wica' }>

/** A guest who signs in or makes an account, from the conversation a link opened (ADR 0087). */
export type Joining = {
  /** They want an account, rather than to use the one they have. */
  readonly isNew: boolean
  /** They made Wicamarades of their own, which only a new account keeps (ADR 0089). */
  readonly made?: boolean
  /** The address an administrator accepted, for which the account is made (ADR 0097). */
  readonly email?: string
  readonly onBack: () => void
}

/** What of a guest comes with them, on the way they are looking at. */
function comesAlong({ made }: Joining, creating: boolean, eitherWay: boolean): string {
  if (made !== true)
    return creating && !eitherWay
      ? 'The conversation stays yours: you find it in your account, with everything said in it.'
      : 'The conversation comes with you: you find it in your account.'
  if (eitherWay)
    return 'A new account keeps everything you have here. In an account you already have, you find the conversations shared with you, but not the Wicamarades you made here.'
  return creating
    ? 'A new account keeps everything you have here, your Wicamarades included.'
    : 'The conversations shared with you come with you. The Wicamarades you made here do not: only a new account keeps them.'
}

export function SignIn(props: {
  readonly error: string | null
  readonly onSignedIn: () => void
  readonly joining?: Joining
}) {
  const { joining } = props
  const read = useWayIn()
  const client = useWicaClient()
  const way = read.state === 'ready' ? read.value : null
  const failure = read.state === 'failed' ? describe(read.failure) : null
  const [creating, setCreating] = useState(joining?.isNew === true)
  // One link by email, or the sign-in of an SSO, serves for a new account and for one of before.
  const eitherWay =
    way !== null && way.mode !== 'single-person' && (way.way === 'sso' || way.emailLinks)
  /** They would leave what they made, so the account that keeps it is offered first. */
  const [offering, setOffering] = useState(joining?.made === true && !joining.isNew)
  const offers = offering && way !== null && way.mode !== 'single-person' && !eitherWay

  return (
    <Standalone>
      <WicaMark height={56} />
      <Heading>
        {way?.mode === 'single-person'
          ? 'Open Wica'
          : creating
            ? 'Create an account'
            : props.error === 'NoAccountFound'
              ? 'Are you new here?'
              : 'Sign in'}
      </Heading>
      {props.error === 'NoAccountFound' ? null : props.error ? (
        <Notice title={props.error === 'SessionEnded' ? 'sign in again' : 'the sign-in failed'}>
          {SIGN_IN_ERRORS[props.error] ?? 'The sign-in did not finish. Start it again.'}
        </Notice>
      ) : null}
      {joining === undefined ? null : <P>{comesAlong(joining, creating, eitherWay)}</P>}
      {failure ? <Unread onRetry={read.reload}>{failure}</Unread> : null}
      {way === null ? (
        failure ? null : (
          <Skeleton lines={4} label="Loading the way to sign in" />
        )
      ) : way.mode === 'single-person' ? (
        <Notice title="this Wica is for one person">
          It has no sign-in: it opens signed in on the computer it runs on. On that computer, run{' '}
          <Ledger>wica</Ledger> and it opens this page for you.
        </Notice>
      ) : way.way === 'sso' && props.error === 'NoAccountFound' ? (
        <NoAccountFound sso={way.name} />
      ) : way.way === 'sso' ? (
        <>
          <P>You sign in with your usual account, on {way.name}. You then come back here.</P>
          <Row>
            <OutButton
              href={client.ssoAddress()}
              look="primary"
              label={`Continue to ${way.name}`}
            />
          </Row>
          {props.error ? <StillIn failed /> : null}
        </>
      ) : offers ? (
        <Row>
          <Button
            variant="primary"
            onClick={() => {
              setCreating(true)
              setOffering(false)
            }}
            label="Create an account"
          />
          <Button variant="ink" onClick={() => setOffering(false)} label="Sign in anyway" />
        </Row>
      ) : (
        <ByWica
          way={way}
          onSignedIn={props.onSignedIn}
          onCreating={(next) => setCreating(next || (way.emailLinks && joining?.isNew === true))}
          joining={joining && { ...joining, isNew: creating }}
        />
      )}
      {joining === undefined && way?.mode === 'sign-in' ? <InApplication /> : null}
      {joining === undefined ? null : (
        <Row>
          <Button variant="quiet" onClick={joining.onBack} label="Back to the conversation" />
        </Row>
      )}
    </Standalone>
  )
}

/**
 * Someone the SSO let in, whom no account is tied to, while accounts from before are not tied yet:
 * a second one would be empty, and look as if everything was lost.
 */
function NoAccountFound(props: { readonly sso: string }) {
  const client = useWicaClient()
  return (
    <>
      <P>
        {props.sso} let you in, and this Wica found no account for you. If you already used this
        Wica, your account is still there: ask an administrator for the link that ties it to{' '}
        {props.sso}. A new account would be empty.
      </P>
      <Row>
        <OutButton href={client.ssoNewAddress()} look="primary" label="I am new here" />
        <OutButton href={client.ssoAddress()} look="quiet" label="Try again" />
      </Row>
      <StillIn failed={false} />
    </>
  )
}

/** The way back of someone still signed in here, and for an administrator the one to what is wrong. */
function StillIn(props: { readonly failed: boolean }) {
  const session = useSession()
  return session.state === 'ready' && session.session.kind === 'person' ? (
    <WayBack failed={props.failed} />
  ) : null
}
function WayBack({ failed }: { readonly failed: boolean }) {
  const account = useAccount()
  return (
    <Row>
      {failed && account.state === 'ready' && account.value.administrator ? (
        <LinkButton
          look="ink"
          to={{ page: 'settings', place: { group: 'wica', section: 'sign-in' } }}
          label="See what is wrong"
        />
      ) : null}
      <LinkButton look="quiet" to={{ page: 'home' }} label="Go back to Wica" />
    </Row>
  )
}

/** What the page shows under the passkey: one form at a time. */
type Shown = 'link' | 'password' | 'new'

function ByWica(props: {
  readonly way: Wica
  readonly onSignedIn: () => void
  readonly onCreating: (creating: boolean) => void
  readonly joining?: Joining | undefined
}) {
  const { way, onSignedIn } = props
  const [shown, setForm] = useState<Shown>(
    way.emailLinks ? 'link' : props.joining?.isNew ? 'new' : 'password',
  )
  const [sent, setSent] = useState<Sent | null>(null)
  const setShown = (next: Shown, link: Sent | null = null) => {
    setSent(link)
    setForm(next)
    props.onCreating(next === 'new')
  }
  const [email, setEmail] = useState(props.joining?.email ?? '')
  const passkeys = way.passkeys && takesPasskeys()
  // Known once: using a passkey here must not move the button under the person's hand.
  const [here] = useState(() => passkeys && passkeyUsedHere())
  const passkey = usePasskey(passkeys, onSignedIn)
  const form = { email, setEmail, leads: !here, passkeys, onSignedIn }
  return (
    <View style={{ gap: space[6] }}>
      {here ? (
        <View style={{ gap: space[3] }}>
          <Row>
            <Button
              variant="primary"
              busy={passkey.busy}
              onClick={passkey.enter}
              label="Use your passkey"
            />
          </Row>
          <Failure>{passkey.failure}</Failure>
          <P>Or come in another way:</P>
        </View>
      ) : null}
      {shown === 'link' ? (
        <LinkForm
          {...form}
          here={props.joining !== undefined}
          sent={sent}
          onPassword={() => setShown('password')}
        />
      ) : shown === 'password' ? (
        <PasswordForm
          {...form}
          emailLinks={way.emailLinks}
          onSent={(link) => setShown('link', link)}
          onOther={() => setShown(way.emailLinks ? 'link' : 'new')}
        />
      ) : (
        <NewAccountForm {...form} onKnown={() => setShown('password')} />
      )}
      {passkeys && !here && shown !== 'new' ? (
        <View style={{ gap: space[3] }}>
          <P>Did you save a passkey, on this device or on your phone? It brings you in at once.</P>
          <Failure>{passkey.failure}</Failure>
          <Row>
            <Button busy={passkey.busy} onClick={passkey.enter} label="Use a passkey" />
          </Row>
        </View>
      ) : null}
    </View>
  )
}

/** The button that uses a passkey, and those the browser offers in the field for the address. */
function usePasskey(on: boolean, onSignedIn: () => void) {
  const client = useWicaClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  /** Changes once the button was used, which ended the offer in the field: it is made again. */
  const [round, setRound] = useState(0)
  const ended = (end: PasskeyEnd, pressed: boolean) => {
    if (end.state === 'done') return onSignedIn()
    setBusy(false)
    if (end.state === 'failed')
      setFailure(
        end.failure._tag === 'NotFound'
          ? 'No account here has this passkey any more. Come in another way.'
          : describe(end.failure),
      )
    else if (pressed) setFailure('No passkey was used. Try again, or come in another way.')
  }
  useEffect(() => {
    if (!on) return
    return offerInField(client, (end) => ended(end, false))
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [client, on, round])
  const enter = () => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    void enterWithPasskey(client).then((end) => {
      ended(end, true)
      setRound((now) => now + 1)
    })
  }
  return { busy, failure, enter }
}

type FormProps = {
  readonly email: string
  readonly setEmail: (email: string) => void
  /** The form is what the page leads to; it is not where a passkey comes first. */
  readonly leads: boolean
  readonly passkeys: boolean
  readonly onSignedIn: () => void
}

type Failed = Extract<Awaited<ClientResult<unknown>>, { readonly ok: false }>['failure']

/** A link that was asked for, and whether so many are that it may not leave. */
type Sent = { readonly to: string; readonly crowded: boolean }

/** Runs the requests of a form, one at a time, and says why one failed. */
function useAttempt() {
  const busy = useBusy()
  const [failure, setFailure] = useState<string | null>(null)
  const run = <A,>(
    attempt: () => ClientResult<A>,
    then: (value: A) => void,
    /** Also hears why it failed. */
    refused?: (failure: Failed) => void,
  ) =>
    busy.run('form', async () => {
      setFailure(null)
      const result = await attempt()
      if (result.ok) then(result.value)
      else {
        setFailure(describe(result.failure))
        refused?.(result.failure)
      }
    })
  return { busy, failure, run }
}

/** The field for the address, in which a browser also offers the passkeys it has here. */
function EmailField(props: {
  readonly form: FormProps
  readonly fields: ReturnType<typeof useFields>
  readonly hint?: string
  readonly onEnter?: () => void
}) {
  const { form, fields } = props
  return (
    <TextInput
      type="email"
      name="username"
      autoComplete={form.passkeys ? 'username webauthn' : 'username'}
      autoCapitalize="none"
      spellCheck={false}
      label="Your email address"
      {...(props.hint ? { hint: props.hint } : {})}
      value={form.email}
      error={fields.wrong.email}
      onChange={(e) => {
        fields.mend('email')
        form.setEmail(e.target.value)
      }}
      required
      {...(props.onEnter ? submitOnEnter(props.onEnter) : {})}
    />
  )
}

/** New here or not, an address is enough: Wica emails a link that lets its owner in. */
function LinkForm(
  props: FormProps & {
    /** One asked for just before, from another form. */
    readonly sent: Sent | null
    /** What the person had without an account is in this browser alone. */
    readonly here: boolean
    readonly onPassword: () => void
  },
) {
  const client = useWicaClient()
  const { busy, failure, run } = useAttempt()
  const [sent, setSent] = useState(props.sent)
  const fields = useFields()
  useFirstField(fields.box, props.leads && sent === null, 'link')
  const send = () => {
    if (busy.any || !fields.check({ email: emailWrong(props.email) })) return
    const address = props.email.trim()
    void run(
      () => client.sendLink(address),
      ({ busy: crowded }) => setSent({ to: address, crowded }),
    )
  }
  if (sent !== null)
    return (
      <Form box={fields.box}>
        <View role="status" style={{ gap: space[3] }}>
          <Heading level={2}>Look at your emails</Heading>
          <P>
            If {sent.to} can come in here, a link is on its way to it.{' '}
            {props.here
              ? 'Open it in this browser, so that the conversation comes with you: it brings you in, once.'
              : 'Open it on the device you want to use: it brings you in, once.'}{' '}
            The email says how long it works.
          </P>
          <P>
            Nothing after a minute? Look among the junk mail, check the address, or use the link of
            the last email you had from this Wica. An administrator can help you too.
          </P>
          {sent.crowded ? (
            <P>
              Many people are asking for a link at this moment, so an email may not leave. If none
              comes, ask again in a quarter of an hour.
            </P>
          ) : null}
        </View>
        <Failure>{failure}</Failure>
        <Row>
          <Button busy={busy.any} onClick={send} label="Send it again" />
          <Button variant="quiet" onClick={() => setSent(null)} label="Change the address" />
        </Row>
      </Form>
    )
  return (
    <Form box={fields.box}>
      <EmailField
        form={props}
        fields={fields}
        hint="Wica emails you a link that brings you in, also if you are new here."
        onEnter={send}
      />
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant={props.leads ? 'primary' : 'ink'}
          busy={busy.any}
          onClick={send}
          label="Email me a link"
        />
        <Button variant="quiet" onClick={props.onPassword} label="Use a password" />
      </Row>
    </Form>
  )
}

function PasswordForm(
  props: FormProps & {
    readonly emailLinks: boolean
    readonly onSent: (link: Sent) => void
    readonly onOther: () => void
  },
) {
  const client = useWicaClient()
  const { busy, failure, run } = useAttempt()
  const [password, setPassword] = useState('')
  /** No password is tried for now, so a link leaves in one press and becomes what the page leads to. */
  const [held, setHeld] = useState(false)
  const fields = useFields()
  useFirstField(fields.box, props.leads, 'password')
  const sendsLink = held && props.emailLinks
  const sendLink = () => {
    if (busy.any || !fields.check({ email: emailWrong(props.email) })) return
    const to = props.email.trim()
    void run(
      () => client.sendLink(to),
      ({ busy: crowded }) => props.onSent({ to, crowded }),
    )
  }
  const submit = () => {
    if (busy.any) return
    const whole = fields.check({
      email: emailWrong(props.email),
      password: password === '' ? 'Write your password.' : null,
    })
    if (!whole) return
    void run(
      () => client.enterByPassword(props.email.trim(), password),
      () => {
        cameIn()
        props.onSignedIn()
      },
      ({ _tag }) => setHeld(_tag === 'TooManyTries'),
    )
  }
  return (
    <Form box={fields.box}>
      <EmailField form={props} fields={fields} />
      <CurrentPasswordField
        label="Password"
        hint={
          props.emailLinks
            ? 'Forgotten, or none yet? Have a link emailed instead.'
            : 'Forgotten? An administrator of this Wica can give you a link that brings you in.'
        }
        value={password}
        error={fields.wrong.password}
        onChange={(e) => {
          fields.mend('password')
          setPassword(e.target.value)
        }}
        required
        {...submitOnEnter(submit)}
      />
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant={props.leads && !sendsLink ? 'primary' : 'ink'}
          busy={busy.any}
          onClick={submit}
          label="Sign in"
        />
        <Button
          variant={!sendsLink ? 'quiet' : props.leads ? 'primary' : 'ink'}
          disabled={busy.any}
          onClick={sendsLink ? sendLink : props.onOther}
          label={props.emailLinks ? 'Email me a link' : 'Create an account'}
        />
      </Row>
    </Form>
  )
}

/** A new account, on a Wica that sends no email: the person chooses a password. */
function NewAccountForm(props: FormProps & { readonly onKnown: () => void }) {
  const client = useWicaClient()
  const { busy, failure, run } = useAttempt()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const fields = useFields()
  useFirstField(fields.box, true, 'new')
  const submit = () => {
    if (busy.any) return
    const whole = fields.check({
      name: nameWrong(name),
      email: emailWrong(props.email),
      password: newPasswordWrong(password),
    })
    if (!whole) return
    void run(
      () => client.createAccount(name.trim(), props.email.trim(), password),
      () => {
        cameIn()
        props.onSignedIn()
      },
    )
  }
  return (
    <Form box={fields.box}>
      <P>
        Some Wicas create accounts on invitation only. If yours does, use the address that was
        invited, or ask its administrator to invite you.
      </P>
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
      />
      <EmailField form={{ ...props, passkeys: false }} fields={fields} />
      <NewPasswordField
        label="Password"
        hint={PASSWORD_HINT}
        minLength={PASSWORD_MIN}
        maxLength={PASSWORD_MAX}
        value={password}
        error={fields.wrong.password}
        onChange={(e) => {
          fields.mend('password')
          setPassword(e.target.value)
        }}
        required
        {...submitOnEnter(submit)}
      />
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant={props.leads ? 'primary' : 'ink'}
          busy={busy.any}
          onClick={submit}
          label="Create the account"
        />
        <Button
          variant="quiet"
          disabled={busy.any}
          onClick={props.onKnown}
          label="I have an account"
        />
      </Row>
    </Form>
  )
}
