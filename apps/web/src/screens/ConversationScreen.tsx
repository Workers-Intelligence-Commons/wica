// One screen for every conversation (ADR 0023), as a room: a Wicamarade's, with its crab and name
// on the wall and the way to stop it, or a quick question, with the way to give it a Wicamarade.
// The person renames and deletes either one; a deleted one shows its place in the trash (ADR 0027).
// A guest only talks. The same screen starts a new conversation from its first message.

import type {
  AgentRow,
  ClientFailure,
  ConversationRow,
  ConversationView,
} from '@workers-intelligence-commons/wica-client'
import {
  useAction,
  useAgents,
  useConversations,
  useModels,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, MessageList, Skeleton } from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { MessageComposer, sentChoice, useChoice } from '../composer/MessageComposer.tsx'
import { Conversation } from '../conversation/Conversation.tsx'
import { NEW_DRAFT } from '../conversation/kept.ts'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useIsGuest } from '../guest.ts'
import { navigate, pathOf } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { backRoomViews } from '../rooms/BackRoom.tsx'
import { Blocking, HouseCrab } from '../rooms/HouseCrab.tsx'
import { onlyReadsWords, useOnlyReadsFor } from '../rooms/reads.ts'
import { Planned } from '../rooms/Planned.tsx'
import { Room } from '../rooms/Room.tsx'
import { BornCrab, bornHere } from '../newcomer/Birth.tsx'
import { RoomTray } from '../rooms/Tools.tsx'
import { Menu, MenuRow, MenuRule } from '../ui/Menu.tsx'
import { Empty, Page, PageBody, Row } from '../ui/kit.tsx'
import { Rename } from '../ui/Rename.tsx'
import { classes, WebView } from '../ui/web.ts'
import { NewAgent } from './NewAgent.tsx'
import { ChannelRoom } from './ChannelRoom.tsx'
import { ArrangeRows } from '../rooms/Arrange.tsx'
import { WorksFor } from './WorksFor.tsx'
import { DeleteButton, InTrash } from './Trash.tsx'

/**
 * The conversation as the person's own list holds it, which this device keeps: enough to open its
 * room while Wica is out of reach, or before it answered. `null` for one the list does not name.
 */
export function listedConversation(
  id: string,
  agents: readonly AgentRow[],
  conversations: readonly ConversationRow[],
): ConversationView | null {
  const agent = agents.find((row) => row.id === id)
  const row = agent ?? conversations.find((c) => c.id === id)
  if (row === undefined) return null
  return {
    id,
    title: 'name' in row ? row.name : row.title,
    agent: agent?.kind ?? null,
    organizationId: row.organizationId,
    model: row.model,
    reasoning: row.reasoning ?? null,
    stopped: row.stopped,
    journal: row.journal ?? id,
    earlier: row.earlier ?? [],
    branches: row.branches ?? [],
    createdAt: row.createdAt,
    deletedAt: row.deletedAt ?? null,
  }
}

export function ConversationScreen(props: { readonly conversationId: string }) {
  const { conversationId } = props
  const found = useResource((client) => client.conversationInfo(conversationId), conversationId)
  const { agents } = useAgents()
  const { conversations } = useConversations()
  const unreached = found.state === 'failed' && found.failure._tag === 'NetworkFailed'
  const listed =
    found.state === 'loading' || unreached
      ? listedConversation(conversationId, agents, conversations)
      : null
  const info = found.state === 'ready' ? found.value : listed

  if (info === null && found.state === 'failed') {
    const gone = found.failure._tag === 'UnknownConversation' || found.failure._tag === 'Forbidden'
    return (
      <Page>
        <PageBody>
          <Blocking
            title={gone ? 'No such conversation' : 'This room did not open'}
            action={
              <Row>
                {gone ? null : (
                  <Button variant="primary" onClick={() => void found.reload()} label="Try again" />
                )}
                <LinkButton
                  look={gone ? 'primary' : 'quiet'}
                  to={{ page: 'home' }}
                  label="Back to Home"
                />
              </Row>
            }
          >
            {unreached
              ? 'Wica is out of reach, and this device holds no copy of it. It opens by itself once Wica answers.'
              : describe(found.failure)}
          </Blocking>
        </PageBody>
      </Page>
    )
  }
  if (info === null) return <Skeleton lines={6} label="Loading the conversation" />
  if (info.deletedAt !== null) return <InTrash conversation={info} />
  if (info.agent === 'channel') return <ChannelRoom info={info} />
  return info.agent === null ? (
    <WithoutAgent info={info} />
  ) : (
    <WithAgent info={info} reread={found.reload} />
  )
}

