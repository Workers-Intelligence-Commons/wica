// The association's texts (ADR 0015): on the official instance, a person accepts each text in its
// current version before going on, and again whenever the association changes it. A self-hosted
// instance holds no text, so this lets every page through.

import type { ConsentTextView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Mark } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { describe } from '../failures.ts'
import { Shown, useLoad } from '../settings/load.tsx'
import { Failure, Heading, Paragraphs, Row, Standalone } from '../ui/kit.tsx'

export function Consents(props: { readonly children: ReactNode }) {
  const client = useWicaClient()
  const [loaded, reload] = useLoad(client.pendingConsents)
  // A server that cannot say which texts are pending does not hold the person back.
  if (loaded.state === 'failed' || (loaded.state === 'ready' && loaded.value.texts.length === 0))
    return <>{props.children}</>
  return (
    <Standalone>
      <Mark name="hub" height={56} label="Wica" />
      <Shown loaded={loaded} label="Loading the texts to accept">
        {({ texts }) => <Pending texts={texts} reload={reload} />}
      </Shown>
    </Standalone>
  )
}

function Pending(props: {
  readonly texts: readonly ConsentTextView[]
  readonly reload: () => Promise<void>
}) {
  const client = useWicaClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [text] = props.texts
  if (text === undefined) return null
  return (
    <>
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
      </Row>
      <Failure>{failure}</Failure>
    </>
  )
}
