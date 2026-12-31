// Calls the services (ADR 0056). The person's interface reaches a service directly. A call of an
// agent or a program is decided here: by the kind of the service, then by the permissions, then
// by the person, whose answer is kept here and holds for that one call and what it would do.

import { fieldInAll, inOthers, phraseIn, writersNamed } from './words.ts'
import { callerNamed } from './callers.ts'
import { SOURCE_LANGUAGE } from '@workers-intelligence-commons/wica-client/api'
import type { PermissionAnswer, ToolRun } from '@workers-intelligence-commons/harness'
import { isEditor, isInterface, type Principal } from '../auth/port.ts'
import {
  asPerson,
  askersIn,
  isLimitedByReading,
  isRepeated,
  readIn,
  type CountAnswer,
  type GiveBackAnswer,
  type Rights,
  type ThingAtLevel,
  union,
} from '../authz/port.ts'
import type { Placement } from '../orgs/port.ts'
import { askerOf, type Deciding, harnessAnswer } from '../permissions/port.ts'
import type { Permission } from '../permissions/port.ts'
import type { Result } from '../result.ts'
import { Known } from '../secrets/port.ts'
import {
  type Agreement,
  type Answered,
  type Caller,
  type CallKey,
  type CallOrigin,
  type CallOutcome,
  type CallRecord,
  type CallStore,
  type CallWay,
  CUT_SHORT,
  type JointChange,
  type Lasting,
  NOTHING_LASTS,
  type ManagersSettle,
  Ran,
  Refusal,
  type SecretField,
  type Service,
  type ServiceCall,
  type ServiceKind,
  type Services,
  Waiting,
  WithSecret,
} from './contract.ts'
import { listedFor, namesOfOthers, writersIn } from './whose.ts'
import { canonical, untilOf } from './schema.ts'
import { SERVICE_META } from './tools.ts'

export type ServicesDeps = {
  readonly services: readonly Service[]
  readonly calls: CallStore
  readonly rights: Pick<Rights, 'denyOwn'>
  /** Counts one answer of a model for whoever has a daily count of them. */
  readonly countAnswer: CountAnswer
  readonly giveBackAnswer?: GiveBackAnswer
  /** The answers people set (ADR 0084). */
  readonly permissions: Deciding
  /** Why the call could not run whatever was answered, so that nobody is asked; `null` for none. */
  readonly closed?: (call: {
    readonly tool: string
    readonly input: unknown
  }) => Promise<string | null>
  /**
   * The caller a kept call came from, with its rights of now, to run it as the person answers;
   * `null` when it is gone.
   */
  readonly callerOf: (record: CallRecord) => Promise<Caller | null>
  /** Whether the person agrees to what this agent of someone else asks (ADR 0082). */
  readonly approves: (principal: Principal, record: CallRecord) => Promise<boolean>
  /** Whether each of these people manages the agent `agentId` (ADR 0082). */
  readonly manage: (agentId: string, people: readonly string[]) => Promise<boolean>
  /** What `managersSettle` is for the tools an agent holds beside the services, by name. */
  readonly ofTools?: Readonly<Record<string, ManagersSettle>>
  /** Where the resource `id` is now: its owner and who it is shared with; `null` for none. */
  readonly placementOf: (
    kind: ManagedKind,
    id: string,
  ) => Promise<Result<Placement | null, { readonly _tag: string }>>
  /** Which of these things of `owner`, by `keyOf`, someone else reaches that far (ADR 0082). */
  readonly reached: (things: readonly ThingAtLevel[], owner: string) => Promise<ReadonlySet<string>>
  /** What a person is called; `null` when that cannot be read. */
  readonly nameOf: (personId: string) => Promise<string | null>
  readonly now: () => Date
  readonly newId: () => string
}

/** The kinds of resource a service manages one of, named in its input by the kind itself. */
const MANAGED = ['skill', 'connector', 'machine'] as const
export type ManagedKind = (typeof MANAGED)[number]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const unavailable = () => new Refusal('StorageUnavailable')
const refused = (refusal: Refusal): CallOutcome => ({ type: 'refused', refusal })

/**
 * The first field of `value` that its schema does not name, with its path; `null` when there is
 * none. An object whose schema leaves it open may hold any.
 */
function unknownField(schema: unknown, value: unknown): string | null {
  if (!isRecord(schema)) return null
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = unknownField(schema.items, item)
      if (found !== null) return found
    }
    return null
  }
  if (!isRecord(value) || !isRecord(schema.properties)) return null
  for (const [key, held] of Object.entries(value)) {
    if (!(key in schema.properties)) {
      if (schema.additionalProperties === false) return key
      continue
    }
    const found = unknownField(schema.properties[key], held)
    if (found !== null) return `${key}.${found}`
  }
  return null
}

/** Whether `record` is the call of `service` with `given`, whatever the order of its fields. */
const sameCall = (record: CallRecord, service: Service, given: Input) =>
  record.service === service.name && canonical(record.input) === canonical(given)

const deny = ({ error, reason }: Refusal): PermissionAnswer => ({
  answer: 'deny',
  reason: reason ?? error,
  decidedBy: 'wica',
})

/** Whether it is refused for the right alone, with nothing else said. */
const isBare = (it: Refusal | null) => it?.error === 'Forbidden' && it.reason === undefined

