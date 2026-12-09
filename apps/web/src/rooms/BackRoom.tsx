// The views of a room's dock (the wica-interface skill, "The right dock"), in the order of its
// tabs: what the Wicamarade did, the texts it wrote, the machines it reaches, what it is told,
// and the conversation as Markdown. None of them repeats what the conversation shows.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import { useConversation, useResource } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useMemo, useState } from 'react'
import { Pressable } from 'react-native'
import { Parts } from '../conversation/Conversation.tsx'
import { conversationView, type Entry } from '../conversation/view.ts'
import { describe } from '../failures.ts'
import { useNoticeLog } from '../notices.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty, Failure, Ledger } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { conversationMarkdown, markdownFileName, type Step, stepsOf, timeOf } from './backroom.ts'
import type { DockView } from './Room.tsx'

type Tool = Extract<Entry, { type: 'tool' }>

/** The instructions the conversation opened with, which its Wicamarade is told at every turn. */
const instructionsOf = (items: readonly Item[]): string | null => {
  const opened = items.find((item) => item.kind === 'opened')
  return opened?.kind === 'opened' && opened.instructions.trim() !== '' ? opened.instructions : null
}

function useEntries(conversationId: string) {
  const conversation = useConversation(conversationId)
  const view = useMemo(
    () => conversationView(conversation.items, conversation.live),
    [conversation.items, conversation.live],
  )
  return { conversation, entries: view.entries }
}

/** Every step of the Wicamarade and every toast of the room, with their times. */
function WhatItDid(props: { readonly conversationId: string; readonly place: string }) {
  const { conversation, entries } = useEntries(props.conversationId)
  const toasts = useNoticeLog(props.place)
  const steps = useMemo(
    () =>
      stepsOf(
        entries,
        toasts.map((t) => ({ at: t.at, text: t.text, warn: t.warn === true })),
      ),
    [entries, toasts],
  )
  const calls = new Map(entries.flatMap((e) => (e.type === 'tool' ? [[e.key, e] as const] : [])))
  if (conversation.isLoading) return <Skeleton lines={4} label="Loading what it did" />
  if (steps.length === 0) return <Empty>Nothing yet.</Empty>
  return (
    <WebView role="list" style={classes('wica-steps')}>
      {steps.map((step) => (
        <StepRow key={step.key} step={step} call={calls.get(step.key)} />
      ))}
    </WebView>
  )
}

/** A step, whose call unfolds to what it was given and what it gave back. */
function StepRow(props: { readonly step: Step; readonly call: Tool | undefined }) {
  const { step, call } = props
  const [open, setOpen] = useState(false)
  const line = (
    <>
      <Icon name={step.icon} size={20} />
      <WebText style={classes(step.failed ? 'wica-step-text wica-step-failed' : 'wica-step-text')}>
        {step.text}
        {step.failed ? ' (failed)' : ''}
      </WebText>
      <WebText style={classes('wica-step-time')}>{timeOf(step.at)}</WebText>
    </>
  )
  return (
    <WebView role="listitem" style={classes('wica-step')}>
      {call === undefined ? (
        <WebView style={classes('wica-step-line')}>{line}</WebView>
      ) : (
        <Pressable
          role="button"
          aria-expanded={open}
          onPress={() => setOpen(!open)}
          style={classes('wica-step-line wic-focus')}
        >
          {line}
        </Pressable>
      )}
      {open && call ? (
        <WebView style={classes('wica-step-call')}>
          <Ledger>{JSON.stringify(call.input, null, 2)}</Ledger>
          {call.output ? <Parts parts={call.output} /> : null}
        </WebView>
      ) : null}
    </WebView>
  )
}

/** What the Wicamarade wrote to keep: its memory. */
function TextsWritten(props: { readonly agentId: string }) {
  const memory = useResource((client) => client.memory(props.agentId), props.agentId)
  if (memory.state === 'loading') return <Skeleton lines={3} label="Loading its texts" />
  if (memory.state === 'failed') return <Failure>{describe(memory.failure)}</Failure>
  if (memory.value.text.trim() === '') return <Empty>It wrote nothing to keep yet.</Empty>
  return (
    <WebView style={classes('wica-doc')}>
      <Icon name="notebook" size={20} />
      <WebText style={classes('wica-doc-title')}>Its notes</WebText>
      <WebText style={classes('wica-pre')}>{memory.value.text}</WebText>
    </WebView>
  )
}

