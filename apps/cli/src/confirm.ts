// How the person at this computer answers what an agent asks the machine to do: they confirm the
// actions their settings say to confirm, and decide on the requests their settings neither allow
// nor deny (ADR 0048), by a question on the terminal that started the command.

import { closeSync, createReadStream, createWriteStream, openSync } from 'node:fs'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { Language } from '@workers-intelligence-commons/wica-client/api'
import type {
  Answer,
  Ask,
  Confirm,
  SettingsAddition,
} from '@workers-intelligence-commons/wica-machine'
import { request as inWords, say, spoken } from './language/language.ts'

/** A terminal to ask on, which the question closes once answered. */
export type Terminal = { readonly input: Readable; readonly output: Writable; close(): void }

/**
 * The controlling terminal of the process, even when its standard input and output carry
 * something else, as with `wica acp`; `null` when it has none.
 */
export function controllingTerminal(path = '/dev/tty'): Terminal | null {
  if (process.platform === 'win32') return null
  // A process started without a terminal cannot open it: checked here, so that no stream fails
  // later with an error nobody listens to.
  try {
    closeSync(openSync(path, 'r+'))
  } catch {
    return null
  }
  const input = createReadStream(path)
  const output = createWriteStream(path)
  return {
    input,
    output,
    close: () => {
      input.destroy()
      output.destroy()
    },
  }
}

/** The answer the person typed, or `null` when the terminal failed or closed first. */
function answer(terminal: Terminal, question: string): Promise<string | null> {
  return new Promise((resolve) => {
    const lines = createInterface({ input: terminal.input, output: terminal.output })
    let done = false
    const finish = (line: string | null) => {
      if (done) return
      done = true
      lines.close()
      resolve(line)
    }
    terminal.input.once('error', () => finish(null))
    terminal.output.once('error', () => finish(null))
    lines.once('close', () => finish(null))
    lines.question(question, (line) => finish(line))
  })
}

/** What an "always" answer adds, as the question shows it. */
const additions = (added: readonly SettingsAddition[]) =>
  added
    .map((a) =>
      say('commands', 'addition', { value: JSON.stringify(a.value), list: a.list.join('.') }),
    )
    .join(say('commands', 'and'))

/**
 * `summary` with the characters that move or hide text on a terminal written out, so that the
 * person reads the whole of what an agent asks for.
 */
export const shown = (summary: string) =>
  summary.replace(/[\p{Cc}\p{Bidi_Control}]/gu, (it) =>
    it === '\n' || it === '\t' ? it : `\\u${it.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )

const ANSWERS: Readonly<Record<string, Answer>> = {
  y: 'once',
  yes: 'once',
  a: 'always',
  always: 'always',
  n: 'not-now',
  no: 'not-now',
  '': 'not-now',
  d: 'never',
  never: 'never',
}

/** The letters the French question shows; those of the English one stay understood. */
const FRENCH_ANSWERS: Readonly<Record<string, Answer>> = {
  o: 'once',
  oui: 'once',
  t: 'always',
  toujours: 'always',
  non: 'not-now',
  j: 'never',
  jamais: 'never',
}
const YES: Readonly<Record<Language, RegExp>> = {
  en: /^\s*y(es)?\s*$/i,
  fr: /^\s*(o(ui)?|y(es)?)\s*$/i,
}

/** The answer in the line typed; anything but the answers it offers refuses this time. */
function answerIn(typed: string): Answer {
  const word = typed.trim().toLowerCase()
  return (spoken() === 'fr' ? FRENCH_ANSWERS[word] : undefined) ?? ANSWERS[word] ?? 'not-now'
}

/**
 * The questions of the terminal `open` gives, asked one at a time, whichever kind. Without a
 * terminal, every action that needs a confirmation and every undecided request is refused.
 */
export function terminalQuestions(open: () => Terminal | null = controllingTerminal): {
  readonly confirm: Confirm
  readonly ask: Ask
} {
  let queue: Promise<unknown> = Promise.resolve()
  /** `read` of the line typed, or `nobody` when no terminal can be asked. */
  const question = <T>(text: string, read: (line: string | null) => T, nobody: T): Promise<T> => {
    const asked = queue.then(async () => {
      const terminal = open()
      if (terminal === null) return nobody
      try {
        return read(await answer(terminal, text))
      } finally {
        terminal.close()
      }
    })
    queue = asked.catch(() => nobody)
    return asked.catch(() => nobody)
  }
  return {
    // Only "y" or "yes", or what the French question offers, is a yes.
    confirm: (request) =>
      question(
        say('commands', 'confirm', { request: shown(inWords(request.summary)) }),
        (line) => line !== null && YES[spoken()].test(line),
        false,
      ),
    ask: (request) =>
      question<Answer | null>(
        say('commands', 'ask', {
          request: shown(inWords(request.summary)),
          always: additions(request.always),
          never: additions(request.never),
        }),
        (line) => answerIn(line ?? ''),
        null,
      ),
  }
}

/** The confirmations of `terminalQuestions` alone. */
export const terminalConfirm = (open: () => Terminal | null = controllingTerminal): Confirm =>
  terminalQuestions(open).confirm
