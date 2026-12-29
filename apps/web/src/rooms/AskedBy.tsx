// The message that led a Wicamarade of the person to ask something in a channel they are not in:
// they cannot go and read it there, so the story shows it (ADR 0086).

import { useConversation } from '@workers-intelligence-commons/wica-react'
import { useMemo } from 'react'
import { useWords } from '../language/i18n.ts'
import { Spoken } from '../composer/Passages.tsx'
import { conversationView, type Request } from '../conversation/view.ts'
import { usePeople } from '../people/people.ts'
import { Help } from '../ui/kit.tsx'
import { classes, WebView } from '../ui/web.ts'

export function AskedBy(props: {
  readonly conversationId: string
  readonly request: Request
  /** The Wicamarade that asks. */
  readonly name: string
}) {
  const t = useWords()
  const { items, live } = useConversation(props.conversationId)
  const { personOf, met } = usePeople()
  const view = useMemo(() => conversationView(items, live), [items, live])
  const at = view.entries.findIndex(({ key }) => key === props.request.key)
  const led = view.entries
    .slice(0, at === -1 ? undefined : at)
    .findLast((entry) => entry.type === 'person' || entry.type === 'agent')
  if (led?.type !== 'person' && led?.type !== 'agent') return null
  const who =
    led.type === 'agent'
      ? (met.get(led.from)?.name ?? t('rooms:anotherWicamarade'))
      : led.by === undefined
        ? null
        : personOf(led.by, led.byName).name
  return (
    <WebView style={classes('wica-asked-by')}>
      <Help>
        {who === null
          ? t('rooms:youWroteTo', { name: props.name })
          : t('rooms:wroteTo', { who, name: props.name })}
      </Help>
      <Spoken text={led.text} />
    </WebView>
  )
}
