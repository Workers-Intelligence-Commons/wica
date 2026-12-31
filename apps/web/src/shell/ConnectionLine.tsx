// The standing line of a page while Wica is out of reach, or refuses what keeps the page up to date,
// at the top of whatever the person looks at: what happened, what still holds, and what they can do.
// It is not a toast: it stays as long as it is true.

import { Button } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { useConnection, useSession, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { useWords } from '../language/i18n.ts'
import { classes, WebText, WebView } from '../ui/web.ts'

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
  const t = useWords()
  useNetworkEvents()
  const client = useWicaClient()
  const connection = useConnection()
  // Nothing is kept for whoever is signed out here, and signing out has just forgotten it.
  const lost = useSession().state === 'ready' ? t('shell:outOfReach') : t('shell:outOfReachOut')
  return (
    <WebView role="status" style={classes('wica-reach')}>
      {connection !== 'ok' ? (
        <WebView style={classes('wica-reach-line')}>
          <Icon name="warning" size={20} />
          <WebText style={classes('wica-reach-words')}>
            {connection === 'lost' ? lost : t('shell:nothingLive')}
          </WebText>
          <Button
            variant="quiet"
            onClick={() => client.connection.check()}
            label={t('shell:tryNow')}
          />
        </WebView>
      ) : null}
    </WebView>
  )
}
