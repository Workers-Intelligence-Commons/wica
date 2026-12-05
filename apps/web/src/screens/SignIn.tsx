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

/** Runs a sign-in and says why it failed: a 401 is a wrong identifier or password. */
function useSignIn(onSignedIn: () => void) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const run = async (attempt: () => ClientResult<unknown>) => {
    setBusy(true)
    setFailure(null)
    const result = await attempt()
    setBusy(false)
    if (result.ok) return onSignedIn()
    const wrong = result.failure._tag === 'UnexpectedResponse' && result.failure.status === 401
    setFailure(wrong ? 'Wrong identifier or password.' : describe(result.failure))
  }
  return { busy, failure, run }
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
  const { busy, failure, run } = useSignIn(props.onSignedIn)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(() =>
      creating
        ? client.signUpWithEmail(props.method.id, name, email, password)
        : client.signInWithEmail(props.method.id, email, password),
    )
  }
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
      <div className="row">
        <Button type="submit" variant="primary" disabled={busy}>
          {creating ? 'Create the account' : 'Sign in'}
        </Button>
        <Button variant="quiet" onClick={() => setCreating((c) => !c)}>
          {creating ? 'I have an account' : 'Create an account'}
        </Button>
      </div>
    </form>
  )
}
