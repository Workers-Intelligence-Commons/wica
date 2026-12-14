// Signing in with the methods Wica's operator turned on (ADR 0016). A single-person instance has no
// sign-in: the command line opens the interface already signed in (ADR 0003).

import type {
  ClientResult,
  SignInMethods,
  SignInMethodView,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  AccountField,
  Button,
  CurrentPasswordField,
  NewPasswordField,
  Notice,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { describe, SIGN_UP_CLOSED } from '../failures.ts'
import { LinkButton, OutButton } from '../Link.tsx'
import {
  Failure,
  Heading,
  Ledger,
  P,
  Row,
  Stack,
  Standalone,
  submitOnEnter,
  WicaMark,
} from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { WebView } from '../ui/web.ts'

/** What Wica's `?error=` after a failed sign-in through another site means. */
const SIGN_IN_ERRORS: Record<string, string> = {
  AccessDenied: 'The sign-in was refused.',
  NotLinked: 'No account on this Wica uses this identity.',
  // A link Wica emailed that no longer works.
  INVALID_TOKEN:
    'This link no longer works: it was used already, or it expired. Ask for a new one.',
  TOKEN_EXPIRED: 'This link expired. Ask for a new one.',
  EXPIRED_TOKEN: 'This link expired. Ask for a new one.',
  // A first sign-in through another site, on a Wica that creates accounts on invitation.
  SignUpClosed: SIGN_UP_CLOSED,
  // The session ended while the person was on a page of the settings.
  SessionEnded: 'You were signed out. Sign in again to continue.',
}

export function SignIn(props: { readonly error: string | null; readonly onSignedIn: () => void }) {
  const client = useWicaClient()
  const [methods, setMethods] = useState<SignInMethods | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    void client.signInMethods().then((found) => {
      if (found.ok) setMethods(found.value)
      else setFailure(describe(found.failure))
    })
  }, [client])

  return (
    <Standalone>
      <WicaMark height={56} />
      <Heading>{methods?.mode === 'single-person' ? 'Open Wica' : 'Sign in'}</Heading>
      {props.error ? (
        <Notice title={props.error === 'SessionEnded' ? 'sign in again' : 'the sign-in failed'}>
          {SIGN_IN_ERRORS[props.error] ?? props.error}
        </Notice>
      ) : null}
      {failure ? <Failure>{failure}</Failure> : null}
      {methods === null ? (
        failure ? null : (
          <Skeleton lines={4} label="Loading the ways to sign in" />
        )
      ) : methods.mode === 'single-person' ? (
        <Notice title="this Wica is for one person">
          It has no sign-in: it opens signed in on the computer it runs on. On that computer, run{' '}
          <Ledger>wica</Ledger> and it opens this page for you.
        </Notice>
      ) : methods.methods.length === 0 ? (
        <Notice title="no way to sign in">
          The administrators of this Wica turned on no way to sign in yet.
        </Notice>
      ) : (
        methods.methods.map((method) => (
          <Method key={method.id} method={method} onSignedIn={props.onSignedIn} />
        ))
      )}
    </Standalone>
  )
}

function Method(props: { readonly method: SignInMethodView; readonly onSignedIn: () => void }) {
  const { method } = props
  const client = useWicaClient()
  if (method.flow === 'redirect')
    return (
      <OutButton
        href={client.signInAddress(method.id)}
        look="ink"
        label={`Sign in with ${method.label}`}
      />
    )
  if (method.flow === 'password') return <PasswordForm {...props} />
  return <AccountsForm {...props} />
}

/** Why a request of a sign-in form failed, from the status of Wica's answer. */
const REFUSALS: Record<number, string> = {
  401: 'Wrong identifier or password.',
  403: 'Confirm your address first: Wica sent you a new link to confirm it.',
  503: 'Wica could not send the email. Try again in a moment.',
}

/**
 * Runs the requests of a sign-in form and says why one failed. By default a success signs in;
 * `then` says what a success means instead, such as an email that was sent.
 */
function useSignIn(onSignedIn: () => void) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const run = async (attempt: () => ClientResult<unknown>, then: string | null = null) => {
    setBusy(true)
    setFailure(null)
    setNotice(null)
    const result = await attempt()
    setBusy(false)
    if (result.ok) return then === null ? onSignedIn() : setNotice(then)
    const refusal =
      result.failure._tag === 'UnexpectedResponse' ? REFUSALS[result.failure.status] : undefined
    setFailure(refusal ?? describe(result.failure))
  }
  return { busy, failure, notice, run }
}

function PasswordForm(props: {
  readonly method: SignInMethodView
  readonly onSignedIn: () => void
}) {
  const client = useWicaClient()
  const { busy, failure, run } = useSignIn(props.onSignedIn)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const submit = () => {
    if (busy) return
    void run(() => client.signInWithPassword(props.method.id, username, password))
  }
  return (
    <Stack gap={space[3]}>
      <Heading level={2}>{props.method.label}</Heading>
      <AccountField
        type="text"
        label="Username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        required
      />
      <CurrentPasswordField
        label="Password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        required
        {...submitOnEnter(submit)}
      />
      <Failure>{failure}</Failure>
      <Row>
        <Button variant="primary" disabled={busy} onClick={submit} label="Sign in" />
      </Row>
    </Stack>
  )
}

