// Someone asks to be among the person's contacts (ADR 0085): who, what changes with a yes, and the
// three answers.

import type { PersonView } from '@workers-intelligence-commons/wica-client/api'
import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import { useBusy } from '../ui/busy.ts'
import { Help } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { firstNameOf } from './people.ts'

export function ContactSheet(props: {
  readonly person: PersonView
  /** Something else on the screen has the red button. */
  readonly second?: boolean
  /** How many others ask too, where nothing else on the screen shows them. */
  readonly others?: number
  /** What else shows it, to read again. */
  readonly onDone?: () => Promise<void> | void
}) {
  const { person } = props
  const client = useWicaClient()
  const { reload } = useAround()
  const notice = useNotice()
  const busy = useBusy()
  const name = firstNameOf(person)
  const act = (key: 'acceptContact' | 'refuseContact' | 'block', said: string) =>
    void busy.run(key, async () => {
      const done = await client[key](person.username ?? '')
      notice(done.ok ? { text: said } : { text: describe(done.failure), warn: true })
      await Promise.all([reload(), props.onDone?.()])
    })
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>Contact request</WebText>
      <WebText style={classes('wica-result-text')}>
        {`${person.name}, @${person.username ?? ''}, would like to be in your contacts.`}
      </WebText>
      <Help>
        {`If you accept, you can share a Wicamarade or a channel with each other in one click. Nothing is shared now, and ${name} does not see your email.`}
      </Help>
      <WebView style={classes('wica-result-actions')}>
        <Button
          variant={props.second === true ? 'ink' : 'primary'}
          busy={busy.on('acceptContact')}
          disabled={busy.any}
          onClick={() => act('acceptContact', `${name} is in your contacts.`)}
          label="Accept"
        />
        <Button
          variant={props.second === true ? 'quiet' : 'ink'}
          busy={busy.on('refuseContact')}
          disabled={busy.any}
          onClick={() => act('refuseContact', `Refused. ${name} is not told.`)}
          label="Refuse"
        />
        <Button
          variant="quiet"
          busy={busy.on('block')}
          disabled={busy.any}
          onClick={() => act('block', `${name} is blocked, and is not told.`)}
          label="Block"
        />
      </WebView>
      {props.others === undefined || props.others < 1 ? null : (
        <LinkButton look="quiet" to={{ page: 'contacts' }} label="See who else asks" />
      )}
    </WebView>
  )
}
