// Reads the bodies of the API's actions: each reader returns the value, or `null` when the body
// does not have the shape the API's protocol states.

import type {
  AgentGrantsBody,
  AgentPatchBody,
  AnswerBody,
  Cap,
  ConversationPatchBody,
  DecisionBody,
  EditBody,
  NewAgentBody,
  Part,
  ReasoningLevel,
  RestoreBody,
  SendBody,
  ShownCall,
  TimerBody,
  ToolAnswerBody,
} from '@workers-intelligence-commons/wica-client/api'

import { REASONING_LEVELS, type ToolMode } from '@workers-intelligence-commons/harness'
import { isOneAddress } from '../email/port.ts'
import { parseCap } from '../quotas/port.ts'
import { type GivenNotificationSettings, MAX_TARGETS, type NewDevice } from './port.ts'

type Record_ = Record<string, unknown>

const isRecord = (value: unknown): value is Record_ =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const NAME_MAX = 200
const TEXT_MAX = 100_000

const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= NAME_MAX

const isLevelOrDefault = (value: unknown) =>
  value === 'default' || (REASONING_LEVELS as readonly unknown[]).includes(value)

const isText = (value: unknown, max = TEXT_MAX): value is string =>
  typeof value === 'string' && value.length <= max

const optional = (body: Record_, key: string, check: (value: unknown) => boolean) =>
  body[key] === undefined || check(body[key])

const isPart = (value: unknown): value is Part =>
  isRecord(value) &&
  ((value.type === 'text' && isText(value.text)) ||
    (value.type === 'file' &&
      typeof value.uri === 'string' &&
      typeof value.mediaType === 'string' &&
      typeof value.sha256 === 'string'))

const isReasoning = (value: unknown) =>
  typeof value === 'string' && REASONING_LEVELS.includes(value as ReasoningLevel)

const TOOL_MODES: readonly unknown[] = ['fixed', 'open', 'script'] satisfies ToolMode[]
const isToolMode = (value: unknown) => TOOL_MODES.includes(value)

const nullableText = (value: unknown) => value === null || isName(value)

export function readNewAgent(body: unknown): NewAgentBody | null {
  if (!isRecord(body) || !isName(body.name)) return null
  // Wica writes an agent's instructions, so a person no longer gives them (ADR 0035).
  if ('instructions' in body) return null
  if (
    !optional(body, 'model', nullableText) ||
    !optional(body, 'organizationId', nullableText) ||
    !optional(body, 'toolMode', isToolMode) ||
    !optional(body, 'connectors', isConnectorList) ||
    !optional(body, 'context', isContext) ||
    !optional(body, 'folder', (it) => it === '' || isName(it)) ||
    !GRANT_FIELDS.every((field) => optional(body, field, isGrantList))
  )
    return null
  return {
    ...grantsOf(body),
    name: body.name.trim(),
    ...(body.model === undefined ? {} : { model: body.model as string | null }),
    ...(body.organizationId === undefined
      ? {}
      : { organizationId: body.organizationId as string | null }),
    ...(body.toolMode === undefined ? {} : { toolMode: body.toolMode as ToolMode }),
    ...(body.connectors === undefined ? {} : { connectors: body.connectors as string[] }),
    ...(typeof body.context === 'string' && body.context.trim() !== ''
      ? { context: body.context.trim() }
      : {}),
    ...(typeof body.folder === 'string' && body.folder !== ''
      ? { folder: body.folder.trim() }
      : {}),
  }
}

/** The characters the context an agent is made with holds at most. */
export const CONTEXT_LIMIT = 20_000

const isContext = (value: unknown) => typeof value === 'string' && value.length <= CONTEXT_LIMIT

/** Identifiers of Connectors, at most a few hundred. */
const isConnectorList = (value: unknown) =>
  Array.isArray(value) && value.length <= 500 && value.every((v) => isName(v))

/** The kinds of resource beside Connectors a person gives an agent one by one (ADR 0040). */
const GRANT_FIELDS = ['machines', 'skills', 'models'] as const

/** Identifiers of resources an agent gets, or `null` for every one its person may use. */
const isGrantList = (value: unknown) =>
  value === null ||
  (Array.isArray(value) &&
    value.length <= 500 &&
    value.every((v) => typeof v === 'string' && v !== '' && v.length <= 300))

