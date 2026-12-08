// One agent: its name, which the person can change, whether it runs, and its one conversation with
// the person (ADR 0014). Deleting it puts it in the trash (ADR 0027).

import type { ConversationView } from '@workers-intelligence-commons/wica-client'
import { useAction, useAgents, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { Conversation } from '../conversation/Conversation.tsx'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { Aside, Failure, P, Page, PageBody, Spacer, TopBar } from '../ui/kit.tsx'
import { Rename } from '../ui/Rename.tsx'
import { DeleteButton, InTrash } from './Trash.tsx'

export function Agent(props: { readonly agentId: string }) {
  const client = useWicaClient()
  const { agents, children, isLoading } = useAgents()
  const update = useAction(client.updateAgent)
  const all = [...agents, ...[...children.values()].flat()]
  const agent = all.find((a) => a.id === props.agentId)
  const parent = agent?.parentId ? all.find((a) => a.id === agent.parentId) : undefined

  if (isLoading) return <Skeleton lines={6} label="Loading the agent" />
  if (agent === undefined) return <Missing agentId={props.agentId} />

  const setStopped = (stopped: boolean) => update.run(agent.id, { stopped })
  return (
    <Page>
      <TopBar title={agent.name}>
        {parent ? (
          <Aside>
            started by <Link to={{ page: 'agent', agentId: parent.id }}>{parent.name}</Link>
          </Aside>
        ) : null}
        <Spacer />
        {update.failure ? <Failure>{describe(update.failure)}</Failure> : null}
        <Rename
          label="Name of the agent"
          value={agent.name}
          save={async (name) => {
            const renamed = await update.run(agent.id, { name })
            return renamed.ok ? null : describe(renamed.failure)
          }}
        />
        <DeleteButton id={agent.id} name={agent.name} />
        {agent.stopped ? null : (
          <Button
            variant="quiet"
            disabled={update.pending > 0}
            onClick={() => void setStopped(true)}
          >
            Stop this agent
          </Button>
        )}
      </TopBar>
      <Conversation
        key={agent.id}
        agentId={agent.id}
        stopped={agent.stopped}
        onRestart={() => setStopped(false)}
      />
    </Page>
  )
}

/** An agent that is not among the person's: in their trash, or not theirs at all. */
function Missing(props: { readonly agentId: string }) {
  const client = useWicaClient()
  const [found, setFound] = useState<ConversationView | null | 'loading'>('loading')
  useEffect(() => {
    let current = true
    void client.conversationInfo(props.agentId).then((info) => {
      if (current) setFound(info.ok ? info.value : null)
    })
    return () => {
      current = false
    }
  }, [client, props.agentId])
  if (found === 'loading') return <Skeleton lines={6} label="Loading the agent" />
  if (found !== null && found.deletedAt !== null) return <InTrash conversation={found} />
  return (
    <Page>
      <TopBar title="No such agent" />
      <PageBody>
        <P>This agent does not exist, or it is not yours.</P>
        <Link to={{ page: 'home' }}>Back to your agents</Link>
      </PageBody>
    </Page>
  )
}
