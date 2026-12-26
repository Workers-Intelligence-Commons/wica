// The texts of shelves this tab is changing, by the client that saves them. A text stays here until
// Wica took it, even once its room is left, so that leaving never loses what was typed.
//
// Each tab keeps what it types under its own slot. A tab that is gone leaves its slot to the next
// one that meets the text: whether it is gone is what a lock it holds while it lives says. A browser
// gives that lock only on a secure address; elsewhere, a slot nobody wrote to for a while is taken
// for one left.

import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { keepText, keptText, slotsOf } from '../conversation/kept.ts'
import { createDraft, type Draft, type KeptDraft, type ServerText } from './draft.ts'

const TAB = Math.random().toString(36).slice(2)
/** Longer than the longest wait between two tries of a tab that lives, each of which writes. */
const LEFT_MS = 120_000

type Kept = KeptDraft & { readonly at: number }

const lockOf = (slot: string) => `wica:tab:${slot.split('~')[0]}`
const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
// Held as long as this tab lives.
void locks?.request(lockOf(TAB), () => new Promise(() => {})).catch(() => {})

type Texts = {
  readonly drafts: Map<string, Draft>
  /** What goes on for a text now, so that two calls adopt it once. */
  readonly resuming: Map<string, Promise<void>>
  /** The tabs whose end is waited for. */
  readonly awaited: Set<string>
}
const texts = new WeakMap<WicaClient, Texts>()

const of = (client: WicaClient): Texts => {
  const found = texts.get(client) ?? {
    drafts: new Map<string, Draft>(),
    resuming: new Map<string, Promise<void>>(),
    awaited: new Set<string>(),
  }
  texts.set(client, found)
  return found
}

const isOurs = (slot: string) => slot === TAB || slot.startsWith(`${TAB}~`)

function draftIn(client: WicaClient, thing: string, slot: string, start: ServerText): Draft {
  const { drafts } = of(client)
  const key = `${thing} ${slot}`
  const going = drafts.get(key)
  if (going?.dirty()) return going
  const draft = createDraft(
    {
      read: () => client.thing(thing) as ReturnType<Parameters<typeof createDraft>[0]['read']>,
      save: (save) => client.saveText(thing, save),
      keep: (kept) => keepText(thing, slot, kept === null ? null : { ...kept, at: Date.now() }),
      newId: () => crypto.randomUUID(),
      later(task, ms) {
        const timer = setTimeout(task, ms)
        return () => clearTimeout(timer)
      },
    },
    start,
    keptText<KeptDraft>(thing, slot),
  )
  drafts.set(key, draft)
  return draft
}

/** The draft of a text in this tab. */
export const draftFor = (client: WicaClient, thing: string, start: ServerText): Draft =>
  draftIn(client, thing, TAB, start)

/** Takes as this tab's own what the tabs that are gone left of a text. */
async function adopt(client: WicaClient, thing: string): Promise<void> {
  const others = slotsOf(thing).filter((slot) => !isOurs(slot))
  if (others.length === 0) return
  const held =
    locks === undefined
      ? null
      : new Set((await locks.query()).held?.map(({ name }) => name).filter(Boolean))
  for (const slot of others) {
    const kept = keptText<Kept>(thing, slot)
    if (kept === null) continue
    const lives = held === null ? Date.now() - kept.at < LEFT_MS : held.has(lockOf(slot))
    if (lives) {
      whenGone(client, thing, slot)
      continue
    }
    const own = [TAB, ...Array.from({ length: 50 }, (_, i) => `${TAB}~${i}`)].find(
      (free) =>
        keptText(thing, free) === null && !of(client).drafts.get(`${thing} ${free}`)?.dirty(),
    )
    if (own === undefined) return
    keepText(thing, own, kept)
    keepText(thing, slot, null)
  }
}

/** Goes on with what a living tab keeps, once it is gone. */
function whenGone(client: WicaClient, thing: string, slot: string) {
  const { awaited } = of(client)
  const key = `${thing} ${slot}`
  if (locks === undefined || awaited.has(key)) return
  awaited.add(key)
  void locks
    .request(lockOf(slot), () => void awaited.delete(key))
    .then(() => resume(client, thing))
    .catch(() => {})
}

/** Sends what this device still holds of `thing`, such as after the page was closed too soon. */
export function resume(client: WicaClient, thing: string): Promise<void> {
  if (slotsOf(thing).length === 0) return Promise.resolve()
  const { resuming } = of(client)
  const going = resuming.get(thing)
  if (going !== undefined) return going
  const done = (async () => {
    // One tab at a time takes what others left.
    if (locks === undefined) await adopt(client, thing)
    else await locks.request('wica:adopt', () => adopt(client, thing))
    const left = slotsOf(thing).filter(
      (slot) => isOurs(slot) && !of(client).drafts.get(`${thing} ${slot}`)?.dirty(),
    )
    if (left.length === 0) return
    const read = await client.thing(thing)
    if (!read.ok || read.value.text === undefined) return
    for (const slot of left) draftIn(client, thing, slot, read.value as ServerText)
  })()
    .catch(() => {})
    .finally(() => resuming.delete(thing))
  resuming.set(thing, done)
  return done
}
