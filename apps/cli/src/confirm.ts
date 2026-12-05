// How the person at this computer confirms what an agent asks the machine to do, when their
// settings say an action needs it: a question on the terminal that started the command.

import { createReadStream, createWriteStream } from 'node:fs'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import type { Confirm } from '@workers-intelligence-commons/wica-machine'

/** A terminal to ask on, which the question closes once answered. */
export type Terminal = { readonly input: Readable; readonly output: Writable; close(): void }

/**
 * The controlling terminal of the process, even when its standard input and output carry
 * something else, as with `wica acp`; `null` when it has none.
 */
export function controllingTerminal(): Terminal | null {
  if (process.platform === 'win32') return null
  const input = createReadStream('/dev/tty')
  const output = createWriteStream('/dev/tty')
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

/**
 * Asks on the terminal `open` gives, one question at a time, and takes only "y" or "yes" as a
 * yes. Without a terminal, every action that needs a confirmation is refused.
 */
export function terminalConfirm(open: () => Terminal | null = controllingTerminal): Confirm {
  let queue: Promise<unknown> = Promise.resolve()
  return (request) => {
    const asked = queue.then(async () => {
      const terminal = open()
      if (terminal === null) return false
      try {
        const line = await answer(
          terminal,
          `An agent asks this machine to ${request.summary}.\nAllow it? [y/N] `,
        )
        return line !== null && /^\s*y(es)?\s*$/i.test(line)
      } finally {
        terminal.close()
      }
    })
    queue = asked.catch(() => false)
    return asked.catch(() => false)
  }
}
