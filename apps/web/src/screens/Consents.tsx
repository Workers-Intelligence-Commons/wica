// The association's texts (ADR 0015): on the official instance, a person accepts each text in its
// current version before going on, and again whenever the association changes it. A person who does
// not accept can sign out. A self-hosted instance holds no text, so this lets every page through.

import type { ConsentTextView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Poster } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { View } from 'react-native'
import { describe } from '../failures.ts'
import { Shown, useLoad } from '../settings/load.tsx'
import { Aside, Failure, Heading, Paragraphs, Row, Standalone, WicaMark } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'

export function Consents(props: { readonly children: ReactNode; readonly onSignOut: () => void }) {
  const client = useWicaClient()
  const [loaded, reload] = useLoad(client.pendingConsents)
  // The count of texts when the page opened, to say how far the person is.
  const [total, setTotal] = useState<number | null>(null)
  // A server that cannot say which texts are pending does not hold the person back.
  if (loaded.state === 'failed' || (loaded.state === 'ready' && loaded.value.texts.length === 0))
    return <>{props.children}</>
  if (loaded.state === 'ready' && total === null) setTotal(loaded.value.texts.length)
  return (
    <Standalone>
      <Poster>
        <View style={sheet}>
          <WicaMark height={56} />
          <Shown loaded={loaded} label="Loading the texts to accept">
            {({ texts }) => (
              <Pending
                texts={texts}
                total={total ?? texts.length}
                reload={reload}
                onSignOut={props.onSignOut}
              />
            )}
          </Shown>
        </View>
      </Poster>
    </Standalone>
  )
}

function Pending(props: {
  readonly texts: readonly ConsentTextView[]
  readonly total: number
  readonly reload: () => Promise<void>
  readonly onSignOut: () => void
}) {
  const client = useWicaClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [text] = props.texts
  if (text === undefined) return null
  const place = props.total - props.texts.length + 1
  return (
    <>
      {props.total > 1 ? (
        <Aside>
          Text {place} of {props.total}
        </Aside>
      ) : null}
      <Heading>{text.title}</Heading>
      <Paragraphs text={text.body} />
      <Row>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void client.acceptConsent(text.id, { version: text.version }).then(async (accepted) => {
              setFailure(accepted.ok ? null : describe(accepted.failure))
              await props.reload()
              setBusy(false)
            })
          }}
        >
          I accept
        </Button>
        <Button variant="quiet" onClick={props.onSignOut}>
          I do not accept, sign me out
        </Button>
      </Row>
      <Failure>{failure}</Failure>
    </>
  )
}

const sheet = { gap: space[4], padding: space[6] }
