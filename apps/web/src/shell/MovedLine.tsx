// The standing line of every page for someone who has not come in yet through the SSO this Wica moved
// to (ADR 0081): until when they have, what happens then, and the way there. It promises only what
// works: an SSO may not find the account of everyone. It stays until they come in that way.

import { Icon } from '@workers-intelligence-commons/icons'
import { useAccount, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useWords } from '../language/i18n.ts'
import { LinkButton, OutButton } from '../Link.tsx'
import { dateText } from '../settings/tree.ts'
import { classes, WebText, WebView } from '../ui/web.ts'

export function MovedLine() {
  const t = useWords()
  const client = useWicaClient()
  const account = useAccount()
  const way = useWayIn()
  if (account.state !== 'ready' || way.state !== 'ready') return null
  const { move, email, administrator } = account.value
  if (move === null || way.value.mode !== 'sign-in' || way.value.way !== 'sso') return null
  const { name } = way.value
  const { until, byAddress } = move
  const day = until === null ? null : dateText(until)
  const accounts = { page: 'settings', place: { group: 'wica', section: 'accounts' } } as const
  const words = byAddress
    ? day === null
      ? t('shell:movedTry', { name, email: email ?? '' })
      : t(administrator ? 'shell:movedBeforeAdmin' : 'shell:movedBefore', {
          name,
          day,
          email: email ?? '',
        })
    : administrator
      ? day === null
        ? t('shell:movedLink', { name })
        : t('shell:movedLinkBefore', { name, day })
      : day === null
        ? t('shell:movedAskNow', { name })
        : t('shell:movedAsk', { name, day })
  return (
    <WebView role="status" style={classes('wica-reach')}>
      <WebView style={classes('wica-reach-line wica-moved-line')}>
        <Icon name="warning" size={20} />
        <WebText style={classes('wica-reach-words')}>{words}</WebText>
        {byAddress ? (
          <OutButton href={client.ssoAddress()} look="quiet" label={t('shell:signInThere')} />
        ) : administrator ? (
          <LinkButton look="quiet" to={accounts} label={t('shell:openAccounts')} />
        ) : null}
      </WebView>
    </WebView>
  )
}
