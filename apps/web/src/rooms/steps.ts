// What the person's answer to a step of the sheet does (ADR 0102): the step changes, and the
// Wicamarade that waited for it hears of it in the person's own message, so that it goes on.

import type { SheetStep, SheetView, WicaClient } from '@workers-intelligence-commons/wica-client'
import { type Mentionable, mentionOf } from '@workers-intelligence-commons/wica-client/api'
import { say } from '../language/i18n.ts'

export const isWaiting = ({ state }: SheetStep) => state === 'waits_for_person'

/** Who wrote a step when it is neither the person nor a Wicamarade of its room. */
export type StepWriter = SheetStep['by'] & { readonly name: string }

export const writerOf = (
  { by }: SheetStep,
  here: ReadonlySet<string>,
  me: string | null,
  nameOf: (by: SheetStep['by']) => string | undefined,
): StepWriter | null =>
  (by.kind === 'agent' ? here.has(by.id) : by.id === me)
    ? null
    : { ...by, name: nameOf(by) ?? by.name ?? say('people:someone') }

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
 * calls in a channel, where nobody else would read it as theirs; `writer` is as `writerOf` gives it.
 */
export async function answerStep(
  client: WicaClient,
  room: string,
  step: SheetStep,
  words: string | null,
  writer: StepWriter | null,
  to?: Mentionable,
) {
  const changed = await client.changeStep(room, step.id, {
    state: words === null ? 'done' : 'to_do',
  })
  if (!changed.ok) return changed
  // Someone else's words are not said again as the person's: the Wicamarade reads them on the sheet,
  // under the name of who wrote them.
  const place = (changed.value.sheet?.steps.findIndex(({ id }) => id === step.id) ?? -1) + 1
  const said =
    writer === null
      ? words === null
        ? say('rooms:saidDone', { step: step.name })
        : say('rooms:saidAbout', { step: step.name, words })
      : words === null
        ? say('rooms:saidDoneOf', { place, name: writer.name })
        : say('rooms:saidAboutOf', { place, name: writer.name, words })
  const text = to === undefined ? said : `${mentionOf(to, [])} ${said}`
  const sent = await client.send(room, { parts: [{ type: 'text', text }], step: step.id })
  // Nobody heard of it, so it still waits.
  if (!sent.ok) await client.changeStep(room, step.id, { state: 'waits_for_person' })
  return sent
}
