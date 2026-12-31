// The calls that wait for the person, as services of their own (ADR 0056): an agent may look at what
// waits, and only the person answers, from Wica's interface.

import {
  type Language,
  type RequestView,
  type Wait,
  waitIn,
} from '@workers-intelligence-commons/wica-client/api'
import type { Principal } from '../auth/port.ts'
import { asPerson, askersIn, isLimitedByReading, isRepeated, readIn } from '../authz/port.ts'
import type { Result } from '../result.ts'
import type { Known } from '../secrets/port.ts'
import { languageAsked } from '../texts/port.ts'
import type { CallKey, CallRecord, Decision, Service, Services } from './contract.ts'
import { Refusal, Waiting } from './contract.ts'
import { namer } from './names.ts'
import { isRecord, object, text } from './schema.ts'
import { waitingSeenBy, waitSeenBy } from './waiting.ts'
import { chosenBy, inList, writtenBy } from './whose.ts'
import { writersNamed } from './words.ts'
import { PROPOSE_TOOL } from '../permissions/port.ts'

export type RequestServicesOptions = {
  /** The services themselves, whose calls wait. */
  readonly services: () => Services
  /** Wakes the agent whose call was answered, which then gets its result. */
  readonly wake: (person: string, key: CallKey) => Promise<void>
  /** The name of the program that calls, when a program does and it is still known. */
  readonly programOf: (call: CallRecord) => Promise<string | null | Refusal>
  /** The check whose script calls, when one does and it is still there (ADR 0076). */
  readonly checkOf: (call: CallRecord) => Promise<RequestView['check'] | null | Refusal>
  /**
   * Those, besides its owner, whose words count for the call of an agent (ADR 0082): `begun` asked
   * for it, and `all` holds those whose words the agent only read too.
   */
  readonly askersOf: (
    call: CallRecord,
  ) => Promise<{ readonly all: readonly string[]; readonly begun: readonly string[] }>
  /** How the person reads them. */
  readonly askerNames: (askers: readonly string[]) => Promise<readonly string[]>
  /** What a person is called; `null` when that cannot be read. */
  readonly nameOf: (personId: string) => Promise<string | null>
  /** The values of the secrets the person may use, which Wica hides in what waits (ADR 0060). */
  readonly knownTo: (person: string) => Promise<Result<Known, { readonly _tag: string }>>
}

/** A waiting call as a list shows it: without its secrets, which the person reads by asking. */
const viewOf = (
  call: CallRecord,
  {
    program,
    check,
    askedBy,
  }: {
    program: string | null
    check: RequestView['check'] | null
    askedBy: readonly string[]
  },
  names: Readonly<Record<string, string>>,
  principal: Principal,
  known: Known,
  language: Language,
): RequestView[] =>
  call.wait === null
    ? []
    : [
        chosenBy(
          {
            caller: call.caller,
            ...(program === null ? {} : { program }),
            ...(check ? { check } : {}),
            callId: call.callId,
            service: call.service,
            input: waitingSeenBy(principal, call.input, false, (it) => known.value(it)),
            names,
            ...(askedBy.length === 0 ? {} : { askedBy }),
            wait: waitSeenBy(principal, waitIn(language, call.wait)) as Wait,
            at: call.createdAt.toISOString(),
          },
          { owner: null, fields: ['askedBy'] },
        ),
      ]

function decisionOf(value: unknown): Decision | null {
  if (!isRecord(value)) return null
  if (value.answer === 'allow') {
    const joint = value.joint === true ? ({ joint: true } as const) : {}
    if (value.secrets === undefined) return { answer: 'allow', ...joint }
    const secrets = secretsOf(value.secrets)
    return secrets === null ? null : { answer: 'allow', secrets, ...joint }
  }
  return value.answer === 'deny' && typeof value.reason === 'string'
    ? { answer: 'deny', reason: value.reason }
    : null
}

const secretsOf = (value: unknown): Readonly<Record<string, string>> | null =>
  isRecord(value) && Object.values(value).every((it) => typeof it === 'string')
    ? (value as Record<string, string>)
    : null

