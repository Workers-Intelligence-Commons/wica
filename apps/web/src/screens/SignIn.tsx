// Signing in with the methods the hub's operator turned on (ADR 0016). A single-person hub has no
// sign-in: the command line opens the interface already signed in (ADR 0003).

import type {
  ClientResult,
  SignInMethods,
  SignInMethodView,
} from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import {
  AccountField,
  Button,
  ButtonLink,
  CurrentPasswordField,
  Mark,
  NewPasswordField,
  Notice,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { type FormEvent, useEffect, useState } from 'react'
import { describe } from '../failures.ts'

/** What the hub's `?error=` after a failed sign-in through another site means. */
const SIGN_IN_ERRORS: Record<string, string> = {
  AccessDenied: 'The sign-in was refused.',
  NotLinked: 'No account of this hub uses this identity.',
  // A link the hub emailed that no longer works.
  INVALID_TOKEN:
    'This link no longer works: it was used already, or it expired. Ask for a new one.',
  TOKEN_EXPIRED: 'This link expired. Ask for a new one.',
  EXPIRED_TOKEN: 'This link expired. Ask for a new one.',
}

export function SignIn(props: { readonly error: string | null; readonly onSignedIn: () => void }) {
  const client = useHubClient()
  const [methods, setMethods] = useState<SignInMethods | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    void client.signInMethods().then((found) => {
      if (found.ok) setMethods(found.value)
      else setFailure(describe(found.failure))
    })
  }, [client])

  return (
    <main className="sign-in">
      <Mark name="hub" height={56} label="WIC hub" />
      <h1>Sign in</h1>
      {props.error ? (
        <Notice title="The sign-in failed">{SIGN_IN_ERRORS[props.error] ?? props.error}</Notice>
      ) : null}
      {failure ? <p className="failure">{failure}</p> : null}
      {methods === null ? (
        failure ? null : (
          <Skeleton lines={4} label="Loading the ways to sign in" />
        )
      ) : methods.mode === 'single-person' ? (
        <Notice title="This hub opens from the command line">
          <p>
            It has one person and no sign-in. Run <code>wica</code> on this computer: it opens this
            page signed in.
          </p>
        </Notice>
      ) : methods.methods.length === 0 ? (
        <Notice title="No way to sign in">
          <p>The operator of this hub turned on no sign-in method yet.</p>
        </Notice>
      ) : (
        methods.methods.map((method) => (
          <Method key={method.id} method={method} onSignedIn={props.onSignedIn} />
        ))
      )}
    </main>
  )
}

function Method(props: { readonly method: SignInMethodView; readonly onSignedIn: () => void }) {
  const { method } = props
  const client = useHubClient()
  if (method.flow === 'redirect')
    return (
      <ButtonLink href={client.signInAddress(method.id)} variant="ink">
        Sign in with {method.label}
      </ButtonLink>
    )
  if (method.flow === 'password') return <PasswordForm {...props} />
  return <AccountsForm {...props} />
}

/** Why a request of a sign-in form failed, from the status of the hub's answer. */
const REFUSALS: Record<number, string> = {
  401: 'Wrong identifier or password.',
  403: 'Confirm your address first: the hub sent you a new link to confirm it.',
  503: 'The hub could not send the email. Try again in a moment.',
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
  const client = useHubClient()
  const { busy, failure, run } = useSignIn(props.onSignedIn)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(() => client.signInWithPassword(props.method.id, username, password))
  }
  return (
    <form className="sign-in-form" onSubmit={submit}>
      <h2>{props.method.label}</h2>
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
      />
      <p className="failure" role="alert">
        {failure}
      </p>
      <Button type="submit" variant="primary" disabled={busy}>
        Sign in
      </Button>
    </form>
  )
}

function AccountsForm(props: {
  readonly method: SignInMethodView
  readonly onSignedIn: () => void
}) {
  const client = useHubClient()
  const { method } = props
  const { busy, failure, notice, run } = useSignIn(props.onSignedIn)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(
      () =>
        creating
          ? client.signUpWithEmail(method.id, name, email, password)
          : client.signInWithEmail(method.id, email, password),
      // With email, a new account signs in from the link that confirms its address.
      creating && method.emailLinks
        ? `The hub sent a link to ${email}. Open it to confirm your address and sign in.`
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
        `The hub sent a sign-in link to ${email.trim()}. It works for five minutes.`,
      ),
  )
  const forgot = byEmail(
    () =>
      void run(
        () => client.requestPasswordReset(method.id, email.trim()),
        `If an account uses ${email.trim()}, the hub sent it a link to choose a new password.`,
      ),
  )
  return (
    <form className="sign-in-form" onSubmit={submit}>
      <h2>{creating ? 'Create an account' : props.method.label}</h2>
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
        />
      ) : (
        <CurrentPasswordField
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      )}
      <p className="failure" role="alert">
        {failure}
      </p>
      {notice ? <p role="status">{notice}</p> : null}
      <div className="row">
        <Button type="submit" variant="primary" disabled={busy}>
          {creating ? 'Create the account' : 'Sign in'}
        </Button>
        <Button variant="quiet" onClick={() => setCreating((c) => !c)}>
          {creating ? 'I have an account' : 'Create an account'}
        </Button>
      </div>
      {method.emailLinks && !creating ? (
        <div className="row">
          <Button variant="quiet" disabled={busy || email.trim() === ''} onClick={sendLink}>
            Email me a sign-in link
          </Button>
          <Button variant="quiet" disabled={busy || email.trim() === ''} onClick={forgot}>
            I forgot my password
          </Button>
        </div>
      ) : null}
    </form>
  )
}

/**
 * The choice of a new password, from the link the hub emailed (`/reset-password?token=`). The
 * account's sessions end, so the person then signs in with the new password.
 */
export function ResetPassword(props: { readonly token: string }) {
  const client = useHubClient()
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
      else setFailure('This hub resets no password.')
    })
  }, [client])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (methodId === null) return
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
    <main className="sign-in">
      <Mark name="hub" height={56} label="WIC hub" />
      <h1>Choose a new password</h1>
      {done ? (
        <Notice title="Your password changed">
          <p>Every session of your account ended. Sign in with your new password.</p>
          <ButtonLink href="/sign-in" variant="ink">
            Sign in
          </ButtonLink>
        </Notice>
      ) : (
        <form className="sign-in-form" onSubmit={submit}>
          <NewPasswordField
            label="New password"
            hint="At least 10 characters."
            minLength={10}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <p className="failure" role="alert">
            {failure}
          </p>
          <Button type="submit" variant="primary" disabled={busy || methodId === null}>
            Change the password
          </Button>
        </form>
      )}
    </main>
  )
}
