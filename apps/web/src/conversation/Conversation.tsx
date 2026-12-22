// A conversation, of a Wicamarade or without one (ADR 0023): its journal kept current, the text
// the model writes as it writes it, the calls that wait for the person, and the composer. Each
// turn shows its steps in the order they happened, folded under one line once the answer is there
// (the wica-interface skill). Editing an earlier message or answering again rewrites the conversation in place
// (ADR 0033), which the page shows once Wica did it. An action that fails says so in a toast.

import type { ConversationView, ModelsView } from '@workers-intelligence-commons/wica-client'
import {
  type Resource,
  useAction,
  useAgents,
  useConnection,
  useConversation,
  useEdit,
  useRegenerate,
  useSend,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Message,
  MessageList,
  Skeleton,
  Status,
  Turn as TurnBox,
} from '@workers-intelligence-commons/components'
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  type Choice,
  MessageComposer,
  sentChoice,
  useChoice,
} from '../composer/MessageComposer.tsx'
import { describe } from '../failures.ts'
import { readTheme } from '../shell/theme.ts'
// Without its extension, so that Metro takes `Markdown.native.tsx` on iOS and Android.
import { Markdown } from '../markdown/Markdown'
import { useNotice } from '../notices.tsx'
import { crabStateOf } from '../rooms/crab-state.ts'
import { LiveCrab } from '../rooms/Avatar.tsx'
import { HouseCrab } from '../rooms/HouseCrab.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty, Help, P, Paragraphs, Row } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { programOf, senderLabel } from './another.ts'
import { Awaiting, StopButton } from './Awaiting.tsx'
import { FailureSheet, providerOf } from './FailureSheet.tsx'
import { failureWords } from './failure-words.ts'
import { ReplyFooter } from './ReplyFooter.tsx'
import { Parts } from './Parts.tsx'
import { RequestPointer } from './Pointer.tsx'
import { RequestSheet } from './RequestSheet.tsx'
import { callDetails, replyCalls } from './stats.ts'
import { TurnView } from './TurnView.tsx'
import { timesOf, type Turn, turnsOf } from './turns.ts'
import { conversationView, type Entry, heldBehindRequest, isRequest, stoppedTexts } from './view.ts'
import { type Pinnable, useFolds } from './folds.ts'
import { reveal, useEndInSight } from './in-sight.ts'
import { keepSent, keepStopped, notReadYet, type Sent, sentOf, stoppedOf } from './kept.ts'

/**
 * What the house crab holds up in an empty conversation: in a Wicamarade's room, the way to learn
 * what it does, which it explains itself.
 */
export const emptyCard = (wicamarade: string | null) =>
  wicamarade === null
    ? 'Nothing yet. Write the first message below.'
    : `Say hello below, and ask ${wicamarade} what it can do.`

/** Whether a turn holds anything of the Wicamarade's yet. */
const says = (turn: Turn) =>
  turn.running ||
  turn.steps.length + turn.requests.length + turn.answer.length + turn.ends.length > 0

/** What the person reads while the conversation is not current. */
const STREAM_STATUS = {
  connecting: 'catching up',
  closed: 'catching up',
  forbidden: 'you may no longer read this',
} as const

