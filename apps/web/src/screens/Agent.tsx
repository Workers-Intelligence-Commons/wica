// One agent: its name, whether it runs, and its one conversation with the person (ADR 0014).

import { useAction, useAgents, useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { Conversation } from '../conversation/Conversation.tsx'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { Aside, Failure, P, Page, PageBody, Spacer, TopBar } from '../ui/kit.tsx'

export function Agent(props: { readonly agentId: string }) {
  const client = useHubClient()
  const { agents, children, isLoading } = useAgents()
  const update = useAction(client.updateAgent)
  const all = [...agents, ...[...children.values()].flat()]
  const agent = all.find((a) => a.id === props.agentId)
  const parent = agent?.parentId ? all.find((a) => a.id === agent.parentId) : undefined

  if (isLoading) return <Skeleton lines={6} label="Loading the agent" />
  if (agent === undefined)
    return (
      <Page>
        <TopBar title="No such agent" />
        <PageBody>
          <P>This agent does not exist, or it is not yours.</P>
        </PageBody>
      </Page>
    )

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
