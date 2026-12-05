// The two pages the hub sends a signed-in browser to, to approve something that asks to act for
// the person: a machine that pairs (ADR 0012), and an application that signs in (ADR 0016).

import type { OAuthRequestView } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Notice, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'

/** The failures of a pairing, by the status the hub answers with. */
const PAIRING_FAILURES: Record<number, string> = {
  404: 'No machine waits with this code. Check it, or start the pairing again.',
  410: 'This pairing ended. Start it again on the machine.',
}

export function Pair(props: { readonly code: string }) {
  const client = useHubClient()
  const [code, setCode] = useState(props.code)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ paired: string } | { failure: string } | null>(null)
  const approve = async () => {
    setBusy(true)
    const approved = await client.approvePairing(code.trim())
    setBusy(false)
    if (approved.ok) {
      if (approved.value.redirect) location.assign(approved.value.redirect)
      return setOutcome({ paired: approved.value.machine.name })
    }
    const { failure } = approved
    setOutcome({
      failure:
        (failure._tag === 'UnexpectedResponse' && PAIRING_FAILURES[failure.status]) ||
        describe(failure),
    })
  }
  if (outcome && 'paired' in outcome)
    return (
      <section className="page page-body">
        <Notice title="Paired">
          <p>
            {outcome.paired} is now one of your machines. Your agents can use it while it is online.
          </p>
        </Notice>
        <Link to={{ page: 'settings', section: 'machines' }}>See your machines</Link>
      </section>
    )
  return (
    <section className="page">
      <header className="topbar">
        <h1>Pair a machine</h1>
      </header>
      <form
        className="form page-body"
        onSubmit={(e) => {
          e.preventDefault()
          void approve()
        }}
      >
        <p>
          A machine asks to run tools for your agents. Approve it only if you started the pairing
          and the code below is the one the machine shows.
        </p>
        <TextInput label="Code" value={code} onChange={(e) => setCode(e.target.value)} required />
        <p className="failure" role="alert">
          {outcome && 'failure' in outcome ? outcome.failure : null}
        </p>
        <Button type="submit" variant="primary" disabled={busy || !code.trim()}>
          Approve this machine
        </Button>
      </form>
    </section>
  )
}

export function Consent(props: { readonly requestId: string }) {
  const client = useHubClient()
  const [request, setRequest] = useState<OAuthRequestView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void client.oauthRequest(props.requestId).then((found) => {
      if (found.ok) setRequest(found.value)
      else
        setFailure(
          found.failure._tag === 'UnexpectedResponse' && found.failure.status === 404
            ? 'This request ended. Start the sign-in again from the application.'
            : describe(found.failure),
        )
    })
  }, [client, props.requestId])
  const decide = async (approve: boolean) => {
    setBusy(true)
    const decided = await client.decideOAuthRequest(props.requestId, approve)
    setBusy(false)
    if (decided.ok) location.assign(decided.value.redirect)
    else setFailure(describe(decided.failure))
  }
  if (failure) return <p className="failure page-body">{failure}</p>
  if (request === null) return <Skeleton lines={4} label="Loading the request" />
  return (
    <section className="page page-body">
      <h1>{request.client.name || 'An application'} asks to act for you</h1>
      <p>
        It will reach your agents with these rights: <code>{request.rights.join(', ')}</code>. It
        returns to <code>{new URL(request.redirectUri).origin}</code>.
      </p>
      <div className="row">
        <Button variant="primary" disabled={busy} onClick={() => void decide(true)}>
          Allow
        </Button>
        <Button disabled={busy} onClick={() => void decide(false)}>
          Refuse
        </Button>
      </div>
    </section>
  )
}
