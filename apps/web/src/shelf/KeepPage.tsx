// The button on the edge of a page a Wicamarade showed, which keeps it on the shelf in one press,
// then leads to where it is kept.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useRef, useState } from 'react'
import { useStill } from '../ui/still.ts'
import { classes, WebView } from '../ui/web.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { useChange } from './actions.tsx'
import type { ShelfPlace } from './place.ts'

export function KeepPage(props: {
  readonly conversationId: string
  readonly callId: string
  readonly place: ShelfPlace
  /** Whether the page may still move. */
  readonly waits: boolean
}) {
  const { conversationId, callId, place } = props
  const client = useWicaClient()
  const change = useChange()
  const [keeping, setKeeping] = useState(false)
  const spot = useRef<unknown>(null)
  const still = useStill(spot, props.waits)
  const kept = place.things.find(({ source }) => source === `call:${callId}`)
  if (kept === undefined && !place.changes) return null
  return (
    <WebView
      ref={spot as never}
      style={classes(`wica-keep-page${still ? '' : ' wica-keep-page-waits'}`)}
    >
      {kept === undefined ? (
        <IconButton
          icon="scroll"
          word="Keep"
          label="Keep this page on the shelf"
          busy={keeping}
          onPress={() => {
            setKeeping(true)
            void change(client.keepPage(conversationId, callId)).then(() => setKeeping(false))
          }}
        />
      ) : (
        <IconButton
          icon="check"
          word="On the shelf"
          label="Open it on the shelf"
          onPress={() => place.show(kept.id)}
        />
      )}
    </WebView>
  )
}
