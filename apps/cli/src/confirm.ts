// How the person at this computer answers what an agent asks the machine to do: they confirm the
// actions their settings say to confirm, and decide on the requests their settings neither allow
// nor deny (ADR 0048), by a question on the terminal that started the command.

import { closeSync, createReadStream, createWriteStream, openSync } from 'node:fs'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type {
  Answer,
  Ask,
  Confirm,
  SettingsAddition,
} from '@workers-intelligence-commons/wica-machine'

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
  added.map((a) => `${JSON.stringify(a.value)} to "${a.list.join('.')}"`).join(' and ')

/**
 * `summary` with the characters that move or hide text on a terminal written out, so that the
 * person reads the whole of what an agent asks for.
 */
const shown = (summary: string) =>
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
    // Only "y" or "yes" is a yes.
    confirm: (request) =>
      question(
        `An agent asks this machine to ${shown(request.summary)}.\nAllow it? [y/N] `,
        (line) => line !== null && /^\s*y(es)?\s*$/i.test(line),
        false,
      ),
    // Anything but the answers it offers refuses this time.
    ask: (request) =>
      question<Answer | null>(
        [
          `An agent asks this machine to ${shown(request.summary)}.`,
          request.eachTime ?? 'Your settings neither allow nor deny it.',
          '  y  accept this time',
          ...(request.eachTime === undefined
            ? [`  a  always accept: adds ${additions(request.always)} in settings.json`]
            : []),
          '  n  refuse this time',
          ...(request.never.length > 0
            ? [`  d  always refuse: adds ${additions(request.never)} in settings.json`]
            : []),
          `Your answer? [${request.eachTime === undefined ? 'y/a' : 'y'}/N${request.never.length > 0 ? '/d' : ''}] `,
        ].join('\n'),
        (line) => {
          const said = ANSWERS[line?.trim().toLowerCase() ?? ''] ?? 'not-now'
          const offered =
            said === 'always'
              ? request.eachTime === undefined
              : said !== 'never' || request.never.length > 0
          return offered ? said : 'not-now'
        },
        null,
      ),
  }
}

/** The confirmations of `terminalQuestions` alone. */
export const terminalConfirm = (open: () => Terminal | null = controllingTerminal): Confirm =>
  terminalQuestions(open).confirm
