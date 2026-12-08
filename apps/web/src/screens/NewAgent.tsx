// Making an agent: from nothing, or for a conversation without agent, which it takes as its own
// (ADR 0023). The name is all an agent needs; its instructions can be written now or never.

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

export function NewAgent(props: {
  readonly open: boolean
  readonly onClose: () => void
  readonly onCreated: (agentId: string) => void
  /** The conversation without agent the agent takes; absent, the agent starts empty. */
  readonly fromThread?: string
  readonly defaultName?: string
}) {
  const client = useWicaClient()
  const [name, setName] = useState(props.defaultName ?? '')
  const [instructions, setInstructions] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const create = async () => {
    if (busy || !name.trim()) return
    const body: NewAgentBody = {
      name: name.trim(),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
    }
    const made: ClientResult<AgentView> =
      props.fromThread === undefined
        ? client.createAgent(body)
        : client.giveAgent(props.fromThread, body)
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
      title={props.fromThread === undefined ? 'New agent' : 'Give this conversation an agent'}
      open={props.open}
      onClose={props.onClose}
    >
      <Stack>
        {props.fromThread === undefined ? null : (
          <P>The agent keeps this conversation and goes on from it.</P>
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
        <Failure>{failure}</Failure>
        <Row>
          <Button variant="primary" disabled={busy || !name.trim()} onClick={() => void create()}>
            {props.fromThread === undefined ? 'Make the agent' : 'Give it an agent'}
          </Button>
        </Row>
      </Stack>
    </Dialog>
  )
}
