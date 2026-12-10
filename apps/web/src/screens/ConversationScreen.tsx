// One screen for every conversation (ADR 0023), as a room: a Wicamarade's, with its crab and name
// on the wall and the way to stop it, or a quick question, with the way to give it a Wicamarade.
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
import { MessageList, Skeleton } from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { MessageComposer, sentChoice, useChoice } from '../composer/MessageComposer.tsx'
import { Conversation } from '../conversation/Conversation.tsx'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { useIsGuest } from '../guest.ts'
import { navigate, pathOf } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { backRoomViews } from '../rooms/BackRoom.tsx'
import { Blocking, HouseCrab } from '../rooms/HouseCrab.tsx'
import { Room } from '../rooms/Room.tsx'
import { AgentResources } from '../rooms/Grants.tsx'
import { RoomTray } from '../rooms/Tools.tsx'
import { Menu, MenuRow, MenuRule } from '../ui/Menu.tsx'
import { Empty, Page, PageBody } from '../ui/kit.tsx'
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
        <PageBody>
          <Blocking
            title="No such conversation"
            action={
              <Link button="primary" to={{ page: 'home' }}>
                Back to Home
              </Link>
            }
          >
            {failure}
          </Blocking>
        </PageBody>
      </Page>
    )
  if (info === null) return <Skeleton lines={6} label="Loading the conversation" />
  if (info.deletedAt !== null) return <InTrash conversation={info} />
  return info.agent === null ? <WithoutAgent info={info} /> : <WithAgent info={info} />
}

/** A Wicamarade's room, under its name as the person's list keeps it. */
function WithAgent(props: { readonly info: ConversationView }) {
  const { info } = props
  const client = useWicaClient()
  const notice = useNotice()
  const { agents, children } = useAgents()
  const update = useAction(client.updateAgent)
  const models = useModels(info.organizationId ?? undefined)
  const all = [...agents, ...[...children.values()].flat()]
  const agent = all.find((a) => a.id === info.id)
  const parent = agent?.parentId ? all.find((a) => a.id === agent.parentId) : undefined
  const stopped = agent?.stopped ?? info.stopped
  const setStopped = (value: boolean) => update.run(info.id, { stopped: value })
  const name = agent?.name ?? info.title
  const [tools, setTools] = useState(false)
  useEffect(() => {
    if (update.failure) notice({ text: describe(update.failure), warn: true })
  }, [update.failure, notice])
  return (
    <Room
      title={name}
      crab={info.id}
      roomId={info.id}
      receiver={{ id: info.id, name }}
      under={
        tools ? (
          <>
            <RoomTray receiver={{ id: info.id, name }} />
            <AgentResources receiver={{ id: info.id, name }} />
          </>
        ) : null
      }
      about={
        parent ? (
          <>
            started by <Link to={{ page: 'agent', agentId: parent.id }}>{parent.name}</Link>
          </>
        ) : null
      }
      views={backRoomViews({
        conversationId: info.id,
        agentId: info.id,
        title: name,
        replier: name,
        place: pathOf({ page: 'agent', agentId: info.id }),
      })}
      actions={
        // The wall keeps the search alone; what the person does only sometimes waits here, in
        // words, and the trash stands last, apart from the others.
        <Menu label={`Actions for ${name}`} tip="down">
          {(close) => (
            <>
              <MenuRow
                label={tools ? 'Close your tools' : `Give ${name} a tool`}
                onPress={() => {
                  setTools(!tools)
                  close()
                }}
              />
              <Rename
                row
                label="Name of the Wicamarade"
                icon={`Rename ${name}`}
                value={name}
                save={async (value) => {
                  const renamed = await update.run(info.id, { name: value })
                  return renamed.ok ? null : describe(renamed.failure)
                }}
              />
              {stopped ? null : (
                <MenuRow
                  label={`Stop ${name} until you start it again`}
                  disabled={update.pending > 0}
                  onPress={() => {
                    void setStopped(true)
                    close()
                  }}
                />
              )}
              <MenuRule />
              <DeleteButton row close={close} id={info.id} name={name} />
            </>
          )}
        </Menu>
      }
    >
      <Conversation
        conversation={info}
        models={models}
        replier={name}
        crab={info.id}
        stopped={stopped}
        onRestart={() => setStopped(false)}
        placeholder={`Write to ${name}`}
      />
    </Room>
  )
}

