// A loose thread: a small question outside any agent (ADR 0014). The hub keeps loose threads
// without listing them, so this page starts a new one, shows one by its address, and turns it into
// an agent whose conversation starts with the thread.

import type { AgentView } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Skeleton, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { Conversation } from '../conversation/Conversation.tsx'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { navigate } from '../navigation.ts'
import {
  Aside,
  Failure,
  P,
  Page,
  Row,
  PageBody,
  Spacer,
  submitOnEnter,
  TopBar,
} from '../ui/kit.tsx'
import { NewAgent } from './NewAgent.tsx'

export function Thread(props: { readonly threadId: string | null }) {
  return props.threadId === null ? <StartThread /> : <OpenThread threadId={props.threadId} />
}

function StartThread() {
  const client = useHubClient()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const start = () => {
    if (busy || !title.trim()) return
    setBusy(true)
    void client.startThread(title.trim()).then((started) => {
      setBusy(false)
      if (started.ok) navigate({ page: 'thread', threadId: started.value.id }, { replace: true })
      else setFailure(describe(started.failure))
    })
  }
  return (
    <Page>
      <TopBar title="A quick question" />
      <PageBody>
        <P>
          A loose thread belongs to no agent: it starts empty, with no memory and no timer. Your
          agents can find it by its title later.
        </P>
        <TextInput
          label="What is it about?"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          required
          {...submitOnEnter(start)}
        />
        <Failure>{failure}</Failure>
        <Row>
          <Button variant="primary" disabled={busy || !title.trim()} onClick={start}>
            Start the thread
          </Button>
        </Row>
      </PageBody>
    </Page>
  )
}

function OpenThread(props: { readonly threadId: string }) {
  const client = useHubClient()
  const [thread, setThread] = useState<AgentView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [promoting, setPromoting] = useState(false)
  useEffect(() => {
    let current = true
    void client.agent(props.threadId).then((found) => {
      if (!current) return
      if (found.ok) setThread(found.value)
      else setFailure(describe(found.failure))
    })
    return () => {
      current = false
    }
  }, [client, props.threadId])

  if (failure)
    return (
      <Page>
        <PageBody>
          <Failure>{failure}</Failure>
        </PageBody>
      </Page>
    )
  if (thread === null) return <Skeleton lines={6} label="Loading the thread" />
  if (thread.promotedTo !== null)
    return (
      <Page>
        <PageBody>
          <P>
            This thread became an agent.{' '}
            <Link to={{ page: 'agent', agentId: thread.promotedTo }}>Go to the agent</Link>.
          </P>
        </PageBody>
      </Page>
    )

  return (
    <Page>
      <TopBar title={thread.name}>
        <Aside>loose thread</Aside>
        <Spacer />
        <Button variant="ink" onClick={() => setPromoting(true)}>
          Make it an agent
        </Button>
      </TopBar>
      <Conversation agentId={thread.id} />
      <NewAgent
        open={promoting}
        fromThread={thread.id}
        defaultName={thread.name}
        onClose={() => setPromoting(false)}
        onCreated={(agentId) => navigate({ page: 'agent', agentId }, { replace: true })}
      />
    </Page>
  )
}
