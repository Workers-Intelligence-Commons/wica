// Signing in with the methods Wica's operator turned on (ADR 0016). A single-person instance has no
// sign-in: the command line opens the interface already signed in (ADR 0003).

import type {
  ClientResult,
  SignInMethods,
  SignInMethodView,
} from '@workers-intelligence-commons/wica-client'
import { useSignInMethods, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  AccountField,
  Button,
  CurrentPasswordField,
  NewPasswordField,
  Notice,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react'
import { StyleSheet } from 'react-native'
import { useBusy } from '../ui/busy.ts'
import { describe, SIGN_UP_CLOSED } from '../failures.ts'
import { LinkButton, OutButton } from '../Link.tsx'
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
import { typesHere } from '../ui/pointer.ts'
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
  const read = useSignInMethods()
  const methods: SignInMethods | null = read.state === 'ready' ? read.value : null
  const failure = read.state === 'failed' ? describe(read.failure) : null

  return (
    <Standalone>
      <WicaMark height={56} />
      <Heading>{methods?.mode === 'single-person' ? 'Open Wica' : 'Sign in'}</Heading>
      {props.error ? (
        <Notice title={props.error === 'SessionEnded' ? 'sign in again' : 'the sign-in failed'}>
          {SIGN_IN_ERRORS[props.error] ?? props.error}
        </Notice>
      ) : null}
      {failure ? <Unread onRetry={read.reload}>{failure}</Unread> : null}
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
        methods.methods.map((method, i) => (
          <Method
            key={method.id}
            method={method}
            first={i === 0}
            alone={methods.methods.length === 1}
            onSignedIn={props.onSignedIn}
          />
        ))
      )}
    </Standalone>
  )
}

type MethodProps = {
  readonly method: SignInMethodView
  /** The first way of the page, whose first field takes the cursor. */
  readonly first: boolean
  /** The only way of the page, which the page's own title already names. */
  readonly alone: boolean
  readonly onSignedIn: () => void
}

function Method(props: MethodProps) {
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

/**
 * What each field of a form lacks, by its name, said under the field itself: `check` takes what is
 * wrong now, moves the cursor to the first such field and answers whether nothing is.
 */
function useFields() {
  const [wrong, setWrong] = useState<Readonly<Record<string, string>>>({})
  const box = useRef<HTMLElement>(null)
  const check = (found: Readonly<Record<string, string | null>>) => {
    const left = Object.fromEntries(
      Object.entries(found).filter((entry): entry is [string, string] => entry[1] !== null),
    )
    setWrong(left)
    if (Object.keys(left).length === 0) return true
    requestAnimationFrame(() =>
      box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    )
    return false
  }
  /** Writing in a field takes its message away. */
  const mend = (name: string) =>
    setWrong((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== name)))
  return { box, wrong, check, mend, clear: () => setWrong({}) }
}

/** The cursor goes to the first field of `box` as the form appears, where a keyboard is at hand. */
function useFirstField(box: RefObject<HTMLElement | null>, on: boolean, form: string) {
  useEffect(() => {
    if (!on || !typesHere()) return
    box.current?.querySelector<HTMLElement>('input')?.focus()
  }, [box, on, form])
}

const emailWrong = (email: string) =>
  email.trim() === ''
    ? 'Write your email address.'
    : /^[^\s@]+@[^\s@]+$/u.test(email.trim())
      ? null
      : 'This is not a whole address, such as ada@example.org.'

const passwordWrong = (password: string, chosen: boolean) =>
  password === ''
    ? chosen
      ? 'Choose a password.'
      : 'Write your password.'
    : chosen && password.length < 10
      ? 'Use at least 10 characters.'
      : null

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
  const busy = useBusy()
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const run = (attempt: () => ClientResult<unknown>, then: string | null = null, key = 'sign-in') =>
    busy.run(key, async () => {
      setFailure(null)
      setNotice(null)
      const result = await attempt()
      if (result.ok) return then === null ? onSignedIn() : setNotice(then)
      const refusal =
        result.failure._tag === 'UnexpectedResponse' ? REFUSALS[result.failure.status] : undefined
      setFailure(refusal ?? describe(result.failure))
    })
  const clear = () => {
    setFailure(null)
    setNotice(null)
  }
  return { busy, failure, notice, run, clear }
}

