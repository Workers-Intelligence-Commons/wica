// What Wica asks once, right after someone came in (ADR 0081): the code its server printed, while
// nobody administers this Wica, then whether to save a passkey here, so that the next time takes
// one press. Both can be put off.

import type { AccountView } from '@workers-intelligence-commons/wica-client'
import { useAccount, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe } from '../failures.ts'
import { navigate } from '../navigation.ts'
import { Form, useFields, useFirstField } from '../signing/form.tsx'
import { makePasskey, takesPasskeys } from '../signing/passkeys.ts'
import { PageTitle } from '../shell/title.tsx'
import { Fold } from '../settings/frame.tsx'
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

const CAME_IN = 'wica:came-in'
const NOT_NOW = 'wica:no-code'

const kept = (key: string): boolean => {
  try {
    return sessionStorage.getItem(key) !== null
  } catch {
    return false
  }
}
const keep = (key: string, on: boolean) => {
  try {
    if (on) sessionStorage.setItem(key, 'true')
    else sessionStorage.removeItem(key)
  } catch {
    // Without a storage, a passkey is offered in the settings only.
  }
}

/** The person came in without a passkey, so the page that opens next offers to save one. */
export const cameIn = () => keep(CAME_IN, true)

/** The person's pages, after what Wica asks as they arrive. */
export function Arrival(props: { readonly children: ReactNode }) {
  const account = useAccount()
  const [noCode, setNoCode] = useState(() => kept(NOT_NOW))
  const [offered, setOffered] = useState(() => !kept(CAME_IN))
  if (account.state === 'loading')
    return (
      <View style={styles.fill}>
        <PageTitle route={null} />
        <Skeleton lines={6} label="Loading" />
      </View>
    )
  if (account.state === 'failed')
    return (
      <View style={styles.fill}>
        <PageTitle route={null} />
        <Unread onRetry={account.reload}>{describe(account.failure)}</Unread>
      </View>
    )
  if (account.value.awaitsAdministrator && !noCode)
    return (
      <FirstAdministrator
        account={account.value}
        onDone={async () => {
          navigate({ page: 'settings', place: { group: 'wica', section: 'accounts' } })
          await account.reload()
        }}
        onLater={() => {
          keep(NOT_NOW, true)
          setNoCode(true)
        }}
      />
    )
  if (!offered)
    return (
      <OfferPasskey
        onEnd={() => {
          keep(CAME_IN, false)
          setOffered(true)
        }}
      >
        {props.children}
      </OfferPasskey>
    )
  return props.children
}

function FirstAdministrator(props: {
  readonly account: AccountView
  readonly onDone: () => Promise<void>
  readonly onLater: () => void
}) {
  const client = useWicaClient()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const fields = useFields()
  useFirstField(fields.box, true, 'code')
  const send = async () => {
    if (busy) return
    if (!fields.check({ code: code.trim() === '' ? 'Paste the code from the server.' : null }))
      return
    setBusy(true)
    setFailure(null)
    const used = await client.useSetupToken(code.trim())
    if (used.ok) return props.onDone()
    setBusy(false)
    setFailure(
      used.failure._tag === 'InvalidSetupToken'
        ? 'This is not the code, or it was replaced: the server writes a new one each time it starts. Take the last one.'
        : describe(used.failure),
    )
  }
  return (
    <Standalone>
      <PageTitle route={null} page="First administrator" />
      <WicaMark height={56} />
      <Form box={fields.box}>
        <Heading>Welcome, {props.account.name}</Heading>
        <P>
          Nobody looks after this Wica yet. If you installed it, paste the code its server wrote
          when it started: you become its administrator, and choose its settings next.
        </P>
        <TextInput
          label="Code from the server"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={code}
          error={fields.wrong.code}
          onChange={(e) => {
            fields.mend('code')
            setCode(e.target.value)
          }}
          {...submitOnEnter(() => void send())}
        />
        <Failure>{failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={busy}
            onClick={() => void send()}
            label="Become the administrator"
          />
          <Button variant="quiet" disabled={busy} onClick={props.onLater} label="Not me" />
        </Row>
        <Fold title="Where is the code?">
          <P>
            In what the server wrote, on a line that says that this Wica has no administrator yet.
            With Docker, <Ledger>docker compose logs wica</Ledger> shows it. On Cloudflare, it is in
            the logs of the Worker.
          </P>
        </Fold>
      </Form>
    </Standalone>
  )
}

/** Offers to save a passkey, where this browser and this Wica take them and the person has none. */
function OfferPasskey(props: { readonly onEnd: () => void; readonly children: ReactNode }) {
  const client = useWicaClient()
  const way = useWayIn()
  const byWica = way.state === 'ready' && way.value.mode === 'sign-in' && way.value.way === 'wica'
  const able = byWica && 'passkeys' in way.value && way.value.passkeys && takesPasskeys()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  if (way.state === 'loading')
    return (
      <View style={styles.fill}>
        <PageTitle route={null} />
        <Skeleton lines={6} label="Loading" />
      </View>
    )
  if (!able) return props.children
  const save = async () => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    const end = await makePasskey(client)
    setBusy(false)
    if (end.state === 'done') return props.onEnd()
    setFailure(
      end.state === 'left'
        ? 'No passkey was saved. Try again, or do it later in the settings, under Sign-in.'
        : describe(end.failure),
    )
  }
  return (
    <Standalone>
      <PageTitle route={null} page="Next time" />
      <WicaMark height={56} />
      <Heading>Come in with one press next time</Heading>
      <P>
        Save a passkey: this device then knows you by your finger, your face or the code that
        unlocks it. There is nothing to remember, and nobody can steal it from Wica.
      </P>
      <Failure>{failure}</Failure>
      <Row>
        <Button variant="primary" busy={busy} onClick={() => void save()} label="Save a passkey" />
        <Button variant="quiet" disabled={busy} onClick={props.onEnd} label="Not now" />
      </Row>
    </Standalone>
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
