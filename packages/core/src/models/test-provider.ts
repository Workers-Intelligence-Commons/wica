// The Test provider (ADR 0022): models that answer with replies written in advance, so a person
// tries Wica without a key and at no cost. Each reply depends only on the request, so the same
// conversation always gets the same answers.

import {
  type AssistantPart,
  CALL_TOOL,
  RUN_SCRIPT_TOOL,
  type ModelPort,
  type ModelRequest,
  modelFromPromise,
  type PresentedTool,
  type ReasoningLevel,
  type ViewEntry,
} from '@workers-intelligence-commons/harness'
import type { ModelView } from '@workers-intelligence-commons/wica-client/api'
import { TEST_PROVIDER } from './port.ts'

/**
 * The Test models: `replies` writes text, `tools` calls a tool, and `questions` asks the person.
 * In a test mode only, `tools` calls the tool a message names as `{ "tool", "input" }`.
 */
export const TEST_MODELS = ['replies', 'tools', 'questions'] as const
export type TestModel = (typeof TEST_MODELS)[number]

const NAMES: Record<TestModel, string> = {
  replies: 'Test: replies written in advance',
  tools: 'Test: calls a tool',
  questions: 'Test: asks you a question',
}

const LEVELS: readonly ReasoningLevel[] = ['off', 'low', 'medium', 'high']
const CONTEXT_SIZE = 128_000

export const isTestModel = (id: string): id is TestModel =>
  (TEST_MODELS as readonly string[]).includes(id)

/** The Test models as the model picker lists them. */
export const testModelViews = (): ModelView[] =>
  TEST_MODELS.map((id) => ({
    id: `${TEST_PROVIDER}/${id}`,
    name: NAMES[id],
    provider: { id: TEST_PROVIDER, name: 'Test', logo: null },
    reasoningLevels: LEVELS,
    contextSize: CONTEXT_SIZE,
    access: null,
  }))

const REPLIES = [
  'This reply comes from the Test provider, which answers with texts written in advance. It costs nothing and needs no key, so you can try Wica before you connect a provider.',
  'The Test provider gives the same answers to the same conversation. Pick another model in the composer to talk to a real one.',
  'Here is a list, so you can see how one looks:\n\n- a first point;\n- a second point;\n- a last point.',
]

const QUESTION = {
  kind: 'choice',
  question: 'Which do you prefer?',
  options: [{ label: 'Tea' }, { label: 'Coffee' }],
}

/** Tools the Test provider prefers to call: they change nothing. */
const HARMLESS = ['list_timers', 'list_notes', 'search_history']
/** Tools never called as the tool of `tools`: a question waits for the person. */
const SKIPPED = new Set(['ask_user', CALL_TOOL.name])

/** The call of `run_script` that calls `tool` alone and gives back what it gave. */
const fromScript = (tool: string, input: unknown) => ({
  tool: RUN_SCRIPT_TOOL.name,
  input: {
    script: `return await functions[${JSON.stringify(tool)}](${JSON.stringify(input ?? {})})`,
  },
})

const texts = (view: readonly ViewEntry[]) => view.filter((e) => e.kind === 'text').length

const textOf = (entry: ViewEntry | undefined): string => {
  if (entry === undefined || !('output' in entry)) return ''
  return entry.output.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ')
}

/** A value of the type `s` describes. */
function sample(s: { type?: string; enum?: unknown[] }): unknown {
  if (s.enum?.length) return s.enum[0]
  if (s.type === 'number' || s.type === 'integer') return 1
  if (s.type === 'boolean') return false
  if (s.type === 'array') return []
  if (s.type === 'object') return {}
  return 'test'
}

/** An input that fills the required fields of the tool's schema. */
function sampleInput(tool: PresentedTool): Record<string, unknown> {
  const schema = tool.inputSchema as {
    properties?: Record<string, { type?: string; enum?: unknown[] }>
    required?: string[]
  }
  return Object.fromEntries(
    (schema.required ?? []).map((name) => [name, sample(schema.properties?.[name] ?? {})]),
  )
}

/**
 * The call the last message asks for, when the whole message is a JSON object
 * `{ "tool": <name>, "input": <object> }`: so a person, or a test, picks the tool `tools` calls.
 */
function askedCall(view: readonly ViewEntry[]): { tool: string; input: unknown } | null {
  const message = view.findLast((e) => e.kind === 'message' || e.kind === 'agent_message')
  if (message?.kind !== 'message' && message?.kind !== 'agent_message') return null
  const text = message.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('')
  let asked: unknown
  try {
    asked = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof asked !== 'object' || asked === null) return null
  const { tool, input } = asked as { tool?: unknown; input?: unknown }
  if (typeof tool !== 'string') return null
  return { tool, input: typeof input === 'object' && input !== null ? input : {} }
}