/** The grants a body gives, beside its Connectors. */
const grantsOf = (body: Record<string, unknown>) =>
  Object.fromEntries(
    GRANT_FIELDS.filter((field) => body[field] !== undefined).map((field) => [
      field,
      body[field] as readonly string[] | null,
    ]),
  ) as {
    machines?: readonly string[] | null
    skills?: readonly string[] | null
    models?: readonly string[] | null
  }

export function readPatch(body: unknown): AgentPatchBody | null {
  if (!isRecord(body)) return null
  if (!optional(body, 'name', isName) || !optional(body, 'stopped', (v) => typeof v === 'boolean'))
    return null
  // A level comes with the model it goes with (ADR 0065); `default` leaves it to the provider.
  if (!optional(body, 'model', isName) || !optional(body, 'reasoning', isLevelOrDefault))
    return null
  if (body.reasoning !== undefined && body.model === undefined) return null
  if (body.name === undefined && body.stopped === undefined && body.model === undefined) return null
  return {
    ...(body.name === undefined ? {} : { name: (body.name as string).trim() }),
    ...(body.stopped === undefined ? {} : { stopped: body.stopped as boolean }),
    ...(body.model === undefined
      ? {}
      : {
          model: (body.model as string).trim(),
          reasoning: (body.reasoning ?? 'default') as ReasoningLevel | 'default',
        }),
  }
}

export function readGrants(body: unknown): AgentGrantsBody | null {
  if (
    !isRecord(body) ||
    !optional(body, 'connectors', isConnectorList) ||
    !GRANT_FIELDS.every((field) => optional(body, field, isGrantList)) ||
    ['connectors', ...GRANT_FIELDS].every((field) => body[field] === undefined)
  )
    return null
  return {
    ...grantsOf(body),
    ...(body.connectors === undefined ? {} : { connectors: body.connectors as string[] }),
  }
}

/** A restore of the trash: with no body, or a new name for the agent. */
export function readRestore(body: unknown): RestoreBody | null {
  if (body === undefined || body === null) return {}
  if (!isRecord(body) || !optional(body, 'name', isName)) return null
  return body.name === undefined ? {} : { name: (body.name as string).trim() }
}

/** An action's identifier: letters, digits, `-` and `_`, as a hash in base64url or hex is. */
const isActionId = (value: unknown) => typeof value === 'string' && /^[\w-]{8,128}$/u.test(value)
/** `<provider>/<model>`, as the models of the API are named. */
const isModelName = (value: unknown) =>
  typeof value === 'string' && value.length <= 300 && /^[^/\s]+\/\S+$/u.test(value)

/** One item for each journal a room draws at most. */
const isSeen = (value: unknown) =>
  Array.isArray(value) && value.length <= 200 && value.every((it) => typeof it === 'string')

const isShown = (value: unknown): value is ShownCall =>
  isRecord(value) && 'input' in value && nullableText(value.organizationId)

const isAnswered = (value: unknown) =>
  isRecord(value) &&
  isName(value.callId) &&
  isShown(value.shown) &&
  optional(value, 'changes', isRecord)

export function readSend(body: unknown): SendBody | null {
  if (!isRecord(body) || !Array.isArray(body.parts) || body.parts.length === 0) return null
  if (!body.parts.every(isPart)) return null
  const options = readSendOptions(body)
  if (options === null || !optional(body, 'answers', isAnswered)) return null
  if (!optional(body, 'step', isName) || !optional(body, 'as', isName)) return null
  if (!optional(body, 'again', (it) => it === true) || !optional(body, 'seen', isSeen)) return null
  return {
    parts: body.parts,
    ...options,
    ...(body.answers === undefined
      ? {}
      : { answers: body.answers as NonNullable<SendBody['answers']> }),
    ...(body.step === undefined ? {} : { step: body.step as string }),
    ...(body.as === undefined ? {} : { as: body.as as string }),
    ...(body.again === undefined ? {} : { again: true as const }),
    ...(body.seen === undefined ? {} : { seen: body.seen as readonly string[] }),
  }
}

