// Listening to an answer (ADR 0103), under it: one press starts, one press stops, and the room
// stops it when the person leaves.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { classes, WebPressable, WebText } from '../ui/web.ts'
import { hush, readAloud, useHeard } from './voice.ts'

export function Listen(props: {
  /** The conversation that holds the answer: the room, or a seat of it. */
  readonly conversation: string
  readonly item: string
}) {
  const { conversation, item } = props
  const client = useWicaClient()
  const notice = useNotice()
  const heard = useHeard()
  const now = heard?.item === item
  const start = async () => {
    const failure = await readAloud(client, conversation, item)
    if (failure === null) return
    notice({
      text: failure === 'unplayable' ? 'Your browser could not play the voice.' : describe(failure),
      warn: true,
    })
  }
  return (
    <WebPressable
      role="button"
      aria-label={now ? 'Stop reading it aloud' : 'Listen to this answer'}
      aria-busy={now && !heard.sounds}
      onPress={() => (now ? hush() : void start())}
      style={classes('wica-listen wic-focus')}
    >
      <WebText style={classes('wica-listen-word')}>
        {now ? (heard.sounds ? 'Stop' : 'One moment…') : 'Listen'}
      </WebText>
    </WebPressable>
  )
}