/** A quick question, which the person can give a Wicamarade. */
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
    renamed || conversations.find((c) => c.id === info.id)?.title || info.title || 'Quick question'
  const place = pathOf({ page: 'conversation', conversationId: info.id })
  return (
    <Room
      title={title}
      crab={null}
      roomId={info.id}
      views={
        guest
          ? []
          : backRoomViews({ conversationId: info.id, agentId: null, title, replier: 'Wica', place })
      }
      actions={
        guest ? null : (
          <Menu label={`Actions for ${title}`} tip="down">
            {(close) => (
              <>
                <Rename
                  row
                  label="Title of the conversation"
                  icon="Rename this quick question"
                  value={title}
                  save={async (value) => {
                    const done = await client.updateConversation(info.id, { title: value })
                    if (!done.ok) return describe(done.failure)
                    setRenamed(done.value.title)
                    return null
                  }}
                />
                <MenuRow
                  label="Give it a Wicamarade"
                  onPress={() => {
                    setGiving(true)
                    close()
                  }}
                />
                <MenuRule />
                <DeleteButton row close={close} id={info.id} name={title} />
              </>
            )}
          </Menu>
        )
      }
    >
      <Conversation
        conversation={info}
        models={models}
        replier="Wica"
        crab={null}
        placeholder="Write a reply"
      />
      <NewAgent
        open={giving}
        fromConversation={info.id}
        defaultName={title}
        organizationId={info.organizationId}
        onClose={() => setGiving(false)}
        onCreated={(agentId) => navigate({ page: 'agent', agentId })}
      />
    </Room>
  )
}

/**
 * Starts a conversation from its first message: the conversation is made once, for `organization`,
 * and the message sent with the model chosen; then the page opens it.
 */
export function useStartConversation(organizationId: string | null) {
  const client = useWicaClient()
  /** The conversation already started, so that a message sent again goes to it. */
  const started = useRef<string | null>(null)
  return async (text: string, choice: Parameters<typeof sentChoice>[0]) => {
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
  }
}

/**
 * A new quick question, which exists from its first message: the composer starts it, sends the
 * message with the model chosen, and opens it.
 */
export function NewConversation(props: { readonly organizationId?: string | null }) {
  const guest = useIsGuest()
  const [organizationId, setOrganizationId] = useState<string | null>(props.organizationId ?? null)
  const models = useModels(organizationId ?? undefined)
  const value = models.state === 'ready' ? models.value : null
  const choice = useChoice(value, { model: null, reasoning: null })
  const start = useStartConversation(organizationId)
  return (
    <Room
      title={guest ? 'New conversation' : 'New quick question'}
      crab={null}
      views={[]}
      find={false}
    >
      <View style={styles.body}>
        <MessageList label="Conversation">
          <HouseCrab>Ask anything below.</HouseCrab>
          {guest ? (
            <Empty style={styles.below}>
              This conversation stays with this browser until you sign in.
            </Empty>
          ) : null}
        </MessageList>
        {guest ? null : (
          <View style={styles.worksFor}>
            <WorksFor
              value={organizationId}
              onChange={setOrganizationId}
              hint="A quick question for an organization uses its models and counts against its limits."
            />
          </View>
        )}
        <MessageComposer
          models={models}
          choice={choice}
          placeholder="Ask anything"
          onSend={(text) => start(text, choice)}
        />
      </View>
    </Room>
  )
}

const styles = StyleSheet.create({
  body: { flex: 1, minHeight: 0 },
  worksFor: { paddingHorizontal: space[4] },
  below: { textAlign: 'center' },
})