/** The person's machines, which their Wicamarades reach. */
function Machines() {
  const machines = useResource((client) => client.machines())
  if (machines.state === 'loading') return <Skeleton lines={3} label="Loading your machines" />
  if (machines.state === 'failed') return <Failure>{describe(machines.failure)}</Failure>
  if (machines.value.machines.length === 0)
    return <Empty>No machine yet. You add one in Settings, under Machines.</Empty>
  return (
    <WebView role="list" style={classes('wica-steps')}>
      {machines.value.machines.map((m) => (
        <WebView key={m.id} role="listitem" style={classes('wica-step-line')}>
          <Icon name="desktop-tower" size={20} />
          <WebText style={classes('wica-step-text')}>
            {m.name}
            {m.description ? ` · ${m.description.os}` : ''}
          </WebText>
          <WebText style={classes('wica-step-time')}>{m.online ? 'on' : 'off'}</WebText>
        </WebView>
      ))}
    </WebView>
  )
}

/** The instructions the Wicamarade is told. */
function Told(props: { readonly conversationId: string }) {
  const { conversation } = useEntries(props.conversationId)
  if (conversation.isLoading) return <Skeleton lines={3} label="Loading its instructions" />
  const instructions = instructionsOf(conversation.items)
  return instructions === null ? (
    <Empty>It was given no instructions: it does what you ask in the conversation.</Empty>
  ) : (
    <WebText style={classes('wica-pre')}>{instructions}</WebText>
  )
}

/** The conversation as Markdown, to copy or download. */
function AsMarkdown(props: {
  readonly conversationId: string
  readonly title: string
  readonly replier: string
}) {
  const { conversation, entries } = useEntries(props.conversationId)
  const [copied, setCopied] = useState(false)
  if (conversation.isLoading) return <Skeleton lines={4} label="Loading the conversation" />
  const text = conversationMarkdown({
    title: props.title,
    replier: props.replier,
    instructions: instructionsOf(conversation.items),
    entries,
  })
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
    const link = document.createElement('a')
    link.href = url
    link.download = markdownFileName(props.title)
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <WebView style={classes('wica-md')}>
      <WebView style={classes('wica-md-actions')}>
        <IconButton
          icon={copied ? 'check' : 'copy'}
          word={copied ? 'Copied' : 'Copy'}
          label="Copy the conversation as Markdown"
          onPress={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        />
        <IconButton
          icon="download-simple"
          word="Download"
          label="Download the conversation as a Markdown file"
          onPress={download}
        />
      </WebView>
      <WebText style={classes('wica-pre wica-md-text')}>{text}</WebText>
    </WebView>
  )
}

/** The views of a room's dock. `agentId`: the Wicamarade, `null` for a quick question. */
export function backRoomViews(room: {
  readonly conversationId: string
  readonly agentId: string | null
  readonly title: string
  readonly replier: string
  /** The path of the room's page, where its toasts were shown. */
  readonly place: string
}): DockView[] {
  const { conversationId, agentId, title, replier } = room
  const views: DockView[] = [
    {
      id: 'did',
      icon: 'list-checks',
      label: `What ${replier} did`,
      render: () => <WhatItDid conversationId={conversationId} place={room.place} />,
    },
  ]
  if (agentId !== null)
    views.push({
      id: 'texts',
      icon: 'file-text',
      label: `Texts ${replier} wrote`,
      render: () => <TextsWritten agentId={agentId} />,
    })
  views.push({
    id: 'machines',
    icon: 'desktop-tower',
    label: 'Machines',
    render: () => <Machines />,
  })
  if (agentId !== null)
    views.push({
      id: 'told',
      icon: 'scroll',
      label: `What ${replier} is told`,
      render: () => <Told conversationId={conversationId} />,
    })
  views.push({
    id: 'markdown',
    icon: 'markdown-logo',
    label: 'The conversation as Markdown',
    render: () => <AsMarkdown conversationId={conversationId} title={title} replier={replier} />,
  })
  return views
}
