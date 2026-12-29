// A guest asks for an account (ADR 0097): who, what a yes gives, and the two answers.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { describe } from '../failures.ts'
import { say, useWords } from '../language/i18n.ts'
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
          ? say('people:accountAccepted', { email })
          : say('people:accountRefused', { email })
      // Another administrator answered first: the request leaves, and nothing went wrong.
      const gone = !done.ok && done.failure._tag === 'NotFound'
      notice(
        done.ok
          ? { text: said }
          : { text: gone ? say('people:requestGone') : describe(done.failure), warn: !gone },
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
  const t = useWords()
  const { request } = props
  const { requests } = useAccountRequests()
  const { answer, busy } = useAccountAnswer()
  const { email } = request
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{t('people:accountRequest')}</WebText>
      <WebText style={classes('wica-result-text')}>{t('people:accountAsked', { email })}</WebText>
      <Help>{t('people:accountGives')}</Help>
      <WebView style={classes('wica-result-actions')}>
        <Button
          variant={props.second === true ? 'ink' : 'primary'}
          busy={busy.on(`accept ${email}`)}
          disabled={busy.any}
          onClick={() => answer(request, 'accept')}
          label={t('people:accept')}
        />
        <Button
          variant={props.second === true ? 'quiet' : 'ink'}
          busy={busy.on(`refuse ${email}`)}
          disabled={busy.any}
          onClick={() => answer(request, 'refuse')}
          label={t('people:refuse')}
        />
      </WebView>
      {requests.length < 2 ? null : (
        <LinkButton
          look="quiet"
          to={{ page: 'settings', place: { group: 'wica', section: 'accounts' } }}
          label={t('people:seeWhoElse')}
        />
      )}
    </WebView>
  )
}
