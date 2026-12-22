// The rules on tool calls as services (ADR 0040, 0056), at the four levels that hold some: the
// person, one agent, an organization and the instance. A rule is a permission, so an agent reads
// them and only proposes a change. One rule can be added or set aside until a moment.

import type { Agents } from '../agents/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { ownerKey } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import {
  idOf,
  type Input,
  isRecord,
  momentWords,
  object,
  oneOf,
  quoted,
  quotedAmong,
  Refusal,
  RULE_INPUT,
  RULES_INPUT,
  type Service,
  type ServiceCall,
  text,
  UNTIL_INPUT,
  untilOf,
} from '../services/port.ts'
import type { RuleStore, TimedRule } from './port.ts'
import type { Rights } from './rights.ts'

export type RuleServicesOptions = {
  readonly rights: Rights
  /** The rules of the instance and of each organization. */
  readonly rules: RuleStore
  readonly orgs: Pick<OrgStore, 'organizations'>
  /** The name of a program of the person, or `null` when they have none such. */
  /** A program of the person in words, such as `the key “Backup”`; `null` for one Wica lost. */
  readonly programSaid: (person: string, program: string) => Promise<string | null | Refusal>
  /** The rules of each person and of their agents; absent where no agent lives. */
  readonly agents?: Pick<Agents, 'permissionRules' | 'setPermissionRules' | 'setRules'>
  /** The agent a call names, once the caller may do `action` on it. */
  readonly agentOf?: (
    call: ServiceCall,
    id: unknown,
    action: 'conversation.see' | 'agent.manage',
  ) => Promise<
    | {
        readonly id: string
        readonly owner: string
        readonly title: string
        readonly rules: readonly TimedRule[]
      }
    | Refusal
  >
  /** Reads `{ rules }`; `null` when malformed. */
  readonly readRules: (body: unknown) => readonly TimedRule[] | null
  readonly now: () => Date
}

const LEVELS = ['person', 'agent', 'organization', 'instance'] as const
type LevelName = (typeof LEVELS)[number]

/** One level of rules: who may read and change it, and where it is kept. */
type Level = {
  readonly may: (call: ServiceCall, id: string, change: boolean) => Promise<Refusal | null>
  readonly read: (call: ServiceCall, id: string) => Promise<readonly TimedRule[] | Refusal>
  readonly write: (
    call: ServiceCall,
    id: string,
    rules: readonly TimedRule[],
  ) => Promise<Refusal | null>
  /** Whose calls the rules answer, as the person reads it. */
  readonly whose: (call: ServiceCall, id: string) => Promise<string | Refusal>
}

const unavailable = () => new Refusal('StorageUnavailable')
const kept = (result: Result<unknown, { readonly _tag: string }>) =>
  result.ok ? null : unavailable()

const nameWords = (name: string) => quoted(name.replaceAll('_', ' '))

/**
 * A tool as the person reads it: its name in words, with the service it comes from, since two may
 * have a tool of the same name. A pattern is shown as it is written: it matches more than words say.
 */
function toolWords(tool: string): string {
  if (tool.includes('*')) return `every tool named like ${quoted(tool)}`
  const at = tool.indexOf('__')
  return at <= 0
    ? nameWords(tool)
    : `${nameWords(tool.slice(at + 2))} of ${nameWords(tool.slice(0, at))}`
}

const ANSWERS = {
  allow: 'goes ahead without asking you',
  pending: 'asks you first',
  deny: 'is always refused',
} as const

/**
 * Everything a rule says, read from the rule itself: a field this module does not know is shown as
 * it is written, so that nothing in a rule goes unsaid.
 */
