// How a guest gets an account of their own. Where the administrators decide who has one, the guest
// asks them with their address, and reads here that it waits and what was answered (ADR 0097).
// Anywhere else they create it at once.

import type { OwnAccountRequestView } from '@workers-intelligence-commons/wica-client/api'
import { useAction, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { say, useWords } from '../language/i18n.ts'
import { dateText } from '../settings/tree.ts'
import { emailWrong } from '../signing/form.tsx'
import { Failure, submitOnEnter } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

/** What the guest reads of a request they made; `null` while they made none. */
export function requestWords(own: OwnAccountRequestView): string | null {
  switch (own.state) {
    case 'waiting':
      return say('people:accountWaits', { email: own.email })
    case 'accepted':
      return say('people:accountYes', { email: own.email })
    case 'refused':
      return say('people:accountNo', { date: dateText(own.again) })
    default:
      return null
  }
}

export function AskAccount(props: {
  readonly own: OwnAccountRequestView
  readonly onAsked: () => Promise<void>
  /** Creates the account, with the address that was accepted when there is one. */
  readonly onCreate: (email?: string) => void
}) {
  const t = useWords()
  const { own, onCreate } = props
  const client = useWicaClient()
  const ask = useAction(client.askForAccount)
  const [email, setEmail] = useState('email' in own ? own.email : '')
  const [wrong, setWrong] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  if (own.state === 'closed')
    return <Button variant="ink" onClick={() => onCreate()} label={t('people:createAccount')} />
  const words = requestWords(own)
  if (words !== null && !changing)
    return (
      <WebView style={classes('wica-ask-account')}>
        <WebText role="status" style={classes('wica-keep-words')}>
          {words}
        </WebText>
        {own.state === 'accepted' ? (
          <Button
            variant="ink"
            onClick={() => onCreate(own.email)}
            label={t('people:createMine')}
          />
        ) : null}
        {own.state === 'refused' ? null : (
          <Button
            variant="quiet"
            onClick={() => setChanging(true)}
            label={t('people:changeAddress')}
          />
        )}
      </WebView>
    )
  const submit = async () => {
    if (ask.pending > 0) return
    const why = emailWrong(email)
    setWrong(why)
    if (why !== null) return
    const asked = await ask.run(email.trim())
    if (asked.ok) setChanging(false)
    await props.onAsked()
  }
  return (
    <WebView style={classes('wica-ask-account')}>
      <TextInput
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        label={t('people:yourEmail')}
        value={email}
        error={wrong ?? undefined}
        onChange={(e) => {
          setWrong(null)
          setEmail(e.target.value)
        }}
        {...submitOnEnter(() => void submit())}
      />
      <Button
        variant="ink"
        busy={ask.pending > 0}
        onClick={() => void submit()}
        label={t('people:askAccount')}
      />
      <Failure>{ask.failure ? describe(ask.failure) : null}</Failure>
    </WebView>
  )
}