export function requestServices(options: RequestServicesOptions): readonly Service[] {
  return [
    {
      name: 'list_requests',
      description:
        'List what waits for the person: the calls of their agents and programs that need their agreement, a sign-in or a key. Only the person answers them. What a call holds of someone else’s words is left out: read_waiting_request gives it.',
      kind: 'read',
      right: 'conversation.see',
      input: { type: 'object', properties: {}, additionalProperties: false },
      async run({ person, principal, request }) {
        const waiting = await options.services().waitingFor(person)
        if (waiting instanceof Refusal) return waiting
        const known = await options.knownTo(person)
        if (!known.ok) return new Refusal('StorageUnavailable')
        const namesOf = namer(options.services(), asPerson(person))
        // An agent sends no request, so it reads English.
        const language = languageAsked(request?.headers.get('accept-language'))
        const requests: RequestView[] = []
        for (const call of waiting) {
          const program = await options.programOf(call)
          if (program instanceof Refusal) return program
          const check = await options.checkOf(call)
          if (check instanceof Refusal) return check
          const { all: writers, begun } = await options.askersOf(call)
          const from = { program, check, askedBy: await options.askerNames(begun) }
          const names = await namesOf(call.input)
          const views = viewOf(call, from, names, principal, known.value, language)
          requests.push(
            ...views.map((view) => inList(writtenBy(view, writers, ['input', 'note', 'why']))),
          )
        }
        return { requests }
      },
    },
    {
      name: 'read_waiting_request',
      description:
        'Read what one call that waits for the person would send, so that they judge it; nothing when it no longer waits.',
      kind: 'read',
      right: 'conversation.see',
      input: object(
        { caller: text('Who calls, as list_requests names it.'), callId: text('The call.') },
        ['caller', 'callId'],
      ),
      async run({ person, principal }, input) {
        const waiting = await options.services().waitingFor(person)
        if (waiting instanceof Refusal) return waiting
        const call = waiting.find(
          (it) => it.caller === input.caller && it.callId === input.callId && it.wait !== null,
        )
        if (!call) return { call: null }
        const found = await options.knownTo(person)
        if (!found.ok) return new Refusal('StorageUnavailable')
        const known = found.value
        const { all: writers } = await options.askersOf(call)
        return {
          call: writtenBy(
            { input: waitingSeenBy(principal, call.input, true, (it) => known.value(it)) },
            writers,
          ),
        }
      },
    },
    {
      name: PROPOSE_TOOL,
      description:
        "Propose to the person a change of permission, which no agent makes itself: a rule on tool calls, what an agent may use, the role of a person, or a program's access such as an API key. Wica shows them in plain words what would change, for whom and for how long, and you learn whether they accepted.",
      kind: 'own',
      // What it would change is said to the person in the names of their things, where whoever asked
      // for the turn reads it too (ADR 0082).
      right: async ({ principal }) => {
        if (askersIn(principal).length === 0) return null
        if (!isLimitedByReading(principal))
          return new Refusal(
            'Forbidden',
            'You propose a change only in a turn that your owner alone asks for. Answer whoever asked you: say so, and that your owner can ask you for it in a new message.',
          )
        const who = await writersNamed(readIn(principal), options.nameOf)
        if (isRepeated(principal))
          return new Refusal(
            'Forbidden',
            `You read words of ${who} in this turn, and you propose a change only in a turn that follows nobody else’s words, so it is refused each time this timer fires and you go in this order. At its next time, make this call before the one that reads those words. Answer now: say what you read, what you would propose, and that you propose it first from the next time on.`,
          )
        return new Refusal(
          'Forbidden',
          `You read words of ${who} since your last answer, and you propose a change only in a turn that follows nobody else’s words. Answer now: say what you read, what you would propose, and that it works once your owner asks you for it in a new message. When they do, propose it from what you read already: reading those words again first would have it refused again.`,
        )
      },
      input: object(
        {
          tool: text('The change, as find_wica_tools names it.'),
          input: {
            type: 'object',
            description:
              'What the change takes, as find_wica_tools described it. Give `until` when it should end by itself.',
          },
          why: text('Why you propose it, in one sentence the person reads.'),
        },
        ['tool', 'input'],
      ),
      async run({ person, principal }, input) {
        const proposed = await options
          .services()
          .proposal(person, String(input.tool), input.input ?? {}, principal)
        if (proposed instanceof Refusal) return proposed
        const why = typeof input.why === 'string' ? input.why.trim().slice(0, 500) : ''
        return new Waiting({ for: 'proposal', ...proposed, ...(why === '' ? {} : { why }) })
      },
    },
    {
      name: 'answer_request',
      description: 'Answer a call that waits for the person.',
      kind: 'answer',
      right: 'conversation.talk',
      input: {
        type: 'object',
        properties: {
          caller: { type: 'string' },
          callId: { type: 'string' },
          decision: { type: 'object' },
          secrets: { type: 'object' },
        },
        required: ['caller', 'callId'],
        additionalProperties: false,
      },
      async run({ principal, person, address, request }, input) {
        const { caller, callId } = input
        if (typeof caller !== 'string' || typeof callId !== 'string')
          return new Refusal('InvalidRequest')
        const key = { caller, callId }
        const origin = { ...(address ? { address } : {}), ...(request ? { request } : {}) }
        const decision = decisionOf(input.decision)
        const secrets = secretsOf(input.secrets)
        if (decision === null && secrets === null) return new Refusal('InvalidRequest')
        const answered =
          decision === null
            ? await options.services().give(principal, key, secrets ?? {}, origin)
            : await options.services().decide(principal, key, decision, origin)
        // A refused answer may have ended the call, such as a key the service does not take: the
        // person reads why, and the agent goes on with it. One still waiting keeps waiting.
        await options.wake(person, key)
        if (answered instanceof Refusal) return answered
        return answered.secret === undefined ? null : answered
      },
    },
  ]
}
