// A message that did not leave this device yet, at its place in the conversation (ADR 0105): it
// waits for the network and can be taken back, or Wica refused it and the person decides.

import { Button, Message } from '@workers-intelligence-commons/components'
import { Spoken } from '../composer/Passages.tsx'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { giveBack } from './kept.ts'
import { dropUnsent, sendAgain, type Unsent } from './unsent.ts'

export function UnsentMessage(props: {
  readonly message: Unsent
  /** It is on its way now. */
  readonly leaves: boolean
}) {
  const t = useWords()
  const { message, leaves } = props
  const { refused } = message
  const takeBack = () => {
    dropUnsent(message)
    giveBack(message.room, message.text)
  }
  return (
    <WebView style={classes('wica-now')}>
      <Message from="user" labelHidden entering>
        <Spoken text={message.text} />
      </Message>
      <WebText role="status" style={classes('wica-not-read')}>
        {refused !== undefined
          ? t('conversation:notSent', { why: describe(refused) })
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
              refused === undefined
                ? t('conversation:cancelTheMessage')
                : t('conversation:putItBackInTheField')
            }
          />
        </WebView>
      )}
    </WebView>
  )
}
