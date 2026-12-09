// A conversation, of an agent or without one (ADR 0023): its journal kept current, the text the
// model writes as it writes it, the calls that wait for the person, the reasoning and the details
// of each reply behind a button, and the composer. Editing an earlier message or answering again
// rewrites the conversation in place (ADR 0033), which the page shows once Wica did it.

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
  ToolCall,
} from '@workers-intelligence-commons/components'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { toolLabel } from './tool-label.ts'
import {
  type Choice,
  MessageComposer,
  sentChoice,
  useChoice,
} from '../composer/MessageComposer.tsx'
import { describe } from '../failures.ts'
import { OutLink } from '../Link.tsx'
// Without its extension, so that Metro takes `Markdown.native.tsx` on iOS and Android.
import { Markdown } from '../markdown/Markdown'
import { Aside, Empty, Failure, Ledger, P, Paragraphs, Row, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { WebView } from '../ui/web.ts'
import { AskUser, Approval, type ServerAnswers, ServerQuestionSheet } from './Question.tsx'
import { callDetails, replyCalls } from './stats.ts'
import { conversationView, type Entry } from './view.ts'

/** What the person reads while the conversation is not current. */
const STREAM_STATUS = {
  connecting: 'connecting',
  closed: 'offline, reconnecting',
  forbidden: 'you may not read this conversation',
} as const

export function Conversation(props: {
  readonly conversation: ConversationView
  readonly models: Resource<ModelsView>
  /** Whether the conversation was stopped by its person, and takes no input until started again. */
  readonly stopped?: boolean
  readonly onRestart?: () => Promise<unknown>
}) {
  const id = props.conversation.id
  const client = useWicaClient()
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
  const calls = useMemo(() => replyCalls(conversation.items), [conversation.items])

  // Only the entries that appear while the page is open arrive pasted.
  const initial = useRef<Set<string> | null>(null)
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

  if (conversation.isLoading) return <Skeleton lines={8} label="Loading the conversation" />

  const answerAgain = (itemId: string) =>
    regenerate.run(itemId, choice.model ?? undefined, choice.reasoning ?? undefined)

  const details = (entry: Entry) => {
    const call = calls.get(entry.key)
    return call ? callDetails(call, models).join(' · ') : undefined
  }

  return (
    <View style={styles.conversation}>
      <View style={styles.status}>
        {conversation.status === 'live' ? null : (
          <Status kind={conversation.status === 'connecting' ? 'waiting' : 'offline'}>
            {STREAM_STATUS[conversation.status]}
          </Status>
        )}
        {view.working ? <Status kind="running">working</Status> : null}
      </View>
      <MessageList label="Conversation">
        {view.entries.length === 0 ? (
          <Empty>Nothing yet. Write the first message below.</Empty>
        ) : null}
        {view.entries.map((entry) =>
          entry.type === 'person' && editing === entry.key ? (
            <EditMessage
              key={entry.key}
              text={entry.text}
              models={props.models}
              initial={choice}
              onCancel={() => setEditing(null)}
              onSend={async (text, chosen) => {
                const { model, reasoning } = sentChoice(chosen)
                const made = await edit.run(entry.key, text, model, reasoning)
                if (!made.ok) throw new Error(describe(made.failure))
                setEditing(null)
              }}
            />
          ) : (
            <EntryView
              key={entry.key}
              entry={entry}
              // A reply is from the agent, by its name, or from Wica when there is none.
              replier={props.conversation.agent === null ? 'Wica' : props.conversation.title}
              entering={entering(entry)}
              details={details(entry)}
              actions={
                entry.type === 'person' && entry.files.length === 0 ? (
                  <Button variant="quiet" onClick={() => setEditing(entry.key)}>
                    Edit
                  </Button>
                ) : (entry.type === 'assistant' && !entry.streaming && calls.has(entry.key)) ||
                  entry.type === 'failure' ? (
                  <Button
                    variant="quiet"
                    disabled={regenerate.pending > 0}
                    onClick={() => void answerAgain(entry.key)}
                  >
                    Answer again
                  </Button>
                ) : null
              }
              onDecide={(callId, decision) => decide.run(id, { callId, decision })}
              onAnswer={(callId, given) => answer.run(id, { callId, answer: given })}
              onAnswerTool={(callId, given) => answerTool.run(id, { callId, answer: given })}
            />
          ),
        )}
      </MessageList>
      <Failure>{failure ? describe(failure) : null}</Failure>
      {props.stopped ? (
        <WebView role="status">
          <Row>
            <P>This agent is stopped: it takes no message and no timer wakes it.</P>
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
            <WebView role="status">
              <Row>
                <P>The model failed. The conversation goes on when you resume it.</P>
                <Button disabled={resume.pending > 0} onClick={() => void resume.run(id)}>
                  Resume
                </Button>
              </Row>
            </WebView>
          ) : null}
          <MessageComposer
            models={props.models}
            choice={choice}
            running={view.working}
            onStop={() => void interrupt.run(id)}
            onSend={async (text) => {
              const { model, reasoning } = sentChoice(choice)
              const sent = await send.run(text, reasoning, model)
              // The composer keeps the text when the promise rejects.
              if (!sent.ok) throw new Error(describe(sent.failure))
            }}
          />
        </>
      )}
    </View>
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

function EntryView(props: {
  readonly entry: Entry
  /** Who the replies are from, as their label reads. */
  readonly replier: string
  readonly entering: boolean
  readonly details: string | undefined
  readonly actions: ReactNode
  readonly onDecide: (
    callId: string,
    decision: { answer: 'allow' } | { answer: 'deny'; reason: string },
  ) => Promise<unknown>
  readonly onAnswer: (callId: string, answer: AskUserAnswer) => Promise<unknown>
  readonly onAnswerTool: (callId: string, answers: ServerAnswers) => Promise<unknown>
}) {
  const { entry, entering, actions, details } = props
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
          actions={
            details === undefined ? (
              actions
            ) : (
              <>
                {actions}
                <Details line={details} />
              </>
            )
          }
        >
          <Markdown text={entry.text} streaming={entry.streaming} />
        </Message>
      )
    case 'reasoning':
      return <Reasoning text={entry.text} />
    case 'wake':
      return <Empty>{entry.text}</Empty>
    case 'tool':
      return (
        <ToolCall name={toolLabel(entry.tool)} state={entry.state}>
          <Ledger>{JSON.stringify(entry.input, null, 2)}</Ledger>
          {entry.output ? <Parts parts={entry.output} /> : null}
        </ToolCall>
      )
    case 'approval':
      return (
        <Approval
          tool={entry.tool}
          input={entry.input}
          onDecide={(decision) => props.onDecide(entry.callId, decision)}
        />
      )
    case 'question':
      return (
        <AskUser input={entry.input} onAnswer={(given) => props.onAnswer(entry.callId, given)} />
      )
    case 'server-question':
      return (
        <ServerQuestionSheet
          question={entry.question}
          onAnswer={(given) => props.onAnswerTool(entry.callId, given)}
        />
      )
    case 'failure':
      return (
        <Message from="assistant" end="failed" entering={entering} actions={actions}>
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'interrupted':
      return <Empty>Stopped by you.</Empty>
    case 'compacted':
      return <Empty>The agent summarized the conversation up to here.</Empty>
  }
}

/** The model's reasoning before a reply, folded until the person opens it. */
function Reasoning(props: { readonly text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Stack gap={space[1]}>
      <Row>
        <Button variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide the reasoning' : 'Show the reasoning'}
        </Button>
      </Row>
      {open ? <Markdown text={props.text} /> : null}
    </Stack>
  )
}

/** The model, reasoning level, speed and tokens of a reply, shown when the person asks. */
function Details(props: { readonly line: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide details' : 'Details'}
      </Button>
      {open ? <Aside>{props.line}</Aside> : null}
    </>
  )
}

/** The parts of a message other than its words: text a tool returned, images and files. */
function Parts({ parts }: { readonly parts: readonly Part[] }) {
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
  conversation: { flex: 1, minHeight: 0, paddingHorizontal: space[4], paddingBottom: space[4] },
  status: { flexDirection: 'row', gap: space[3], minHeight: 32, alignItems: 'center' },
  image: { width: 320, height: 240, maxWidth: '100%' },
})