/** The same, for what its caller may not even see, which looks unknown. */
const isUnseen = (it: Refusal | null) =>
  isBare(it) ||
  (it !== null &&
    (it.error.startsWith('Unknown') || it.error === 'NotFound') &&
    it.reason === undefined)

/** What an agent reads when someone who asked for its turn may not reach what it called for. */
const NOT_THEIRS =
  'Someone other than your owner wrote to you in this turn and may not reach this, so it was not done. In this turn you use your own conversation, your notes, your shelf and the tools your owner gave you. Do what you can with these, then answer: say that it was not done, and that it works once someone who may reach it asks you again in a new message.'

/** The same, when only someone whose words the agent read may not. */
const readOthers = (who: string) =>
  `You read words of ${who} since your last answer, and they may not reach this, so it was not done in this turn. Do what you can without it, then answer: say that it was not done and why, and that it works once whoever asked you for it asks again in a new message. When they do, act on what you read already: reading those words again first would have it refused again.`

/** The same in the script of a check, which nobody can ask again. */
const readOthersInCheck = (who: string) =>
  `This script read words of ${who}, and they may not reach this, so it was not done, and it is refused at each run. Make this call before the one that reads those words, or return wake: true, and do it once your owner asks you for it.`

/** The same in a turn a repeating timer began, whose next one goes the same way. */
const readOthersAgain = (who: string) =>
  `You read words of ${who} in this turn, and they may not reach this, so it was not done, and it is refused each time this timer fires and you go in this order. At its next time, make this call before the one that reads those words. Answer now: say what was not done and why, and that you make this call first from the next time on.`

/** The caller, asked by `person` as well as by whoever asked it. */
const askedToo = (caller: Caller, person: string): Caller =>
  caller.principal.kind === 'agent'
    ? {
        ...caller,
        principal: { ...caller.principal, askedBy: union(askersIn(caller.principal), [person]) },
      }
    : caller

/** A call of an agent or a program, as its service sees it. */
const callOf = (
  { caller, principal, callId, asked }: Caller,
  way: CallWay | undefined,
  origin: CallOrigin = {},
): ServiceCall => ({
  principal,
  person: principal.personId,
  trust: asked.trust,
  askedBy: askersIn(principal),
  ...(callerNamed(caller)?.kind === 'check' ? { inCheck: true } : {}),
  ...origin,
  ...(way ? { from: { conversationId: asked.conversationId, callId, way } } : {}),
})

/**
 * Whether the person alone answers a call, with a button: no sentence, editor or manager does.
 * Without an input, whether some call of the service is so.
 */
const byThemself = ({ kind, personal, makesSecret }: Service, input?: Input): boolean =>
  kind === 'erases' ||
  makesSecret === true ||
  (typeof personal === 'function' && input !== undefined ? personal(input) : personal !== undefined)

/**
 * Whether a call concerns other people than `person`, or administers: what its service declares, the
 * owner it asks for, and where what it would manage is now.
 */
async function concernsOthers(
  service: Service,
  person: string,
  input: Input,
  placementOf: ServicesDeps['placementOf'],
): Promise<boolean | null> {
  if (service.administers === true) return true
  const { owner } = input
  if (isRecord(owner) && (owner.kind !== 'person' || (owner.id ?? person) !== person)) return true
  const managed = MANAGED.find((kind) => service.right === `${kind}.manage`)
  const id = managed && input[managed]
  if (managed === undefined || typeof id !== 'string') return false
  const found = await placementOf(managed, id)
  if (!found.ok) return null
  if (found.value === null) return false
  const { owner: holder, visibility } = found.value
  return !(holder.kind === 'person' && holder.personId === person && visibility.level === 'private')
}

/** Why no rule lets an agent call a service of this kind; `null` when one may. */
const never = (kind: ServiceKind): string | null =>
  kind === 'permission'
    ? 'An agent does not change a permission. Propose the change to the person instead.'
    : kind === 'answer'
      ? 'Only the person answers this, in Wica.'
      : null

/**
 * `result` without any value the person gave this call as a secret: whatever a service says, what
 * is kept of it and what its caller reads never repeat one (ADR 0013).
 */
function unspoken(result: unknown, secrets: Readonly<Record<string, string>> = {}): unknown {
  const known = Known.of(Object.values(secrets))
  if (result instanceof Refusal)
    return new Refusal(
      result.error,
      result.reason === undefined ? undefined : known.text(result.reason),
    )
  if (result instanceof Ran) return new Ran(known.value(result.tool))
  if (result instanceof WithSecret) return new WithSecret(known.value(result.shown), result.secret)
  if (result instanceof Waiting)
    return new Waiting(known.value(result.wait), result.state, result.value)
  return known.value(result)
}

/** The input a call runs with: its own, with what the person changed as they agreed to it. */
const amended = (service: Service, given: Input, state: unknown): Input =>
  service.amends !== undefined && isRecord(state) && isRecord(state.changes)
    ? { ...given, ...state.changes }
    : given

/** What a call keeps of how the person agreed to it, for a service that lets them change it. */
const stateOf = (
  service: Service | undefined,
  { changes, agreed }: { readonly changes?: Input; readonly agreed?: Agreement },
) =>
  service?.amends === undefined || (changes === undefined && agreed === undefined)
    ? {}
    : { state: { ...(changes ? { changes } : {}), ...(agreed ? { agreed } : {}) } }