/** A Wicamarade's room, under its name as the person's list keeps it. */
function WithAgent(props: {
  readonly info: ConversationView
  readonly reread: () => Promise<unknown>
}) {
  const { info } = props
  const client = useWicaClient()
  const notice = useNotice()
  const { agents } = useAgents()
  const update = useAction(client.updateAgent)
  const models = useModels(info.organizationId ?? undefined)
  const agent = agents.find((a) => a.id === info.id)
  const stopped = agent?.stopped ?? info.stopped
  const setStopped = (value: boolean) => update.run(info.id, { stopped: value })
  const name = agent?.name ?? info.title
  // A Viewer of the organization it works for reads it: Wica would refuse all that follows.
  const reads = useOnlyReadsFor(info.organizationId)
  const [tools, setTools] = useState(false)
  // Made a moment ago in front of the person: it takes its colours where the white crab stood.
  const [born] = useState(() => bornHere(info.id))
  useEffect(() => {
    if (update.failure) notice({ text: describe(update.failure), warn: true })
  }, [update.failure, notice])
  return (
    <Room
      title={name}
      crab={info.id}
      {...(born
        ? { already: true, figure: (size: number) => <BornCrab id={info.id} size={size} /> }
        : {})}
      roomId={info.id}
      receiver={{ id: info.id, name }}
      shelf={{ changes: reads === null }}
      under={tools ? <RoomTray receiver={{ id: info.id, name }} /> : null}
      planned={<Planned agentId={info.id} name={name} reads={reads} paused={stopped} />}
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
        reads !== null ? null : (
          <Menu label={`Actions for ${name}`} tip="down" explain="room-menu">
            {(close) => (
              <>
                <MenuRow
                  icon="plug"
                  label={tools ? 'Close your tools' : 'Give it a tool'}
                  onPress={() => {
                    setTools(!tools)
                    close()
                  }}
                />
                <Rename
                  row
                  label="Name of the Wicamarade"
                  icon="Rename it"
                  value={name}
                  save={async (value) => {
                    const renamed = await update.run(info.id, { name: value })
                    return renamed.ok ? null : describe(renamed.failure)
                  }}
                />
                <MenuRow
                  icon="gear"
                  label="Its settings"
                  onPress={() => {
                    close()
                    navigate({
                      page: 'settings',
                      place: { group: 'you', section: 'wicamarades' },
                      agentId: info.id,
                    })
                  }}
                />
                {stopped ? null : (
                  <MenuRow
                    icon="stop"
                    label="Pause it until you resume it"
                    disabled={update.pending > 0}
                    onPress={() => {
                      void setStopped(true)
                      close()
                    }}
                  />
                )}
                <ArrangeRows id={info.id} arranged={agent ?? info} close={close} />
                <MenuRule />
                <DeleteButton row close={close} id={info.id} name={name} />
              </>
            )}
          </Menu>
        )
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
        reread={props.reread}
        {...(reads === null
          ? {}
          : {
              onlyReads: { words: onlyReadsWords(reads.name, name), organization: reads.name },
            })}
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
  const reads = useOnlyReadsFor(info.organizationId)
  return (
    <Room
      title={title}
      crab={null}
      roomId={info.id}
      {...(guest ? {} : { shelf: { changes: reads === null } })}
      views={
        guest
          ? []
          : backRoomViews({ conversationId: info.id, agentId: null, title, replier: 'Wica', place })
      }
      actions={
        guest || reads !== null ? null : (
          <Menu label={`Actions for ${title}`} tip="down" explain="room-menu">
            {(close) => (
              <>
                <Rename
                  row
                  label="Title of the conversation"
                  icon="Rename it"
                  value={title}
                  save={async (value) => {
                    const done = await client.updateConversation(info.id, { title: value })
                    if (!done.ok) return describe(done.failure)
                    setRenamed(done.value.title)
                    return null
                  }}
                />
                <MenuRow
                  icon="user-circle"
                  label="Give it a Wicamarade"
                  onPress={() => {
                    setGiving(true)
                    close()
                  }}
                />
                <ArrangeRows
                  id={info.id}
                  arranged={conversations.find((c) => c.id === info.id) ?? info}
                  close={close}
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
        {...(reads === null
          ? {}
          : {
              onlyReads: { words: onlyReadsWords(reads.name, title), organization: reads.name },
            })}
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
  const notice = useNotice()
  /** The conversation already started, so that a message sent again goes to it. */
  const started = useRef<string | null>(null)
  /** Says why nothing was sent; the composer keeps the text when the promise rejects. */
  const refused = (failure: ClientFailure) => {
    const words = describe(failure)
    notice({ text: words, warn: true })
    return new Error(words)
  }
  return async (text: string, choice: Parameters<typeof sentChoice>[0]) => {
    if (started.current === null) {
      const made = await client.startConversation(undefined, organizationId)
      if (!made.ok) throw refused(made.failure)
      started.current = made.value.id
    }
    const id = started.current
    const { model, reasoning } = sentChoice(choice)
    const sent = await client.send(id, {
      parts: [{ type: 'text', text }],
      ...(model === undefined ? {} : { model }),
      ...(reasoning === undefined ? {} : { reasoning }),
    })
    if (!sent.ok) throw refused(sent.failure)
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
          <WebView style={classes('wica-works-for')}>
            <WorksFor
              value={organizationId}
              onChange={setOrganizationId}
              hint="An organization’s models answer, within its limits."
            />
          </WebView>
        )}
        <MessageComposer
          models={models}
          choice={choice}
          placeholder="Ask anything"
          draft={NEW_DRAFT}
          focus="keyboard"
          onSend={(text) => start(text, choice)}
        />
      </View>
    </Room>
  )
}

const styles = StyleSheet.create({
  body: { flex: 1, minHeight: 0 },
  below: { textAlign: 'center' },
})
