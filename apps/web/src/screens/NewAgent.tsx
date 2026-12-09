// Making an agent: from nothing, or from a conversation without agent, which its own conversation
// goes on from (ADR 0023). The name is all an agent needs; its instructions can be written now or never.

import type {
  AgentView,
  ClientResult,
  NewAgentBody,
} from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, TextArea, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Failure, P, Row, Stack, submitOnEnter } from '../ui/kit.tsx'
import { WorksFor } from './WorksFor.tsx'

export function NewAgent(props: {
  readonly open: boolean
  readonly onClose: () => void
  readonly onCreated: (agentId: string) => void
  /** The conversation without agent the agent goes on from; absent, the agent starts empty. */
  readonly fromConversation?: string
  readonly defaultName?: string
}) {
  const client = useWicaClient()
  const [name, setName] = useState(props.defaultName ?? '')
  const [instructions, setInstructions] = useState('')
  const [organizationId, setOrganizationId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const create = async () => {
    if (busy || !name.trim()) return
    const body: NewAgentBody = {
      name: name.trim(),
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
      title={props.fromConversation === undefined ? 'New agent' : 'Give this conversation an agent'}
      open={props.open}
      onClose={props.onClose}
    >
      <Stack>
        {props.fromConversation === undefined ? null : (
          <P>The agent starts with what was said here, and this conversation stays as it is.</P>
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
          hint="An agent that works for an organization uses its models and counts against its limits."
        />
        <Failure>{failure}</Failure>
        <Row>
          <Button variant="primary" disabled={busy || !name.trim()} onClick={() => void create()}>
            {props.fromConversation === undefined ? 'Make the agent' : 'Give it an agent'}
          </Button>
        </Row>
      </Stack>
    </Dialog>
  )
}
