// What the person's answer to a step of the sheet does (ADR 0102): the step changes, and the
// Wicamarade that waited for it hears of it in the person's own message, so that it goes on.

import type { SheetStep, SheetView, WicaClient } from '@workers-intelligence-commons/wica-client'
import { type Mentionable, mentionOf } from '@workers-intelligence-commons/wica-client/api'
import { say } from '../language/i18n.ts'

export const isWaiting = ({ state }: SheetStep) => state === 'waits_for_person'

/** How far the errand is, in a few words. */
export function progressWords({ steps }: SheetView): string {
  const done = steps.filter(({ state }) => state === 'done').length
  if (steps.length === 0) return say('rooms:noStep')
  return done === steps.length
    ? say('rooms:allDone')
    : say('rooms:doneOf', { count: done, all: steps.length })
}

/**
 * Answers a step that waits for the person: done, or with their `words`. `to` is who the message
 * calls in a channel, where nobody else would read it as theirs.
 */
export async function answerStep(
  client: WicaClient,
  room: string,
  step: SheetStep,
  words: string | null,
  to?: Mentionable,
) {
  const changed = await client.changeStep(room, step.id, {
    state: words === null ? 'done' : 'to_do',
  })
  if (!changed.ok) return changed
  const said =
    words === null
      ? say('rooms:saidDone', { step: step.name })
      : say('rooms:saidAbout', { step: step.name, words })
  const text = to === undefined ? said : `${mentionOf(to, [])} ${said}`
  const sent = await client.send(room, { parts: [{ type: 'text', text }] })
  // Nobody heard of it, so it still waits.
  if (!sent.ok) await client.changeStep(room, step.id, { state: 'waits_for_person' })
  return sent
}
