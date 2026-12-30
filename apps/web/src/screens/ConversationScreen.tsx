// One screen for every conversation (ADR 0023), as a room: a Wicamarade's, with its crab and name
// on the wall and the way to stop it, or a quick question, with the way to give it a Wicamarade.
// The person renames and deletes either one; a deleted one shows its place in the trash (ADR 0027).
// The same screen starts a new conversation from its first message.

import { useWords } from '../language/i18n.ts'
import type {
  AgentRow,
  ClientFailure,
  ConversationRow,
  ConversationView,
} from '@workers-intelligence-commons/wica-client'
import {
  useAction,
  useConversations,
  useModels,
  useResource,
  messageParts,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, MessageList, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { type Attached, give, nameOf, tried } from '../composer/attached.ts'
import { MessageComposer, sentChoice, useChoice } from '../composer/MessageComposer.tsx'
import { Conversation } from '../conversation/Conversation.tsx'
import { NEW_DRAFT } from '../conversation/kept.ts'
import { UnsentIn } from '../conversation/UnsentMessage.tsx'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useIsGuest, usePeople, useRooms } from '../people/people.ts'
import { SharedWall, TheirRows } from '../people/SharedWall.tsx'
import { GiveCopy } from '../people/GiveCopy.tsx'
import { ShareWindow } from '../people/ShareWindow.tsx'
import { theirs, useStanding } from '../people/standing.ts'
import { navigate, pathOf } from '../navigation.ts'
import { useNotice } from '../notices.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { backRoomViews } from '../rooms/BackRoom.tsx'
import { Blocking, HouseCrab } from '../rooms/HouseCrab.tsx'
import { adminOf, onlyReadsWords, useOnlyReadsFor } from '../rooms/reads.ts'
import { Planned } from '../rooms/Planned.tsx'
import { Dressing } from '../rooms/Dressing.tsx'
import { Errand } from '../rooms/Errand.tsx'
import { lookIn } from '../rooms/looks.tsx'
import { Room } from '../rooms/Room.tsx'
import { BornCrab, bornHere } from '../newcomer/Birth.tsx'
import { RoomTray } from '../rooms/Tools.tsx'
import { Menu, MenuRow, MenuRule } from '../ui/Menu.tsx'
import { Page, PageBody, Row } from '../ui/kit.tsx'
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

export function ConversationScreen(props: {
  readonly conversationId: string
  /** Right above the field, such as what a guest is told. */
  readonly above?: ReactNode
}) {
  const t = useWords()

  const { conversationId } = props
  const found = useResource((client) => client.conversationInfo(conversationId), conversationId)
  const { agents } = useRooms()
  const { known, rooms } = usePeople()
  // Once nobody shares the room with the person any more, nothing said in it stays on their screen.
  // Another level changes what they may do there, such as choosing the model.
  const shared = known ? (rooms.get(conversationId)?.level ?? 'own') : null
  const was = useRef(shared)
  // Someone who had it while the page was open is told that it ended; a stranger only that there is
  // nothing here.
  const had = useRef(false)
  if (shared !== null && shared !== 'own') had.current = true
  const { reload } = found
  useEffect(() => {
    if (was.current !== null && shared !== null && was.current !== shared) void reload()
    if (shared !== null) was.current = shared
  }, [shared, reload])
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
            title={
              !gone
                ? t('conversation:thisRoomDidNotOpen')
                : had.current
                  ? t('people:noLongerShared')
                  : t('conversation:noSuchConversation')
            }
            action={
              <Row>
                {gone ? null : (
                  <Button
                    variant="primary"
                    onClick={() => void found.reload()}
                    label={t('common:tryAgain')}
                  />
                )}
                <LinkButton
                  look={gone ? 'primary' : 'quiet'}
                  to={{ page: 'home' }}
                  label={t('conversation:backToHome')}
                />
              </Row>
            }
          >
            {unreached
              ? t('conversation:wicaIsOutOfReachAnd')
              : gone && had.current
                ? t('conversation:youCouldOpenItUntilNow')
                : describe(found.failure)}
          </Blocking>
          <UnsentIn room={conversationId} />
        </PageBody>
      </Page>
    )
  }
  // Until Wica said whose the room is, the page would offer what only its owner may do.
  if (info === null || (!known && !unreached))
    return <Skeleton lines={6} label={t('conversation:loadingTheConversation')} />
  if (info.deletedAt !== null) return <InTrash conversation={info} />
  if (info.agent === 'channel') return <ChannelRoom info={info} above={props.above} />
  return info.agent === null ? (
    <WithoutAgent info={info} />
  ) : (
    <WithAgent info={info} above={props.above} reread={found.reload} />
  )
}

