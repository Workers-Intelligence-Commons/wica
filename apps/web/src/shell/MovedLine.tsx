// The standing line of every page for someone who has not come in yet through the SSO this Wica moved
// to (ADR 0081): until when they have, what happens then, and the way there. It stays until they do.

import { Icon } from '@workers-intelligence-commons/icons'
import { useAccount, useWayIn, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { OutButton } from '../Link.tsx'
import { dateText } from '../settings/tree.ts'
import { classes, WebText, WebView } from '../ui/web.ts'

export function MovedLine() {
  const client = useWicaClient()
  const account = useAccount()
  const way = useWayIn()
  if (account.state !== 'ready' || way.state !== 'ready') return null
  const { signInBefore: before, email, administrator } = account.value
  if (before === null || way.value.mode !== 'sign-in' || way.value.way !== 'sso') return null
  const { name } = way.value
  return (
    <WebView role="status" style={classes('wica-reach')}>
      <WebView style={classes('wica-reach-line wica-moved-line')}>
        <Icon name="warning" size={20} />
        <WebText style={classes('wica-reach-words')}>
          {email !== null
            ? `Sign in once through ${name} before ${dateText(before)}, with ${email}. Otherwise this Wica stops for you that day, until you do. You lose nothing.`
            : administrator
              ? `From ${dateText(before)}, only ${name} lets people in, and it may not find your account, because you confirmed no email address here. Set the server back to its former way in, confirm your address in Settings, then move again.`
              : `From ${dateText(before)}, only ${name} lets people in, and it may not find your account, because you confirmed no email address here. Ask who runs this Wica before that day.`}
        </WebText>
        {email === null ? null : (
          <OutButton href={client.ssoAddress()} look="quiet" label="Sign in there" />
        )}
      </WebView>
    </WebView>
  )
}
