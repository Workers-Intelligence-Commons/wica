// What the dock of a room shows from the conversation (the wica-interface skill, "The right
// dock"): every step the Wicamarade took and every toast of the room, with their times, and the
// conversation as Markdown, to copy or download. Pure.

import type { IconName } from '@workers-intelligence-commons/icons'
import { toolKind, toolLabel } from '../conversation/tool-label.ts'
import type { Entry } from '../conversation/view.ts'

/** A line of "What it did". */
export type Step = {
  readonly key: string
  /** An ISO 8601 date. */
  readonly at: string
  readonly icon: IconName
  readonly text: string
  /** Whether it went wrong: a call that failed, or a toast that warned. */
  readonly failed: boolean
}

/** A toast shown in the room, as the toasts keep it. */
export type ToastStep = { readonly at: string; readonly text: string; readonly warn: boolean }

/** The calls of tools of the conversation and the toasts of its room, oldest first. */
export function stepsOf(entries: readonly Entry[], toasts: readonly ToastStep[]): Step[] {
  const calls: Step[] = entries.flatMap((entry) =>
    entry.type === 'tool'
      ? [
          {
            key: entry.key,
            at: entry.at,
            icon: toolKind(entry.tool).icon,
            text: toolLabel(entry.tool),
            failed: entry.state === 'error',
          },
        ]
      : [],
  )
  const shown: Step[] = toasts.map((toast, i) => ({
    key: `toast:${i}:${toast.at}`,
    at: toast.at,
    icon: toast.warn ? 'warning' : 'info',
    text: toast.text,
    failed: toast.warn,
  }))
  return [...calls, ...shown].toSorted((a, b) => a.at.localeCompare(b.at))
}

/** A time of day as the dock shows it, such as "10:02". */
export const timeOf = (at: string) =>
  new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** A text as a Markdown quote. */
const quoted = (text: string) => `> ${text.replaceAll('\n', '\n> ')}`

/**
 * The conversation as a Markdown document: its title, the instructions of its Wicamarade when it
 * has some, then every message under who wrote it.
 */
export function conversationMarkdown(conversation: {
  readonly title: string
  /** Who the replies are from. */
  readonly replier: string
  readonly instructions: string | null
  readonly entries: readonly Entry[]
}): string {
  const parts = [`# ${conversation.title}`]
  if (conversation.instructions) parts.push(`## Instructions\n\n${conversation.instructions}`)
  /** Who wrote the last part: a reply cut by the tools it called is signed once. */
  let author: string | null = null
  const by = (who: string, text: string) => {
    parts.push(author === who ? text : `## ${who}\n\n${text}`)
    author = who
  }
  for (const entry of conversation.entries) {
    if (entry.type === 'person') by('You', entry.text)
    else if (entry.type === 'agent') by(`From ${entry.from}`, entry.text)
    else if (entry.type === 'assistant' && !entry.streaming) by(conversation.replier, entry.text)
    else if (entry.type === 'answered')
      by('You', entry.question === '' ? entry.text : `${quoted(entry.question)}\n\n${entry.text}`)
    else if (entry.type === 'wake') {
      parts.push(quoted(entry.text))
      author = null
    } else if (entry.type === 'failure') {
      parts.push(`> Failed: ${entry.text}`)
      author = null
    }
  }
  return `${parts.join('\n\n')}\n`
}

/** A file name for the conversation's Markdown, from its title. */
export const markdownFileName = (title: string) =>
  `${
    title
      .toLocaleLowerCase()
      .replaceAll(/[^\p{L}\p{N}]+/gu, '-')
      .replaceAll(/^-|-$/gu, '') || 'conversation'
  }.md`
