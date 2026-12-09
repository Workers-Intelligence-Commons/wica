// A conversation, of a Wicamarade or without one (ADR 0023): its journal kept current, the text
// the model writes as it writes it, the calls that wait for the person, and the composer. While
// the Wicamarade works, one live line says what it does; once it is done, the tools it used fold
// into icons under its reply, beside its reasoning and the reply's details (the wica-interface
// skill). Editing an earlier message or answering again rewrites the conversation in place
// (ADR 0033), which the page shows once Wica did it. An action that fails says so in a toast.

import type {
  AskUserAnswer,
  ConversationView,
  ModelsView,
  Part,
} from '@workers-intelligence-commons/wica-client'
import {
  type Resource,
  useAction,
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
} from '@workers-intelligence-commons/components'
import { Crab } from '@workers-intelligence-commons/wica-crab'
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import {
  type Choice,
  MessageComposer,
  sentChoice,
  useChoice,
} from '../composer/MessageComposer.tsx'
import { describe } from '../failures.ts'
import { navigate } from '../navigation.ts'
import { OutLink } from '../Link.tsx'
// Without its extension, so that Metro takes `Markdown.native.tsx` on iOS and Android.
import { Markdown } from '../markdown/Markdown'
import { useNotice } from '../notices.tsx'
import { HouseCrab } from '../rooms/HouseCrab.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Aside, Empty, Ledger, P, Paragraphs, Row, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { failureWords } from './failure-words.ts'
import { AskUser, Approval, type ServerAnswers, ServerQuestionSheet } from './Question.tsx'
import { callDetails, type Detail, replyCalls } from './stats.ts'
import { type Footer, groupTip, runningReasoning, shownEntries } from './turns.ts'
import { conversationView, type Entry } from './view.ts'

/**
 * What the house crab holds up in an empty conversation: in a Wicamarade's room, the way to learn
 * what it does, which it explains itself.
 */
export const emptyCard = (wicamarade: string | null) =>
  wicamarade === null
    ? 'Nothing yet. Write the first message below.'
    : `Say hello below, and ask ${wicamarade} what it can do.`

/** The name of the provider of `model`, or of the default model when it is `null`. */
export const providerOf = (models: ModelsView | null, model: string | null): string | undefined =>
  models?.models.find((m) => m.id === (model ?? models.default))?.provider.name

/** What the person reads while the conversation is not current. */
const STREAM_STATUS = {
  connecting: 'connecting',
  closed: 'offline, reconnecting',
  forbidden: 'you may not read this conversation',
} as const

