// Who calls a service for a person, and the one text that says it: what the API shows of a call that
// waits, and what an answer to it names. Storage keeps each part in a column of its own (ADR 0082),
// so this file alone writes and reads that text.

import { type ProgramName, programNamed, programText } from '../permissions/port.ts'

export { type ProgramName, programNamed, programText }

/** A conversation's agent, the script of one of its checks, or a program the person connected. */
export type CallerName =
  | { readonly kind: 'agent'; readonly agentId: string }
  | { readonly kind: 'check'; readonly agentId: string; readonly checkId: string }
  | { readonly kind: 'program'; readonly person: string; readonly program: ProgramName }

export function callerText(caller: CallerName): string {
  switch (caller.kind) {
    case 'agent':
      return `agent:${caller.agentId}`
    case 'check':
      return `check:${caller.agentId}:${caller.checkId}`
    case 'program':
      return `program:${caller.person}:${programText(caller.program)}`
  }
}

/** Who `text` names, as `callerText` wrote it; `null` for any other text. */
export function callerNamed(text: string): CallerName | null {
  const found = /^(agent|check|program):(.+)$/su.exec(text)
  if (found === null) return null
  const [kind, rest] = [found[1], found[2] as string]
  if (kind === 'agent') return { kind, agentId: rest }
  if (kind === 'check') {
    // The identifier of a conversation may hold a colon, and that of a check holds none.
    const end = rest.lastIndexOf(':')
    return end <= 0 ? null : { kind, agentId: rest.slice(0, end), checkId: rest.slice(end + 1) }
  }
  const program = /^(.+?):((?:key|client):.+|unknown)$/su.exec(rest)
  return program === null
    ? null
    : {
        kind: 'program',
        person: program[1] as string,
        program: programNamed(program[2] as string),
      }
}
