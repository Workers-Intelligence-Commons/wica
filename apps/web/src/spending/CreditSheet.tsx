// Someone a bank pays for has no credit left (ADR 0089): one press adds some, and their work goes on.

import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { LinkButton } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import { firstNameOf } from '../people/people.ts'
import { useBusy } from '../ui/busy.ts'
import { Help } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { askWords, type CreditAsk, money } from './banks.ts'

export function CreditSheet(props: {
  readonly asked: CreditAsk
  /** Something else on the screen has the red button. */
  readonly second?: boolean
  /** The page of the bank is already open. */
  readonly onBank?: boolean
  readonly onDone: () => Promise<void>
}) {
  const t = useWords()
  const { asked } = props
  const { ask, bank, person } = asked
  const client = useWicaClient()
  const notice = useNotice()
  const busy = useBusy()
  const { why, gives } = askWords(asked)
  const name = firstNameOf(person)
  const answer = (key: string, given: { credit?: number; more?: number }, said: string) =>
    void busy.run(key, async () => {
      const done = await client.answerCreditAsk(bank.id, ask.person, given)
      notice(done.ok ? { text: said } : { text: describe(done.failure), warn: true })
      await props.onDone()
    })
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{t('spending:creditRequest')}</WebText>
      <WebText style={classes('wica-result-text')}>{why}</WebText>
      <Help>
        {ask.more > 0 && ask.credit === 0
          ? t('spending:addingLets', { name, more: money(gives), left: money(bank.left) })
          : t('spending:addingPays')}
      </Help>
      <WebView style={classes('wica-result-actions')}>
        <Button
          variant={props.second === true ? 'ink' : 'primary'}
          busy={busy.on('add')}
          disabled={busy.any}
          onClick={() =>
            answer('add', { credit: ask.credit, more: ask.more }, t('spending:canGoOn', { name }))
          }
          label={t('spending:add', { amount: money(gives) })}
        />
        <Button
          variant={props.second === true ? 'quiet' : 'ink'}
          busy={busy.on('no')}
          disabled={busy.any}
          onClick={() => answer('no', {}, t('spending:nothingAdded'))}
          label={t('spending:notNow')}
        />
        {props.onBank === true ? null : (
          <LinkButton
            look="quiet"
            to={{ page: 'spending', of: null, bank: bank.id }}
            label={t('spending:seeBank')}
          />
        )}
      </WebView>
    </WebView>
  )
}
