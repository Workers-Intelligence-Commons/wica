// The standing line of every page for someone who has not come in yet through the SSO this Wica moved
// to (ADR 0081): until when they have, what happens then, and the way there. It promises only what
// works: an SSO may not find the account of everyone. It stays until they come in that way.

import { Icon } from '@workers-intelligence-commons/icons'
import { useAccount, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { LinkButton, OutButton } from '../Link.tsx'
import { dateText } from '../settings/tree.ts'
import { classes, WebText, WebView } from '../ui/web.ts'

export function MovedLine() {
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
      ? `People now come in to this Wica through ${name}. Try it first: nobody loses their access before an administrator came in that way. It finds your account if it knows you by ${email}.`
      : `Sign in once through ${name} before ${day}. It finds your account if it knows you by ${email}; if not, ${administrator ? 'make a link for yourself under Accounts' : 'ask an administrator for a link'}. Without that, this Wica stops for you that day, until you do. You lose nothing.`
    : administrator
      ? `${name} cannot find your account by an address. Make a link for yourself under Accounts, which ties it to ${name}. ${day === null ? 'Nobody loses their access before an administrator came in that way.' : `Do it before ${day}, or this Wica stops for you until you do. You lose nothing.`}`
      : `From ${day}, only ${name} lets people in, and it cannot find your account by an address. Ask an administrator for a link before that day. You lose nothing.`
  return (
    <WebView role="status" style={classes('wica-reach')}>
      <WebView style={classes('wica-reach-line wica-moved-line')}>
        <Icon name="warning" size={20} />
        <WebText style={classes('wica-reach-words')}>{words}</WebText>
        {byAddress ? (
          <OutButton href={client.ssoAddress()} look="quiet" label="Sign in there" />
        ) : administrator ? (
          <LinkButton look="quiet" to={accounts} label="Open Accounts" />
        ) : null}
      </WebView>
    </WebView>
  )
}
