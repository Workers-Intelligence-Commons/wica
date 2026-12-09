// Making an agent: from nothing, or from a conversation without agent, which its own conversation
// goes on from (ADR 0023). The name is all an agent needs; its instructions can be written now or never.
// Every Connector of the person comes ticked, and the person unticks those the agent does without
// (ADR 0033).

import type {
  AgentView,
  ClientResult,
  NewAgentBody,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Dialog,
  Skeleton,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'

import { useState } from 'react'
import { describe } from '../failures.ts'
import { ConnectorBoxes, useConnectorList } from './AgentConnectors.tsx'
import { Failure, P, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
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
  const client = useWicaClient()
  const [name, setName] = useState(props.defaultName ?? '')
  const [instructions, setInstructions] = useState('')
  const [organizationId, setOrganizationId] = useState<string | null>(props.organizationId ?? null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const list = useConnectorList()
  /** The Connectors the person unticked; the others are the agent's. */
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const all = list.state === 'ready' ? list.value.connectors : []
  const chosen = new Set(all.map((c) => c.id).filter((id) => !unticked.has(id)))

  const create = async () => {
    if (busy || !name.trim() || list.state === 'loading') return
    const body: NewAgentBody = {
      name: name.trim(),
      connectors: [...chosen],
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      ...(organizationId === null ? {} : { organizationId }),
    }
    const made: ClientResult<AgentView> =
      props.fromConversation === undefined
        ? client.createAgent(body)
        : client.giveAgent(props.fromConversation, body)
    setBusy(true)
    setFailure(null)
    const result = await made
    setBusy(false)
    if (!result.ok) return setFailure(describe(result.failure))
    setName('')
    setInstructions('')
    props.onCreated(result.value.id)
  }

  return (
    <Dialog
      title={
        props.fromConversation === undefined
          ? 'New Wicamarade'
          : 'Give this conversation a Wicamarade'
      }
      open={props.open}
      onClose={props.onClose}
    >
      <Stack>
        {props.fromConversation === undefined ? null : (
          <P>
            The Wicamarade starts with what was said here, and this conversation stays as it is.
          </P>
        )}
        <TextInput
          label="Name"
          hint="Who it is for you, such as Paperwork or Garden."
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          required
          {...submitOnEnter(() => void create())}
        />
        <TextArea
          label="Instructions"
          hint="What it does and how. You can leave this empty."
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
        />
        <WorksFor
          value={organizationId}
          onChange={setOrganizationId}
          hint="A Wicamarade that works for an organization uses its models and counts against its limits."
        />
        <Stack gap={0}>
          <WebText style={text.cue}>Tools it uses</WebText>
          {list.state === 'loading' ? (
            <Skeleton lines={2} label="Loading your tools" />
          ) : list.state === 'failed' ? (
            <Failure>{describe(list.failure)}</Failure>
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
        <Failure>{failure}</Failure>
        <Row>
          <Button
            variant="primary"
            disabled={busy || !name.trim() || list.state === 'loading'}
            onClick={() => void create()}
          >
            {props.fromConversation === undefined ? 'Make the Wicamarade' : 'Give it a Wicamarade'}
          </Button>
        </Row>
      </Stack>
    </Dialog>
  )
}