/** A Wicamarade's room, under its name as the person's list keeps it. */
function WithAgent(props: {
  readonly info: ConversationView
  readonly above?: ReactNode
  readonly reread: () => Promise<unknown>
}) {
  const t = useWords()

  const { info } = props
  const client = useWicaClient()
  const notice = useNotice()
  const { agents } = useRooms()
  const standing = useStanding(info.id)
  const { owner, talks, manages } = standing
  // A guest has the conversations they came for, and those of their own Wicamarades whole.
  const guest = useIsGuest() && owner !== null
  const account = !useIsGuest()
  const update = useAction(client.updateAgent)
  // What a bank pays for answers with the models of the bank.
  const models = useModels(info.organizationId ?? undefined, owner === null ? info.id : undefined)
  const agent = agents.find((a) => a.id === info.id)
  const stopped = agent?.stopped ?? info.stopped
  const setStopped = (value: boolean) => update.run(info.id, { stopped: value })
  const name = agent?.name ?? info.title
  // A Viewer of the organization it works for reads it: Wica would refuse all that follows.
  const reads = useOnlyReadsFor(info.organizationId)
  const shared = {
    kind: 'agent' as const,
    id: info.id,
    name,
    organizationId: info.organizationId,
    model: agent?.model ?? info.model,
  }
  const [tools, setTools] = useState(false)
  // Made a moment ago in front of the person: it takes its colours where the white crab stood.
  const [born] = useState(() => bornHere(info.id))
  useEffect(() => {
    if (update.failure) notice({ text: describe(update.failure), warn: true })
  }, [update.failure, notice])
  const phone = useLayout() === 'phone'
  const [sharing, setSharing] = useState(false)
  const look = lookIn(agents, info.id)
  const [dressing, setDressing] = useState(false)
  const dress = (close: () => void) => (
    <MenuRow
      icon="sparkle"
      label={t('look:open')}
      onPress={() => {
        close()
        setDressing(true)
      }}
    />
  )
  const [copying, setCopying] = useState(false)
  // A phone's top line has no room for a word: sharing is the first row of the menu there.
  const share = (close: () => void) =>
    phone && account ? (
      <MenuRow
        icon="users"
        label={t('conversation:share')}
        onPress={() => {
          close()
          setSharing(true)
        }}
      />
    ) : null
  const rename = (
    <Rename
      row
      label={t('conversation:nameOfTheWicamarade')}
      icon={t('conversation:renameIt')}
      value={name}
      save={async (value) => {
        const renamed = await update.run(info.id, { name: value })
        return renamed.ok ? null : describe(renamed.failure)
      }}
    />
  )
  const pause = (close: () => void) => (
    <MenuRow
      icon="stop"
      label={t('conversation:pauseItUntilYouResumeIt')}
      disabled={update.pending > 0}
      onPress={() => {
        void setStopped(true)
        close()
      }}
    />
  )
  return (
    <Room
      title={name}
      crab={info.id}
      decor={look.room}
      {...(born
        ? { already: true, figure: (size: number) => <BornCrab id={info.id} size={size} /> }
        : {})}
      roomId={info.id}
      about={<SharedWall shared={shared} />}
      {...(guest ? { find: false } : { shelf: { changes: reads === null && talks } })}
      {...(owner === null ? { receiver: { id: info.id, name } } : {})}
      under={tools ? <RoomTray receiver={{ id: info.id, name }} /> : null}
      planned={
        <>
          <Planned agentId={info.id} name={name} reads={reads} paused={stopped} />
          {guest ? null : <Errand room={info.id} changes={reads === null && talks} />}
        </>
      }
      alone={props.above !== undefined}
      views={
        guest
          ? []
          : backRoomViews({
              conversationId: info.id,
              agentId: info.id,
              title: name,
              replier: name,
              place: pathOf({ page: 'agent', agentId: info.id }),
              theirs: owner !== null,
            })
      }
      actions={
        <>
          {!manages || !account || reads !== null ? null : (
            <>
              {phone ? null : (
                <WebView style={classes('wica-share-it')}>
                  <Button
                    variant="quiet"
                    onClick={() => setSharing(true)}
                    label={t('conversation:share')}
                  />
                </WebView>
              )}
              <ShareWindow shared={shared} open={sharing} onClose={() => setSharing(false)} />
            </>
          )}
          {!manages || guest || reads !== null ? null : (
            <Dressing
              id={info.id}
              name={name}
              look={look}
              open={dressing}
              onClose={() => setDressing(false)}
            />
          )}
          {owner !== null || !account || reads !== null ? null : (
            <GiveCopy
              agent={{ id: info.id, name }}
              open={copying}
              onClose={() => setCopying(false)}
            />
          )}
          {/* What the person does only sometimes waits in words, and the trash stands last, apart. */}
          {reads !== null || guest ? null : owner !== null ? (
            <Menu label={t('conversation:actionsFor', { name })} tip="down" explain="room-menu">
              {(close) => (
                <>
                  {manages ? share(close) : null}
                  {manages ? rename : null}
                  {manages ? dress(close) : null}
                  {manages && !stopped ? pause(close) : null}
                  <TheirRows shared={shared} close={close} />
                </>
              )}
            </Menu>
          ) : (
            <Menu label={t('conversation:actionsFor', { name })} tip="down" explain="room-menu">
              {(close) => (
                <>
                  {share(close)}
                  {account ? (
                    <MenuRow
                      icon="copy"
                      label={t('conversation:giveACopy')}
                      onPress={() => {
                        close()
                        setCopying(true)
                      }}
                    />
                  ) : null}
                  <MenuRow
                    icon="plug"
                    label={tools ? t('conversation:closeYourTools') : t('conversation:giveItATool')}
                    onPress={() => {
                      setTools(!tools)
                      close()
                    }}
                  />
                  {rename}
                  {dress(close)}
                  <MenuRow
                    icon="gear"
                    label={t('conversation:itsSettings')}
                    onPress={() => {
                      close()
                      navigate({
                        page: 'settings',
                        place: { group: 'you', section: 'wicamarades' },
                        agentId: info.id,
                      })
                    }}
                  />
                  {stopped ? null : pause(close)}
                  <ArrangeRows id={info.id} arranged={agent ?? info} close={close} />
                  <MenuRule />
                  <DeleteButton row close={close} id={info.id} name={name} />
                </>
              )}
            </Menu>
          )}
        </>
      }
    >
      <Conversation
        conversation={info}
        models={models}
        replier={name}
        crab={info.id}
        stopped={stopped}
        {...(manages ? { onRestart: () => setStopped(false) } : {})}
        placeholder={t('conversation:writeTo', { name })}
        above={props.above}
        reread={props.reread}
        {...(reads === null
          ? theirs(standing, name, false)
          : {
              onlyReads: { words: onlyReadsWords(reads.name, name), who: adminOf(reads.name) },
            })}
      />
    </Room>
  )
}