/** The fields of one way to sign in, one under the other. */
function Form(props: {
  readonly box: RefObject<HTMLElement | null>
  readonly children: ReactNode
}) {
  return (
    <WebView ref={props.box as never} style={styles.form}>
      {props.children}
    </WebView>
  )
}

function PasswordForm(props: MethodProps) {
  const client = useWicaClient()
  const { busy, failure, run } = useSignIn(props.onSignedIn)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const fields = useFields()
  useFirstField(fields.box, props.first, 'password')
  const submit = () => {
    if (busy.any) return
    const whole = fields.check({
      username: username.trim() === '' ? 'Write your username.' : null,
      password: passwordWrong(password, false),
    })
    if (whole) void run(() => client.signInWithPassword(props.method.id, username, password))
  }
  return (
    <Form box={fields.box}>
      {props.alone ? null : <Heading level={2}>{props.method.label}</Heading>}
      <AccountField
        type="text"
        label="Username"
        value={username}
        error={fields.wrong.username}
        onChange={(e) => {
          fields.mend('username')
          setUsername(e.target.value)
        }}
        required
      />
      <CurrentPasswordField
        label="Password"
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
        <Button variant="primary" busy={busy.any} onClick={submit} label="Sign in" />
      </Row>
    </Form>
  )
}