export function Conversation(props: {
  readonly conversation: ConversationView
  readonly models: Resource<ModelsView>
  /** Who the replies are from, as their label and the live line read. */
  readonly replier: string
  /** The Wicamarade whose crab works in the live line; `null` for a quick question. */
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
  const send = useSend(id)
  const edit = useEdit(id)
  const regenerate = useRegenerate(id)
  const decide = useAction(client.decide)
  const answer = useAction(client.answer)
  const answerTool = useAction(client.answerTool)
  const interrupt = useAction(client.interrupt)
  const resume = useAction(client.resume)
  const models = props.models.state === 'ready' ? props.models.value : null
  const choice = useChoice(models, { model: props.conversation.model, reasoning: null })
  /** The person's message being edited, by its item. */
  const [editing, setEditing] = useState<string | null>(null)
  const view = useMemo(
    () => conversationView(conversation.items, conversation.live),
    [conversation.items, conversation.live],
  )
  const shown = useMemo(() => shownEntries(view.entries, view.working), [view])
  const thinking = useMemo(() => runningReasoning(view.entries, view.working), [view])
  const calls = useMemo(() => replyCalls(conversation.items), [conversation.items])

  // Only the entries that appear while the page is open arrive pasted.
  const initial = useRef<Set<string> | null>(null)
  const box = useRef<unknown>(null)
  const following = useFollow(box, view.working, !conversation.isLoading)
  if (initial.current === null && !conversation.isLoading)
    initial.current = new Set(view.entries.map((e) => e.key))
  const entering = (entry: Entry) => initial.current !== null && !initial.current.has(entry.key)

  const failure =
    send.failure ??
    edit.failure ??
    regenerate.failure ??
    decide.failure ??
    answer.failure ??
    answerTool.failure ??
    interrupt.failure ??
    resume.failure
  // A failed action is passing news: the person goes on, and tries again if they want.
  useEffect(() => {
    if (failure) notice({ text: describe(failure), warn: true })
  }, [failure, notice])

  if (conversation.isLoading) return <Skeleton lines={8} label="Loading the conversation" />

  const providerName = providerOf(models, props.conversation.model)
  const failed = view.entries.findLast((e) => e.type === 'failure')
  const lastFailure =
    failed?.type === 'failure' ? failureWords(failed.text, providerName) : undefined

  const answerAgain = (itemId: string) =>
    regenerate.run(itemId, choice.model ?? undefined, choice.reasoning ?? undefined)

  const details = (entry: Entry) => {
    const call = calls.get(entry.key)
    return call ? callDetails(call, models) : undefined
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
        disabled={regenerate.pending > 0}
        onPress={() => void answerAgain(entry.key)}
      />
    ) : null

  return (
    <View ref={box as never} style={styles.conversation}>
      {conversation.status === 'live' ? null : (
        <View style={styles.status}>
          <Status kind={conversation.status === 'connecting' ? 'waiting' : 'offline'}>
            {STREAM_STATUS[conversation.status]}
          </Status>
        </View>
      )}
      <MessageList label="Conversation">
        {view.entries.length === 0 ? (
          <HouseCrab size={340}>{emptyCard(props.crab === null ? null : props.replier)}</HouseCrab>
        ) : null}
        {shown.map((item) =>
          item.kind === 'footer' ? (
            <WebView key={item.key} style={classes(item.past ? 'wica-past' : '')}>
              <ReplyFooter
                footer={item.footer}
                replier={props.replier}
                actions={null}
                details={undefined}
              />
            </WebView>
          ) : item.entry.type === 'person' && editing === item.entry.key ? (
            <EditMessage
              key={item.entry.key}
              text={item.entry.text}
              models={props.models}
              initial={choice}
              onCancel={() => setEditing(null)}
              onSend={async (text, chosen) => {
                const { model, reasoning } = sentChoice(chosen)
                const made = await edit.run(item.entry.key, text, model, reasoning)
                if (!made.ok) throw new Error(describe(made.failure))
                setEditing(null)
              }}
            />
          ) : (
            <WebView
              key={item.entry.key}
              style={classes(
                [
                  item.past ? 'wica-past' : 'wica-now',
                  item.continued ? 'wica-continued' : '',
                  item.midway ? 'wica-midway' : '',
                ]
                  .filter(Boolean)
                  .join(' '),
              )}
            >
              <EntryView
                entry={item.entry}
                replier={props.replier}
                provider={providerName}
                entering={entering(item.entry)}
                actions={
                  item.entry.type === 'assistant' ? (
                    <ReplyFooter
                      footer={item.footer}
                      replier={props.replier}
                      actions={actionsOf(item.entry)}
                      details={details(item.entry)}
                    />
                  ) : item.entry.type === 'failure' ? (
                    <ReplyFooter
                      footer={null}
                      replier={props.replier}
                      actions={actionsOf(item.entry)}
                      details={failureWords(item.entry.text).detail ?? undefined}
                      detailsLabel="What the provider said"
                    />
                  ) : (
                    actionsOf(item.entry)
                  )
                }
                onDecide={(callId, decision) => decide.run(id, { callId, decision })}
                onAnswer={(callId, given) => answer.run(id, { callId, answer: given })}
                onAnswerTool={(callId, given) => answerTool.run(id, { callId, answer: given })}
              />
            </WebView>
          ),
        )}
        {view.doing === null || props.stopped ? null : (
          <LiveLine
            doing={view.doing}
            reasoning={thinking}
            crab={props.crab}
            replier={props.replier}
            onStop={() => void interrupt.run(id)}
          />
        )}
      </MessageList>
      {props.stopped ? (
        <WebView role="status" style={classes('wica-room-bar')}>
          <Row>
            <P>{props.replier} is stopped: it does nothing until you start it again.</P>
            {props.onRestart ? (
              <Button variant="primary" onClick={() => void props.onRestart?.()}>
                Start it again
              </Button>
            ) : null}
          </Row>
        </WebView>
      ) : (
        <>
          {view.resumable ? (
            <WebView role="status" style={classes('wica-room-bar')}>
              <Row>
                <P>{lastFailure?.todo ?? `${props.replier} goes on when you resume.`}</P>
                {/* Resuming alone cannot fix what only the person can change, such as a key. */}
                {lastFailure?.fix === 'settings' ? (
                  <Button
                    variant="primary"
                    onClick={() =>
                      navigate({ page: 'settings', place: { group: 'you', section: 'models' } })
                    }
                  >
                    Open Settings
                  </Button>
                ) : null}
                <Button
                  variant={lastFailure?.fix === 'settings' ? 'ink' : 'primary'}
                  disabled={resume.pending > 0}
                  onClick={() => void resume.run(id)}
                >
                  Resume
                </Button>
              </Row>
            </WebView>
          ) : null}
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
              {...(props.placeholder === undefined ? {} : { placeholder: props.placeholder })}
              onSend={async (text) => {
                const { model, reasoning } = sentChoice(choice)
                const sent = await send.run(text, reasoning, model)
                // The composer keeps the text when the promise rejects.
                if (!sent.ok) throw new Error(describe(sent.failure))
                following.start()
              }}
            />
          </WebView>
        </>
      )}
    </View>
  )
}

/** The list of messages inside `box`, the conversation's element. */
const listIn = (box: unknown): Element | null =>
  box instanceof Element ? box.querySelector('.wic-messages') : null

/**
 * Once the person sends a message, the conversation shows its end at every change, so that they
 * see their message and the reply as it grows, wherever they had scrolled before; it stops when
 * the reply is done or when the person scrolls the conversation themselves. The design system's
 * list follows a reply only while it was at its end, and loses it when the end moves under it.
 */
function useFollow(box: { readonly current: unknown }, working: boolean, drawn: boolean) {
  const on = useRef(false)
  const sawWork = useRef(false)
  useLayoutEffect(() => {
    if (!on.current) return
    if (working) sawWork.current = true
    const list = listIn(box.current)
    if (list) list.scrollTop = list.scrollHeight
    if (sawWork.current && !working) on.current = false
  })
  useEffect(() => {
    const element = box.current
    if (!(element instanceof Element)) return
    // A wheel, a finger or a key in the list is the person reading on their own.
    const stop = (event: Event) => {
      if (event.target instanceof Node && listIn(element)?.contains(event.target))
        on.current = false
    }
    const kinds = ['wheel', 'touchstart', 'keydown'] as const
    for (const kind of kinds) element.addEventListener(kind, stop, { passive: true })
    return () => {
      for (const kind of kinds) element.removeEventListener(kind, stop)
    }
  }, [box, drawn])
  return {
    start: () => {
      on.current = true
      sawWork.current = false
      const list = listIn(box.current)
      if (list) list.scrollTop = list.scrollHeight
    },
  }
}

/**
 * What the Wicamarade does now, in one line at the end of the conversation, with its crab at work
 * and the way to stop it.
 */
export function LiveLine(props: {
  readonly doing: string
  /** What it reasoned so far in this piece of work, behind an icon. */
  readonly reasoning: readonly string[]
  readonly crab: string | null
  readonly replier: string
  readonly onStop: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <WebView style={classes('wica-live-wrap')}>
      <WebView role="status" style={classes('wica-live')}>
        {props.crab === null ? null : (
          <WebView style={classes('wica-live-crab')}>
            <Crab seed={props.crab} size={28} />
          </WebView>
        )}
        <WebText style={classes('wica-live-text')}>{props.doing}</WebText>
        {props.reasoning.length === 0 ? null : (
          <IconButton
            icon="brain"
            label={open ? 'Hide the reasoning' : `Show how ${props.replier} thinks about it`}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        )}
        <IconButton
          icon="stop"
          word="Stop"
          label={`Stop ${props.replier}`}
          onPress={props.onStop}
        />
      </WebView>
      {open && props.reasoning.length > 0 ? (
        <WebView style={classes('wica-reasoning')}>
          {props.reasoning.map((text, i) => (
            <Markdown key={i} text={text} />
          ))}
        </WebView>
      ) : null}
    </WebView>
  )
}

/**
 * Under a reply: one icon per kind of tool it used, its reasoning and its details behind an icon
 * each, and its actions.
 */
function ReplyFooter(props: {
  readonly footer: Footer | null
  readonly replier: string
  readonly actions: ReactNode
  /** The reply's details, or the provider's own words under a failure. */
  readonly details: readonly Detail[] | string | undefined
  /** The words of the icon that unfolds the details. */
  readonly detailsLabel?: string
}) {
  const { footer } = props
  const [open, setOpen] = useState<'reasoning' | 'details' | string | null>(null)
  const toggle = (what: string) => setOpen(open === what ? null : what)
  // Escape folds what the footer opened, as it closes every other sheet.
  useEffect(() => {
    if (open === null || typeof document === 'undefined') return
    const fold = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null)
    }
    document.addEventListener('keydown', fold)
    return () => document.removeEventListener('keydown', fold)
  }, [open])
  // What opens under the reply comes into sight, even at the bottom of the conversation.
  const box = useRef<unknown>(null)
  useEffect(() => {
    if (open === null) return
    const element = box.current as HTMLElement | null
    element?.scrollIntoView?.({ block: 'nearest' })
  }, [open])
  const tools = footer?.tools ?? []
  const reasoning = footer?.reasoning ?? []
  const shownTool = tools.find((t) => t.key === open)
  return (
    <WebView ref={box as never} style={classes('wica-footer')}>
      <WebView style={classes('wica-footer-icons')}>
        {tools.map((group) => (
          <IconButton
            key={group.key}
            icon={group.icon}
            label={groupTip(group)}
            {...(group.labels.length > 1 ? { count: group.labels.length } : {})}
            look={group.failed > 0 ? 'wica-ib-failed' : ''}
            expanded={open === group.key}
            onPress={() => toggle(group.key)}
          />
        ))}
        {tools.length > 0 && (reasoning.length > 0 || props.details) ? (
          <WebView style={classes('wica-footer-sep')} />
        ) : null}
        {reasoning.length === 0 ? null : (
          <IconButton
            icon="brain"
            label={
              open === 'reasoning'
                ? 'Hide the reasoning'
                : `Show how ${props.replier} thought about it`
            }
            expanded={open === 'reasoning'}
            onPress={() => toggle('reasoning')}
          />
        )}
        {props.details === undefined ? null : (
          <IconButton
            icon="info"
            label={props.detailsLabel ?? 'Details of this reply'}
            expanded={open === 'details'}
            onPress={() => toggle('details')}
          />
        )}
        {props.actions}
      </WebView>
      {shownTool ? <Aside style={styles.unfolded}>{groupTip(shownTool)}</Aside> : null}
      {open === 'reasoning' ? (
        <WebView style={classes('wica-reasoning')}>
          {reasoning.map((text, i) => (
            <Markdown key={i} text={text} />
          ))}
        </WebView>
      ) : null}
      {open === 'details' && typeof props.details === 'string' ? (
        <WebText style={classes('wica-details')}>{props.details}</WebText>
      ) : open === 'details' && Array.isArray(props.details) ? (
        <WebView role="list" aria-label="Details of this reply" style={classes('wica-facts')}>
          {(props.details as readonly Detail[]).map((detail) => (
            <WebView key={detail.label} role="listitem" style={classes('wica-fact')}>
              <WebText style={classes('wica-fact-label')}>{detail.label}</WebText>
              <WebText style={classes('wica-fact-value')}>{detail.value}</WebText>
            </WebView>
          ))}
        </WebView>
      ) : null}
    </WebView>
  )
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
  return (
    <Stack gap={space[2]}>
      <Aside>
        The conversation goes on from your edited message, and what came after it goes away. What
        tools already did stays done.
      </Aside>
      <MessageComposer
        label="Edited message"
        models={props.models}
        choice={choice}
        defaultValue={props.text}
        sendLabel="Send the edit"
        onCancel={props.onCancel}
        onSend={(text) => props.onSend(text, choice)}
      />
    </Stack>
  )
}