function AccountsForm(props: {
  readonly method: SignInMethodView
  readonly onSignedIn: () => void
}) {
  const client = useWicaClient()
  const { method } = props
  const { busy, failure, notice, run } = useSignIn(props.onSignedIn)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const submit = () => {
    if (busy) return
    void run(
      () =>
        creating
          ? client.signUpWithEmail(method.id, name, email, password)
          : client.signInWithEmail(method.id, email, password),
      // With email, a new account signs in from the link that confirms its address.
      creating && method.emailLinks
        ? `Wica sent a link to ${email}. Open it to confirm your address and sign in.`
        : null,
    )
  }
  /** Runs `ask` with the address typed, once there is one. */
  const byEmail = (ask: () => void) => () => {
    if (email.trim() === '') return
    ask()
  }
  const sendLink = byEmail(
    () =>
      void run(
        () => client.sendSignInLink(method.id, email.trim()),
        `Wica sent a sign-in link to ${email.trim()}. It works for five minutes.`,
      ),
  )
  const forgot = byEmail(
    () =>
      void run(
        () => client.requestPasswordReset(method.id, email.trim()),
        `If an account uses ${email.trim()}, Wica sent it a link to choose a new password.`,
      ),
  )
  return (
    <Stack gap={space[3]}>
      <Heading level={2}>{creating ? 'Create an account' : props.method.label}</Heading>
      {creating ? (
        <TextInput
          label="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      ) : null}
      <AccountField
        type="email"
        creating={creating}
        label="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        required
      />
      {creating ? (
        <NewPasswordField
          label="Password"
          hint="At least 10 characters."
          minLength={10}
          maxLength={128}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          {...submitOnEnter(submit)}
        />
      ) : (
        <CurrentPasswordField
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          {...submitOnEnter(submit)}
        />
      )}
      <Failure>{failure}</Failure>
      {notice ? (
        <WebView role="status">
          <P>{notice}</P>
        </WebView>
      ) : null}
      <Row>
        <Button
          variant="primary"
          disabled={busy}
          onClick={submit}
          label={creating ? 'Create the account' : 'Sign in'}
        />
        <Button
          variant="quiet"
          onClick={() => setCreating((c) => !c)}
          label={creating ? 'I have an account' : 'Create an account'}
        />
      </Row>
      {method.emailLinks && !creating ? (
        <Row>
          <Button
            variant="quiet"
            disabled={busy || email.trim() === ''}
            onClick={sendLink}
            label="Email a sign-in link"
          />
          <Button
            variant="quiet"
            disabled={busy || email.trim() === ''}
            onClick={forgot}
            label="I forgot my password"
          />
        </Row>
      ) : null}
    </Stack>
  )
}

/**
 * The choice of a new password, from the link Wica emailed (`/reset-password?token=`). The
 * account's sessions end, so the person then signs in with the new password.
 */
export function ResetPassword(props: { readonly token: string }) {
  const client = useWicaClient()
  const [methodId, setMethodId] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    void client.signInMethods().then((found) => {
      if (!found.ok) return setFailure(describe(found.failure))
      const accounts = found.value.methods.find((m) => m.flow === 'accounts' && m.emailLinks)
      if (accounts) setMethodId(accounts.id)
      else
        setFailure(
          'This Wica sends no email, so it cannot reset a password. Ask an administrator of this Wica.',
        )
    })
  }, [client])
  const submit = () => {
    if (methodId === null || busy) return
    setBusy(true)
    setFailure(null)
    void client.resetPassword(methodId, props.token, password).then((reset) => {
      setBusy(false)
      if (reset.ok) return setDone(true)
      const expired = reset.failure._tag === 'UnexpectedResponse' && reset.failure.status === 400
      setFailure(
        expired
          ? 'This link no longer works: ask for a new one from the sign-in page.'
          : describe(reset.failure),
      )
    })
  }
  return (
    <Standalone>
      <WicaMark height={56} />
      <Heading>Choose a new password</Heading>
      {done ? (
        <>
          <Notice title="your password changed">
            You were signed out everywhere. Sign in with your new password.
          </Notice>
          <LinkButton look="ink" to={{ page: 'sign-in', error: null }} label="Sign in" />
        </>
      ) : (
        <Stack gap={space[3]}>
          <NewPasswordField
            label="New password"
            hint="At least 10 characters."
            minLength={10}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            {...submitOnEnter(submit)}
          />
          <Failure>{failure}</Failure>
          <Row>
            <Button
              variant="primary"
              disabled={busy || methodId === null}
              onClick={submit}
              label="Change the password"
            />
          </Row>
        </Stack>
      )}
    </Standalone>
  )
}
