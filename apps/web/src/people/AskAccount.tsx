// How a guest gets an account of their own. Where the administrators decide who has one, the guest
// asks them with their address, and reads here that it waits and what was answered (ADR 0097).
// Anywhere else they create it at once.

import type { OwnAccountRequestView } from '@workers-intelligence-commons/wica-client/api'
import { useAction, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { dateText } from '../settings/tree.ts'
import { emailWrong } from '../signing/form.tsx'
import { Failure, submitOnEnter } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

/** What the guest reads of a request they made; `null` while they made none. */
export function requestWords(own: OwnAccountRequestView): string | null {
  switch (own.state) {
    case 'waiting':
      return `You asked for an account with ${own.email}. An administrator has to accept it, and you can go on here meanwhile.`
    case 'accepted':
      return `Your account was accepted. Create it with ${own.email} to keep what you have here.`
    case 'refused':
      return `An administrator did not accept your request. You can ask again from ${dateText(own.again)}.`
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
  const { own, onCreate } = props
  const client = useWicaClient()
  const ask = useAction(client.askForAccount)
  const [email, setEmail] = useState('email' in own ? own.email : '')
  const [wrong, setWrong] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  if (own.state === 'closed')
    return <Button variant="ink" onClick={() => onCreate()} label="Create an account" />
  const words = requestWords(own)
  if (words !== null && !changing)
    return (
      <WebView style={classes('wica-ask-account')}>
        <WebText role="status" style={classes('wica-keep-words')}>
          {words}
        </WebText>
        {own.state === 'accepted' ? (
          <Button variant="ink" onClick={() => onCreate(own.email)} label="Create my account" />
        ) : null}
        {own.state === 'refused' ? null : (
          <Button variant="quiet" onClick={() => setChanging(true)} label="Change the address" />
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
        label="Your email address"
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
        label="Ask for an account"
      />
      <Failure>{ask.failure ? describe(ask.failure) : null}</Failure>
    </WebView>
  )
}
