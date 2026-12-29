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
import { useWords } from '../language/i18n.ts'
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
  const t = useWords()
  const way = useWayIn()
  return (
    <Loaded resource={way} label={t('settings:waysLoading')}>
      {(value) =>
        value.mode === 'single-person' ? null : value.way === 'sso' ? (
          <Description>{t('settings:waysSso', { name: value.name })}</Description>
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
  const t = useWords()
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
      <Description>{t('settings:waysExplained')}</Description>
      <Loaded resource={ways} label={t('settings:lettingInLoading')}>
        {(value) => (
          <>
            <Passkeys {...part(value)} here={props.passkeysHere} />
            {props.emailLinks ? <Address {...part(value)} /> : null}
            <Password {...part(value)} onChanged={() => void changed()} />
            <Heading level={3}>{t('settings:unknownAccess')}</Heading>
            <P>{t('settings:unknownAccessWhy')}</P>
            <Row>
              <Button onClick={() => setOthers('asked')} label={t('settings:seeAccess')} />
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
  const t = useWords()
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
    if (saved !== null && !gaveUp) notice({ text: t('settings:passkeySaved') })
  }
  return (
    <>
      <Heading level={3}>{t('settings:passkeys')}</Heading>
      <P>{t('settings:passkeysExplained')}</P>
      {passkeys.length === 0 ? null : (
        <Rows>
          {passkeys.map((passkey) => (
            <RowItem key={passkey.id}>
              <RowWords>
                <WebText style={text.cue}>{passkey.name}</WebText>
                <Aside>
                  {passkey.usedAt
                    ? t('settings:passkeyUsed', {
                        date: dateText(passkey.createdAt),
                        used: dateText(passkey.usedAt),
                      })
                    : t('settings:passkeyOn', { date: dateText(passkey.createdAt) })}
                </Aside>
              </RowWords>
              <Spacer />
              <Button
                variant="quiet"
                onClick={() => removal.ask(passkey)}
                label={t('settings:remove')}
              />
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
            label={
              passkeys.length === 0 ? t('settings:savePasskey') : t('settings:saveAnotherPasskey')
            }
          />
        </Row>
      ) : (
        <Help>{props.here ? t('settings:passkeysNotHere') : t('settings:passkeysNoAddress')}</Help>
      )}
      <Failure>{left ? t('settings:passkeyLeft') : changes.failure}</Failure>
      <Confirm
        {...removal.props}
        title={t('settings:removePasskey')}
        question={t('settings:removePasskeyAsk', { name: removal.asked?.name ?? '' })}
      />
    </>
  )
}

function Address(props: Part) {
  const t = useWords()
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
      <Heading level={3}>{t('settings:emailAddress')}</Heading>
      <P>{email === null ? t('settings:addressNone') : t('settings:addressKnown')}</P>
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
              label={t('settings:change')}
            />
          </RowItem>
        </Rows>
      )}
      {!open ? null : (
        <Form box={fields.box}>
          <TextInput
            type="email"
            autoComplete="email"
            label={email === null ? t('settings:yourAddress') : t('settings:newAddress')}
            value={address}
            error={fields.wrong.email}
            onChange={(e) => {
              fields.mend('email')
              setAddress(e.target.value)
            }}
            {...submitOnEnter(() => void send())}
          />
          {sentTo === null ? null : <Help>{t('settings:addressSent', { address: sentTo })}</Help>}
          <Failure>{changes.failure}</Failure>
          <Row>
            <Button
              busy={changes.busy}
              onClick={() => void send()}
              label={sentTo === null ? t('settings:confirmAddress') : t('settings:sendAgain')}
            />
            {email === null ? null : (
              <Button
                variant="quiet"
                onClick={() => setChanging(false)}
                label={t('common:cancel')}
              />
            )}
          </Row>
        </Form>
      )}
    </>
  )
}

function Password(props: Part & { readonly onChanged: () => void }) {
  const t = useWords()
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
    notice({ text: t('settings:passwordSet') })
    props.onChanged()
  }
  return (
    <>
      <Heading level={3}>{t('settings:password')}</Heading>
      <P>
        {kept === null
          ? t('settings:passwordNone')
          : t('settings:passwordWith', { address: kept.address })}
      </P>
      {changing ? (
        <Form box={fields.box}>
          {known === null ? (
            <TextInput
              type="email"
              autoComplete="username"
              label={t('settings:passwordAddress')}
              value={address}
              error={fields.wrong.email}
              onChange={(e) => {
                fields.mend('email')
                setAddress(e.target.value)
              }}
            />
          ) : null}
          <NewPasswordField
            label={t('settings:newPassword')}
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
            <Button
              busy={changes.busy}
              onClick={() => void save()}
              label={t('settings:savePassword')}
            />
            <Button
              variant="quiet"
              disabled={changes.busy}
              onClick={() => setChanging(false)}
              label={t('common:cancel')}
            />
          </Row>
        </Form>
      ) : (
        <Row>
          <Button
            ref={button}
            onClick={() => setChanging(true)}
            label={kept === null ? t('settings:choosePassword') : t('settings:changePassword')}
          />
          {kept === null ? null : (
            <Button
              variant="quiet"
              onClick={() => removal.ask(true)}
              label={t('settings:remove')}
            />
          )}
        </Row>
      )}
      <Confirm
        {...removal.props}
        title={t('settings:removePassword')}
        question={t('settings:removePasswordAsk')}
      />
    </>
  )
}
