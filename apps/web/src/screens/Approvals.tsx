// The pages Wica sends a browser to, to approve something that asks to act for the person: a
// machine that pairs (ADR 0012), an application that signs in (ADR 0016), and the code that an
// application without its own way back, such as the command line over SSH, asks to be pasted.

import { COMMAND_LINE_CLIENT, PROGRAM_TOOLS } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { useBusy } from '../ui/busy.ts'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import {
  Failure,
  Heading,
  Ledger,
  P,
  Page,
  PageBody,
  PageName,
  Row,
  Standalone,
  submitOnEnter,
  Unread,
  WicaMark,
} from '../ui/kit.tsx'
import { Unasked } from '../settings/Permissions.tsx'

/** The failures of a pairing, by the status Wica answers with. */
const PAIRING_FAILURES: Record<number, string> = {
  404: 'No machine waits with this code. Check it, or start the pairing again.',
  410: 'This pairing ended. Start it again on the machine.',
}

/** A page that asks the person to approve something: its title in cut lettering, then the rest. */
function Approval(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <Page>
      <PageBody>
        <PageName text={props.title} />
        {props.children}
      </PageBody>
    </Page>
  )
}

export function Pair(props: { readonly code: string }) {
  const client = useWicaClient()
  const [code, setCode] = useState(props.code)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ paired: string } | { failure: string } | null>(null)
  const approve = async () => {
    if (busy) return
    if (!code.trim()) return setOutcome({ failure: 'Write the code the computer shows.' })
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
      <Approval title={`${outcome.paired} is paired`}>
        <P>Your Wicamarades can use it while it is on. You can change who may in Settings.</P>
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label="Go to Home" />
          <LinkButton
            look="quiet"
            to={{ page: 'settings', place: { group: 'you', section: 'machines' } }}
            label="See your machines"
          />
        </Row>
      </Approval>
    )
  return (
    <Approval title="Pair a machine">
      <P>
        {props.code
          ? 'A computer asks to work for your Wicamarades. Approve it only if you started this, and it shows this same code.'
          : 'Write the code the computer shows, and it works for your Wicamarades.'}
      </P>
      <TextInput
        label="Code shown by the computer"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        required
        {...submitOnEnter(() => void approve())}
      />
      <Failure>{outcome && 'failure' in outcome ? outcome.failure : null}</Failure>
      <Row>
        <Button
          variant="primary"
          busy={busy}
          onClick={() => void approve()}
          label="Approve this machine"
        />
        <LinkButton look="quiet" to={{ page: 'home' }} label="Do not approve" />
      </Row>
    </Approval>
  )
}

/** Every right of the person: the one right Wica gives today (ADR 0016). */
const ALL_RIGHTS = 'wica'

/** What an application could do with the rights it asks for, in daily words. */
export function rightsWords(rights: readonly string[]): string {
  return rights.includes(ALL_RIGHTS)
    ? 'It could do everything you can do here: read your conversations, write to your Wicamarades, and change your settings.'
    : `It could do this for you, and nothing else: ${rights.join(', ')}.`
}

export function Consent(props: { readonly requestId: string }) {
  const client = useWicaClient()
  const read = useResource((c) => c.oauthRequest(props.requestId), props.requestId)
  const [failure, setFailure] = useState<string | null>(null)
  const busy = useBusy()
  const [asks, setAsks] = useState<'allow' | 'pending' | null>(null)
  const decide = async (approve: boolean) => {
    if (read.state !== 'ready') return
    const request = read.value
    setFailure(null)
    // The permission comes first, so the program never acts before the person's answer holds.
    if (approve && asks !== null) {
      const program = { level: 'program', id: `client:${request.client.id}` } as const
      for (const action of PROGRAM_TOOLS) {
        const set = await client.setPermission(program, {
          action,
          answer: asks === 'allow' ? 'yolo' : 'ask',
        })
        if (!set.ok) return setFailure(describe(set.failure))
      }
    }
    const decided = await client.decideOAuthRequest(props.requestId, approve)
    if (decided.ok) location.assign(decided.value.redirect)
    else setFailure(describe(decided.failure))
  }
  if (read.state === 'loading') return <Skeleton lines={4} label="Loading the request" />
  if (read.state === 'failed') {
    const gone = read.failure._tag === 'UnexpectedResponse' && read.failure.status === 404
    return (
      <Approval title={gone ? 'This request has ended' : 'This request did not open'}>
        {gone ? (
          <P>
            It was answered already, or it waited too long. To go on, start the sign-in again from
            the application.
          </P>
        ) : (
          <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
        )}
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label="Go to Home" />
        </Row>
      </Approval>
    )
  }
  const request = read.value
  const name = request.client.name || 'An application'
  const editor = request.client.id === COMMAND_LINE_CLIENT
  return (
    <Approval title={`${name} asks to act for you`}>
      <P>{rightsWords(request.rights)}</P>
      <P>
        Allow it only if you just started this yourself. Your answer goes back to{' '}
        <Ledger>{new URL(request.redirectUri).origin}</Ledger>.
      </P>
      {editor ? (
        <P>
          From the editor you connect with it, you can also allow or refuse what a Wicamarade asks
          to do.
        </P>
      ) : (
        <Unasked value={asks} onChange={setAsks} disabled={busy.any} />
      )}
      <Failure>{failure}</Failure>
      <Row>
        <Button
          variant="primary"
          busy={busy.on('allow')}
          disabled={busy.any || (!editor && asks === null)}
          onClick={() => void busy.run('allow', () => decide(true))}
          label="Allow"
        />
        <Button
          busy={busy.on('refuse')}
          disabled={busy.any}
          onClick={() => void busy.run('refuse', () => decide(false))}
          label="Refuse"
        />
      </Row>
    </Approval>
  )
}

/**
 * The code an application asks the person to paste into it, after they allowed it: the command
 * line without a browser shows where to open Wica, and waits for this code.
 */
export function SignInCode(props: { readonly code: string | null; readonly error: string | null }) {
  const [copied, setCopied] = useState(false)
  if (props.code === null)
    return (
      <Standalone>
        <WicaMark height={56} />
        <Heading>
          {props.error === 'access_denied' ? 'You refused' : 'The sign-in did not finish'}
        </Heading>
        <P>
          {props.error === 'access_denied'
            ? 'The application is not signed in. You can close this page.'
            : 'There is no code to paste. Start the sign-in again from the application.'}
        </P>
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label="Go to Wica" />
        </Row>
      </Standalone>
    )
  const code = props.code
  return (
    <Standalone>
      <WicaMark height={56} />
      <Heading>Paste this code where you started the sign-in</Heading>
      <P>
        The application waits for it, for example the terminal where you ran wica login. It works
        once, within a few minutes.
      </P>
      <Ledger>{code}</Ledger>
      <Row>
        <Button
          variant="primary"
          onClick={() =>
            void navigator.clipboard
              ?.writeText(code)
              .then(() => setCopied(true))
              .catch(() => setCopied(false))
          }
          label={copied ? 'Copied' : 'Copy the code'}
        />
      </Row>
    </Standalone>
  )
}
