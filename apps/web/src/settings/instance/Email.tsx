// How this Wica sends its emails (ADR 0021, 0080): through an SMTP server, or through the service of
// the platform it runs on, from an address an administrator gives. A trial message shows that one
// arrives.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, SecretField, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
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

const SECURITY = [
  { value: 'starttls', label: 'STARTTLS' },
  { value: 'tls', label: 'TLS from the start' },
  { value: 'none', label: 'None' },
] as const
type Security = (typeof SECURITY)[number]['value']

const PORTS: Record<Security, string> = { starttls: '587', tls: '465', none: '25' }

export function Email({ settings, reload }: InstanceSection) {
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
          meanwhile="Until then, no email leaves this Wica."
          onChange={() => setChanging(true)}
        />
      )}
      <Description>
        {several
          ? 'With an email address of its own, this Wica sends the links that bring people in, and writes to those who asked to be told by email.'
          : 'With an email address to send from, Wica can write to you when a Wicamarade needs you.'}
      </Description>
      {offers.email === null ? (
        <P>
          Where this Wica runs, nothing can send an email yet. On Cloudflare, add the email binding
          to its configuration, then come back here.
        </P>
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
                ? 'Sent by the email service where this Wica runs.'
                : `Sent by ${email.smtp.host}${email.smtp.user === null ? '' : `, as ${email.smtp.user}`}.`
            }
          >
            <Button ref={button} variant="quiet" onClick={() => setChanging(true)} label="Change" />
            <Button variant="quiet" onClick={() => removal.ask(undefined)} label="Remove" />
          </Saved>
          <TrialEmail />
        </>
      )}
      <Confirm
        {...removal.props}
        title="Stop sending emails"
        action="Stop sending"
        question={
          several
            ? 'Stop sending emails? The links that bring people in and the notifications by email stop at once. People who have a passkey or a password still come in; for the others, you make a link by hand under Accounts.'
            : 'Stop sending emails? Wica stops writing to you by email.'
        }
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
      label="How this Wica sends emails"
      saved="Wica sends emails from now on."
      wrong={() =>
        clean(from) === ''
          ? 'Give the address the emails come from.'
          : byServer && clean(host) === ''
            ? 'Give the name of the email server.'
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
        label="Emails come from"
        hint="An address, or a name and an address: Wica <wica@example.org>."
        value={from}
        onChange={(e) => setFrom(e.target.value)}
      />
      {byServer ? (
        <>
          <TextInput
            label="Email server"
            hint="Your email provider calls it the SMTP server, such as smtp.example.org."
            value={host}
            onChange={(e) => setHost(e.target.value)}
          />
          <TextInput
            label="Account on this server"
            hint="Often the email address itself. Leave it empty if the server asks for none."
            autoComplete="off"
            value={user}
            onChange={(e) => setUser(e.target.value)}
          />
          {clean(user) === '' ? null : (
            <SecretField
              label="Password of this account"
              hint={secretHint(same && smtp.password, same && !smtp.password)}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
          <Fold title="Advanced" open={smtp !== null && smtp.security !== 'starttls'}>
            <Choice
              label="Encryption"
              hint="Most servers use STARTTLS. Choose none only for a server on your own network."
              options={SECURITY}
              value={security}
              onChange={(next) => {
                // A port left as the usual one follows; one that was typed stays.
                if (port === PORTS[security]) setPort(PORTS[next])
                setSecurity(next)
              }}
            />
            <TextInput
              label="Port"
              type="number"
              min={1}
              max={65_535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </Fold>
        </>
      ) : null}
      {email === null && offers.several ? (
        <Help>
          Once emails leave, people come in with a link sent to their address, and new accounts are
          made that way. People who already have a password go on using it.
        </Help>
      ) : null}
    </SettingForm>
  )
}

/** Sends one email to an address, so that the administrator sees it arrive. */
function TrialEmail() {
  const client = useWicaClient()
  const notice = useNotice()
  const changes = useChanges()
  const [to, setTo] = useState('')
  const send = async () => {
    const address = clean(to)
    if (changes.busy) return
    if (address === '') return changes.setFailure('Give the address that receives the email.')
    if ((await changes.run(() => client.sendTrialEmail(address), saidBy)) !== null)
      notice({ text: `Sent to ${address}. If it does not arrive, look among the junk mail.` })
  }
  return (
    <>
      <Heading level={3}>See an email arrive</Heading>
      <Row gap={space[2]}>
        <TextInput
          label="Send a trial email to"
          type="email"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          {...submitOnEnter(() => void send())}
        />
        <Button busy={changes.busy} onClick={() => void send()} label="Send a trial" />
      </Row>
      <Failure>{changes.failure}</Failure>
    </>
  )
}