export function EntryView(props: {
  readonly entry: Entry
  /** Who the replies are from, as their label reads. */
  readonly replier: string
  /** The name of the model's provider, such as "Anthropic", for a failure. */
  readonly provider?: string | undefined
  readonly entering: boolean
  readonly actions: ReactNode
  readonly onDecide: (
    callId: string,
    decision: { answer: 'allow' } | { answer: 'deny'; reason: string },
  ) => Promise<unknown>
  readonly onAnswer: (callId: string, answer: AskUserAnswer) => Promise<unknown>
  readonly onAnswerTool: (callId: string, answers: ServerAnswers) => Promise<unknown>
}) {
  const { entry, entering, actions } = props
  const asks = `${props.replier} asks you`
  switch (entry.type) {
    case 'person':
      return (
        <Message from="user" entering={entering} actions={actions}>
          <Parts parts={entry.files} />
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'agent':
      return (
        <Message from="assistant" label={`from ${entry.from}`} entering={entering}>
          <Markdown text={entry.text} />
        </Message>
      )
    case 'assistant':
      return (
        <Message
          from="assistant"
          label={props.replier}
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
      return (
        <Approval
          from={asks}
          tool={entry.tool}
          input={entry.input}
          onDecide={(decision) => props.onDecide(entry.callId, decision)}
        />
      )
    case 'question':
      return (
        <AskUser
          from={asks}
          input={entry.input}
          onAnswer={(given) => props.onAnswer(entry.callId, given)}
        />
      )
    case 'server-question':
      return (
        <ServerQuestionSheet
          from={asks}
          question={entry.question}
          onAnswer={(given) => props.onAnswerTool(entry.callId, given)}
        />
      )
    // What the provider wrote stays behind an icon: the reply says it in daily words.
    case 'failure':
      return (
        <Message from="assistant" label={props.replier} entering={entering} actions={actions}>
          <P>{failureWords(entry.text, props.provider).text}</P>
        </Message>
      )
    case 'answered':
      return (
        <Message from="user" label="you answered" entering={entering}>
          {entry.question === '' ? null : (
            <WebText style={classes('wica-answered-question')}>{entry.question}</WebText>
          )}
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'interrupted':
      return <Empty>Stopped by you.</Empty>
    case 'compacted':
      return <Empty>{props.replier} summarized the conversation up to here.</Empty>
    // Calls and reasoning show under the reply, as icons.
    case 'tool':
    case 'reasoning':
      return null
  }
}

/** The parts of a message other than its words: text a tool returned, images and files. */
export function Parts({ parts }: { readonly parts: readonly Part[] }) {
  if (parts.length === 0) return null
  return (
    <Stack gap={space[2]}>
      {parts.map((p, i) =>
        p.type === 'text' ? (
          <Ledger key={i}>{p.text}</Ledger>
        ) : p.mediaType.startsWith('image/') && p.uri.startsWith('data:') ? (
          <Image
            key={i}
            source={{ uri: p.uri }}
            style={styles.image}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
        ) : (
          <OutLink key={i} href={p.uri}>
            File {p.mediaType}
          </OutLink>
        ),
      )}
    </Stack>
  )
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
  image: { width: 320, height: 240, maxWidth: '100%' },
  unfolded: { flexBasis: '100%' },
})
