// Making an agent: from nothing, or from a conversation without agent, which its own conversation
// goes on from (ADR 0023). The name is all the person writes, because Wica writes the agent's
// instructions and the person shapes it by talking to it (ADR 0035).
// Every Connector of the person comes ticked, and the person unticks those the agent does without
// (ADR 0033).

import type {
  AgentView,
  ClientResult,
  NewAgentBody,
} from '@workers-intelligence-commons/wica-client'
import { useAccount, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Dialog,
  Skeleton,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'

import { useState } from 'react'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { ConnectorBoxes, useConnectorList } from './AgentConnectors.tsx'
import { usable } from '../rooms/gift.ts'
import { useFocusWhenOpen } from '../ui/focus.ts'
import { Failure, P, Row, Stack, submitOnEnter, Unread } from '../ui/kit.tsx'
import { startsWorkFor } from '../settings/tree.ts'
import { WorksFor } from './WorksFor.tsx'
import { text } from '../ui/theme.ts'
import { WebText } from '../ui/web.ts'

export function NewAgent(props: {
  readonly open: boolean
  readonly onClose: () => void
  readonly onCreated: (agentId: string) => void
  /** The conversation without agent the agent goes on from; absent, the agent starts empty. */
  readonly fromConversation?: string
  readonly defaultName?: string
  /** Who it works for at first: the organization the person is in, `null` for the person. */
  readonly organizationId?: string | null
}) {
  const t = useWords()
  const client = useWicaClient()
  const [name, setName] = useState(props.defaultName ?? '')
  /** What it is for and should know, which it reads once as it is born; empty, nothing. */
  const [context, setContext] = useState('')
  const field = useFocusWhenOpen(props.open)
  const account = useAccount()
  const [chosenPlace, setOrganizationId] = useState<string | null>(props.organizationId ?? null)
  // One the person may no longer make a Wicamarade for is not a choice: it works for them.
  const organizationId =
    account.state === 'ready' &&
    !account.value.organizations.some((o) => o.id === chosenPlace && startsWorkFor(o.role))
      ? null
      : chosenPlace
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const list = useConnectorList()
  /** The Connectors the person unticked; the others are the agent's. */
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  // Only a tool that works is offered: one still waiting for its sign-in is not.
  const all = list.state === 'ready' ? list.value.connectors.filter(usable) : []
  const chosen = new Set(all.map((c) => c.id).filter((id) => !unticked.has(id)))

  const create = async () => {
    if (busy || !name.trim() || list.state === 'loading') return
    const body: NewAgentBody = {
      name: name.trim(),
      connectors: [...chosen],
      ...(organizationId === null ? {} : { organizationId }),
      ...(props.fromConversation === undefined && context.trim() !== ''
        ? { context: context.trim() }
        : {}),
    }
    const made: ClientResult<AgentView> =
      props.fromConversation === undefined
        ? client.createAgent(body)
        : client.giveAgent(props.fromConversation, body)
    setBusy(true)
    setFailure(null)
    const result = await made
    setBusy(false)
    if (!result.ok) {
      if (result.failure._tag === 'NotAMember') void account.reload()
      return setFailure(describe(result.failure))
    }
    setName('')
    setContext('')
    props.onCreated(result.value.id)
  }

  return (
    <Dialog
      title={props.fromConversation === undefined ? t('setup:newWicamarade') : t('setup:giveOne')}
      open={props.open}
      onClose={props.onClose}
    >
      <Stack>
        {props.fromConversation === undefined ? null : <P>{t('setup:giveWhy')}</P>}
        <TextInput
          label={t('common:name')}
          hint={t('setup:nameHint')}
          value={name}
          ref={field}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          required
          {...submitOnEnter(() => void create())}
        />
        {/* A Wicamarade given a conversation already knows what was said there. */}
        {props.fromConversation === undefined ? (
          <TextArea
            label={t('setup:context')}
            hint={t('setup:contextHint')}
            value={context}
            onChange={(e) => setContext(e.target.value)}
            maxLength={20_000}
            rows={4}
          />
        ) : null}
        <WorksFor
          value={organizationId}
          onChange={setOrganizationId}
          hint={t('setup:worksForHint')}
        />
        {/* Without a tool to give, the choice is not shown: a name is all it needs. */}
        {list.state === 'ready' && all.length === 0 ? null : (
          <Stack gap={0}>
            <WebText style={text.cue}>{t('setup:tools')}</WebText>
            {list.state === 'loading' ? (
              <Skeleton lines={2} label={t('setup:loadingTools')} />
            ) : list.state === 'failed' ? (
              <Unread onRetry={list.reload}>{describe(list.failure)}</Unread>
            ) : (
              <ConnectorBoxes
                connectors={all}
                chosen={chosen}
                onChange={(next) =>
                  setUnticked(new Set(all.map((c) => c.id).filter((id) => !next.has(id))))
                }
              />
            )}
          </Stack>
        )}
        <Failure>{failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={busy}
            disabled={!name.trim() || list.state === 'loading'}
            onClick={() => void create()}
            label={props.fromConversation === undefined ? t('setup:make') : t('setup:give')}
          />
        </Row>
      </Stack>
    </Dialog>
  )
}
