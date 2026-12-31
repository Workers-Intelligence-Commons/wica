// A message that did not leave this device yet, at its place in the conversation (ADR 0105): it
// waits for the network and can be taken back, or Wica refused it and the person decides.

import { Button, Message } from '@workers-intelligence-commons/components'
import { useSession } from '@workers-intelligence-commons/wica-react'
import { Spoken } from '../composer/Passages.tsx'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { giveBack } from './kept.ts'
import { dropUnsent, sendAgain, type Unsent, useLeaving, useUnsent } from './unsent.ts'

export function UnsentMessage(props: {
  readonly message: Unsent
  /** It is on its way now. */
  readonly leaves: boolean
  /**
   * The room does not open, so it has no field to put the words back in, and the page says why above:
   * Wica may have refused the message for a reason that no longer holds, such as the trash.
   */
  readonly noField?: true
}) {
  const t = useWords()
  const { message, leaves } = props
  const { refused } = message
  const takeBack = () => {
    dropUnsent(message)
    if (!props.noField) giveBack(message.room, message.text)
  }
  return (
    <WebView style={classes('wica-now')}>
      <Message from="user" labelHidden entering>
        <Spoken text={message.text} />
      </Message>
      <WebText role="status" style={classes('wica-not-read')}>
        {refused !== undefined
          ? props.noField
            ? t('conversation:notSentHere')
            : t('conversation:notSent', { why: describe(refused) })
          : leaves
            ? t('conversation:sendingIt')
            : message.lost === undefined
              ? t('conversation:waitsForTheNetwork')
              : t('conversation:mayHaveLeft')}
      </WebText>
      {leaves ? null : (
        <WebView style={classes('wica-unsent-actions')}>
          {refused === undefined ? null : (
            <Button
              variant="ink"
              onClick={() => void sendAgain(message)}
              label={t('common:tryAgain')}
            />
          )}
          <Button
            variant="quiet"
            onClick={takeBack}
            label={
              refused === undefined || props.noField
                ? t('conversation:cancelTheMessage')
                : t('conversation:putItBackInTheField')
            }
          />
        </WebView>
      )}
    </WebView>
  )
}

/** What the person wrote in a room that does not open, which they still read and take back. */
export function UnsentIn(props: { readonly room: string }) {
  const session = useSession()
  const messages = useUnsent(
    session.state === 'ready' ? session.session.personId : null,
    props.room,
  )
  const leaving = useLeaving()
  return messages.map((message) => (
    <UnsentMessage key={message.id} message={message} leaves={leaving.has(message.id)} noField />
  ))
}
