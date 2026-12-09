// Which Connectors an agent uses (ADR 0033): a list of boxes to tick, when the agent is made and
// later from its page. A change reaches the agent at the person's next message.

import type { ConnectorView } from '@workers-intelligence-commons/wica-client'
import { useAction, useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Checkbox, Dialog, Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Failure, P, Row, Stack } from '../ui/kit.tsx'

/** The Connectors the person can give an agent, or the problem that kept them from loading. */
export function useConnectorList() {
  return useResource((client) => client.connectors())
}

/** One box per Connector, ticked when `chosen` holds it. */
export function ConnectorBoxes(props: {
  readonly connectors: readonly ConnectorView[]
  readonly chosen: ReadonlySet<string>
  readonly onChange: (chosen: ReadonlySet<string>) => void
}) {
  if (props.connectors.length === 0)
    return (
      <P>You have no Connectors yet. Add one in the settings, then give it to the agent here.</P>
    )
  return (
    <Stack gap={0}>
      {props.connectors.map((connector) => (
        <Checkbox
          key={connector.id}
          label={connector.name}
          checked={props.chosen.has(connector.id)}
          onChange={() => {
            const next = new Set(props.chosen)
            if (next.has(connector.id)) next.delete(connector.id)
            else next.add(connector.id)
            props.onChange(next)
          }}
        />
      ))}
    </Stack>
  )
}

/** A button on an agent's page that opens the choice of its Connectors. */
export function AgentConnectorsButton(props: { readonly agentId: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>
        Connectors
      </Button>
      {open ? <AgentConnectors agentId={props.agentId} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

function AgentConnectors(props: { readonly agentId: string; readonly onClose: () => void }) {
  const agent = useResource((client) => client.agent(props.agentId), props.agentId)
  return (
    <Dialog title="Connectors of this agent" open onClose={props.onClose}>
      {agent.state === 'loading' ? (
        <Skeleton lines={3} label="Loading the agent" />
      ) : agent.state === 'failed' ? (
        <Failure>{describe(agent.failure)}</Failure>
      ) : (
        <ChooseConnectors
          agentId={props.agentId}
          chosen={agent.value.connectors}
          onClose={props.onClose}
        />
      )}
    </Dialog>
  )
}

function ChooseConnectors(props: {
  readonly agentId: string
  readonly chosen: readonly string[]
  readonly onClose: () => void
}) {
  const client = useWicaClient()
  const list = useConnectorList()
  const update = useAction(client.updateAgent)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(props.chosen))
  const save = async () => {
    const saved = await update.run(props.agentId, { connectors: [...chosen] })
    if (saved.ok) props.onClose()
  }
  return (
    <Stack>
      <P>
        The agent uses the Connectors ticked here, and no other. A change reaches it at your next
        message.
      </P>
      {list.state === 'loading' ? (
        <Skeleton lines={3} label="Loading your Connectors" />
      ) : list.state === 'failed' ? (
        <Failure>{describe(list.failure)}</Failure>
      ) : (
        <ConnectorBoxes connectors={list.value.connectors} chosen={chosen} onChange={setChosen} />
      )}
      {update.failure ? <Failure>{describe(update.failure)}</Failure> : null}
      <Row>
        <Button
          variant="primary"
          disabled={update.pending > 0 || list.state !== 'ready'}
          onClick={() => void save()}
        >
          Save
        </Button>
        <Button variant="quiet" onClick={props.onClose}>
          Cancel
        </Button>
      </Row>
    </Stack>
  )
}