/** What a message body says besides its parts: its identifier, model and reasoning level. */
function readSendOptions(body: Record<string, unknown>): Omit<SendBody, 'parts'> | null {
  if (!optional(body, 'reasoning', isReasoning)) return null
  if (!optional(body, 'id', isActionId) || !optional(body, 'model', isModelName)) return null
  return {
    ...(body.id === undefined ? {} : { id: body.id as string }),
    ...(body.model === undefined ? {} : { model: body.model as string }),
    ...(body.reasoning === undefined ? {} : { reasoning: body.reasoning as ReasoningLevel }),
  }
}

export function readConversationPatch(body: unknown): ConversationPatchBody | null {
  if (!isRecord(body)) return null
  if (!optional(body, 'title', isName) || !optional(body, 'stopped', (v) => typeof v === 'boolean'))
    return null
  if (body.title === undefined && body.stopped === undefined) return null
  return {
    ...(body.title === undefined ? {} : { title: (body.title as string).trim() }),
    ...(body.stopped === undefined ? {} : { stopped: body.stopped as boolean }),
  }
}

/** An edited message: a message, as `readSend` reads it, and the item it replaces. */
export function readEdit(body: unknown): EditBody | null {
  if (!isRecord(body) || !isName(body.itemId)) return null
  // Without parts, the message stays as it was and its answer is made again.
  if (body.parts === undefined) {
    const options = readSendOptions(body)
    return options === null ? null : { ...options, itemId: body.itemId }
  }
  const message = readSend(body)
  return message === null ? null : { ...message, itemId: body.itemId }
}

export function readDecision(body: unknown): DecisionBody | null {
  if (!isRecord(body) || typeof body.callId !== 'string' || !isRecord(body.decision)) return null
  const { decision } = body
  if (
    decision.answer === 'allow' &&
    optional(decision, 'joint', (it) => it === true) &&
    optional(decision, 'changes', isRecord) &&
    optional(decision, 'shown', isShown)
  )
    return {
      callId: body.callId,
      decision: {
        answer: 'allow',
        ...(decision.joint === true ? { joint: true } : {}),
        ...(isRecord(decision.changes) ? { changes: decision.changes } : {}),
        ...(isShown(decision.shown) ? { shown: decision.shown } : {}),
      },
    }
  if (decision.answer === 'deny' && isText(decision.reason, 2000))
    return { callId: body.callId, decision: { answer: 'deny', reason: decision.reason } }
  return null
}

const isAnswer = (value: unknown): boolean => {
  if (!isRecord(value)) return false
  switch (value.kind) {
    case 'choice':
      return typeof value.label === 'string'
    case 'multiple':
      return Array.isArray(value.labels) && value.labels.every((l) => typeof l === 'string')
    case 'text':
      return isText(value.text)
    case 'confirm':
      return typeof value.yes === 'boolean'
    case 'form':
      return (
        isRecord(value.values) &&
        Object.values(value.values).every((v) => ['string', 'number', 'boolean'].includes(typeof v))
      )
    default:
      return false
  }
}

export function readAnswer(body: unknown): AnswerBody | null {
  if (!isRecord(body) || typeof body.callId !== 'string' || !isAnswer(body.answer)) return null
  return { callId: body.callId, answer: body.answer as AnswerBody['answer'] }
}

const isFieldValue = (value: unknown) =>
  (typeof value === 'string' && isText(value)) ||
  typeof value === 'boolean' ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  (Array.isArray(value) && value.every((v) => typeof v === 'string' && isText(v)))

/** One answer to an MCP server's request: accepted with a flat form's content, declined or dismissed. */
const isToolAnswerEntry = (value: unknown) =>
  isRecord(value) &&
  (value.action === 'decline' ||
    value.action === 'cancel' ||
    (value.action === 'accept' &&
      (value.content === undefined ||
        (isRecord(value.content) && Object.values(value.content).every(isFieldValue)))))

export function readToolAnswer(body: unknown): ToolAnswerBody | null {
  if (!isRecord(body) || typeof body.callId !== 'string' || !isRecord(body.answer)) return null
  if (!Object.values(body.answer).every(isToolAnswerEntry)) return null
  return { callId: body.callId, answer: body.answer as ToolAnswerBody['answer'] }
}

const isNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value)

