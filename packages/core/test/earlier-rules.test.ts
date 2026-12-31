// The rules of before ADR 0084 become permissions, and nothing may go ahead that they stopped. The
// harness still reads rules, so it says what the rules answered: it is asked here for every call
// that a list of rules drawn at random may speak of, and so are the permissions made from it.

import { expect, test } from 'bun:test'
import { decidePermission } from '@workers-intelligence-commons/harness/permissions'
import { type Answer, ANSWERS, answerTo, type PermissionTarget } from '../src/permissions/port.ts'
import { EARLIER_ALWAYS_ASKED } from '../src/platform/earlier-actions.ts'
import {
  type EarlierConnector,
  permissionsFrom,
  type ToolRule,
} from '../src/platform/earlier-rules.ts'

const now = new Date('2026-06-01T00:00:00Z')
const connectors: readonly EarlierConnector[] = [
  {
    id: 'c-notion',
    name: 'notion',
    accounts: [
      { id: 'n1', label: 'notion' },
      { id: 'n2', label: 'work' },
    ],
  },
  { id: 'c-mail', name: 'mail', accounts: [{ id: 'm1', label: 'mail' }] },
  // Someone else's of the same name, whose tools carry a part of the account's id.
  { id: 'c-far', name: 'mail', accounts: [{ id: 'Far-Away-123', label: 'mail' }] },
]

type Call = {
  readonly tool: string
  readonly on: PermissionTarget
  readonly reads: boolean
  readonly source: string
  readonly input: object
}
const connectorCall =
  (start: string, connectorId: string) =>
  (action: string): Call => ({
    tool: `${start}__${action}`,
    on: { connectorId, action },
    reads: action.startsWith('get'),
    source: 'wica-connector',
    input: { machine: 'm1' },
  })
const own = (tool: string, reads: boolean, source = 'wica'): Call => ({
  tool,
  on: { action: tool },
  reads,
  source,
  input: tool.startsWith('machines__') ? { machine: 'm1' } : {},
})
const CALLS: readonly Call[] = [
  ...['get_page', 'write_page', 'delete'].flatMap((action) => [
    connectorCall('notion', 'c-notion')(action),
    connectorCall('notion_work', 'c-notion')(action),
    connectorCall('mail', 'c-mail')(action),
    connectorCall('mail_farawa12', 'c-far')(action),
    connectorCall('mail_faraway123', 'c-far')(action),
    connectorCall('mail_faraway1', 'c-far')(action),
  ]),
  own('list_notes', true),
  own('save_note', false),
  own('rename_person', false),
  own('remove_connector', false),
  own('machines__read_file', true, 'wica-machine'),
  own('machines__run_command', false, 'wica-machine'),
]

const PATTERNS = [
  '*',
  'notion__*',
  'notion_work__*',
  'notion*',
  'mail__*',
  'mail*',
  'mail__delete',
  'notion__write_page',
  'notion__get_*',
  '*delete*',
  '*__write_page',
  'machines__*',
  'machines__run_command',
  'save_note',
  'remove_connector',
  'rename_*',
  'list_*',
  'mail_faraway1__delete',
] as const

/** The same numbers every time, so that a failure can be read again. */
function drawing(seed: number) {
  let state = seed
  const next = (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor((state / 2_147_483_648) * below)
  }
  const pick = <T>(of: readonly T[]): T => of[next(of.length)] as T
  const rule = (): ToolRule => {
    const answer = pick(['allow', 'pending', 'deny'] as const)
    const condition = pick<object>([
      {},
      {},
      {},
      {},
      { annotations: { readOnlyHint: pick([true, false]) } },
      { meta: { source: pick(['wica-connector', 'wica-machine']) } },
      { input: { machine: 'm1' } },
      { trust: 'known' },
      { until: pick(['2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z']) },
      { since: pick(['2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z']) },
    ])
    const tool = pick<object>([
      {},
      { tool: pick(PATTERNS) },
      { tool: pick(PATTERNS) },
      { tool: [pick(PATTERNS), pick(PATTERNS)] },
    ])
    return {
      answer,
      ...(answer === 'deny' ? { reason: 'No.' } : {}),
      ...condition,
      ...tool,
    } as ToolRule
  }
  return { rules: () => Array.from({ length: next(5) }, rule), next }
}

