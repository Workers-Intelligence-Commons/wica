// What a channel says when its Wicamarades wait for the person (ADR 0057): they answered each
// other as many times as Wica lets them without the person, and only the person's button lets them
// go on. The channel shows it above its conversation and the hall shows it among what waits.

import { Button, Sheet } from '@workers-intelligence-commons/components'
import { useAction, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect } from 'react'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { useRooms } from '../people/people.ts'
import { P, Row } from '../ui/kit.tsx'
import { classes, WebView } from '../ui/web.ts'

/** The names of `ids`, joined in words. */
export function namesIn(ids: readonly string[], nameOf: (id: string) => string | undefined) {
  const names = ids.map((id) => nameOf(id) ?? 'a Wicamarade')
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** The same for someone who may only read the channel: it says who lets them go on. */
export function HeldForReader(props: {
  readonly members: readonly string[]
  /** Such as "An admin of Acme". */
  readonly who: string
}) {
  const { nameOf } = useRooms()
  return (
    <WebView style={classes('wica-held')}>
      <Sheet title="They wait">
        <P>
          {`${namesIn(props.members, nameOf)} answered each other many times without a person. ${props.who} can let them go on.`}
        </P>
      </Sheet>
    </WebView>
  )
}

export function HeldSheet(props: { readonly id: string; readonly members: readonly string[] }) {
  const client = useWicaClient()
  const notice = useNotice()
  const { nameOf } = useRooms()
  const goOn = useAction(client.letGoOn)
  useEffect(() => {
    if (goOn.failure) notice({ text: describe(goOn.failure), warn: true })
  }, [goOn.failure, notice])
  return (
    <WebView style={classes('wica-held')}>
      <Sheet tone="red" title="They wait">
        <P>
          {`${namesIn(props.members, nameOf)} answered each other many times without you. Each answer can cost money, so they wait for you.`}
        </P>
        <Row>
          <Button
            variant="primary"
            busy={goOn.pending > 0}
            onClick={() => void goOn.run(props.id)}
            label="Let them go on"
          />
        </Row>
      </Sheet>
    </WebView>
  )
}