export function Conversation(props: {
  readonly conversation: ConversationView
  readonly models: Resource<ModelsView>
  /** Who the replies are from, as a screen reader hears it. */
  readonly replier: string
  /** The Wicamarade whose crab stands beside its turns; `null` for a quick question. */
  readonly crab: string | null
  /** Whether the conversation was stopped by its person, and takes no input until started again. */
  readonly stopped?: boolean
  readonly onRestart?: () => Promise<unknown>
  readonly placeholder?: string
}) {
  const id = props.conversation.id
  const client = useWicaClient()
  const notice = useNotice()
  const conversation = useConversation(id)
  const connection = useConnection()
  const send = useSend(id)
  const edit = useEdit(id)
  const regenerate = useRegenerate(id)
  const answer = useAction(client.answer)
  const interrupt = useAction(client.interrupt)
  const resume = useAction(client.resume)
  const { agents, children } = useAgents()
  const everyone = [...agents, ...[...children.values()].flat()]
  const senderName = (from: string) => everyone.find((a) => a.id === from)?.name ?? null
  const models = props.models.state === 'ready' ? props.models.value : null
  const choice = useChoice(models, { model: props.conversation.model, reasoning: null })
  /** The person's message being edited, by its item. */
  const [editing, setEditing] = useState<string | null>(null)
  /** The reply being asked again, by its item. */
  const [again, setAgain] = useState<string | null>(null)
  const stopped = useStoppedTexts(id, conversation.items, conversation.live)
  const paused = props.stopped === true
  const view = useMemo(() => {
    const now = conversationView(conversation.items, conversation.live, stopped)
    // A Wicamarade stopped until it is started again does nothing, whatever its journal ends on.
    return paused ? { ...now, working: false, doing: null, awaited: [] } : now
  }, [conversation.items, conversation.live, stopped, paused])
  // What the Wicamarade just did may have changed how Wica looks, such as the dark theme.
  const { working } = view
  useEffect(() => {
    if (!working) void readTheme(client)
  }, [working, client])
  /** The messages Wica took that the conversation does not hold yet. */
  const [sent, setSent] = useState<readonly Sent[]>(() => sentOf(id))
  const unread = useMemo(() => notReadYet(sent, conversation.items), [sent, conversation.items])
  useEffect(() => {
    if (!conversation.isLoading) keepSent(id, unread)
  }, [id, unread, conversation.isLoading])
  const turns = useMemo(() => turnsOf(view), [view])
  const held = useMemo(() => heldBehindRequest(view.entries), [view.entries])
  const times = useMemo(() => timesOf(conversation.items, turns), [conversation.items, turns])
  const calls = useMemo(() => replyCalls(conversation.items), [conversation.items])

  // Only the entries that appear while the page is open arrive pasted.
  const initial = useRef<Set<string> | null>(null)
  const box = useRef<unknown>(null)
  const end = useEndInSight(box, !conversation.isLoading, editing !== null)
  const running = useMemo(
    () =>
      turns.flatMap((turn): Pinnable[] =>
        turn.running
          ? [
              {
                turn: turn.key,
                writing: turn.steps.flatMap((s) =>
                  s.type === 'reasoning' && s.streaming ? [s.key] : [],
                ),
              },
            ]
          : [],
      ),
    [turns],
  )
  const folds = useFolds(box, running)
  if (initial.current === null && !conversation.isLoading)
    initial.current = new Set(view.entries.map((e) => e.key))
  // The person's own message was pasted when they sent it, before the conversation held it.
  const entering = (entry: Entry) =>
    entry.type !== 'person' && initial.current !== null && !initial.current.has(entry.key)

  const failure =
    send.failure ??
    edit.failure ??
    regenerate.failure ??
    answer.failure ??
    interrupt.failure ??
    resume.failure
  // A failed action is passing news: the person goes on, and tries again if they want.
  useEffect(() => {
    if (failure) notice({ text: describe(failure), warn: true })
  }, [failure, notice])

  // A room whose messages were never read here still opens while Wica is out of reach: it says so,
  // and keeps its field, which stays the same one once the messages come.
  const away = useRef(false)
  away.current = conversation.isLoading && (away.current || connection === 'lost')
  if (conversation.isLoading && !away.current)
    return <Skeleton lines={8} label="Loading the conversation" />

  const providerName = providerOf(models, props.conversation.model)
  /** The failure the conversation stopped on, whose sheet holds the cause and what fixes it. */
  const failed = view.resumable ? view.entries.findLast((e) => e.type === 'failure') : undefined

  const answerAgain = (itemId: string) =>
    regenerate.run(itemId, choice.model ?? undefined, choice.reasoning ?? undefined)

  const details = (entry: Entry) => {
    const call = calls.get(entry.key)
    return call ? callDetails(call, models) : undefined
  }

  /** The question that waits, which a message written below answers in the person's own words. */
  const question = view.entries.findLast((e) => e.type === 'question')
  const stopEditing = (key: string) => {
    setEditing(null)
    // The focus goes back to the pencil that opened the edit, once it is drawn again.
    requestAnimationFrame(() =>
      (box.current as HTMLElement | null)
        ?.querySelector<HTMLElement>(`[data-entry="${key}"] .wic-message-actions button`)
        ?.focus({ preventScroll: true }),
    )
  }

  const actionsOf = (entry: Entry): ReactNode =>
    entry.type === 'person' && entry.files.length === 0 ? (
      <IconButton
        icon="pencil-simple"
        label="Edit this message"
        onPress={() => setEditing(entry.key)}
      />
    ) : (entry.type === 'assistant' && !entry.streaming && calls.has(entry.key)) ||
      entry.type === 'failure' ? (
      <IconButton
        icon="arrow-clockwise"
        label="Answer again"
        busy={again === entry.key}
        disabled={regenerate.pending > 0}
        onPress={() => {
          setAgain(entry.key)
          void answerAgain(entry.key).finally(() => setAgain(null))
        }}
      />
    ) : null

  const stop = async () => (await interrupt.run(id)).ok

  /** One entry, in a box the page finds by its key. `midway`: the work goes on after this reply. */
  const draw = (entry: Entry, midway: boolean): ReactNode => {
    if (entry.type === 'person' && editing === entry.key)
      return (
        <EditMessage
          key={entry.key}
          text={entry.text}
          models={props.models}
          initial={choice}
          onCancel={() => stopEditing(entry.key)}
          onSend={async (text, chosen) => {
            const { model, reasoning } = sentChoice(chosen)
            const made = await edit.run(entry.key, text, model, reasoning)
            if (!made.ok) throw new Error(describe(made.failure))
            setEditing(null)
          }}
        />
      )
    if (failed?.type === 'failure' && entry.key === failed.key && !paused)
      return (
        <WebView key={entry.key} style={classes('wica-stopped-here')}>
          <FailureSheet
            who={props.replier}
            failure={failed.text}
            models={models}
            model={props.conversation.model}
            organizationId={props.conversation.organizationId}
            busy={resume.pending > 0}
            onResume={() => void resume.run(id)}
          />
        </WebView>
      )
    return (
      <WebView
        key={entry.key}
        dataSet={{ entry: entry.key, ...(isRequest(entry) ? { explain: 'request' } : {}) }}
        style={classes(midway ? 'wica-midway' : '')}
      >
        <EntryView
          entry={entry}
          conversationId={id}
          replier={props.replier}
          provider={providerName}
          senderName={senderName}
          // A step of the work arrives with its row.
          entering={!midway && entering(entry)}
          actions={
            entry.type === 'assistant' ? (
              <ReplyFooter actions={actionsOf(entry)} details={details(entry)} />
            ) : entry.type === 'failure' ? (
              <ReplyFooter
                actions={actionsOf(entry)}
                details={failureWords(entry.text).detail ?? undefined}
                detailsLabel="What the provider said"
              />
            ) : (
              actionsOf(entry)
            )
          }
        />
      </WebView>
    )
  }

  return (
    <View ref={box as never} style={styles.conversation}>
      {/* While Wica is out of reach, the line at the top of the page says it once for all. */}
      {conversation.status === 'live' ||
      (connection === 'lost' && conversation.status !== 'forbidden') ? null : (
        <View style={styles.status}>
          <Status kind={conversation.status === 'forbidden' ? 'offline' : 'waiting'}>
            {STREAM_STATUS[conversation.status]}
          </Status>
        </View>
      )}
      <MessageList label="Conversation" follow={false}>
        {away.current ? (
          <Help>
            The messages of this room are not on this device yet. They show as soon as Wica answers.
          </Help>
        ) : view.entries.length === 0 && unread.length === 0 ? (
          <HouseCrab>{emptyCard(props.crab === null ? null : props.replier)}</HouseCrab>
        ) : null}
        {turns.map((turn) => (
          <Fragment key={turn.key}>
            {turn.start === null ? null : (
              <WebView style={classes(turn.newest ? 'wica-now' : 'wica-past')}>
                {turn.start.type === 'agent' && senderName(turn.start.from) !== null ? (
                  <TurnBox figure={<LiveCrab id={turn.start.from} size={78} />}>
                    {draw(turn.start, false)}
                  </TurnBox>
                ) : (
                  draw(turn.start, false)
                )}
                {held.has(turn.start.key) ? (
                  <WebText role="status" style={classes('wica-not-read')}>
                    {`Sent. ${props.replier} reads it once you answer above.`}
                  </WebText>
                ) : null}
              </WebView>
            )}
            {says(turn) ? (
              <WebView
                dataSet={{ turn: turn.key }}
                style={classes(turn.newest ? 'wica-now' : 'wica-past')}
              >
                <TurnView
                  turn={turn}
                  folds={folds}
                  view={view}
                  times={times}
                  conversationId={id}
                  crab={props.crab}
                  state={turn.newest ? crabStateOf(view, paused) : 'rest'}
                  replier={props.replier}
                  provider={providerName}
                  draw={draw}
                  entering={entering}
                  isRoom={(room) => everyone.some((a) => a.id === room)}
                  stop={<StopButton replier={props.replier} onStop={stop} />}
                  awaiting={
                    turn.newest && view.awaited.length > 0 ? (
                      <Awaiting
                        conversationId={id}
                        replier={props.replier}
                        awaited={view.awaited}
                        onStop={stop}
                      />
                    ) : null
                  }
                />
              </WebView>
            ) : null}
          </Fragment>
        ))}
        {unread.map((message) => (
          <WebView key={message.id} style={classes('wica-now')}>
            <Message from="user" labelHidden entering>
              <Paragraphs text={message.text} />
            </Message>
            {view.working || view.waiting ? (
              <WebText role="status" style={classes('wica-not-read')}>
                {view.waiting
                  ? `Sent. ${props.replier} reads it once you answer above.`
                  : `Sent. ${props.replier} reads it right after this.`}
              </WebText>
            ) : null}
          </WebView>
        ))}
      </MessageList>
      <RequestPointer box={box} waiting={view.waiting} replier={props.replier} />
      {props.stopped ? (
        <WebView role="status" style={classes('wica-room-bar')}>
          <Row>
            <P>{props.replier} is stopped: it does nothing until you start it again.</P>
            {props.onRestart ? (
              <Button
                variant="primary"
                onClick={() => void props.onRestart?.()}
                label="Start it again"
              />
            ) : null}
          </Row>
        </WebView>
      ) : (
        <>
          <WebView
            style={classes(
              view.waiting || view.resumable
                ? 'wica-composer wica-composer-quiet'
                : 'wica-composer',
            )}
          >
            <MessageComposer
              models={props.models}
              choice={choice}
              draft={id}
              focus="keyboard"
              {...(question ||
              view.entries.some(
                (e) => e.type === 'approval' || (e.type === 'wait' && e.wait.for === 'agreement'),
              )
                ? { placeholder: 'Or answer in your own words' }
                : props.placeholder === undefined
                  ? {}
                  : { placeholder: props.placeholder })}
              onSend={async (text) => {
                // The composer keeps the text when the promise rejects.
                if (question?.type === 'question') {
                  const { callId } = question
                  const given = await answer.run(id, { callId, answer: { kind: 'text', text } })
                  if (!given.ok) throw new Error(describe(given.failure))
                } else {
                  const { model, reasoning } = sentChoice(choice)
                  const after = conversation.items.at(-1)?.id ?? null
                  const taken = await send.run(text, reasoning, model)
                  if (!taken.ok) throw new Error(describe(taken.failure))
                  setSent((before) => [...before, { id: taken.value.id, text, after }])
                }
                end.toEnd()
              }}
            />
          </WebView>
        </>
      )}
    </View>
  )
}

