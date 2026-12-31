// The button that keeps something of a conversation on the shelf in one press, such as a page a
// Wicamarade showed or a file of a message, then leads to where it is kept.

import type { ClientResult } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useRef, useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { useStill } from '../ui/still.ts'
import { classes, WebView } from '../ui/web.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { useChange } from './actions.tsx'
import type { ShelfPlace } from './place.ts'

export function KeepOnShelf(props: {
  readonly place: ShelfPlace
  /** What the shelf says a thing was kept from, such as `file:<id>`. */
  readonly source: string
  /** What keeping it is, such as "Keep this page on the shelf". */
  readonly label: string
  readonly keep: () => ClientResult<unknown>
}) {
  const t = useWords()
  const { place, source } = props
  const change = useChange()
  const [keeping, setKeeping] = useState(false)
  const kept = place.things.find((thing) => thing.source === source)
  if (kept === undefined && !place.changes) return null
  return kept === undefined ? (
    <IconButton
      icon="scroll"
      word={t('shelf:keep')}
      label={props.label}
      busy={keeping}
      onPress={() => {
        setKeeping(true)
        void change(props.keep()).then(() => setKeeping(false))
      }}
    />
  ) : (
    <IconButton
      icon="check"
      word={t('shelf:onTheShelf')}
      label={t('shelf:openOnShelf')}
      onPress={() => place.show(kept.id)}
    />
  )
}

export function KeepPage(props: {
  readonly conversationId: string
  readonly callId: string
  readonly place: ShelfPlace
  /** Whether the page may still move. */
  readonly waits: boolean
}) {
  const t = useWords()
  const { conversationId, callId, place } = props
  const client = useWicaClient()
  const spot = useRef<unknown>(null)
  const still = useStill(spot, props.waits)
  return (
    <WebView
      ref={spot as never}
      style={classes(`wica-keep-page${still ? '' : ' wica-keep-page-waits'}`)}
    >
      <KeepOnShelf
        place={place}
        source={`call:${callId}`}
        label={t('shelf:keepPage')}
        keep={() => client.keepPage(conversationId, callId)}
      />
    </WebView>
  )
}
