// The standing line of a page while Wica is out of reach, at the top of whatever the person looks
// at: what happened, what still holds, and that nothing is asked of them. It is not a toast: it
// stays as long as it is true, and leaves by itself once Wica answers.

import { Button } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { useConnection, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { classes, WebText, WebView } from '../ui/web.ts'

/** What the person reads while Wica is out of reach. */
export const OUT_OF_REACH =
  'Wica is out of reach. What you read and write here is kept, and this page catches up by itself.'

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
  const lost = useConnection() === 'lost'
  return (
    <WebView role="status" style={classes('wica-reach')}>
      {lost ? (
        <WebView style={classes('wica-reach-line')}>
          <Icon name="warning" size={20} />
          <WebText style={classes('wica-reach-words')}>{OUT_OF_REACH}</WebText>
          <Button variant="quiet" onClick={() => client.connection.check()} label="Try now" />
        </WebView>
      ) : null}
    </WebView>
  )
}
