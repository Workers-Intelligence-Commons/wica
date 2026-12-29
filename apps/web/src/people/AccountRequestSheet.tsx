// A guest asks for an account (ADR 0096): who, what a yes gives, and the two answers.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import { useBusy } from '../ui/busy.ts'
import { Help } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { type AccountRequest, useAccountRequests } from './account-requests.ts'

/** The two answers, and what a toast then says. */
export function useAccountAnswer() {
  const client = useWicaClient()
  const { reload } = useAccountRequests()
  const notice = useNotice()
  const busy = useBusy()
  const answer = ({ email }: AccountRequest, how: 'accept' | 'refuse') =>
    void busy.run(`${how} ${email}`, async () => {
      const done = await client.answerAccountRequest(email, how)
      const said =
        how === 'accept'
          ? `Accepted. ${email} can create an account.`
          : `Refused. ${email} is told.`
      // Another administrator answered first: the request leaves, and nothing went wrong.
      const gone = !done.ok && done.failure._tag === 'NotFound'
      notice(
        done.ok
          ? { text: said }
          : { text: gone ? 'This request no longer waits.' : describe(done.failure), warn: !gone },
      )
      await reload()
    })
  return { answer, busy }
}

export function AccountRequestSheet(props: {
  readonly request: AccountRequest
  /** Something else on the screen has the red button. */
  readonly second?: boolean
}) {
  const { request } = props
  const { requests } = useAccountRequests()
  const { answer, busy } = useAccountAnswer()
  const { email } = request
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>Account request</WebText>
      <WebText style={classes('wica-result-text')}>
        {`${email} would like an account on this Wica.`}
      </WebText>
      <Help>
        They came by a link. If you accept, this address can create one account, and they keep what
        they have here.
      </Help>
      <WebView style={classes('wica-result-actions')}>
        <Button
          variant={props.second === true ? 'ink' : 'primary'}
          busy={busy.on(`accept ${email}`)}
          disabled={busy.any}
          onClick={() => answer(request, 'accept')}
          label="Accept"
        />
        <Button
          variant={props.second === true ? 'quiet' : 'ink'}
          busy={busy.on(`refuse ${email}`)}
          disabled={busy.any}
          onClick={() => answer(request, 'refuse')}
          label="Refuse"
        />
      </WebView>
      {requests.length < 2 ? null : (
        <LinkButton
          look="quiet"
          to={{ page: 'settings', place: { group: 'wica', section: 'accounts' } }}
          label="See who else asks"
        />
      )}
    </WebView>
  )
}
