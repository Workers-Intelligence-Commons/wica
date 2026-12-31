// How a guest gets an account of their own, in one line so that the conversation keeps the screen.
// Where the administrators decide who has one, the line opens a window, where the guest asks them
// with their address, and reads that it waits and what was answered (ADR 0097). Anywhere else they
// create it at once.

import type { OwnAccountRequestView } from '@workers-intelligence-commons/wica-client/api'
import { useAction, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { say, useWords } from '../language/i18n.ts'
import { dateText } from '../settings/tree.ts'
import { emailWrong } from '../signing/form.tsx'
import { useFocusWhenOpen } from '../ui/focus.ts'
import { Failure, P, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

/** What the guest reads of a request they made; `null` while they made none. */
export function requestWords(own: OwnAccountRequestView): string | null {
  switch (own.state) {
    case 'waiting':
      return say('people:accountWaits', { email: own.email })
    case 'accepted':
      return say('people:accountYes')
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
  /** The line is under a conversation, which the account keeps: it says so. */
  readonly keeps?: true
}) {
  const t = useWords()
  const { own, onCreate } = props
  const client = useWicaClient()
  const ask = useAction(client.askForAccount)
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('email' in own ? own.email : '')
  const [wrong, setWrong] = useState<string | null>(null)
  const [changing, setChanging] = useState(false)
  const words = requestWords(own)
  const writes = words === null || changing
  const field = useFocusWhenOpen(open && writes)
  if (own.state === 'closed')
    return (
      <Button
        variant={props.keeps ? 'quiet' : 'ink'}
        onClick={() => onCreate()}
        label={props.keeps ? t('people:keepWith') : t('people:createAccount')}
      />
    )
  if (own.state === 'accepted')
    return (
      <>
        <WebText role="status" style={classes('wica-keep-words')}>
          {words}
        </WebText>
        <Button variant="ink" onClick={() => onCreate(own.email)} label={t('people:createMine')} />
      </>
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
    <>
      <Button
        variant={props.keeps || own.state !== 'open' ? 'quiet' : 'ink'}
        aria-haspopup="dialog"
        onClick={() => {
          setChanging(false)
          setOpen(true)
        }}
        label={
          own.state === 'waiting'
            ? t('people:seeRequest')
            : own.state === 'refused'
              ? t('people:readAnswer')
              : props.keeps
                ? t('people:keepWith')
                : t('people:askAccount')
        }
      />
      <Dialog open={open} onClose={() => setOpen(false)} title={t('people:yourAccount')}>
        {!open ? null : writes ? (
          <Stack>
            <P>{t('people:askExplained')}</P>
            <TextInput
              ref={field}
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
            <Failure>{ask.failure && describe(ask.failure)}</Failure>
            <Row>
              <Button
                variant="primary"
                busy={ask.pending > 0}
                onClick={() => void submit()}
                label={t('people:askAccount')}
              />
            </Row>
          </Stack>
        ) : (
          <Stack>
            <WebView role="status">
              <P>{words}</P>
            </WebView>
            {own.state === 'refused' ? null : (
              <Row>
                <Button
                  variant="quiet"
                  onClick={() => setChanging(true)}
                  label={t('people:changeAddress')}
                />
              </Row>
            )}
          </Stack>
        )}
      </Dialog>
    </>
  )
}