/** Whether the person may change `input` so: only the fields the service names, as it takes them. */
const mayAmend = (service: Service | undefined, input: unknown, changes: Input): boolean =>
  service?.amends !== undefined &&
  Object.keys(changes).every((field) => service.amends?.fields.includes(field)) &&
  service.amends.takes({ ...(isRecord(input) ? input : {}), ...changes })

/** The kept result of a call, which a repeated call reads again. */
type Kept =
  | { readonly value: unknown; readonly readFrom?: readonly string[] }
  | { readonly ran: ToolRun }
  | { readonly refused: Pick<Refusal, 'error' | 'reason'> }

const outcomeOf = (kept: Kept): CallOutcome =>
  'refused' in kept
    ? refused(new Refusal(kept.refused.error, kept.refused.reason))
    : 'ran' in kept
      ? { type: 'ran', tool: kept.ran }
      : { type: 'done', value: kept.value, ...(kept.readFrom ? { readFrom: kept.readFrom } : {}) }

/** `readFrom`, where there is anyone. */
const readFromIn = (readFrom: ReadonlySet<string>) =>
  readFrom.size === 0 ? {} : { readFrom: [...readFrom] }

/** The two answers of a call that a change goes with, in every language. */
const jointInAll = ({ words: { both, alone } }: JointChange) => ({
  both: phraseIn(SOURCE_LANGUAGE, both),
  alone: phraseIn(SOURCE_LANGUAGE, alone),
  bothIn: inOthers((language) => phraseIn(language, both)),
  aloneIn: inOthers((language) => phraseIn(language, alone)),
})

/** The fields of the service that hold a secret, for this call. */
const fieldsOf = async (
  service: Service,
  call: ServiceCall,
  input: Input,
): Promise<readonly SecretField[]> =>
  (typeof service.secrets === 'function'
    ? await service.secrets(call, input)
    : (service.secrets ?? [])
  ).map(fieldInAll)