function ruleWords(rule: TimedRule): string {
  const { tool, name, answer, until, since, program: _whose, onlyAgents, ...rest } = rule
  const { reason, ...finer } = rest as { readonly reason?: string }
  const tools = tool === undefined ? [] : [tool].flat()
  const every = tools.length === 0 || tools.some((it) => /^\*+$/u.test(it))
  return [
    every ? 'every tool' : tools.map(toolWords).join(', '),
    ...(onlyAgents === true ? [' called by an agent, never by a program,'] : []),
    ...(Object.keys(finer).length === 0 ? [] : [`, only when ${JSON.stringify(finer)},`]),
    ` ${ANSWERS[answer]}`,
    ...(since === undefined ? [] : [`, from ${momentWords(since)}`]),
    ...(until === undefined ? [] : [`, until ${momentWords(until)}`]),
    ...(reason === undefined ? [] : [`, with the reason ${quoted(reason)}`]),
    ...(name === undefined ? [] : [`, under the name ${quoted(name)}`]),
  ].join('')
}

/** What a rule says, whatever the moments it holds at and the order of its fields. */
const saidBy = ({ until: _until, since: _since, ...rule }: TimedRule) =>
  JSON.stringify(Object.entries(rule).toSorted(([x], [y]) => (x < y ? -1 : 1)))
const same = (a: TimedRule, b: TimedRule) => saidBy(a) === saidBy(b)

const timeOf = (moment: string | undefined) => (moment === undefined ? null : Date.parse(moment))

/**
 * The kept rule the input names: the same one, which holds at the same moments. One set aside may be
 * named without saying so.
 */
const keptOf = (rules: readonly TimedRule[], rule: TimedRule): TimedRule | Refusal => {
  const alike = rules.filter((it) => same(it, rule) && timeOf(it.until) === timeOf(rule.until))
  return (
    alike.find((it) => timeOf(it.since) === timeOf(rule.since)) ??
    (rule.since === undefined ? alike[0] : undefined) ??
    new Refusal('InvalidRequest', 'No such rule: read the rules again.')
  )
}

/** `rule` set aside until a moment; refused when it is already set aside for longer. */
const aside = (rule: TimedRule, until: string): TimedRule | Refusal =>
  rule.since !== undefined && new Date(rule.since) >= new Date(until)
    ? new Refusal('InvalidRequest', `This rule is already set aside until ${rule.since}.`)
    : { ...rule, since: until }

/** A new rule says when it ends beside it, where its sentence and its sheet read it. */
const undated = ({ until, since }: TimedRule) =>
  until === undefined && since === undefined
    ? null
    : new Refusal('InvalidRequest', 'Give `until` beside the rule rather than in it.')

