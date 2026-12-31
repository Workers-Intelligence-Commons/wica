// How this Wica sends its emails (ADR 0021, 0080): through an SMTP server, or through the service of
// the platform it runs on, from an address an administrator gives. A trial message shows that one
// arrives.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { say, useWords } from '../../language/i18n.ts'
import { useNotice } from '../../notices.tsx'
import { Choice, Failure, Heading, Help, P, Row, Stack, submitOnEnter } from '../../ui/kit.tsx'
import { useFocusBack } from '../../ui/focus.ts'
import { space } from '../../ui/theme.ts'
import { Confirm, Description, Fold, useChanges, useConfirm } from '../frame.tsx'
import {
  clean,
  type InstanceSection,
  numberOf,
  Problem,
  saidBy,
  Saved,
  secretHint,
  SettingForm,
  useCheck,
} from './frame.tsx'

type Security = 'starttls' | 'tls' | 'none'
const securities = () =>
  [
    { value: 'starttls', label: 'STARTTLS' },
    { value: 'tls', label: say('instance:tlsFromStart') },
    { value: 'none', label: say('instance:noEncryption') },
  ] as const

const PORTS: Record<Security, string> = { starttls: '587', tls: '465', none: '25' }

export function Email({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const { email, offers } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const check = useCheck('email', email !== null, JSON.stringify(email))
  const removal = useConfirm(() => client.removeEmail(), reload)
  const { several } = offers
  return (
    <Stack>
      {email === null || changing ? null : (
        <Problem
          check={check}
          meanwhile={t('instance:emailMeanwhile')}
          onChange={() => setChanging(true)}
        />
      )}
      <Description>
        {several ? t('instance:emailForSeveral') : t('instance:emailForOne')}
      </Description>
      {offers.email === null ? (
        <P>{t('instance:emailNowhere')}</P>
      ) : email === null || changing ? (
        <EmailForm
          settings={settings}
          onDone={async () => {
            await reload()
            setChanging(false)
          }}
          onCancel={email === null ? undefined : () => setChanging(false)}
        />
      ) : (
        <>
          <Saved
            title={email.from}
            about={
              email.smtp === null
                ? t('instance:sentByPlatform')
                : email.smtp.user === null
                  ? t('instance:sentBy', { host: email.smtp.host })
                  : t('instance:sentByAs', { host: email.smtp.host, user: email.smtp.user })
            }
          >
            <Button
              ref={button}
              variant="quiet"
              onClick={() => setChanging(true)}
              label={t('instance:change')}
            />
            <Button
              variant="quiet"
              onClick={() => removal.ask(undefined)}
              label={t('instance:remove')}
            />
          </Saved>
          <TrialEmail />
        </>
      )}
      <Confirm
        {...removal.props}
        title={t('instance:stopEmails')}
        action={t('instance:stopSending')}
        question={several ? t('instance:stopEmailsSeveralAsk') : t('instance:stopEmailsOneAsk')}
      />
    </Stack>
  )
}

function EmailForm(
  props: Pick<InstanceSection, 'settings'> & {
    readonly onDone: () => Promise<void>
    readonly onCancel: (() => void) | undefined
  },
) {
  const t = useWords()
  const client = useWicaClient()
  const { email, offers } = props.settings
  const smtp = email?.smtp ?? null
  const byServer = offers.email === 'smtp'
  const [from, setFrom] = useState(email?.from ?? '')
  const [host, setHost] = useState(smtp?.host ?? '')
  const [user, setUser] = useState(smtp?.user ?? '')
  const [password, setPassword] = useState('')
  const [security, setSecurity] = useState<Security>(smtp?.security ?? 'starttls')
  const [port, setPort] = useState(String(smtp?.port ?? PORTS.starttls))
  const same =
    smtp !== null &&
    smtp.host === clean(host) &&
    smtp.user === clean(user) &&
    smtp.security === security &&
    smtp.port === (numberOf(port) ?? Number(PORTS[security]))
  return (
    <SettingForm
      label={t('instance:emailForm')}
      saved={t('instance:emailSaved')}
      wrong={() =>
        clean(from) === ''
          ? t('instance:giveFrom')
          : byServer && clean(host) === ''
            ? t('instance:giveHost')
            : null
      }
      save={() =>
        client.setEmail({
          from: clean(from),
          ...(byServer
            ? {
                host: clean(host),
                security,
                ...(numberOf(port) === null ? {} : { port: numberOf(port) as number }),
                ...(clean(user) === '' ? {} : { user: clean(user) }),
                ...(password === '' ? {} : { password }),
              }
            : {}),
        })
      }
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <TextInput
        label={t('instance:from')}
        hint={t('instance:fromHint')}
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      {byServer ? (
        <>
          <TextInput
            label={t('instance:host')}
            hint={t('instance:hostHint')}
            value={host}
            onChange={(e) => setHost(e.target.value)}
          />
          <TextInput
            label={t('instance:user')}
            hint={t('instance:userHint')}
            autoComplete="off"
            value={user}
            onChange={(e) => setUser(e.target.value)}
          />
          {clean(user) === '' ? null : (
            <SecretField
              label={t('instance:userPassword')}
              hint={secretHint(same && smtp.password, same && !smtp.password)}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          <Fold title={t('instance:advanced')} open={smtp !== null && smtp.security !== 'starttls'}>
            <Choice
              label={t('instance:encryption')}
              hint={t('instance:encryptionHint')}
              options={securities()}
              value={security}
              onChange={(next) => {
                // A port left as the usual one follows; one that was typed stays.
                if (port === PORTS[security]) setPort(PORTS[next])
                setSecurity(next)
              }}
            />
            <TextInput
              label={t('instance:port')}
              type="number"
              min={1}
              max={65_535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </Fold>
        </>
      ) : null}
      {email === null && offers.several ? <Help>{t('instance:emailChangesSignIn')}</Help> : null}
    </SettingForm>
  )
}

/** Sends one email to an address, so that the administrator sees it arrive. */
function TrialEmail() {
  const t = useWords()
  const client = useWicaClient()
  const notice = useNotice()
  const changes = useChanges()
  const [to, setTo] = useState('')
  const send = async () => {
    const address = clean(to)
    if (changes.busy) return
    if (address === '') return changes.setFailure(t('instance:giveTrialAddress'))
    if ((await changes.run(() => client.sendTrialEmail(address), saidBy)) !== null)
      notice({ text: say('instance:trialSent', { address }) })
  }
  return (
    <>
      <Heading level={3}>{t('instance:trialTitle')}</Heading>
      <Row gap={space[2]}>
        <TextInput
          label={t('instance:trialTo')}
          type="email"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          {...submitOnEnter(() => void send())}
        />
        <Button busy={changes.busy} onClick={() => void send()} label={t('instance:sendTrial')} />
      </Row>
      <Failure>{changes.failure}</Failure>
    </>
  )
}
