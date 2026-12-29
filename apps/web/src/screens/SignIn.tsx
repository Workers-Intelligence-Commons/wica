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
import { say, useWords } from '../language/i18n.ts'
import { Words } from '../language/Words.tsx'
import { useBusy } from '../ui/busy.ts'
import { describe, SIGN_UP_CLOSED } from '../failures.ts'
import { LinkButton, OutButton } from '../Link.tsx'
import {
  emailWrong,
  Form,
  nameWrong,
  newPasswordWrong,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordHint,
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

/** The key of what Wica's `?error=` after a failed sign-in through the SSO means. */
const SIGN_IN_ERRORS = {
  AccessDenied: 'signing:errorAccessDenied',
  FlowExpired: 'signing:errorFlowExpired',
  ProofRefused: 'signing:errorProofRefused',
  SsoUnreachable: 'signing:errorSsoUnreachable',
  StorageUnavailable: 'signing:errorStorageUnavailable',
  PersonDeactivated: 'signing:errorPersonDeactivated',
  NotInDirectory: 'signing:errorNotInDirectory',
  LinkEnded: 'signing:errorLinkEnded',
  OtherAccount: 'signing:errorOtherAccount',
  // The session ended while the person was on a page of the settings.
  SessionEnded: 'signing:errorSessionEnded',
} as const

function signInError(error: string): string {
  if (error === 'SignUpClosed') return `${SIGN_UP_CLOSED} ${say('signing:accountStillThere')}`
  return say(SIGN_IN_ERRORS[error as keyof typeof SIGN_IN_ERRORS] ?? 'signing:errorUnfinished')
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
      ? say('signing:conversationStays')
      : say('signing:conversationComes')
  if (eitherWay) return say('signing:madeEitherWay')
  return creating ? say('signing:madeNew') : say('signing:madeKnown')
}

export function SignIn(props: {
  readonly error: string | null
  readonly onSignedIn: () => void
  readonly joining?: Joining
}) {
  const t = useWords()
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
          ? t('signing:openWica')
          : creating
            ? t('signing:createAnAccount')
            : props.error === 'NoAccountFound'
              ? t('signing:newHere')
              : t('signing:signIn')}
      </Heading>
      {props.error === 'NoAccountFound' ? null : props.error ? (
        <Notice
          title={
            props.error === 'SessionEnded' ? t('signing:signInAgain') : t('signing:signInFailed')
          }
        >
          {signInError(props.error)}
        </Notice>
      ) : null}
      {joining === undefined ? null : <P>{comesAlong(joining, creating, eitherWay)}</P>}
      {failure ? <Unread onRetry={read.reload}>{failure}</Unread> : null}
      {way === null ? (
        failure ? null : (
          <Skeleton lines={4} label={t('signing:loadingWay')} />
        )
      ) : way.mode === 'single-person' ? (
        <Notice title={t('signing:onePerson')}>
          <Words of="signing:onePersonHow" parts={{ c: <Ledger /> }} />
        </Notice>
      ) : way.way === 'sso' && props.error === 'NoAccountFound' ? (
        <NoAccountFound sso={way.name} />
      ) : way.way === 'sso' ? (
        <>
          <P>{t('signing:usualAccount', { sso: way.name })}</P>
          <Row>
            <OutButton
              href={client.ssoAddress()}
              look="primary"
              label={t('signing:continueTo', { sso: way.name })}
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
            label={t('signing:createAnAccount')}
          />
          <Button
            variant="ink"
            onClick={() => setOffering(false)}
            label={t('signing:signInAnyway')}
          />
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
          <Button
            variant="quiet"
            onClick={joining.onBack}
            label={t('signing:backToConversation')}
          />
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
  const t = useWords()
  const client = useWicaClient()
  return (
    <>
      <P>{t('signing:noAccountFound', { sso: props.sso })}</P>
      <Row>
        <OutButton href={client.ssoNewAddress()} look="primary" label={t('signing:iAmNew')} />
        <OutButton href={client.ssoAddress()} look="quiet" label={t('common:tryAgain')} />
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
  const t = useWords()
  const account = useAccount()
  return (
    <Row>
      {failed && account.state === 'ready' && account.value.administrator ? (
        <LinkButton
          look="ink"
          to={{ page: 'settings', place: { group: 'wica', section: 'sign-in' } }}
          label={t('signing:seeWrong')}
        />
      ) : null}
      <LinkButton look="quiet" to={{ page: 'home' }} label={t('signing:backToWica')} />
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
  const t = useWords()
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
              label={t('signing:useYourPasskey')}
            />
          </Row>
          <Failure>{passkey.failure}</Failure>
          <P>{t('signing:otherWay')}</P>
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
          <P>{t('signing:passkeyAsk')}</P>
          <Failure>{passkey.failure}</Failure>
          <Row>
            <Button busy={passkey.busy} onClick={passkey.enter} label={t('signing:useAPasskey')} />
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
        end.failure._tag === 'NotFound' ? say('signing:passkeyUnknown') : describe(end.failure),
      )
    else if (pressed) setFailure(say('signing:passkeyUnused'))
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
  const t = useWords()
  const { form, fields } = props
  return (
    <TextInput
      type="email"
      name="username"
      // no translation: the names of fields for the browser.
      autoComplete={form.passkeys ? 'username webauthn' : 'username'}
      autoCapitalize="none"
      spellCheck={false}
      label={t('signing:yourEmail')}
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
  const t = useWords()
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
          <Heading level={2}>{t('signing:lookAtEmails')}</Heading>
          <P>
            {[
              t('signing:linkOnItsWay', { email: sent.to }),
              props.here ? t('signing:openLinkHere') : t('signing:openLinkAnywhere'),
              t('signing:linkTime'),
            ].join(' ')}
          </P>
          <P>{t('signing:nothingCame')}</P>
          {sent.crowded ? <P>{t('signing:crowded')}</P> : null}
        </View>
        <Failure>{failure}</Failure>
        <Row>
          <Button busy={busy.any} onClick={send} label={t('signing:sendAgain')} />
          <Button
            variant="quiet"
            onClick={() => setSent(null)}
            label={t('signing:changeAddress')}
          />
        </Row>
      </Form>
    )
  return (
    <Form box={fields.box}>
      <EmailField form={props} fields={fields} hint={t('signing:linkHint')} onEnter={send} />
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant={props.leads ? 'primary' : 'ink'}
          busy={busy.any}
          onClick={send}
          label={t('signing:emailLink')}
        />
        <Button variant="quiet" onClick={props.onPassword} label={t('signing:usePassword')} />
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
  const t = useWords()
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
      password: password === '' ? t('signing:givePassword') : null,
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
        label={t('signing:password')}
        hint={props.emailLinks ? t('signing:forgottenLink') : t('signing:forgottenAsk')}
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
          label={t('signing:signIn')}
        />
        <Button
          variant={!sendsLink ? 'quiet' : props.leads ? 'primary' : 'ink'}
          disabled={busy.any}
          onClick={sendsLink ? sendLink : props.onOther}
          label={props.emailLinks ? t('signing:emailLink') : t('signing:createAnAccount')}
        />
      </Row>
    </Form>
  )
}

/** A new account, on a Wica that sends no email: the person chooses a password. */
function NewAccountForm(props: FormProps & { readonly onKnown: () => void }) {
  const t = useWords()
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
      <P>{t('signing:invitationOnly')}</P>
      <TextInput
        label={t('signing:yourName')}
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
        label={t('signing:password')}
        hint={passwordHint()}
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
          label={t('signing:createTheAccount')}
        />
        <Button
          variant="quiet"
          disabled={busy.any}
          onClick={props.onKnown}
          label={t('signing:haveAccount')}
        />
      </Row>
    </Form>
  )
}
