// The voice in the public API (ADR 0103). A recording and a sound pass as bytes, which is no call of
// a tool, so these routes reach no service. Each one asks the authorization about the conversation:
// a voice spends as a message does, so whoever may not write there has neither part.

import type { DictatedView, VoiceView } from '@workers-intelligence-commons/wica-client/api'
import type { Item } from '@workers-intelligence-commons/harness'
import { type Context, Hono } from 'hono'
import type { Conversation } from '../agents/port.ts'
import { type Authenticator, isInterface, type Principal } from '../auth/port.ts'
import { type Action, authenticated, type AuthorizedEnv, refuse } from '../authz/port.ts'
import type { CountAnswer, GiveBackAnswer } from '../authz/port.ts'
import { Refusal } from '../services/port.ts'
import { RECORDING_BYTES_MAX, secondsOf } from './recording.ts'
import { partsOf, spokenOf } from './spoken.ts'
import type { VoiceOf } from '../models/port.ts'
import type { Voice, VoiceStop } from './voice.ts'

export type VoiceRoutesOptions = {
  readonly authenticator: Authenticator
  readonly voice: Voice
  /** The conversation once the principal may do `action` on it, or why not. */
  readonly reach: (
    principal: Principal,
    conversationId: string,
    action: Action,
  ) => Promise<Conversation | Refusal>
  /** Whether the person may start a question that `organizationId`, or they themself, pays for. */
  readonly mayStart: (principal: Principal, organizationId: string | null) => Promise<boolean>
  /** The item of a conversation, in any of its journals; `null` when it has none such. */
  readonly itemOf: (conversation: Conversation, item: string) => Promise<Item | null | Refusal>
  readonly countAnswer: CountAnswer
  readonly giveBackAnswer: GiveBackAnswer
}

const refused = (c: Context, { error, reason }: Refusal) => refuse(c, error, reason)
const stopped = (c: Context, { _tag, reason }: VoiceStop) => refuse(c, _tag, reason)

/** The words an agent said in an item; `null` for an item that is not its answer. */
const saidIn = (item: Item): string | null => (item.kind === 'text' ? item.text : null)

export function voiceRoutes(options: VoiceRoutesOptions): Hono<AuthorizedEnv> {
  const { voice, reach } = options
  const app = new Hono<AuthorizedEnv>()
  const person = authenticated(options.authenticator)

  /** The conversation the path names, asked for by the person who calls: a bank may pay for them. */
  const named = async (c: Context<AuthorizedEnv>): Promise<{ agent: Conversation } | Refusal> => {
    const { principal } = c.var
    const found = await reach(principal, c.req.param('conversation') ?? '', 'conversation.talk')
    if (found instanceof Refusal) return found
    // A program acts through the services, whose rules its person set (ADR 0056).
    if (!isInterface(principal)) return new Refusal('Forbidden')
    if (found.deletedAt !== null) return new Refusal('InTrash')
    const asker = principal.personId
    return {
      agent: asker === found.owner ? found : { ...found, askedBy: [asker], begunBy: [asker] },
    }
  }

  /** A question not begun yet, for the organization the address names or for the person. */
  const draft = async (c: Context<AuthorizedEnv>): Promise<VoiceOf | Refusal> => {
    const { principal } = c.var
    const organizationId = c.req.query('organization') || null
    if (!isInterface(principal) || !(await options.mayStart(principal, organizationId)))
      return new Refusal('Forbidden')
    return { personId: principal.personId, organizationId }
  }

  /** Runs a call that counts as a message of the day for whoever has only so many. */
  async function counted<A>(
    c: Context<AuthorizedEnv>,
    run: () => Promise<{ ok: true; value: A } | { ok: false; failure: VoiceStop }>,
  ) {
    const { principal } = c.var
    const allowed = await options.countAnswer(principal)
    if (!allowed.ok) return new Refusal('StorageUnavailable')
    if (!allowed.value) return new Refusal('DailyLimitReached', 'Come back tomorrow, or sign in.')
    const done = await run()
    if (!done.ok) await options.giveBackAnswer(principal)
    return done
  }

  async function dictated(c: Context<AuthorizedEnv>, of: VoiceOf | Refusal) {
    if (of instanceof Refusal) return refused(c, of)
    const length = Number(c.req.header('content-length') ?? Number.NaN)
    if (!(length > 0 && length <= RECORDING_BYTES_MAX))
      return refuse(c, 'InvalidRequest', 'Say it in ten minutes at most.')
    const recording = new Uint8Array(await c.req.arrayBuffer())
    const seconds = secondsOf(recording)
    if (seconds === null) return refuse(c, 'InvalidRequest', 'Wica cannot read this recording.')
    const done = await counted(c, () => voice.dictate(of, recording, seconds))
    if (done instanceof Refusal) return refused(c, done)
    return done.ok ? c.json({ text: done.value } satisfies DictatedView) : stopped(c, done.failure)
  }

  app.get('/voice', person, async (c) => {
    const of = await draft(c)
    const has = of instanceof Refusal ? { dictates: false, reads: false } : await voice.of(of)
    return c.json(has satisfies VoiceView)
  })
  app.post('/voice/dictation', person, async (c) => dictated(c, await draft(c)))

  app.get('/conversations/:conversation/voice', person, async (c) => {
    const of = await named(c)
    if (!(of instanceof Refusal)) return c.json((await voice.of(of)) satisfies VoiceView)
    // Whoever only reads the conversation has no voice there, and learns no more than that.
    return of.error === 'Forbidden' || of.error === 'InTrash'
      ? c.json({ dictates: false, reads: false } satisfies VoiceView)
      : refused(c, of)
  })
  app.post('/conversations/:conversation/voice/dictation', person, async (c) =>
    dictated(c, await named(c)),
  )

  /** One part of a message said aloud. The header says how many parts there are. */
  app.post('/conversations/:conversation/voice/reading', person, async (c) => {
    const of = await named(c)
    if (of instanceof Refusal) return refused(c, of)
    const body: unknown = await c.req.json().catch(() => null)
    const { item, part = 0, language = '' } = (body ?? {}) as Readonly<Record<string, unknown>>
    if (typeof item !== 'string' || !Number.isInteger(part) || typeof language !== 'string')
      return refuse(c, 'InvalidRequest')
    const found = await options.itemOf(of.agent, item)
    if (found instanceof Refusal) return refused(c, found)
    const said = found === null ? null : saidIn(found)
    if (said === null) return refuse(c, 'UnknownMessage')
    const longest = await voice.longest(of)
    if (longest === null) return refuse(c, 'NoVoice')
    const parts = partsOf(spokenOf(said), longest)
    const text = parts[part as number]
    if (text === undefined) return refuse(c, 'InvalidRequest', 'This message has no more words.')
    const spoken = /^[a-z]{2,3}$/u.test(language) ? language : 'en'
    const done = await counted(c, () => voice.say(of, text, spoken))
    if (done instanceof Refusal) return refused(c, done)
    if (!done.ok) return stopped(c, done.failure)
    return new Response(done.value, {
      headers: {
        'content-type': 'audio/mpeg',
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-store',
        'x-wica-parts': String(parts.length),
      },
    })
  })

  return app
}