/** A quick question, which the person can give a Wicamarade. */
function WithoutAgent(props: { readonly info: ConversationView }) {
  const t = useWords()

  const { info } = props
  const client = useWicaClient()
  const { conversations } = useConversations()
  const [renamed, setRenamed] = useState<string | null>(null)
  const models = useModels(info.organizationId ?? undefined, info.id)
  const [giving, setGiving] = useState(false)
  // The title comes from the first message once it is sent, through the person's list.
  const title =
    renamed ||
    conversations.find((c) => c.id === info.id)?.title ||
    info.title ||
    t('conversation:quickQuestion')
  const place = pathOf({ page: 'conversation', conversationId: info.id })
  const reads = useOnlyReadsFor(info.organizationId)
  return (
    <Room
      title={title}
      crab={null}
      roomId={info.id}
      shelf={{ changes: reads === null }}
      views={backRoomViews({
        conversationId: info.id,
        agentId: null,
        title,
        replier: 'Wica',
        place,
      })}
      actions={
        reads !== null ? null : (
          <Menu
            label={t('conversation:actionsFor', { name: title })}
            tip="down"
            explain="room-menu"
          >
            {(close) => (
              <>
                <Rename
                  row
                  label={t('conversation:titleOfTheConversation')}
                  icon={t('conversation:renameIt2')}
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
                  label={t('conversation:giveItAWicamarade')}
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
        placeholder={t('conversation:writeAReply')}
        {...(reads === null
          ? {}
          : {
              onlyReads: { words: onlyReadsWords(reads.name, title), who: adminOf(reads.name) },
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
  return async (
    text: string,
    choice: Parameters<typeof sentChoice>[0],
    attached: readonly Attached[] = [],
  ) => {
    if (started.current === null) {
      const made = await client.startConversation(undefined, organizationId)
      if (!made.ok) throw refused(made.failure)
      started.current = made.value.id
    }
    const id = started.current
    const { model, reasoning } = sentChoice(choice)
    const given = await give(client, id, attached)
    if (!given.ok) throw refused(given.failure)
    const parts = messageParts(text, given.value)
    const named = attached.length === 0 ? undefined : await nameOf(client, id, parts)
    const sent = await client.send(id, {
      parts,
      ...(named === undefined ? {} : { id: named.id }),
      ...(named?.again ? { again: named.again } : {}),
      ...(model === undefined ? {} : { model }),
      ...(reasoning === undefined ? {} : { reasoning }),
    })
    if (named) tried(id, parts, named, sent)
    if (!sent.ok) throw refused(sent.failure)
    navigate({ page: 'conversation', conversationId: id }, { replace: true })
  }
}

/**
 * A new quick question, which exists from its first message: the composer starts it, sends the
 * message with the model chosen, and opens it.
 */
export function NewConversation(props: { readonly organizationId?: string | null }) {
  const t = useWords()

  const [organizationId, setOrganizationId] = useState<string | null>(props.organizationId ?? null)
  const models = useModels(organizationId ?? undefined)
  const value = models.state === 'ready' ? models.value : null
  const choice = useChoice(value, { model: null, reasoning: null })
  const start = useStartConversation(organizationId)
  return (
    <Room title={t('conversation:newQuickQuestion')} crab={null} views={[]} find={false}>
      <View style={styles.body}>
        <MessageList label={t('conversation:conversation')}>
          <HouseCrab>{t('conversation:askAnythingBelow')}</HouseCrab>
        </MessageList>
        <WebView style={classes('wica-works-for')}>
          <WorksFor
            value={organizationId}
            onChange={setOrganizationId}
            hint={t('conversation:anOrganizationsModelsAnswerWithinIts')}
          />
        </WebView>
        <MessageComposer
          models={models}
          choice={choice}
          placeholder={t('conversation:askAnything')}
          draft={NEW_DRAFT}
          focus="keyboard"
          attaches
          speaks={{ room: null, organizationId }}
          onSend={(text, files) => start(text, choice, files)}
        />
      </View>
    </Room>
  )
}

const styles = StyleSheet.create({
  body: { flex: 1, minHeight: 0 },
})