/**
 * The texts of the replies the person stopped, by the item each was written after. They only ever
 * streamed, so the page keeps the last text of each live channel, and this browser those a stop cut.
 */
function useStoppedTexts(
  id: string,
  items: ReturnType<typeof useConversation>['items'],
  live: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const [kept, setKept] = useState(() => stoppedOf(id))
  const written = useRef(new Map<string, string>())
  useEffect(() => {
    for (const [channel, text] of live) written.current.set(channel, text)
    const cut = [...stoppedTexts(items, written.current)].filter(([after]) => !kept.has(after))
    if (cut.length === 0) return
    const next = new Map([...kept, ...cut])
    keepStopped(id, next)
    setKept(next)
  }, [id, items, live, kept])
  return kept
}

/** The composer in place of a message of the person, whose edit rewrites the conversation. */
function EditMessage(props: {
  readonly text: string
  readonly models: Resource<ModelsView>
  readonly initial: Choice
  readonly onCancel: () => void
  readonly onSend: (text: string, choice: Choice) => Promise<void>
}) {
  const models = props.models.state === 'ready' ? props.models.value : null
  const choice = useChoice(models, {
    model: props.initial.model,
    reasoning: props.initial.reasoning,
  })
  const box = useRef<unknown>(null)
  useEffect(() => reveal(box.current), [])
  return (
    <WebView ref={box as never} style={classes('wica-edit')}>
      <Help>
        The conversation goes on from your edited message, and what came after it goes away. What
        tools already did stays done.
      </Help>
      <MessageComposer
        label="Edited message"
        models={props.models}
        choice={choice}
        defaultValue={props.text}
        sendLabel="Send the edit"
        focus="always"
        onCancel={props.onCancel}
        onSend={(text) => props.onSend(text, choice)}
      />
    </WebView>
  )
}

