// The conversation of an agent or of a loose thread: its journal kept current, the text the model
// writes as it writes it, the calls that wait for the person, and the composer.

import type { AskUserAnswer, Part } from '@workers-intelligence-commons/wica-hub-client'
import {
  useAction,
  useConversation,
  useHubClient,
  useSend,
} from '@workers-intelligence-commons/wica-hub-react'
import {
  Button,
  Composer,
  Message,
  MessageList,
  Skeleton,
  Status,
  ToolCall,
} from '@workers-intelligence-commons/components'
import { useMemo, useRef } from 'react'
import { describe } from '../failures.ts'
import { AskUser, Approval, type ServerAnswers, ServerQuestionSheet } from './Question.tsx'
import { conversationView, type Entry } from './view.ts'

/** What the person reads while the conversation is not current. */
const STREAM_STATUS = {
  connecting: 'connecting',
  closed: 'offline, reconnecting',
  forbidden: 'you may not read this conversation',
} as const

export function Conversation(props: {
  readonly agentId: string
  /** Whether the agent was stopped by its person, and takes no input until resumed. */
  readonly stopped?: boolean
  readonly onRestart?: () => Promise<unknown>
}) {
  const { agentId } = props
  const client = useHubClient()
  const conversation = useConversation(agentId)
  const send = useSend(agentId)
  const decide = useAction(client.decide)
  const answer = useAction(client.answer)
  const answerTool = useAction(client.answerTool)
  const interrupt = useAction(client.interrupt)
  const resume = useAction(client.resume)
  const view = useMemo(
    () => conversationView(conversation.items, conversation.live),
    [conversation.items, conversation.live],
  )

  // Only the entries that appear while the page is open arrive pasted.
  const initial = useRef<Set<string> | null>(null)
  if (initial.current === null && !conversation.isLoading)
    initial.current = new Set(view.entries.map((e) => e.key))
  const entering = (entry: Entry) => initial.current !== null && !initial.current.has(entry.key)

  const failure =
    send.failure ??
    decide.failure ??
    answer.failure ??
    answerTool.failure ??
    interrupt.failure ??
    resume.failure

  if (conversation.isLoading) return <Skeleton lines={8} label="Loading the conversation" />

  return (
    <div className="conversation">
      <div className="conversation-status">
        {conversation.status === 'live' ? null : (
          <Status kind={conversation.status === 'connecting' ? 'waiting' : 'offline'}>
            {STREAM_STATUS[conversation.status]}
          </Status>
        )}
        {view.working ? <Status kind="running">working</Status> : null}
      </div>
      <MessageList label="Conversation">
        {view.entries.length === 0 ? (
          <p className="empty">Nothing yet. Write the first message below.</p>
        ) : null}
        {view.entries.map((entry) => (
          <EntryView
            key={entry.key}
            entry={entry}
            entering={entering(entry)}
            onDecide={(callId, decision) => decide.run(agentId, { callId, decision })}
            onAnswer={(callId, given) => answer.run(agentId, { callId, answer: given })}
            onAnswerTool={(callId, given) => answerTool.run(agentId, { callId, answer: given })}
          />
        ))}
      </MessageList>
      <p className="failure" role="alert">
        {failure ? describe(failure) : null}
      </p>
      {props.stopped ? (
        <div className="stopped" role="status">
          <p>This agent is stopped: it takes no message and no timer wakes it.</p>
          {props.onRestart ? (
            <Button variant="primary" onClick={() => void props.onRestart?.()}>
              Start it again
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          {view.resumable ? (
            <div className="stopped" role="status">
              <p>The model failed. The agent goes on when you resume it.</p>
              <Button disabled={resume.pending > 0} onClick={() => void resume.run(agentId)}>
                Resume
              </Button>
            </div>
          ) : null}
          <Composer
            label="Message"
            running={view.working}
            onStop={() => void interrupt.run(agentId)}
            onSend={async (text) => {
              const sent = await send.run(text)
              // The composer keeps the text when the promise rejects.
              if (!sent.ok) throw new Error(describe(sent.failure))
            }}
          />
        </>
      )}
    </div>
  )
}

function EntryView(props: {
  readonly entry: Entry
  readonly entering: boolean
  readonly onDecide: (
    callId: string,
    decision: { answer: 'allow' } | { answer: 'deny'; reason: string },
  ) => Promise<unknown>
  readonly onAnswer: (callId: string, answer: AskUserAnswer) => Promise<unknown>
  readonly onAnswerTool: (callId: string, answers: ServerAnswers) => Promise<unknown>
}) {
  const { entry, entering } = props
  switch (entry.type) {
    case 'person':
      return (
        <Message from="user" entering={entering}>
          <Parts parts={entry.files} />
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'agent':
      return (
        <Message from="assistant" label={`from ${entry.from}`} entering={entering}>
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'assistant':
      return (
        <Message from="assistant" streaming={entry.streaming} entering={entering}>
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'wake':
      return (
        <div className="wake">
          <Paragraphs text={entry.text} />
        </div>
      )
    case 'tool':
      return (
        <ToolCall name={entry.tool} state={entry.state}>
          <pre>{JSON.stringify(entry.input, null, 2)}</pre>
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
        <Message from="assistant" end="failed" entering={entering}>
          <Paragraphs text={entry.text} />
        </Message>
      )
    case 'interrupted':
      return <p className="wake">Stopped by you.</p>
    case 'compacted':
      return <p className="wake">The agent summarized the conversation up to here.</p>
  }
}

function Paragraphs({ text }: { readonly text: string }) {
  return (
    <>
      {text.split(/\n{2,}/u).map((paragraph, i) => (
        <p key={i}>{paragraph}</p>
      ))}
    </>
  )
}

function Parts({ parts }: { readonly parts: readonly Part[] }) {
  if (parts.length === 0) return null
  return (
    <div className="parts">
      {parts.map((p, i) =>
        p.type === 'text' ? (
          <pre key={i}>{p.text}</pre>
        ) : p.mediaType.startsWith('image/') && p.uri.startsWith('data:') ? (
          <img key={i} src={p.uri} alt="" width={320} height={240} />
        ) : (
          <a key={i} href={p.uri}>
            File {p.mediaType}
          </a>
        ),
      )}
    </div>
  )
}
