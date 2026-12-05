// The association's texts (ADR 0015): on the official instance, a person accepts each text in its
// current version before going on, and again whenever the association changes it. A self-hosted
// hub holds no text, so this lets every page through.

import type { ConsentTextView } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Mark } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { describe } from '../failures.ts'
import { Shown, useLoad } from '../settings/load.tsx'

export function Consents(props: { readonly children: ReactNode }) {
  const client = useHubClient()
  const [loaded, reload] = useLoad(client.pendingConsents)
  // A hub that cannot say which texts are pending does not hold the person back.
  if (loaded.state === 'failed' || (loaded.state === 'ready' && loaded.value.texts.length === 0))
    return <>{props.children}</>
  return (
    <main className="sign-in">
      <Mark name="hub" height={56} label="WIC hub" />
      <Shown loaded={loaded} label="Loading the texts to accept">
        {({ texts }) => <Pending texts={texts} reload={reload} />}
      </Shown>
    </main>
  )
}

function Pending(props: {
  readonly texts: readonly ConsentTextView[]
  readonly reload: () => Promise<void>
}) {
  const client = useHubClient()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [text] = props.texts
  if (text === undefined) return null
  return (
    <section className="settings-section">
      <h1>{text.title}</h1>
      <div className="consent-text">
        {text.body.split(/\n{2,}/u).map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
      </div>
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
      <p className="failure" role="alert">
        {failure}
      </p>
    </section>
  )
}