export function createServices({
  services,
  calls,
  rights,
  countAnswer,
  giveBackAnswer,
  permissions,
  closed,
  callerOf,
  approves,
  manage,
  ofTools = {},
  placementOf,
  reached,
  nameOf,
  now,
  newId,
}: ServicesDeps): Services {
  const all = new Map(services.map((service) => [service.name, service]))
  if (all.size !== services.length) throw new Error('two services have the same name')

  /** Who must agree to a call in a turn someone else asked for, whatever the answers say (ADR 0082). */
  async function settledBy(
    { principal }: Caller,
    service: Service,
    call: ServiceCall,
    input: Input,
  ): Promise<'owner' | 'managers' | null> {
    const askers = askersIn(principal)
    if (principal.kind !== 'agent' || askers.length === 0) return null
    if (service.ownerSettles?.(input) === true) return 'owner'
    const settles =
      service.managersSettle ?? (all.has(service.name) ? undefined : ofTools[service.name])
    if (settles === undefined || !(await settles(call, input))) return null
    return (await manage(principal.agentId, askers)) ? null : 'managers'
  }

  /**
   * A call as its service sees it, and who must agree to it. One that waits so goes with the owner's
   * own rights, whoever asked for it, since it runs only once they agree.
   */
  async function settled(
    caller: Caller,
    service: Service,
    input: Input,
    way?: CallWay,
    origin?: CallOrigin,
  ) {
    const call = callOf(caller, way, origin)
    const by = await settledBy(caller, service, call, input)
    if (by === null || call.principal.kind !== 'agent') return { call, by }
    return { call: { ...call, principal: { ...call.principal, askedBy: [] } }, by }
  }

  /** `null` when the caller has the right the service needs, or the refusal. */
  const unfit = async (service: Service, call: ServiceCall, input: Input) => {
    const refusedTo = async (principal: Principal) =>
      typeof service.right === 'function'
        ? service.right({ ...call, principal }, input)
        : rights.denyOwn(principal, service.right)
    const { principal } = call
    const refusal = await refusedTo(principal)
    // Whoever talks to the agent does not learn that what they may not see is there. Words that were
    // only read ask for nothing, so there the agent learns what kept it from doing it.
    const isKept = isLimitedByReading(principal) ? isUnseen : isBare
    if (principal.kind !== 'agent' || !isKept(refusal)) return refusal
    const askers = askersIn(principal)
    // What the agent may not do for its owner either is not refused because of anyone.
    if (askers.length === 0 || isKept(await refusedTo({ ...principal, askedBy: [] })))
      return refusal
    const each = await Promise.all(
      askers.map(async (id) => isKept(await refusedTo({ ...principal, askedBy: [id] }))),
    )
    const kept = askers.filter((_, i) => each[i])
    if (kept.length === 0 || !kept.every((id) => readIn(principal).includes(id)))
      return new Refusal('Forbidden', NOT_THEIRS)
    const who = await writersNamed(kept, nameOf)
    return new Refusal(
      'Forbidden',
      (call.inCheck ? readOthersInCheck : isRepeated(principal) ? readOthersAgain : readOthers)(
        who,
      ),
    )
  }

  /**
   * What the service gave, as its caller reads it: an agent reads the names others chose cut, and
   * whoever else wrote what it reads joins `readFrom`.
   */
  const readBy = async (
    { principal }: ServiceCall,
    done: unknown,
    readFrom: Set<string>,
  ): Promise<unknown> => {
    if (principal.kind !== 'agent') return done
    if (done instanceof Refusal || done instanceof Waiting || done instanceof Ran) return done
    const cut = (given: unknown) => {
      const value = listedFor(given, principal.personId)
      for (const id of writersIn(value, principal.personId)) readFrom.add(id)
      return namesOfOthers(value, principal.personId, reached)
    }
    return done instanceof WithSecret
      ? new WithSecret(await cut(done.shown), done.secret)
      : cut(done)
  }

  /**
   * Does what the service does, for a caller who has the right it needs. An answer of a model is
   * counted before, so that several at once cannot pass the limit, and given back when the service
   * refuses. What the storage failed at may have called one already: it stays counted.
   */
  const perform = async (
    service: Service,
    call: ServiceCall,
    input: Input,
    /** Whom `readBy` adds to. */
    readFrom = new Set<string>(),
  ): Promise<unknown> => {
    const refusal = await unfit(service, call, input)
    if (refusal) return refusal
    const { modelAnswers = false } = service
    const answers =
      typeof modelAnswers === 'function' ? await modelAnswers(call, input) : modelAnswers
    if (!answers) return readBy(call, await service.run(call, input), readFrom)
    const counted = await countAnswer(call.principal)
    if (!counted.ok) return unavailable()
    if (!counted.value) return new Refusal('DailyLimitReached', 'Come back tomorrow, or sign in.')
    const done = await readBy(call, await service.run(call, input), readFrom)
    if (done instanceof Refusal && done.error !== 'StorageUnavailable')
      await giveBackAnswer?.(call.principal)
    return done
  }

  /** What the permissions and the kind of the service say of a call, before the person is asked. */
  async function ruled(
    caller: Caller,
    service: Service,
    input: Input,
    way?: CallWay,
    also: readonly Permission[] = [],
  ): Promise<PermissionAnswer | Refusal> {
    const refusedAlways = never(service.kind)
    if (refusedAlways !== null) return { answer: 'deny', reason: refusedAlways, decidedBy: 'wica' }
    const { call, by } = await settled(caller, service, input, way)
    const refusal = await unfit(service, call, input)
    if (refusal) return refusal
    const gives = (await service.gives?.(call, input)) ?? null
    if (gives instanceof Refusal) return gives
    if (gives !== null) return { answer: 'deny', reason: gives, decidedBy: 'wica' }
    const shut = (await closed?.({ tool: service.name, input })) ?? null
    if (shut !== null) return { answer: 'deny', reason: shut, decidedBy: 'wica' }
    const goesAhead =
      service.kind === 'read' ||
      service.kind === 'own' ||
      (service.kind === 'change' && (await service.own?.(call, input)) === true)
    const decided = await permissions.decide(
      askerOf(call.principal, caller.asked.organizationId),
      { tool: service.name, input, meta: { ...SERVICE_META, ...service.ruled?.meta } },
      goesAhead ? 'yolo' : 'ask',
      also,
    )
    if (!decided.ok) return unavailable()
    const answer = harnessAnswer(decided.value)
    // What erases for ever asks whatever was answered, and so does the making of a new agent.
    return answer.answer === 'allow' &&
      (by !== null || service.kind === 'erases' || (await service.asks?.(call)))
      ? { answer: 'pending', decidedBy: 'wica' }
      : answer
  }

  /** The service, the input an agent may send it and the secrets it asks for, or the refusal. */
  async function read(
    caller: Pick<Caller, 'principal'>,
    named: string | Service,
    input: unknown,
  ): Promise<{ service: Service; given: Input; fields: readonly SecretField[] } | Refusal> {
    const service = typeof named === 'string' ? all.get(named) : named
    if (!service) return new Refusal('InvalidRequest', `Wica has no tool ${String(named)}.`)
    const given = input ?? {}
    if (!isRecord(given)) return new Refusal('InvalidRequest')
    // What a service does not take would be neither read nor said to the person.
    const unknown = unknownField(service.input, given)
    if (unknown !== null)
      return new Refusal('InvalidRequest', `${service.name} takes no field ${unknown}.`)
    const { principal } = caller
    const fields = await fieldsOf(service, { principal, person: principal.personId }, given)
    const secret = fields.find((field) => field.name in given)
    if (secret)
      return new Refusal(
        'InvalidRequest',
        `Leave out ${secret.name}: the person gives it in a field Wica shows them.`,
      )
    return { service, given, fields }
  }

  /** The lasting answers of the person that would hold for the next call like this one (ADR 0096). */
  async function lastingOf(caller: Caller, service: Service, given: Input): Promise<Lasting> {
    const { personId } = caller.principal
    // A program has its own answers, which its key or its settings show.
    if (caller.principal.kind !== 'agent') return NOTHING_LASTS
    // What erases for good is answered one call at a time (ADR 0084).
    if (service.kind === 'erases') return NOTHING_LASTS
    const on = await permissions.targetOf(personId, {
      tool: service.name,
      input: given,
      meta: { ...SERVICE_META, ...service.ruled?.meta },
    })
    if (!on.ok) return NOTHING_LASTS
    const holds = async (answer: 'yolo' | 'no') => {
      const then = await ruled(caller, service, given, undefined, [
        { level: { kind: 'person', personId }, on: on.value, answer },
      ])
      return !(then instanceof Refusal) && then.answer === (answer === 'yolo' ? 'allow' : 'deny')
    }
    // What someone else asked for is agreed to one call at a time (ADR 0082).
    const yolo = askersIn(caller.principal).length === 0 && (await holds('yolo'))
    return { yolo: yolo ? on.value : null, no: (await holds('no')) ? on.value : null }
  }

  /** A new call of `caller`, as it is kept. */
  function opened(
    caller: Caller,
    service: Service,
    given: Input,
    fields: readonly SecretField[],
    status: 'waiting' | 'allowed',
    joint: JointChange | null = null,
    /** Whether a YOLO of the person would spare them the next call like it. */
    lasting = false,
  ): CallRecord {
    const at = now()
    return {
      caller: caller.caller,
      callId: caller.callId,
      person: caller.principal.personId,
      rights: caller.principal.kind === 'person' ? caller.principal.rights : null,
      askedBy: askersIn(caller.principal),
      service: service.name,
      input: given,
      status,
      wait:
        status === 'allowed'
          ? null
          : fields.length > 0
            ? { for: 'secret', fields }
            : {
                for: 'agreement',
                ...(joint
                  ? { joint: jointInAll(joint) }
                  : lasting
                    ? { lasting: true as const }
                    : {}),
              },
      state: null,
      joint: false,
      reason: null,
      result: null,
      createdAt: at,
      updatedAt: at,
    }
  }

  /** Makes the change of permission the person accepted with the call, once the call has acted. */
  async function withJoint(
    caller: Caller,
    service: Service,
    given: Input,
    result: unknown,
  ): Promise<unknown> {
    if (!isRecord(result) || result instanceof Refusal || result instanceof Waiting) return result
    const change = await service.joint?.(callOf(caller, undefined), given)
    // Its limits were lifted meanwhile: there is nothing left to give.
    if (!change) return result
    const person = asPerson(caller.principal.personId)
    const made = await asPersonDoes(person, change.service, change.input(result))
    return made instanceof Refusal
      ? { ...result, given: false, notGiven: made.reason ?? made.error }
      : { ...result, given: true }
  }

  /** Runs a call already kept as running, and keeps how it ended, but for the secret it made. */
  async function run(
    caller: Caller,
    service: Service,
    sent: Input,
    {
      state,
      secrets,
      way,
      origin,
      joint = false,
    }: {
      readonly state: unknown
      readonly joint?: boolean
      readonly secrets?: Readonly<Record<string, string>>
      readonly way?: CallWay | undefined
      readonly origin?: CallOrigin | undefined
    },
  ): Promise<{ readonly outcome: CallOutcome; readonly secret?: unknown }> {
    const given = amended(service, sent, state)
    const { call } = await settled(caller, service, given, way, origin)
    const readFrom = new Set<string>()
    const done = await perform(
      service,
      {
        ...call,
        ...(state === null || state === undefined ? {} : { state }),
        ...(secrets ? { secrets } : {}),
      },
      given,
      readFrom,
    )
    const acted = joint ? await withJoint(caller, service, given, done) : done
    const result = unspoken(acted, secrets)
    if (result instanceof Waiting) {
      const paused = await calls.move(
        caller,
        ['running'],
        { status: 'waiting', wait: result.wait, state: result.state },
        now(),
      )
      return {
        outcome:
          paused.ok && paused.value
            ? { type: 'waiting', wait: result.wait }
            : refused(unavailable()),
      }
    }
    // A tool that asks the person runs again, under the same call, with their answer.
    if (result instanceof Ran && result.tool.type === 'question') {
      const asked = await calls.move(caller, ['running'], { status: 'allowed' }, now())
      return {
        outcome: asked.ok ? { type: 'ran', tool: result.tool } : refused(unavailable()),
      }
    }
    const kept: Kept =
      result instanceof Ran
        ? { ran: result.tool }
        : result instanceof Refusal
          ? {
              refused: { error: result.error, ...(result.reason ? { reason: result.reason } : {}) },
            }
          : {
              value: (result instanceof WithSecret ? result.shown : result) ?? null,
              ...readFromIn(readFrom),
            }
    // A result that could not be kept is still the call's: a repeat then finds it cut short, and
    // never acts twice.
    await calls.move(
      caller,
      ['running'],
      { status: 'done', wait: null, state: null, result: kept },
      now(),
    )
    return {
      outcome: outcomeOf(kept),
      ...(result instanceof WithSecret ? { secret: result.secret } : {}),
    }
  }

  /** Goes on with a call that is kept, from where it stands. */
  async function goOn(
    caller: Caller,
    service: Service,
    given: Input,
    record: CallRecord,
    way?: CallWay,
  ): Promise<CallOutcome> {
    switch (record.status) {
      case 'done':
        return outcomeOf(record.result as Kept)
      case 'denied':
        return refused(new Refusal('Forbidden', record.reason ?? 'The person refused this call.'))
      case 'running':
        return refused(new Refusal('StorageUnavailable', CUT_SHORT))
      case 'waiting':
        if (record.wait?.for !== 'sign-in' && record.wait?.for !== 'model-sign-in')
          return { type: 'waiting', wait: record.wait! }
        break
      case 'allowed':
        break
    }
    // The rules may have become stricter since the person answered.
    const answer = await ruled(caller, service, given, way)
    if (answer instanceof Refusal) return refused(answer)
    if (answer.answer === 'deny') return refused(new Refusal('Forbidden', answer.reason))
    const started = await calls.move(
      caller,
      [record.status],
      { status: 'running', wait: null },
      now(),
    )
    if (!started.ok) return refused(unavailable())
    if (started.value)
      return (
        await run(caller, service, given, {
          state: started.value.state,
          joint: started.value.joint,
          way,
        })
      ).outcome
    const current = await calls.get(caller)
    return current.ok && current.value && current.value.status !== record.status
      ? goOn(caller, service, given, current.value, way)
      : refused(unavailable())
  }

  /** The kept call of `caller`, when it is this one; `null` when none is kept. */
  async function keptCall(
    caller: CallKey,
    service: Service,
    given: Input,
  ): Promise<CallRecord | null | Refusal> {
    const found = await calls.get(caller)
    if (!found.ok) return unavailable()
    if (found.value === null || sameCall(found.value, service, given)) return found.value
    return new Refusal('InvalidRequest', 'This identifier already names another call.')
  }

  const byHand = (principal: Principal, name: string): boolean =>
    isInterface(principal) || (isEditor(principal) && all.get(name)?.inEditor === true)

  /**
   * Why the person cannot answer this from an editor: a lasting permission, a secret, what always
   * needs the person and what concerns other people are only for Wica's interface, so an editor
   * answers for one call that is none of them.
   */
  async function beyondEditor(record: CallRecord): Promise<Refusal | null> {
    const { wait, person } = record
    const input = isRecord(record.input) ? record.input : {}
    const service = all.get(record.service)
    const oneCall = wait === null || wait.for === 'agreement'
    if (!oneCall || !service || byThemself(service, input))
      return new Refusal('Forbidden', 'Answer this one in Wica.')
    const others = await concernsOthers(service, person, input, placementOf)
    if (others === null) return unavailable()
    return others ? new Refusal('Forbidden', 'Answer this one in Wica.') : null
  }

  /**
   * Why someone who manages an agent cannot answer this for its owner (ADR 0082): they agree to one
   * call, which touches that agent alone or what they could do by themself. What gives a permission,
   * takes a secret or always asks is the owner's alone.
   */
  async function onlyOwners(record: CallRecord, person: string): Promise<Refusal | null> {
    const { wait, service: name } = record
    const service = all.get(name)
    const input = isRecord(record.input) ? record.input : {}
    const caller = await callerOf(record)
    const one =
      wait?.for === 'agreement' &&
      wait.joint === undefined &&
      service !== undefined &&
      service.administers !== true &&
      service.agrees === undefined &&
      !byThemself(service) &&
      caller !== null
    const ownersAlone = new Refusal('Forbidden', 'Only its owner answers this one.')
    if (!one) return ownersAlone
    const { call, by } = await settled(askedToo(caller, person), service, input)
    return by === 'owner' || (await unfit(service, call, input)) !== null ? ownersAlone : null
  }

  /** The waiting call of the person of `principal`, whom no program answers for. */
  async function theirs(principal: Principal, key: CallKey): Promise<CallRecord | Refusal> {
    if (!isInterface(principal) && !isEditor(principal))
      return new Refusal('Forbidden', never('answer') ?? undefined)
    const found = await calls.get(key)
    if (!found.ok) return unavailable()
    if (found.value === null) return new Refusal('UnknownRequest')
    if (found.value.person !== principal.personId) {
      if (!(await approves(principal, found.value))) return new Refusal('UnknownRequest')
      const own = await onlyOwners(found.value, principal.personId)
      if (own) return own
    }
    return (isEditor(principal) ? await beyondEditor(found.value) : null) ?? found.value
  }

  /** Does what the person asks from the interface, under their own rights. */
  async function asPersonDoes(
    principal: Principal,
    name: string,
    input: unknown,
    from: CallOrigin & Pick<ServiceCall, 'proposedBy'> = {},
  ): Promise<unknown> {
    if (!byHand(principal, name)) return new Refusal('Forbidden')
    const service = all.get(name)
    if (!service) return new Refusal('InvalidRequest')
    const given = isRecord(input) ? input : {}
    const fields = await fieldsOf(service, { principal, person: principal.personId }, given)
    const secrets = Object.fromEntries(
      fields.flatMap(({ name: field }) =>
        typeof given[field] === 'string' ? [[field, given[field]]] : [],
      ),
    ) as Record<string, string>
    const said = Object.fromEntries(
      Object.entries(given).filter(([key]) => !fields.some((field) => field.name === key)),
    )
    // A field misspelt in what is allowed, or for whom, would let through more than was meant.
    const unknown = service.kind === 'permission' ? unknownField(service.input, said) : null
    if (unknown !== null) return new Refusal('InvalidRequest', `There is no field ${unknown} here.`)
    return perform(
      service,
      {
        principal,
        person: principal.personId,
        ...from,
        ...(Object.keys(secrets).length > 0 ? { secrets } : {}),
      },
      said,
    )
  }

  /**
   * Makes the change of permission the person accepts, under their own rights. One that cannot be
   * made tells them why, and goes on waiting, unless what it proposes changed since.
   */
  async function accept(
    principal: Principal,
    record: CallRecord,
    secrets: Readonly<Record<string, string>>,
    origin: CallOrigin | undefined,
  ): Promise<Answered | Refusal> {
    const { tool, input } = record.input as { readonly tool: string; readonly input?: Input }
    const proposer = await callerOf(record)
    if (proposer === null) return new Refusal('UnknownRequest')
    const started = await calls.move(record, ['waiting'], { status: 'running' }, now())
    if (!started.ok) return unavailable()
    if (!started.value) return new Refusal('UnknownRequest')
    const from = { ...origin, proposedBy: proposer.principal }
    const result = await asPersonDoes(principal, tool, { ...input, ...secrets }, from)
    if (result instanceof Refusal) {
      // What was proposed is not there any more, so no answer could ever make it: it ends as a
      // refusal does, and whoever proposed it reads what to propose instead.
      const over = result.error === 'ProposalEnded'
      await calls.move(
        record,
        ['running'],
        over
          ? { status: 'denied', wait: null, state: null, reason: result.reason ?? result.error }
          : { status: 'waiting' },
        now(),
      )
      return result
    }
    const kept: Kept = { value: { accepted: true } }
    await calls.move(record, ['running'], { status: 'done', wait: null, result: kept }, now())
    return result instanceof WithSecret ? { secret: result.secret } : {}
  }

  /** Runs a waiting call as the person answers it, and gives them the secret it made. */
  async function runNow(
    record: CallRecord,
    origin: CallOrigin | undefined,
    secrets?: Readonly<Record<string, string>>,
  ): Promise<Answered | Refusal> {
    const service = all.get(record.service)
    const caller = service ? await callerOf(record) : null
    if (!service || !caller) return new Refusal('UnknownRequest')
    const given = record.input as Input
    const answer = await ruled(caller, service, given)
    if (answer instanceof Refusal) return answer
    if (answer.answer === 'deny') return new Refusal('Forbidden', answer.reason)
    const started = await calls.move(caller, ['waiting'], { status: 'running', wait: null }, now())
    if (!started.ok) return unavailable()
    if (!started.value) return new Refusal('UnknownRequest')
    const { outcome, ...answered } = await run(caller, service, given, {
      state: started.value.state,
      joint: started.value.joint,
      origin,
      ...(secrets ? { secrets } : {}),
    })
    return outcome.type === 'refused' ? outcome.refusal : answered
  }

  const self: Services = {
    all,
    byHand,

    async byPerson(principal, name, input, from) {
      const result = await asPersonDoes(principal, name, input, from)
      return result instanceof WithSecret ? result.secret : result
    },

    async proposal(person, name, input, proposedBy) {
      const service = all.get(name)
      if (!service?.says || (service.kind !== 'permission' && !service.gives))
        return new Refusal(
          'InvalidRequest',
          `${name} is not a change of permission that can be proposed.`,
        )
      const principal = asPerson(person)
      const found = await read({ principal }, service, input)
      if (found instanceof Refusal) return found
      const call: ServiceCall = { principal, person, ...(proposedBy ? { proposedBy } : {}) }
      if (service.kind !== 'permission') {
        const gives = await service.gives?.(call, found.given)
        if (gives instanceof Refusal) return gives
        if (!gives)
          return new Refusal('InvalidRequest', `This gives nobody an access: call ${name} itself.`)
      }
      const until = untilOf(found.given, now())
      if (until instanceof Refusal) return until
      const says =
        (await unfit(service, call, found.given)) ?? (await service.says(call, found.given))
      if (says instanceof Refusal) return says
      return {
        says: phraseIn(SOURCE_LANGUAGE, says),
        saysIn: inOthers((language) => phraseIn(language, says)),
        ...(until ? { until: until.toISOString() } : {}),
        ...(found.fields.length > 0 ? { fields: found.fields } : {}),
      }
    },

    async lasting(caller, name, input) {
      const found = await read(caller, name, input)
      if (found instanceof Refusal || found.fields.length > 0) return NOTHING_LASTS
      return lastingOf(caller, found.service, found.given)
    },

    async answerableInWords(key, changes) {
      const found = await calls.get(key)
      if (!found.ok) return false
      const record = found.value
      if (record === null) return changes === undefined
      const service = all.get(record.service)
      return (
        service !== undefined &&
        (changes === undefined || mayAmend(service, record.input, changes)) &&
        record.status === 'waiting' &&
        record.wait?.for === 'agreement' &&
        record.wait.joint === undefined &&
        !byThemself(service, isRecord(record.input) ? record.input : {}) &&
        service.agrees === undefined &&
        service.atOnce !== true
      )
    },

    async check(caller, name, input, agreed = null) {
      const found = await read(caller, name, input)
      if (found instanceof Refusal) return deny(found)
      const { service, given, fields } = found
      const answer = await ruled(caller, service, given)
      if (answer instanceof Refusal) return deny(answer)
      if (answer.answer !== 'pending') return answer
      // The call itself asks the person for the secret, which is their agreement.
      if (fields.length > 0) return { answer: 'allow', decidedBy: 'wica' }
      const joint = (await service.joint?.(callOf(caller, undefined), given)) ?? null
      // Their sentence about a new agent is their agreement, for this call alone (ADR 0074); what
      // the person must answer themselves still waits for them.
      if (
        agreed !== null &&
        joint === null &&
        (await settled(caller, service, given)).by === null &&
        !byThemself(service, given) &&
        service.agrees === undefined &&
        service.atOnce !== true
      ) {
        const kept = await calls.open({
          ...opened(caller, service, given, fields, 'allowed'),
          ...stateOf(service, { agreed }),
        })
        if (!kept.ok) return deny(unavailable())
        if (!sameCall(kept.value, service, given))
          return deny(new Refusal('InvalidRequest', 'This identifier already names another call.'))
        return { answer: 'allow', decidedBy: 'person' }
      }
      const kept = await calls.open(
        opened(
          caller,
          service,
          given,
          fields,
          'waiting',
          joint,
          joint === null && (await lastingOf(caller, service, given)).yolo !== null,
        ),
      )
      if (!kept.ok) return deny(unavailable())
      if (!sameCall(kept.value, service, given))
        return deny(new Refusal('InvalidRequest', 'This identifier already names another call.'))
      if (kept.value.status === 'denied')
        return deny(new Refusal('Forbidden', kept.value.reason ?? undefined))
      return kept.value.status === 'waiting' && kept.value.wait?.for === 'agreement'
        ? answer
        : { answer: 'allow', decidedBy: 'person' }
    },

    async call(caller, named, input, way) {
      const found = await read(caller, named, input)
      if (found instanceof Refusal) return refused(found)
      const { service, given, fields } = found
      const kept = await keptCall(caller, service, given)
      if (kept instanceof Refusal) return refused(kept)
      if (kept !== null) return goOn(caller, service, given, kept, way)
      const answer = await ruled(caller, service, given, way)
      if (answer instanceof Refusal) return refused(answer)
      if (answer.answer === 'deny') return refused(new Refusal('Forbidden', answer.reason))
      const waits = answer.answer === 'pending' || fields.length > 0
      // Reading again changes nothing, so a read that passes is not kept.
      if (service.kind === 'read' && !waits) {
        const call = callOf(caller, way)
        const readFrom = new Set<string>()
        const result = await readBy(call, await service.run(call, given), readFrom)
        if (result instanceof Ran) return { type: 'ran', tool: result.tool }
        if (result instanceof Refusal) return refused(result)
        if (result instanceof Waiting) throw new Error(`${service.name} reads, so it never waits`)
        return {
          type: 'done',
          value: result instanceof WithSecret ? result.shown : result,
          ...readFromIn(readFrom),
        }
      }
      // Going on lets one of two equal requests run; the other finds it kept.
      const joint = waits ? ((await service.joint?.(callOf(caller, way), given)) ?? null) : null
      const first = await calls.open(
        opened(
          caller,
          service,
          given,
          fields,
          waits ? 'waiting' : 'allowed',
          joint,
          waits &&
            joint === null &&
            fields.length === 0 &&
            (await lastingOf(caller, service, given)).yolo !== null,
        ),
      )
      if (!first.ok) return refused(unavailable())
      if (!sameCall(first.value, service, given))
        return refused(new Refusal('InvalidRequest', 'This identifier already names another call.'))
      return goOn(caller, service, given, first.value, way)
    },

    async callOfProgram(programOf, name, input, named) {
      let callId = named
      if (callId === undefined) {
        const { caller, principal } = programOf('')
        const found = await read({ principal }, name, input)
        const waiting = await calls.pending(caller)
        if (!waiting.ok) return { ...refused(unavailable()), callId: '' }
        callId =
          found instanceof Refusal
            ? ''
            : waiting.value.find((it) => sameCall(it, found.service, found.given))?.callId
      }
      callId ??= newId()
      return { ...(await self.call(programOf(callId), name, input)), callId }
    },

    async decide(principal, key, decision, origin) {
      const record = await theirs(principal, key)
      if (record instanceof Refusal) return record
      if (record.status !== 'waiting') return new Refusal('UnknownRequest')
      if (decision.answer === 'allow') {
        if (record.wait?.for === 'proposal')
          return accept(principal, record, decision.secrets ?? {}, origin)
        if (record.wait?.for !== 'agreement') return new Refusal('UnknownRequest')
        if (decision.joint) {
          // It changes a permission, so an editor accepts the call alone.
          if (!isInterface(principal)) return new Refusal('Forbidden', 'Answer this one in Wica.')
          if (!record.wait.joint) return new Refusal('InvalidRequest')
        }
        const service = all.get(record.service)
        if (decision.changes && !mayAmend(service, record.input, decision.changes))
          return new Refusal('InvalidRequest')
        const stale = service?.agrees?.(principal)
        if (stale) return stale
        // A secret goes to the screen of the person who agrees, and a recent sign-in is theirs, of
        // this moment: both need the call to run now rather than when its agent wakes.
        if (service?.makesSecret || service?.agrees || service?.atOnce)
          return runNow(record, origin)
      }
      const moved = await calls.move(
        key,
        ['waiting'],
        decision.answer === 'allow'
          ? {
              status: 'allowed',
              wait: null,
              joint: decision.joint === true,
              ...stateOf(all.get(record.service), decision),
            }
          : { status: 'denied', wait: null, state: null, reason: decision.reason },
        now(),
      )
      if (!moved.ok) return unavailable()
      return moved.value ? {} : new Refusal('UnknownRequest')
    },

    async give(principal, key, secrets, origin) {
      const record = await theirs(principal, key)
      if (record instanceof Refusal) return record
      return record.status === 'waiting' && record.wait?.for === 'secret'
        ? runNow(record, origin, secrets)
        : new Refusal('UnknownRequest')
    },

    async waitingFor(person) {
      const found = await calls.waiting(person)
      return found.ok ? found.value : unavailable()
    },
  }
  return self
}

type Input = Readonly<Record<string, unknown>>
