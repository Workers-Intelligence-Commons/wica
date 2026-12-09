// The two pages Wica sends a signed-in browser to, to approve something that asks to act for
// the person: a machine that pairs (ADR 0012), and an application that signs in (ADR 0016).

import type { OAuthRequestView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Notice, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import {
  Failure,
  Heading,
  Ledger,
  P,
  Page,
  PageBody,
  Row,
  submitOnEnter,
  TopBar,
} from '../ui/kit.tsx'

/** The failures of a pairing, by the status Wica answers with. */
const PAIRING_FAILURES: Record<number, string> = {
  404: 'No machine waits with this code. Check it, or start the pairing again.',
  410: 'This pairing ended. Start it again on the machine.',
}

export function Pair(props: { readonly code: string }) {
  const client = useWicaClient()
  const [code, setCode] = useState(props.code)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ paired: string } | { failure: string } | null>(null)
  const approve = async () => {
    if (busy || !code.trim()) return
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
      <Page>
        <PageBody>
          <Notice title="Paired">
            {outcome.paired} is now one of your machines. Your Wicamarades can use it while it is
            online.
          </Notice>
          <Link to={{ page: 'settings', place: { group: 'you', section: 'machines' } }}>
            See your machines
          </Link>
        </PageBody>
      </Page>
    )
  return (
    <Page>
      <TopBar title="Pair a machine" />
      <PageBody>
        <P>
          A machine asks to run tools for your Wicamarades. Approve it only if you started the
          pairing and the code below is the one the machine shows.
        </P>
        <TextInput
          label="Code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
          {...submitOnEnter(() => void approve())}
        />
        <Failure>{outcome && 'failure' in outcome ? outcome.failure : null}</Failure>
        <Row>
          <Button variant="primary" disabled={busy || !code.trim()} onClick={() => void approve()}>
            Approve this machine
          </Button>
        </Row>
      </PageBody>
    </Page>
  )
}

export function Consent(props: { readonly requestId: string }) {
  const client = useWicaClient()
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
  if (failure)
    return (
      <Page>
        <PageBody>
          <Failure>{failure}</Failure>
        </PageBody>
      </Page>
    )
  if (request === null) return <Skeleton lines={4} label="Loading the request" />
  return (
    <Page>
      <PageBody>
        <Heading>{request.client.name || 'An application'} asks to act for you</Heading>
        <P>
          It will reach your Wicamarades with these rights:{' '}
          <Ledger>{request.rights.join(', ')}</Ledger>. It returns to{' '}
          <Ledger>{new URL(request.redirectUri).origin}</Ledger>.
        </P>
        <Row>
          <Button variant="primary" disabled={busy} onClick={() => void decide(true)}>
            Allow
          </Button>
          <Button disabled={busy} onClick={() => void decide(false)}>
            Refuse
          </Button>
        </Row>
      </PageBody>
    </Page>
  )
}
