// What the engine and the machine wrote in English, in the language of the person: it changes here,
// where it leaves for a page, so that the log keeps the English line (ADR 0098).

import { reasonIn } from '@workers-intelligence-commons/wica-core/texts'
import { lineIn, requestIn } from '@workers-intelligence-commons/wica-machine/programs'
import type { Link, Question } from '../engine/port.ts'
import { spoken } from '../language.ts'

export function inWords(line: string): string {
  const known = lineIn(spoken(), line)
  return known === line ? reasonIn(spoken(), line) : known
}

export function linkInWords(link: Link): Link {
  if (link.state === 'disconnected') return { ...link, why: inWords(link.why) }
  return link.state === 'unpaired' && link.why !== null ? { ...link, why: inWords(link.why) } : link
}

export const questionInWords = (question: Question): Question => ({
  ...question,
  summary: requestIn(spoken(), question.summary),
})
