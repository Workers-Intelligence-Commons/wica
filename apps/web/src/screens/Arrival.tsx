// What Wica asks once, right after someone came in (ADR 0081): the code its server printed, while
// nobody administers this Wica, then whether to save a passkey here, so that the next time takes
// one press. Both can be put off.

import type { AccountView } from '@workers-intelligence-commons/wica-client'
import { useAccount, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useWords } from '../language/i18n.ts'
import { Words } from '../language/Words.tsx'
import { describe } from '../failures.ts'
import { navigate } from '../navigation.ts'
import { Form, useFields, useFirstField } from '../signing/form.tsx'
import { makePasskey, passkeyUsedHere, takesPasskeys } from '../signing/passkeys.ts'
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

/** The person came in without a passkey: the page that opens next offers one where none served yet. */
export const cameIn = () => keep(CAME_IN, !passkeyUsedHere())

/** The person's pages, after what Wica asks as they arrive. */
export function Arrival(props: { readonly children: ReactNode }) {
  const t = useWords()
  const account = useAccount()
  const [noCode, setNoCode] = useState(() => kept(NOT_NOW))
  // Read as the person arrives, so that the offer of a passkey takes the focus of what it follows.
  const way = useWayIn()
  const [offered, setOffered] = useState(() => !kept(CAME_IN))
  if (account.state === 'loading' || (!offered && way.state === 'loading'))
    return (
      <View style={styles.fill}>
        <PageTitle route={null} />
        <Skeleton lines={6} label={t('signing:loading')} />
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
  const byWica = way.state === 'ready' && way.value.mode === 'sign-in' && way.value.way === 'wica'
  if (!offered && byWica && 'passkeys' in way.value && way.value.passkeys && takesPasskeys())
    return (
      <OfferPasskey
        onEnd={() => {
          keep(CAME_IN, false)
          setOffered(true)
        }}
      />
    )
  return props.children
}

function FirstAdministrator(props: {
  readonly account: AccountView
  readonly onDone: () => Promise<void>
  readonly onLater: () => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const fields = useFields()
  useFirstField(fields.box, true, 'code')
  const send = async () => {
    if (busy) return
    if (!fields.check({ code: code.trim() === '' ? t('signing:giveCode') : null })) return
    setBusy(true)
    setFailure(null)
    const used = await client.useSetupToken(code.trim())
    if (used.ok) return props.onDone()
    setBusy(false)
    setFailure(
      used.failure._tag === 'InvalidSetupToken' ? t('signing:codeWrong') : describe(used.failure),
    )
  }
  return (
    <Standalone>
      <PageTitle route={null} page={t('signing:firstAdministrator')} />
      <WicaMark height={56} />
      <Form box={fields.box}>
        <Heading>{t('signing:welcome', { name: props.account.name })}</Heading>
        <P>{t('signing:nobodyAdministers')}</P>
        <TextInput
          label={t('signing:code')}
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
            label={t('signing:becomeAdministrator')}
          />
          <Button
            variant="quiet"
            disabled={busy}
            onClick={props.onLater}
            label={t('signing:notMe')}
          />
        </Row>
        <Fold title={t('signing:whereCode')}>
          <P>
            <Words of="signing:codeIsThere" parts={{ c: <Ledger /> }} />
          </P>
        </Fold>
      </Form>
    </Standalone>
  )
}

/** Offers to save a passkey here. */
function OfferPasskey(props: { readonly onEnd: () => void }) {
  const t = useWords()
  const client = useWicaClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const save = async () => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    const end = await makePasskey(client)
    setBusy(false)
    if (end.state === 'done') return props.onEnd()
    setFailure(end.state === 'left' ? t('signing:passkeyNotSaved') : describe(end.failure))
  }
  return (
    <Standalone>
      <PageTitle route={null} page={t('signing:nextTime')} />
      <WicaMark height={56} />
      <Heading>{t('signing:onePress')}</Heading>
      <P>{t('signing:passkeyAbout')}</P>
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant="primary"
          busy={busy}
          onClick={() => void save()}
          label={t('signing:savePasskey')}
        />
        <Button variant="quiet" disabled={busy} onClick={props.onEnd} label={t('signing:notNow')} />
      </Row>
    </Standalone>
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