export function readTimer(body: unknown): TimerBody | null {
  if (!isRecord(body) || !isText(body.note, 2000)) return null
  if (
    !optional(body, 'at', (v) => typeof v === 'string') ||
    !optional(body, 'inMinutes', isNumber) ||
    !optional(body, 'everyMinutes', isNumber)
  )
    return null
  return {
    note: body.note,
    ...(body.at === undefined ? {} : { at: body.at as string }),
    ...(body.inMinutes === undefined ? {} : { inMinutes: body.inMinutes as number }),
    ...(body.everyMinutes === undefined ? {} : { everyMinutes: body.everyMinutes as number }),
  }
}

export function readCap(body: unknown): { cap: Cap | null } | null {
  if (!isRecord(body)) return null
  if (body.cap === null) return { cap: null }
  const cap = parseCap(body.cap)
  return cap === null ? null : { cap }
}

export function readWakeLimit(body: unknown): { daily: number | null } | null {
  if (!isRecord(body)) return null
  if (body.daily === null) return { daily: null }
  return Number.isSafeInteger(body.daily) && (body.daily as number) >= 0
    ? { daily: body.daily as number }
    : null
}

const URGENCIES = ['low', 'normal', 'high']
const isUrgency = (value: unknown) => typeof value === 'string' && URGENCIES.includes(value)

/** An address Wica may post a notification to: http or https, nothing else. */
const isWebAddress = (value: unknown): boolean => {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const { protocol } = new URL(value)
  return protocol === 'https:' || protocol === 'http:'
}

const isTarget = (value: unknown): boolean => {
  if (!isRecord(value) || !isUrgency(value.minimum)) return false
  switch (value.channel) {
    case 'web-push':
      return isWebAddress(value.endpoint)
    case 'computer':
      return typeof value.endpoint === 'string'
    case 'email':
      return typeof value.address === 'string' && isOneAddress(value.address)
    case 'ntfy':
      return isWebAddress(value.server) && typeof value.topic === 'string'
    default:
      return false
  }
}

const minute = (value: unknown) =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) < 24 * 60

export function readNotificationSettings(body: unknown): GivenNotificationSettings | null {
  if (
    !isRecord(body) ||
    !Array.isArray(body.targets) ||
    body.targets.length > MAX_TARGETS ||
    !body.targets.every(isTarget)
  )
    return null
  const quiet = body.quietHours
  if (
    quiet !== null &&
    !(
      isRecord(quiet) &&
      minute(quiet.from) &&
      minute(quiet.to) &&
      typeof quiet.timeZone === 'string' &&
      (isUrgency(quiet.passes) || quiet.passes === 'nothing')
    )
  )
    return null
  return {
    targets: body.targets as GivenNotificationSettings['targets'],
    quietHours: quiet as GivenNotificationSettings['quietHours'],
  }
}

const isKey = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{16,120}$/u.test(value)

/** A device that asks for the notifications, and what the person calls it. */
export function readNotificationDevice(body: unknown): NewDevice | null {
  if (!isRecord(body)) return null
  const { endpoint, name, replaces, computer } = body
  if (typeof name !== 'string' || name.trim() === '' || name.length > 80) return null
  if (typeof computer === 'string' && computer.length <= 200)
    return { channel: 'computer', endpoint: computer, name: name.trim() }
  if (!isRecord(body.keys)) return null
  const { p256dh, auth } = body.keys
  if (typeof endpoint !== 'string' || endpoint.length > 2000 || !isWebAddress(endpoint)) return null
  if (!isKey(p256dh) || !isKey(auth)) return null
  if (replaces !== undefined && typeof replaces !== 'string') return null
  return {
    channel: 'web-push',
    endpoint,
    keys: { p256dh, auth },
    name: name.trim(),
    ...(replaces === undefined ? {} : { replaces }),
  }
}

/** A new conversation's title, empty when it takes one from its first message, and its payer. */
/** A conversation to start; `organizationId` is absent when the body names none. */
export function readNewConversation(
  body: unknown,
): { readonly title: string; readonly organizationId?: string | null } | null {
  if (body === undefined || body === null) return { title: '' }
  if (!isRecord(body) || !optional(body, 'organizationId', nullableText)) return null
  const placed =
    body.organizationId === undefined
      ? {}
      : { organizationId: body.organizationId as string | null }
  if (body.title === undefined) return { title: '', ...placed }
  return isName(body.title) ? { title: body.title.trim(), ...placed } : null
}

export function readConsent(body: unknown): { version: string } | null {
  return isRecord(body) && isName(body.version) ? { version: body.version } : null
}