/**
 * The call `tools` makes: in a test mode, the one the person's message asks for; otherwise a
 * harmless tool when there is one, through `call_tool` if needed.
 */
function toolCall(
  request: ModelRequest,
  namedCalls: boolean,
): { tool: string; input: unknown } | null {
  const names = new Set(request.tools.map((t) => t.name))
  const asked = namedCalls ? askedCall(request.view) : null
  if (asked !== null) {
    if (names.has(asked.tool)) return asked
    if (names.has(CALL_TOOL.name))
      return { tool: CALL_TOOL.name, input: { name: asked.tool, input: asked.input } }
    if (names.has(RUN_SCRIPT_TOOL.name)) return fromScript(asked.tool, asked.input)
    return null
  }
  if (names.has(RUN_SCRIPT_TOOL.name)) return fromScript('list_timers', {})
  const harmless = HARMLESS.find((name) => names.has(name))
  if (harmless) return { tool: harmless, input: {} }
  if (names.has(CALL_TOOL.name)) return { tool: CALL_TOOL.name, input: { name: 'list_timers' } }
  const other = request.tools.find((t) => !SKIPPED.has(t.name))
  return other ? { tool: other.name, input: sampleInput(other) } : null
}

/**
 * The parts of the response, decided by the model and the conversation so far. `namedCalls`, set
 * only in a test mode, lets a message name the tool `tools` calls.
 */
export function testResponse(
  model: TestModel,
  request: ModelRequest,
  namedCalls = false,
): AssistantPart[] {
  const { view } = request
  const last = view.at(-1)
  const reasoning: AssistantPart[] =
    request.reasoning !== undefined && request.reasoning !== 'off'
      ? [{ type: 'reasoning', text: `The Test provider thinks at the ${request.reasoning} level.` }]
      : []
  const reply = (text: string): AssistantPart[] => [...reasoning, { type: 'text', text }]
  const answered = last?.kind === 'tool_result' || last?.kind === 'tool_outcome'
  // The call's identifier comes from the item that triggered the response, so it stays unique.
  const trigger = view.findLast((e) => 'id' in e)
  const callId = trigger && 'id' in trigger ? `test-${trigger.id}` : null

  if (model === 'tools') {
    if (answered) return reply(`The tool answered: ${textOf(last) || 'nothing'}`)
    const call = toolCall(request, namedCalls)
    if (call === null || callId === null) return reply('There is no tool to call here.')
    return [
      ...reasoning,
      { type: 'text', text: `Let me call ${call.tool}.` },
      { type: 'tool_call', callId, ...call },
    ]
  }
  if (model === 'questions') {
    if (answered) return reply(`You answered: ${textOf(last) || 'nothing'}.`)
    if (callId !== null && request.tools.some((t) => t.name === RUN_SCRIPT_TOOL.name))
      return [...reasoning, { type: 'tool_call', callId, ...fromScript('ask_user', QUESTION) }]
    if (!request.tools.some((t) => t.name === 'ask_user') || callId === null)
      return reply('There is no way to ask you a question here.')
    return [...reasoning, { type: 'tool_call', callId, tool: 'ask_user', input: QUESTION }]
  }
  return reply(REPLIES[texts(view) % REPLIES.length] as string)
}

export type TestModelOptions = {
  /** Pause before each word, so the reply streams as a model's does. Default 15. */
  readonly delayMs?: number
  /**
   * Lets a message that is exactly `{ "tool": <name>, "input": <object> }` make `tools` call that
   * tool, so a test picks it. Only a test harness sets it, through a server's test mode: a person
   * never meets it. Default false.
   */
  readonly namedCalls?: boolean
}

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    if (ms <= 0) return resolve()
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

/** A model of the Test provider. */
export function testModel(model: TestModel, options: TestModelOptions = {}): ModelPort {
  const delayMs = options.delayMs ?? 15
  return modelFromPromise({
    contextSize: CONTEXT_SIZE,
    reasoningLevels: LEVELS,
    async *stream(request, signal) {
      const parts = testResponse(model, request, options.namedCalls ?? false)
      for (const part of parts) {
        if (part.type !== 'text') continue
        for (const word of part.text.split(/(?<=\s)/u)) {
          await sleep(delayMs, signal)
          yield { type: 'text_delta', text: word }
        }
      }
      signal.throwIfAborted()
      for (const part of parts) yield { type: 'part', part }
      // No provider counted anything.
      yield { type: 'usage', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
    },
  })
}
