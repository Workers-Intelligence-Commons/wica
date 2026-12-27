// What lets the person in (ADR 0081), on a Wica that signs people in itself: their address, to which
// a link goes, their passkeys and their password. Behind an SSO, everything of this is there.

import type {
  AccountView,
  ClientResult,
  MyWaysInView,
  PasskeyView,
} from '@workers-intelligence-commons/wica-client'
import { useResource, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, NewPasswordField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useNotice } from '../notices.tsx'
import {
  emailWrong,
  Form,
  newPasswordWrong,
  PASSWORD_HINT,
  PASSWORD_MAX,
  PASSWORD_MIN,
  useFields,
} from '../signing/form.tsx'
import { makePasskey, takesPasskeys } from '../signing/passkeys.ts'
import {
  Aside,
  Failure,
  Heading,
  Help,
  P,
  Row,
  RowItem,
  Rows,
  RowWords,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { useFocusBack } from '../ui/focus.ts'
import { text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'
import { Confirm, Description, Loaded, useChanges, useConfirm } from './frame.tsx'
import { OtherAccess } from './OtherAccess.tsx'
import { saidOf, useProof } from './proof.tsx'
import { dateText } from './tree.ts'

export function SignInWays(props: { readonly account: AccountView }) {
  const way = useWayIn()
  return (
    <Loaded resource={way} label="Loading how you sign in">
      {(value) =>
        value.mode === 'single-person' ? null : value.way === 'sso' ? (
          <Description>
            You sign in through {value.name}. Your password and your devices are changed there, not
            here.
          </Description>
        ) : (
          <ByWica
            personId={props.account.id}
            emailLinks={value.emailLinks}
            passkeysHere={value.passkeys}
          />
        )
      }
    </Loaded>
  )
}

function ByWica(props: {
  readonly personId: string
  readonly emailLinks: boolean
  readonly passkeysHere: boolean
}) {
  const client = useWicaClient()
  const ways = useResource((c) => c.myWaysIn())
  const proof = useProof(props.personId, ways.state === 'ready' ? ways.value : null)
  const [others, setOthers] = useState<'asked' | 'changed' | null>(null)
  /** A new password stops none of what else reaches the account, so the person sees it. */
  const changed = async () => {
    const found = await client.otherAccess()
    const { browsers = [], passkeys = [], programs = [] } = found.ok ? found.value : {}
    if (!found.ok || browsers.length + passkeys.length + programs.length > 0) setOthers('changed')
  }
  const part = (value: MyWaysInView) => ({ ways: value, reload: ways.reload, prove: proof.run })
  return (
    <Stack>
      <Description>
        What lets you in to this Wica. Keep two of them, so that you can still come in if you lose
        one.
      </Description>
      <Loaded resource={ways} label="Loading what lets you in">
        {(value) => (
          <>
            <Passkeys {...part(value)} here={props.passkeysHere} />
            {props.emailLinks ? <Address {...part(value)} /> : null}
            <Password {...part(value)} onChanged={() => void changed()} />
            <Heading level={3}>Something you do not know</Heading>
            <P>
              If someone else may have been in your account, see what has access to it and end it.
            </P>
            <Row>
              <Button onClick={() => setOthers('asked')} label="See what has access" />
            </Row>
          </>
        )}
      </Loaded>
      {proof.window}
      {others === null ? null : (
        <OtherAccess
          changed={others === 'changed'}
          onClose={() => setOthers(null)}
          onDone={ways.reload}
        />
      )}
    </Stack>
  )
}

type Part = {
  readonly ways: MyWaysInView
  readonly reload: () => Promise<void>
  readonly prove: <A>(work: (current?: string) => ClientResult<A>) => ClientResult<A>
}

function Passkeys(props: Part & { readonly here: boolean }) {
  const client = useWicaClient()
  const notice = useNotice()
  const changes = useChanges(props.reload)
  const { passkeys } = props.ways
  const removal = useConfirm(
    (passkey: PasskeyView) => client.removePasskey(passkey.id),
    props.reload,
  )
  const able = props.here && takesPasskeys()
  const [left, setLeft] = useState(false)
  const add = async () => {
    if (changes.busy) return
    setLeft(false)
    let gaveUp = false
    const saved = await changes.run(
      () =>
        props.prove(async (current) => {
          const end = await makePasskey(client, current)
          if (end.state === 'failed') return { ok: false, failure: end.failure }
          gaveUp = end.state === 'left'
          return { ok: true, value: true }
        }),
      saidOf,
    )
    setLeft(gaveUp)
    if (saved !== null && !gaveUp) notice({ text: 'Your passkey is saved.' })
  }
  return (
    <>
      <Heading level={3}>Passkeys</Heading>
      <P>
        A passkey lets a device in with your finger, your face or the code that unlocks it, in one
        press and with nothing to remember.
      </P>
      {passkeys.length === 0 ? null : (
        <Rows>
          {passkeys.map((passkey) => (
            <RowItem key={passkey.id}>
              <RowWords>
                <WebText style={text.cue}>{passkey.name}</WebText>
                <Aside>
                  Saved on {dateText(passkey.createdAt)}
                  {passkey.usedAt ? `, last used on ${dateText(passkey.usedAt)}` : ''}
                </Aside>
              </RowWords>
              <Spacer />
              <Button variant="quiet" onClick={() => removal.ask(passkey)} label="Remove" />
            </RowItem>
          ))}
        </Rows>
      )}
      {able ? (
        <Row>
          <Button
            variant={passkeys.length === 0 ? 'primary' : 'ink'}
            busy={changes.busy}
            onClick={() => void add()}
            label={passkeys.length === 0 ? 'Save a passkey' : 'Save another passkey'}
          />
        </Row>
      ) : (
        <Help>
          {props.here
            ? 'This browser takes no passkeys. Open Wica in another one to save one.'
            : 'Browsers take passkeys only from a Wica with a name and a secure address, one that starts with https.'}
        </Help>
      )}
      <Failure>
        {left ? 'No passkey was saved. Try again when you are ready.' : changes.failure}
      </Failure>
      <Confirm
        {...removal.props}
        title="Remove a passkey"
        question={`Remove ${removal.asked?.name ?? ''}? It no longer lets you in. Remove it from your device too.`}
      />
    </>
  )
}

function Address(props: Part) {
  const client = useWicaClient()
  const { email } = props.ways
  const changes = useChanges()
  const [changing, setChanging] = useState(false)
  const [address, setAddress] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const button = useFocusBack(changing)
  const fields = useFields()
  const open = email === null || changing
  const send = async () => {
    if (changes.busy || !fields.check({ email: emailWrong(address) })) return
    const to = address.trim()
    const sent = await changes.run(
      () => props.prove((current) => client.sendConfirmation(to, current)),
      saidOf,
    )
    if (sent !== null) setSentTo(to)
  }
  return (
    <>
      <Heading level={3}>Email address</Heading>
      <P>
        {email === null
          ? 'Confirm an address, and Wica can email you a link that brings you in whenever you lose the rest.'
          : 'Wica can email a link there that brings you in, on any device.'}
      </P>
      {email === null ? null : (
        <Rows>
          <RowItem>
            <WebText style={text.cue}>{email}</WebText>
            <Spacer />
            <Button
              ref={button}
              variant="quiet"
              disabled={changing}
              onClick={() => {
                setSentTo(null)
                setChanging(true)
              }}
              label="Change"
            />
          </RowItem>
        </Rows>
      )}
      {!open ? null : (
        <Form box={fields.box}>
          <TextInput
            type="email"
            autoComplete="email"
            label={email === null ? 'Your email address' : 'New email address'}
            value={address}
            error={fields.wrong.email}
            onChange={(e) => {
              fields.mend('email')
              setAddress(e.target.value)
            }}
            {...submitOnEnter(() => void send())}
          />
          {sentTo === null ? null : (
            <Help>
              Wica sent a link to {sentTo}. Open it in this browser to confirm the address. It works
              once, for 30 minutes.
            </Help>
          )}
          <Failure>{changes.failure}</Failure>
          <Row>
            <Button
              busy={changes.busy}
              onClick={() => void send()}
              label={sentTo === null ? 'Confirm this address' : 'Send it again'}
            />
            {email === null ? null : (
              <Button variant="quiet" onClick={() => setChanging(false)} label="Cancel" />
            )}
          </Row>
        </Form>
      )}
    </>
  )
}

function Password(props: Part & { readonly onChanged: () => void }) {
  const client = useWicaClient()
  const notice = useNotice()
  const { password: kept, email } = props.ways
  const changes = useChanges(props.reload)
  const [changing, setChanging] = useState(false)
  const [password, setPassword] = useState('')
  const [address, setAddress] = useState('')
  const button = useFocusBack(changing)
  const fields = useFields()
  const removal = useConfirm<true>(async () => {
    const removed = await client.removePassword()
    if (removed.ok) props.onChanged()
    return removed
  }, props.reload)
  // Without a confirmed address, the person says which one they will type with the password.
  const known = email ?? kept?.address ?? null
  const save = async () => {
    if (changes.busy) return
    const whole = fields.check({
      ...(known === null ? { email: emailWrong(address) } : {}),
      password: newPasswordWrong(password),
    })
    if (!whole) return
    const set = await changes.run(
      () =>
        props.prove((current) =>
          client.setPassword({
            password,
            ...(current === undefined ? {} : { current }),
            ...(known === null ? { email: address.trim() } : {}),
          }),
        ),
      saidOf,
    )
    if (set === null) return
    setPassword('')
    setChanging(false)
    notice({ text: 'Your password is set. Your other browsers are signed out.' })
    props.onChanged()
  }
  return (
    <>
      <Heading level={3}>Password</Heading>
      <P>
        {kept === null
          ? 'You have no password, and you need none as long as something else here lets you in.'
          : `You type it with ${kept.address}.`}
      </P>
      {changing ? (
        <Form box={fields.box}>
          {known === null ? (
            <TextInput
              type="email"
              autoComplete="username"
              label="Email address you will type with it"
              value={address}
              error={fields.wrong.email}
              onChange={(e) => {
                fields.mend('email')
                setAddress(e.target.value)
              }}
            />
          ) : null}
          <NewPasswordField
            label="New password"
            hint={PASSWORD_HINT}
            minLength={PASSWORD_MIN}
            maxLength={PASSWORD_MAX}
            value={password}
            error={fields.wrong.password}
            onChange={(e) => {
              fields.mend('password')
              setPassword(e.target.value)
            }}
            {...submitOnEnter(() => void save())}
          />
          <Failure>{changes.failure}</Failure>
          <Row>
            <Button busy={changes.busy} onClick={() => void save()} label="Save the password" />
            <Button
              variant="quiet"
              disabled={changes.busy}
              onClick={() => setChanging(false)}
              label="Cancel"
            />
          </Row>
        </Form>
      ) : (
        <Row>
          <Button
            ref={button}
            onClick={() => setChanging(true)}
            label={kept === null ? 'Choose a password' : 'Change the password'}
          />
          {kept === null ? null : (
            <Button variant="quiet" onClick={() => removal.ask(true)} label="Remove" />
          )}
        </Row>
      )}
      <Confirm
        {...removal.props}
        title="Remove your password"
        question="Remove your password? It no longer lets you in."
      />
    </>
  )
}
