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
import { NewAgent } from './NewAgent.tsx'

export function Thread(props: { readonly threadId: string | null }) {
  return props.threadId === null ? <StartThread /> : <OpenThread threadId={props.threadId} />
}

function StartThread() {
  const client = useHubClient()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  return (
    <section className="page">
      <header className="topbar">
        <h1>A quick question</h1>
      </header>
      <form
        className="form page-body"
        onSubmit={(e) => {
          e.preventDefault()
          setBusy(true)
          void client.startThread(title.trim()).then((started) => {
            setBusy(false)
            if (started.ok)
              navigate({ page: 'thread', threadId: started.value.id }, { replace: true })
            else setFailure(describe(started.failure))
          })
        }}
      >
        <p>
          A loose thread belongs to no agent: it starts empty, with no memory and no timer. Your
          agents can find it by its title later.
        </p>
        <TextInput
          label="What is it about?"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          required
        />
        <p className="failure" role="alert">
          {failure}
        </p>
        <Button type="submit" variant="primary" disabled={busy || !title.trim()}>
          Start the thread
        </Button>
      </form>
    </section>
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

  if (failure) return <p className="failure page-body">{failure}</p>
  if (thread === null) return <Skeleton lines={6} label="Loading the thread" />
  if (thread.promotedTo !== null)
    return (
      <section className="page page-body">
        <p>
          This thread became an agent.{' '}
          <Link to={{ page: 'agent', agentId: thread.promotedTo }}>Go to the agent</Link>.
        </p>
      </section>
    )

  return (
    <section className="page">
      <header className="topbar">
        <h1>{thread.name}</h1>
        <span className="aside">loose thread</span>
        <Button variant="ink" onClick={() => setPromoting(true)}>
          Make it an agent
        </Button>
      </header>
      <Conversation agentId={thread.id} />
      <NewAgent
        open={promoting}
        fromThread={thread.id}
        defaultName={thread.name}
        onClose={() => setPromoting(false)}
        onCreated={(agentId) => navigate({ page: 'agent', agentId }, { replace: true })}
      />
    </section>
  )
}