export function ruleServices(options: RuleServicesOptions): readonly Service[] {
  const { rights, agents, agentOf, now, readRules } = options

  const placedLevel = (
    ownerOf: (id: string) => string,
    may: Level['may'],
    whose: Level['whose'],
  ): Level => ({
    may,
    whose,
    async read(_call, id) {
      const found = await options.rules.rules(ownerOf(id))
      return found.ok ? found.value : unavailable()
    },
    write: async (_call, id, rules) =>
      kept(await options.rules.setRules(ownerOf(id), rules, now())),
  })

  const levels: Partial<Record<LevelName, Level>> = {
    instance: placedLevel(
      () => ownerKey({ kind: 'instance' }),
      ({ principal }) => rights.deny(principal, 'instance.administer', { kind: 'instance' }),
      async () => 'everyone on this Wica',
    ),
    organization: placedLevel(
      (organizationId) => ownerKey({ kind: 'organization', organizationId }),
      ({ principal }, id, change) =>
        rights.deny(principal, change ? 'organization.administer' : 'organization.see', {
          kind: 'organization',
          id,
        }),
      async (_call, id) => {
        const listed = await options.orgs.organizations()
        if (!listed.ok) return unavailable()
        const found = listed.value.find((it) => it.id === id)
        return found === undefined
          ? new Refusal('UnknownOrganization')
          : `everyone in ${quotedAmong(found, listed.value)}`
      },
    ),
    ...(agents && agentOf
      ? {
          person: {
            may: ({ principal }) => rights.denyOwn(principal, 'settings.manage'),
            async read({ person }) {
              const found = await agents.permissionRules(person)
              return found.ok ? found.value : unavailable()
            },
            write: async ({ person }, _id, rules) =>
              kept(await agents.setPermissionRules(person, rules)),
            whose: async () => 'all your Wicamarades',
          } satisfies Level,
          agent: {
            async may(call, id, change) {
              const agent = await agentOf(call, id, change ? 'agent.manage' : 'conversation.see')
              return agent instanceof Refusal ? agent : null
            },
            async read(call, id) {
              const agent = await agentOf(call, id, 'conversation.see')
              return agent instanceof Refusal ? agent : agent.rules
            },
            async write(call, id, rules) {
              const agent = await agentOf(call, id, 'agent.manage')
              if (agent instanceof Refusal) return agent
              return kept(await agents.setRules(agent.owner, agent.id, rules))
            },
            async whose(call, id) {
              const agent = await agentOf(call, id, 'conversation.see')
              return agent instanceof Refusal ? agent : quoted(agent.title)
            },
          } satisfies Level,
        }
      : {}),
  }

  const levelOf = (input: Input): { level: Level; id: string } | Refusal => {
    const name = (input.level ?? 'person') as LevelName
    const level = levels[name]
    if (!level) return new Refusal('InvalidRequest', 'Unknown level.')
    if (input.id !== undefined && (name === 'person' || name === 'instance'))
      return new Refusal('InvalidRequest', `The level ${name} takes no id.`)
    return { level, id: idOf(input.id) }
  }
  const right = (change: boolean) => async (call: ServiceCall, input: Input) => {
    const at = levelOf(input)
    return at instanceof Refusal ? at : at.level.may(call, at.id, change)
  }
  /** The one rule of the input, or the refusal. */
  const ruleOf = (input: Input): TimedRule | Refusal =>
    (isRecord(input.rule) ? readRules({ rules: [input.rule] })?.[0] : undefined) ??
    new Refusal('InvalidRequest', 'The rule is malformed: a rule that refuses needs a reason.')
  /**
   * Whose calls a rule of the level answers. One of a program says which, by the name Wica knows it
   * by rather than the rule's; one Wica no longer knows can only be dropped.
   */
  const whoseOf = async (
    call: ServiceCall,
    at: { readonly level: Level; readonly id: string },
    { program }: TimedRule,
    gone: boolean,
  ): Promise<string | Refusal> => {
    const whose = await at.level.whose(call, at.id)
    if (whose instanceof Refusal || program === undefined) return whose
    const name = await options.programSaid(call.person, program)
    if (name instanceof Refusal) return name
    if (name === null && !gone)
      return new Refusal('InvalidRequest', 'The person has no such program.')
    const known = name === null ? 'a program Wica no longer knows' : name
    return `${known}, among the rules for ${whose}`
  }
  /** The level, the rule and the end the input gives, with the rules of the level now. */
  const changeOf = async (call: ServiceCall, input: Input) => {
    const at = levelOf(input)
    if (at instanceof Refusal) return at
    const rule = ruleOf(input)
    if (rule instanceof Refusal) return rule
    const until = untilOf(input, now())
    if (until instanceof Refusal) return until
    const rules = await at.level.read(call, at.id)
    if (rules instanceof Refusal) return rules
    return { at, rule, until: until?.toISOString() ?? null, rules }
  }
  type RuleChange = Exclude<Awaited<ReturnType<typeof changeOf>>, Refusal>
  /** Keeps the rules of a level, but those that ended, which say nothing any more. */
  const keep = (call: ServiceCall, { at }: RuleChange, rules: readonly TimedRule[]) =>
    at.level.write(
      call,
      at.id,
      rules.filter((it) => it.until === undefined || new Date(it.until) > now()),
    )
  const LEVEL = {
    level: oneOf(
      LEVELS,
      'Whose calls: all the agents of the person (the default), one agent, an organization, or the whole Wica.',
    ),
    id: text('The id of the agent or of the organization, for these two levels.'),
  }

  return [
    {
      name: 'read_rules',
      kind: 'read',
      right: right(false),
      description:
        'Read the rules on tool calls, which say what goes ahead, what asks the person and what is refused.',
      input: object(LEVEL),
      async run(call, input) {
        const at = levelOf(input)
        if (at instanceof Refusal) return at
        const rules = await at.level.read(call, at.id)
        return rules instanceof Refusal ? rules : { rules }
      },
    },
    {
      name: 'add_rule',
      kind: 'permission',
      right: right(true),
      description:
        'Add a rule on tool calls before the others, for good or until a moment: a tool goes ahead without asking, asks the person first, or is refused.',
      input: object({ ...LEVEL, rule: RULE_INPUT, until: UNTIL_INPUT }, ['rule']),
      async says(call, input) {
        const change = await changeOf(call, input)
        if (change instanceof Refusal) return change
        const { at, rule } = change
        const whose = undated(rule) ?? (await whoseOf(call, at, rule, false))
        return whose instanceof Refusal ? whose : `For ${whose}: ${ruleWords(rule)}.`
      },
      async run(call, input) {
        const change = await changeOf(call, input)
        if (change instanceof Refusal) return change
        const { rule, until, rules } = change
        const dated = undated(rule)
        if (dated) return dated
        // A lasting rule replaces the lasting one it repeats; one that ends replaces none.
        return keep(
          call,
          change,
          until === null
            ? [rule, ...rules.filter((it) => it.until !== undefined || !same(it, rule))]
            : [{ ...rule, until }, ...rules],
        )
      },
    },
    {
      name: 'remove_rule',
      kind: 'permission',
      right: right(true),
      description:
        'Remove one rule on tool calls, or set it aside until a moment; read_rules gives the rule.',
      input: object({ ...LEVEL, rule: RULE_INPUT, until: UNTIL_INPUT }, ['rule']),
      async says(call, input) {
        const change = await changeOf(call, input)
        if (change instanceof Refusal) return change
        const { at, rule, until, rules } = change
        const held = keptOf(rules, rule)
        if (held instanceof Refusal) return held
        const set = until === null ? null : aside(held, until)
        if (set instanceof Refusal) return set
        const whose = await whoseOf(call, at, held, true)
        return whose instanceof Refusal
          ? whose
          : `Drop this rule. For ${whose}: ${ruleWords(held)}.`
      },
      async run(call, input) {
        const change = await changeOf(call, input)
        if (change instanceof Refusal) return change
        const { rule, until, rules } = change
        const held = keptOf(rules, rule)
        if (held instanceof Refusal) return held
        const set = until === null ? null : aside(held, until)
        if (set instanceof Refusal) return set
        return keep(
          call,
          change,
          rules.flatMap((it) => (it === held ? (set ? [set] : []) : [it])),
        )
      },
    },
    {
      name: 'set_rules',
      kind: 'permission',
      right: right(true),
      description: 'Replace the whole list of rules on tool calls of one level.',
      input: object({ ...LEVEL, rules: RULES_INPUT }, ['rules']),
      async says(call, input) {
        const at = levelOf(input)
        if (at instanceof Refusal) return at
        const whose = await at.level.whose(call, at.id)
        if (whose instanceof Refusal) return whose
        const rules = readRules(input)
        if (rules === null) return new Refusal('InvalidRequest')
        if (rules.length === 0) return `Remove every rule for ${whose}.`
        const each: string[] = []
        for (const rule of rules) {
          const only = rule.program === undefined ? null : await whoseOf(call, at, rule, true)
          if (only instanceof Refusal) return only
          each.push(only === null ? `${ruleWords(rule)}.` : `For ${only}: ${ruleWords(rule)}.`)
        }
        return `Keep only these rules for ${whose}, in this order. ${each.map((it, i) => `${i + 1}: ${it}`).join(' ')}`
      },
      async run(call, input) {
        const at = levelOf(input)
        if (at instanceof Refusal) return at
        const rules = readRules(input)
        return rules === null ? new Refusal('InvalidRequest') : at.level.write(call, at.id, rules)
      },
    },
  ]
}
