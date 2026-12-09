// One screen for every conversation (ADR 0023): an agent's, with the agent's name and its stop,
// or one without agent, with the button that gives it one. A branch says where it comes from.
// The person renames and deletes either one; a deleted one shows its place in the trash (ADR 0027).
// A guest only talks. The same screen starts a new conversation from its first message.

import type { ConversationView } from '@workers-intelligence-commons/wica-client'
import {
  useAction,
  useAgents,
  useConversations,
  useModels,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, MessageList, Skeleton } from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { MessageComposer, sentChoice, useChoice } from '../composer/MessageComposer.tsx'
import { Conversation } from '../conversation/Conversation.tsx'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { useIsGuest } from '../guest.ts'
import { navigate } from '../navigation.ts'
import { Aside, Empty, Failure, Page, PageBody, Spacer, TopBar } from '../ui/kit.tsx'
import { Rename } from '../ui/Rename.tsx'
import { space } from '../ui/theme.ts'
import { NewAgent } from './NewAgent.tsx'
import { WorksFor } from './WorksFor.tsx'
import { DeleteButton, InTrash } from './Trash.tsx'

export function ConversationScreen(props: { readonly conversationId: string }) {
  const client = useWicaClient()
  const [info, setInfo] = useState<ConversationView | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void client.conversationInfo(props.conversationId).then((found) => {
      if (!current) return
      if (found.ok) setInfo(found.value)
      else setFailure(describe(found.failure))
    })
    return () => {
      current = false
    }
  }, [client, props.conversationId])

  if (failure)
    return (
      <Page>
        <TopBar title="No such conversation" />
        <PageBody>
          <Failure>{failure}</Failure>
        </PageBody>
      </Page>
    )
  if (info === null) return <Skeleton lines={6} label="Loading the conversation" />
  if (info.deletedAt !== null) return <InTrash conversation={info} />
  return info.agent === null ? <WithoutAgent info={info} /> : <WithAgent info={info} />
}

/** An agent's conversation, under the agent's name as the person's list of agents keeps it. */
function WithAgent(props: { readonly info: ConversationView }) {
  const { info } = props
  const client = useWicaClient()
  const { agents, children } = useAgents()
  const update = useAction(client.updateAgent)
  const models = useModels(info.organizationId ?? undefined)
  const all = [...agents, ...[...children.values()].flat()]
  const agent = all.find((a) => a.id === info.id)
  const parent = agent?.parentId ? all.find((a) => a.id === agent.parentId) : undefined
  const stopped = agent?.stopped ?? info.stopped
  const setStopped = (value: boolean) => update.run(info.id, { stopped: value })
  const name = agent?.name ?? info.title
  return (
    <Page>
      <TopBar title={name}>
        {parent ? (
          <Aside>
            started by <Link to={{ page: 'agent', agentId: parent.id }}>{parent.name}</Link>
          </Aside>
        ) : null}
        <Spacer />
        {update.failure ? <Failure>{describe(update.failure)}</Failure> : null}
        <Rename
          label="Name of the agent"
          value={name}
          save={async (value) => {
            const renamed = await update.run(info.id, { name: value })
            return renamed.ok ? null : describe(renamed.failure)
          }}
        />
        <DeleteButton id={info.id} name={name} />
        {stopped ? null : (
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
        conversation={info}
        models={models}
        stopped={stopped}
        onRestart={() => setStopped(false)}
      />
    </Page>
  )
}

/** A conversation without agent, which the person can give an agent. */
function WithoutAgent(props: { readonly info: ConversationView }) {
  const { info } = props
  const client = useWicaClient()
  const guest = useIsGuest()
  const { conversations } = useConversations()
  const [renamed, setRenamed] = useState<string | null>(null)
  const models = useModels(info.organizationId ?? undefined)
  const [giving, setGiving] = useState(false)
  // The title comes from the first message once it is sent, through the person's list.
  const title =
    renamed || conversations.find((c) => c.id === info.id)?.title || info.title || 'Conversation'
  return (
    <Page>
      <TopBar title={title}>
        {info.branchedFrom ? (
          <Aside>
            a branch of{' '}
            <Link to={{ page: 'conversation', conversationId: info.branchedFrom.conversationId }}>
              the conversation it comes from
            </Link>
          </Aside>
        ) : null}
        <Spacer />
        {guest ? null : (
          <>
            <Rename
              label="Title of the conversation"
              value={title}
              save={async (value) => {
                const done = await client.updateConversation(info.id, { title: value })
                if (!done.ok) return describe(done.failure)
                setRenamed(done.value.title)
                return null
              }}
            />
            <DeleteButton id={info.id} name={title} />
            <Button variant="ink" onClick={() => setGiving(true)}>
              Give it an agent
            </Button>
          </>
        )}
      </TopBar>
      <Conversation conversation={info} models={models} />
      <NewAgent
        open={giving}
        fromConversation={info.id}
        defaultName={title}
        onClose={() => setGiving(false)}
        onCreated={(agentId) => navigate({ page: 'agent', agentId })}
      />
    </Page>
  )
}

/**
 * A new conversation, which exists from its first message: the composer starts it, sends the
 * message with the model chosen, and opens it.
 */
export function NewConversation() {
  const client = useWicaClient()
  const guest = useIsGuest()
  const [organizationId, setOrganizationId] = useState<string | null>(null)
  const models = useModels(organizationId ?? undefined)
  const value = models.state === 'ready' ? models.value : null
  const choice = useChoice(value, { model: null, reasoning: null })
  /** The conversation already started, so that a message sent again goes to it. */
  const started = useRef<string | null>(null)
  return (
    <Page>
      <TopBar title="New conversation" />
      <View style={styles.body}>
        <MessageList label="Conversation">
          <Empty>
            {guest
              ? 'Ask Wica anything. This conversation stays with this browser until you sign in.'
              : 'Write your first message below. The conversation takes its title from it, and you can give it an agent later. You find it again with the search in the list.'}
          </Empty>
        </MessageList>
        {guest ? null : (
          <WorksFor
            value={organizationId}
            onChange={setOrganizationId}
            hint="A conversation for an organization uses its models and counts against its limits."
          />
        )}
        <MessageComposer
          models={models}
          choice={choice}
          placeholder="Ask anything"
          onSend={async (text) => {
            if (started.current === null) {
              const made = await client.startConversation(undefined, organizationId)
              if (!made.ok) throw new Error(describe(made.failure))
              started.current = made.value.id
            }
            const id = started.current
            const { model, reasoning } = sentChoice(choice)
            const sent = await client.send(id, {
              parts: [{ type: 'text', text }],
              ...(model === undefined ? {} : { model }),
              ...(reasoning === undefined ? {} : { reasoning }),
            })
            if (!sent.ok) throw new Error(describe(sent.failure))
            navigate({ page: 'conversation', conversationId: id }, { replace: true })
          }}
        />
      </View>
    </Page>
  )
}

const styles = StyleSheet.create({
  body: { flex: 1, minHeight: 0, paddingHorizontal: space[4], paddingBottom: space[4] },
})