export function EntryView(props: {
  readonly entry: Entry
  /** The conversation the entry is in. */
  readonly conversationId: string
  /** Who the replies are from, as their label reads. */
  readonly replier: string
  /** The name of the model's provider, such as "Anthropic", for a failure. */
  readonly provider?: string | undefined
  /** The name of another Wicamarade that wrote here, by its conversation; `null` when gone. */
  readonly senderName?: (conversationId: string) => string | null
  readonly entering: boolean
  readonly actions: ReactNode
}) {
  const { entry, entering, actions } = props
  const asks = `${props.replier} asks you`
  switch (entry.type) {
    case 'person':
      return (
        <Message from="user" labelHidden entering={entering} actions={actions}>
          <Parts parts={entry.files} />
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'agent':
      return (
        <Message
          from="assistant"
          label={senderLabel(entry.kind, props.senderName?.(entry.from) ?? programOf(entry.from))}
          entering={entering}
        >
          <Markdown text={entry.text} />
        </Message>
      )
    case 'assistant':
      return (
        <Message
          from="assistant"
          label={props.replier}
          labelHidden
          streaming={entry.streaming}
          entering={entering}
          actions={entry.streaming ? null : actions}
        >
          <Markdown text={entry.text} streaming={entry.streaming} />
        </Message>
      )
    case 'wake':
      return <Empty>{entry.text}</Empty>
    case 'approval':
    case 'question':
    case 'server-question':
    case 'wait':
      return <RequestSheet conversationId={props.conversationId} from={asks} request={entry} />
    // What the provider wrote stays behind an icon: the reply says it in daily words.
    case 'failure':
      return (
        <Message
          from="assistant"
          label={props.replier}
          labelHidden
          entering={entering}
          actions={actions}
        >
          <P>{failureWords(entry.text, props.provider).text}</P>
        </Message>
      )
    case 'interrupted':
      return (
        <Empty>{`Stopped by you. ${props.replier} does not remember what it had begun.`}</Empty>
      )
    // These are steps of the work, which the turn draws.
    case 'tool':
    case 'reasoning':
    case 'answered':
    case 'compacted':
      return null
  }
}

const styles = StyleSheet.create({
  conversation: { flex: 1, minHeight: 0 },
  status: {
    flexDirection: 'row',
    gap: space[3],
    minHeight: 32,
    alignItems: 'center',
    paddingHorizontal: space[4],
  },
})