const FROM = { allow: 'yolo', pending: 'ask', deny: 'no' } as const
/** What a list answered, in the words of today; `null` when no rule of it matched. */
function answered(
  rules: readonly ToolRule[],
  call: Call,
  trust: 'direct' | 'known',
): Answer | null {
  const applying = rules
    .filter(
      ({ until, since }) => (!until || new Date(until) > now) && (!since || new Date(since) <= now),
    )
    .map(({ until: _until, since: _since, ...rule }) => ({ ...rule, name: 'a rule' }) as ToolRule)
  const given = decidePermission(
    { rules: applying, otherwise: { answer: 'pending' }, decidedBy: 'nobody' },
    {
      conversationId: 'a1',
      callId: 'c',
      tool: call.tool,
      input: call.input,
      mode: 'awaited',
      annotations: { readOnlyHint: call.reads },
      meta: { source: call.source },
      trust,
      at: now.toISOString(),
    } as never,
  )
  return given.decidedBy === 'nobody' ? null : FROM[given.answer as keyof typeof FROM]
}
const strictest = (...answers: readonly (Answer | null)[]) =>
  answers.reduce<Answer | null>(
    (a, b) => (a === null || (b !== null && ANSWERS.indexOf(b) < ANSWERS.indexOf(a)) ? b : a),
    null,
  )

test('no call goes further than the rules of the person and of the agent let it', () => {
  for (let seed = 1; seed <= 1000; seed++) {
    const drawn = drawing(seed * 7919)
    const [personal, agent] = [drawn.rules(), drawn.rules()]
    const asker = { personId: 'ada', organizationId: null }
    const theirs = permissionsFrom({
      level: { kind: 'person', personId: 'ada' },
      asker,
      rules: personal,
      connectors,
      now,
    })
    const its = permissionsFrom({
      level: { kind: 'agent', agentId: 'a1' },
      asker: { ...asker, agentId: 'a1' },
      rules: agent,
      beside: personal,
      above: theirs,
      connectors,
      now,
    })
    for (const call of CALLS)
      for (const trust of ['direct', 'known'] as const) {
        const unset: Answer = call.reads && call.source !== 'wica-connector' ? 'yolo' : 'ask'
        for (const [set, before] of [
          [theirs, answered(personal, call, trust)],
          [
            [...theirs, ...its],
            strictest(answered(personal, call, trust), answered(agent, call, trust)),
          ],
        ] as const) {
          const always = EARLIER_ALWAYS_ASKED.includes(call.tool)
          const was = before === null ? unset : always && before === 'yolo' ? 'ask' : before
          const is = answerTo(set, {}, call.on, unset).answer
          if (ANSWERS.indexOf(is) > ANSWERS.indexOf(was))
            throw new Error(
              JSON.stringify(
                { seed, call: call.tool, trust, was, is, personal, agent, set },
                null,
                1,
              ),
            )
        }
      }
  }
})

const from = (rules: readonly ToolRule[]) =>
  permissionsFrom({
    level: { kind: 'person', personId: 'ada' },
    asker: { personId: 'ada', organizationId: null },
    rules,
    connectors,
    now,
  }).map(({ on, answer }) => ({ ...on, answer }))

test('a rule on a whole Connector, one tool or everything keeps its meaning', () => {
  expect(from([{ tool: 'notion*', answer: 'allow' }])).toEqual([
    { connectorId: 'c-notion', answer: 'yolo' },
  ])
  expect(from([{ tool: 'save_note', answer: 'deny', reason: 'No.' }])).toEqual([
    { action: 'save_note', answer: 'no' },
  ])
  expect(from([{ tool: 'mail__delete', answer: 'deny', reason: 'No.' }])).toContainEqual({
    connectorId: 'c-mail',
    action: 'delete',
    answer: 'no',
  })
  const everything = from([{ tool: '*', answer: 'allow' }])
  expect(everything[0]).toEqual({ answer: 'yolo' })
  // What was asked even so is asked still.
  expect(everything.slice(1).map((it) => [it.action as string, it.answer])).toEqual(
    EARLIER_ALWAYS_ASKED.map((action) => [action, 'ask']),
  )
})

test('what let through only some calls, or only for a time, lets none through', () => {
  for (const rule of [
    { tool: 'notion__*', answer: 'allow' },
    { tool: 'save_note', trust: 'known', answer: 'allow' },
    { tool: 'save_note', until: '2027-01-01T00:00:00Z', answer: 'allow' },
    { tool: 'mail__*', answer: 'allow' },
  ] as const satisfies readonly ToolRule[])
    expect(from([rule])).toEqual([])
})
