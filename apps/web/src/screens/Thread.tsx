// A conversation without agent: a small question outside any agent (ADR 0023). This page starts
// a new one, shows one by its address, renames it, deletes it, and gives it an agent, whose
// conversation goes on from it. No list shows them: the sidebar's search finds them by title.

import type { ConversationView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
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
import { useIsGuest } from '../guest.ts'
import { Rename } from '../ui/Rename.tsx'
import { NewAgent } from './NewAgent.tsx'
import { DeleteButton, InTrash } from './Trash.tsx'

export function Thread(props: { readonly threadId: string | null }) {
  return props.threadId === null ? <StartThread /> : <OpenThread threadId={props.threadId} />
}

function StartThread() {
  const client = useWicaClient()
  const guest = useIsGuest()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const start = () => {
    if (busy || !title.trim()) return
    setBusy(true)
    void client.startConversation(title.trim()).then((started) => {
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
          {guest
            ? 'Ask Wica anything. This conversation stays with this browser until you sign in.'
            : 'This conversation belongs to no agent: it starts empty, with no memory and no timer. You and your agents find it later by its title.'}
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
            Start the conversation
          </Button>
        </Row>
      </PageBody>
    </Page>
  )
}

function OpenThread(props: { readonly threadId: string }) {
  const client = useWicaClient()
  const guest = useIsGuest()
  const [thread, setThread] = useState<ConversationView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [promoting, setPromoting] = useState(false)
  useEffect(() => {
    let current = true
    void client.conversationInfo(props.threadId).then((found) => {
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
  if (thread === null) return <Skeleton lines={6} label="Loading the conversation" />
  if (thread.deletedAt !== null) return <InTrash conversation={thread} />
  if (thread.agent !== null)
    return (
      <Page>
        <PageBody>
          <P>
            This conversation has an agent.{' '}
            <Link to={{ page: 'agent', agentId: thread.id }}>Go to the agent</Link>.
          </P>
        </PageBody>
      </Page>
    )

  const title = thread.title || 'Untitled'
  return (
    <Page>
      <TopBar title={title}>
        <Aside>without agent</Aside>
        <Spacer />
        {guest ? null : (
          <>
            <Rename
              label="Title of the conversation"
              value={thread.title}
              save={async (name) => {
                const renamed = await client.updateConversation(thread.id, { title: name })
                if (!renamed.ok) return describe(renamed.failure)
                setThread(renamed.value)
                return null
              }}
            />
            <DeleteButton id={thread.id} name={title} />
            <Button variant="ink" onClick={() => setPromoting(true)}>
              Give it an agent
            </Button>
          </>
        )}
      </TopBar>
      <Conversation agentId={thread.id} />
      <NewAgent
        open={promoting}
        fromThread={thread.id}
        defaultName={thread.title}
        onClose={() => setPromoting(false)}
        onCreated={(agentId) => navigate({ page: 'agent', agentId }, { replace: false })}
      />
    </Page>
  )
}
