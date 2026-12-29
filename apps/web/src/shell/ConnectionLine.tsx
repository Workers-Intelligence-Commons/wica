// The standing line of a page while Wica is out of reach, or refuses what keeps the page up to date,
// at the top of whatever the person looks at: what happened, what still holds, and what they can do.
// It is not a toast: it stays as long as it is true.

import { Button } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { useConnection, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { classes, WebText, WebView } from '../ui/web.ts'

/** What the person reads while Wica is out of reach. */
export const OUT_OF_REACH =
  'Wica is out of reach. What you read and write here is kept, and this page catches up by itself.'

/** What the person reads while Wica answers and refuses what keeps the page up to date. */
export const NOTHING_LIVE =
  'Nothing new can show here: Wica refuses the live connection of this page. Open Wica at its usual address. If this goes on, tell whoever runs it that it refuses WebSockets from here.'

/** Asks whether Wica answers as soon as the device says its network left or came back. */
function useNetworkEvents() {
  const { connection } = useWicaClient()
  useEffect(() => {
    if (typeof addEventListener !== 'function') return
    const check = () => connection.check()
    addEventListener('online', check)
    addEventListener('offline', check)
    return () => {
      removeEventListener('online', check)
      removeEventListener('offline', check)
    }
  }, [connection])
}

export function ConnectionLine() {
  useNetworkEvents()
  const client = useWicaClient()
  const connection = useConnection()
  return (
    <WebView role="status" style={classes('wica-reach')}>
      {connection !== 'ok' ? (
        <WebView style={classes('wica-reach-line')}>
          <Icon name="warning" size={20} />
          <WebText style={classes('wica-reach-words')}>
            {connection === 'lost' ? OUT_OF_REACH : NOTHING_LIVE}
          </WebText>
          <Button variant="quiet" onClick={() => client.connection.check()} label="Try now" />
        </WebView>
      ) : null}
    </WebView>
  )
}
