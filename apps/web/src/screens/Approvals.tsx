// The pages Wica sends a browser to, to approve something that asks to act for the person: a
// machine that pairs (ADR 0012), an application that signs in (ADR 0016), and the code that an
// application without its own way back, such as the command line over SSH, asks to be pasted.

import { COMMAND_LINE_CLIENT, PROGRAM_TOOLS } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { type ReactNode, useState } from 'react'
import { useBusy } from '../ui/busy.ts'
import { describe } from '../failures.ts'
import { Words } from '../language/Words.tsx'
import { say, useWords } from '../language/i18n.ts'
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
const pairingFailure = (status: number): string | null =>
  status === 404 ? say('pages:pairUnknown') : status === 410 ? say('pages:pairEnded') : null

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
  const t = useWords()
  const client = useWicaClient()
  const [code, setCode] = useState(props.code)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ paired: string } | { failure: string } | null>(null)
  const approve = async () => {
    if (busy) return
    if (!code.trim()) return setOutcome({ failure: t('pages:pairNoCode') })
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
        (failure._tag === 'UnexpectedResponse' && pairingFailure(failure.status)) ||
        describe(failure),
    })
  }
  if (outcome && 'paired' in outcome)
    return (
      <Approval title={t('pages:paired', { name: outcome.paired })}>
        <P>{t('pages:pairedWhy')}</P>
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label={t('common:goHome')} />
          <LinkButton
            look="quiet"
            to={{ page: 'settings', place: { group: 'you', section: 'machines' } }}
            label={t('pages:seeMachines')}
          />
        </Row>
      </Approval>
    )
  return (
    <Approval title={t('pages:pair')}>
      <P>{props.code ? t('pages:pairAsked') : t('pages:pairWrite')}</P>
      <TextInput
        label={t('pages:pairCode')}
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
          label={t('pages:approve')}
        />
        <LinkButton look="quiet" to={{ page: 'home' }} label={t('pages:notApprove')} />
      </Row>
    </Approval>
  )
}

/** Every right of the person: the one right Wica gives today (ADR 0016). */
const ALL_RIGHTS = 'wica'

/** What an application could do with the rights it asks for, in daily words. */
export function rightsWords(rights: readonly string[]): string {
  return rights.includes(ALL_RIGHTS)
    ? say('pages:everyRight')
    : say('pages:someRights', { rights: rights.join(', ') })
}

export function Consent(props: { readonly requestId: string }) {
  const t = useWords()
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
  if (read.state === 'loading') return <Skeleton lines={4} label={t('pages:loadingRequest')} />
  if (read.state === 'failed') {
    const gone = read.failure._tag === 'UnexpectedResponse' && read.failure.status === 404
    return (
      <Approval title={gone ? t('pages:requestEnded') : t('pages:requestFailed')}>
        {gone ? (
          <P>{t('pages:requestEndedWhy')}</P>
        ) : (
          <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
        )}
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label={t('common:goHome')} />
        </Row>
      </Approval>
    )
  }
  const request = read.value
  const name = request.client.name || t('pages:anApplication')
  const editor = request.client.id === COMMAND_LINE_CLIENT
  return (
    <Approval title={t('pages:asksToAct', { name })}>
      <P>{rightsWords(request.rights)}</P>
      <P>
        <Words
          of="pages:allowOnlyIf"
          values={{ address: new URL(request.redirectUri).origin }}
          parts={{ a: <Ledger>{''}</Ledger> }}
        />
      </P>
      {editor ? (
        <P>{t('pages:fromEditor')}</P>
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
          label={t('pages:allow')}
        />
        <Button
          busy={busy.on('refuse')}
          disabled={busy.any}
          onClick={() => void busy.run('refuse', () => decide(false))}
          label={t('pages:refuse')}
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
  const t = useWords()
  const [copied, setCopied] = useState(false)
  if (props.code === null)
    return (
      <Standalone>
        <WicaMark height={56} />
        <Heading>
          {props.error === 'access_denied' ? t('pages:refused') : t('pages:notFinished')}
        </Heading>
        <P>{props.error === 'access_denied' ? t('pages:refusedWhy') : t('pages:notFinishedWhy')}</P>
        <Row>
          <LinkButton look="primary" to={{ page: 'home' }} label={t('pages:goToWica')} />
        </Row>
      </Standalone>
    )
  const code = props.code
  return (
    <Standalone>
      <WicaMark height={56} />
      <Heading>{t('pages:pasteCode')}</Heading>
      <P>{t('pages:pasteCodeWhy')}</P>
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
          label={copied ? t('pages:copied') : t('pages:copyCode')}
        />
      </Row>
    </Standalone>
  )
}