function AccountsForm(props: MethodProps) {
  const client = useWicaClient()
  const { method } = props
  const { busy, failure, notice, run, clear } = useSignIn(props.onSignedIn)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const fields = useFields()
  // Back on signing in, the cursor is in the first field again, as it is in the new account's.
  useFirstField(fields.box, props.first || creating, creating ? 'new' : 'known')
  const submit = () => {
    if (busy.any) return
    const whole = fields.check({
      ...(creating ? { name: name.trim() === '' ? 'Write the name people call you.' : null } : {}),
      email: emailWrong(email),
      password: passwordWrong(password, creating),
    })
    if (!whole) return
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
  /** Runs `ask` with the address typed, or says that it is missing. */
  const byEmail = (ask: () => void) => () => {
    if (busy.any || !fields.check({ email: emailWrong(email) })) return
    ask()
  }
  const sendLink = byEmail(
    () =>
      void run(
        () => client.sendSignInLink(method.id, email.trim()),
        `Wica sent a sign-in link to ${email.trim()}. It works for five minutes.`,
        'link',
      ),
  )
  const forgot = byEmail(
    () =>
      void run(
        () => client.requestPasswordReset(method.id, email.trim()),
        `If an account uses ${email.trim()}, Wica sent it a link to choose a new password.`,
        'forgot',
      ),
  )
  return (
    <Form box={fields.box}>
      {creating || !props.alone ? (
        <Heading level={2}>{creating ? 'Create an account' : props.method.label}</Heading>
      ) : null}
      {creating ? (
        <P>
          Some Wicas create accounts on invitation only. If yours does, use the address that was
          invited, or ask its administrator to invite you.
        </P>
      ) : null}
      {creating ? (
        <TextInput
          label="Your name"
          value={name}
          error={fields.wrong.name}
          onChange={(e) => {
            fields.mend('name')
            setName(e.target.value)
          }}
          required
        />
      ) : null}
      <AccountField
        type="email"
        creating={creating}
        label="Email"
        value={email}
        error={fields.wrong.email}
        onChange={(e) => {
          fields.mend('email')
          setEmail(e.target.value)
        }}
        required
      />
      {creating ? (
        <NewPasswordField
          label="Password"
          hint="At least 10 characters."
          minLength={10}
          maxLength={128}
          value={password}
          error={fields.wrong.password}
          onChange={(e) => {
            fields.mend('password')
            setPassword(e.target.value)
          }}
          required
          {...submitOnEnter(submit)}
        />
      ) : (
        <CurrentPasswordField
          label="Password"
          value={password}
          error={fields.wrong.password}
          onChange={(e) => {
            fields.mend('password')
            setPassword(e.target.value)
          }}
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
          busy={busy.on('sign-in')}
          disabled={busy.any}
          onClick={submit}
          label={creating ? 'Create the account' : 'Sign in'}
        />
        <Button
          variant="quiet"
          disabled={busy.any}
          onClick={() => {
            clear()
            fields.clear()
            setCreating((c) => !c)
          }}
          label={creating ? 'I have an account' : 'Create an account'}
        />
      </Row>
      {method.emailLinks && !creating ? (
        <Row>
          <Button
            variant="quiet"
            busy={busy.on('link')}
            disabled={busy.any}
            onClick={sendLink}
            label="Email a sign-in link"
          />
          <Button
            variant="quiet"
            busy={busy.on('forgot')}
            disabled={busy.any}
            onClick={forgot}
            label="I forgot my password"
          />
        </Row>
      ) : null}
    </Form>
  )
}

/**
 * The choice of a new password, from the link Wica emailed (`/reset-password?token=`). The
 * account's sessions end, so the person then signs in with the new password.
 */
export function ResetPassword(props: { readonly token: string }) {
  const client = useWicaClient()
  const read = useSignInMethods()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [expired, setExpired] = useState(false)
  const [done, setDone] = useState(false)
  const fields = useFields()
  const methodId =
    read.state === 'ready'
      ? (read.value.methods.find((m) => m.flow === 'accounts' && m.emailLinks)?.id ?? null)
      : null
  useFirstField(fields.box, methodId !== null, 'reset')
  const submit = () => {
    if (methodId === null || busy) return
    if (!fields.check({ password: passwordWrong(password, true) })) return
    setBusy(true)
    setFailure(null)
    void client.resetPassword(methodId, props.token, password).then((reset) => {
      setBusy(false)
      if (reset.ok) return setDone(true)
      if (reset.failure._tag === 'UnexpectedResponse' && reset.failure.status === 400)
        return setExpired(true)
      setFailure(describe(reset.failure))
    })
  }
  /** What ends the page before the form: the link is done for, or this Wica cannot reset one. */
  const ended = expired
    ? {
        title: 'This link no longer works',
        text: 'It was used already, or it expired. On the sign-in page, write your address and press “I forgot my password” to get a new one.',
      }
    : read.state === 'ready' && methodId === null
      ? {
          title: 'No new password from here',
          text: 'This Wica sends no email, so it cannot change a forgotten password. Ask its administrator to help you back in.',
        }
      : null
  const toSignIn = (
    <LinkButton look="quiet" to={{ page: 'sign-in', error: null }} label="Back to sign-in" />
  )
  return (
    <Standalone>
      <WicaMark height={56} />
      <Heading>{ended?.title ?? 'Choose a new password'}</Heading>
      {done ? (
        <>
          <Notice title="your password changed">
            You were signed out everywhere. Sign in with your new password.
          </Notice>
          <Row>
            <LinkButton look="primary" to={{ page: 'sign-in', error: null }} label="Sign in" />
          </Row>
        </>
      ) : ended !== null ? (
        <>
          <P>{ended.text}</P>
          <Row>
            <LinkButton
              look="primary"
              to={{ page: 'sign-in', error: null }}
              label="Go to sign-in"
            />
          </Row>
        </>
      ) : read.state === 'loading' ? (
        <Skeleton lines={3} label="Loading the form" />
      ) : read.state === 'failed' ? (
        <>
          <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
          <Row>{toSignIn}</Row>
        </>
      ) : (
        <Form box={fields.box}>
          <NewPasswordField
            label="New password"
            hint="At least 10 characters."
            minLength={10}
            maxLength={128}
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
            <Button variant="primary" busy={busy} onClick={submit} label="Change the password" />
            {toSignIn}
          </Row>
        </Form>
      )}
    </Standalone>
  )
}

const styles = StyleSheet.create({ form: { gap: space[3] } })
