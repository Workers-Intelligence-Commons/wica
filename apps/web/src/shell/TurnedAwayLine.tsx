// The standing line of every page for an administrator while people new to this Wica got no email to
// come in with, because more were asked for than the server sends (ADR 0081). It goes by itself.

import { Icon } from '@workers-intelligence-commons/icons'
import { useAccount } from '@workers-intelligence-commons/wica-react'
import { useWords } from '../language/i18n.ts'
import { LinkButton } from '../Link.tsx'
import { momentText } from '../settings/tree.ts'
import { classes, WebText, WebView } from '../ui/web.ts'

export function TurnedAwayLine() {
  const t = useWords()
  const account = useAccount()
  if (account.state !== 'ready' || !account.value.turnedAwaySince) return null
  return (
    <WebView role="status" style={classes('wica-reach')}>
      <WebView style={classes('wica-reach-line wica-moved-line')}>
        <Icon name="warning" size={20} />
        <WebText style={classes('wica-reach-words')}>
          {t('shell:turnedAway', { date: momentText(account.value.turnedAwaySince) })}
        </WebText>
        <LinkButton
          look="quiet"
          to={{ page: 'settings', place: { group: 'wica', section: 'accounts' } }}
          label={t('shell:whatToDo')}
        />
      </WebView>
    </WebView>
  )
}
