// The rules for tools of each level (ADR 0040): this Wica's, an organization's, the person's and a
// Wicamarade's. At each level the first rule that matches a tool answers; a level can only be
// stricter than the levels above it, and a tool no rule matches waits for the person.

import type { ToolRule, WicaClient } from '@workers-intelligence-commons/wica-client'
import { PROGRAM_TOOLS } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Select, TextInput } from '@workers-intelligence-commons/components'
import { useMemo, useState } from 'react'
import {
  Choice,
  Empty,
  Failure,
  Help,
  Row,
  RowItem,
  Rows,
  RowWords,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { useToolsUsed } from '../rooms/watch.tsx'
import { space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import {
  type KnownTool,
  knownTools,
  namesSomething,
  patternOf,
  patternsOf,
  patternWords,
} from './known-tools.ts'
import { momentText } from './tree.ts'
import { Confirm, Description, Fold, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'

type Answer = ToolRule['answer']

const ANSWERS: Record<Answer, string> = {
  allow: 'Allow without asking',
  pending: 'Ask me',
  deny: 'Never allow',
}

/** What a rule covers, in words, with the program it holds for when it holds for one. */
const ruleWords = (rule: ToolRule) => {
  const patterns = patternsOf(rule)
  // What the person answered when they connected a program, in the words they answered it in.
  const asked =
    rule.program !== undefined &&
    patterns.length === PROGRAM_TOOLS.length &&
    PROGRAM_TOOLS.every((tool) => patterns.includes(tool))
  const named = asked ? 'send messages and set timers' : patterns.map(patternWords).join(', ')
  if (rule.program !== undefined) return `${rule.name ?? 'A program'}: ${named}`
  // What “Always allow” added on a request covers the Wicamarades, never a connected program.
  return rule.onlyAgents === true ? `${named}, for your Wicamarades only` : named
}

/** The tools the person can name, from the services they reach and what their Wicamarades used. */
function useKnownTools(): readonly KnownTool[] {
  const connectors = useResource((client) => client.connectors())
  const used = useToolsUsed()
  return useMemo(
    () => knownTools(connectors.state === 'ready' ? connectors.value.connectors : [], used),
    [connectors, used],
  )
}

/** What a rule that names no known tool says: it may be a typing error, or a tool to come. */
const NAMES_NOTHING = 'No tool you have met has this name, so this rule may never answer.'

/**
 * What the person answers when they connect a program or create a key (ADR 0056): whether it sends
 * messages and sets timers without asking each time. Nothing is chosen ahead.
 */
export function Unasked(props: {
  readonly value: 'allow' | 'pending' | null
  readonly onChange: (value: 'allow' | 'pending') => void
  readonly disabled?: boolean
}) {
  return (
    <Choice
      label="May it send messages to your Wicamarades and set timers without asking you each time?"
      hint="You can change this later in Settings, under Tool approvals."
      options={[
        { value: 'pending', label: 'Ask me each time' },
        { value: 'allow', label: 'Without asking' },
      ]}
      {...props}
    />
  )
}

/** Where a list of rules lives: how to read it and how to replace it. */
export type RulesLevel = {
  readonly read: (client: WicaClient) => ReturnType<WicaClient['permissionRules']>
  readonly write: (
    client: WicaClient,
    rules: readonly ToolRule[],
  ) => ReturnType<WicaClient['setPermissionRules']>
  /** A key that changes when the level does, such as an organization's id. */
  readonly key?: string
}

const PERSON: RulesLevel = {
  read: (client) => client.permissionRules(),
  write: (client, rules) => client.setPermissionRules(rules),
}

/** The person's own rules. */
export function ToolApprovals() {
  return (
    <RulesEditor
      level={PERSON}
      description="Before a Wicamarade uses a tool that can change something, Wica asks you. A rule answers in your place."
    />
  )
}

/** This Wica's rules, which its administrators set for everyone. */
export function InstanceToolApprovals() {
  return (
    <RulesEditor
      level={{
        read: (client) => client.instancePermissionRules(),
        write: (client, rules) => client.setInstancePermissionRules(rules),
      }}
      description="Rules for every tool call on this Wica. They come before the rules of organizations, people and Wicamarades, which can only be stricter."
    />
  )
}

/** An organization's rules, which its admins set for the work done for it. */
export function OrganizationToolApprovals(props: { readonly organizationId: string }) {
  const { organizationId } = props
  return (
    <RulesEditor
      level={{
        read: (client) => client.organizationPermissionRules(organizationId),
        write: (client, rules) => client.setOrganizationPermissionRules(organizationId, rules),
        key: organizationId,
      }}
      description="Rules for the tool calls of conversations that work for this organization. They come after this Wica's rules and before each member's, which can only be stricter."
    />
  )
}

/** A Wicamarade's own rules, after its person's. */
export function AgentToolApprovals(props: { readonly agentId: string }) {
  const { agentId } = props
  return (
    <RulesEditor
      level={{
        read: (client) => client.agentPermissionRules(agentId),
        write: (client, rules) => client.setAgentPermissionRules(agentId, rules),
        key: agentId,
      }}
      description="Rules for this Wicamarade alone. They come after yours, and can only be stricter."
    />
  )
}

/** The rules of one level, which the person orders, adds and removes. */
export function RulesEditor(props: { readonly level: RulesLevel; readonly description: string }) {
  const { level } = props
  const known = useKnownTools()
  const client = useWicaClient()
  const rules = useResource((c) => level.read(c), level.key)
  const changes = useChanges(rules.reload)
  const save = (next: readonly ToolRule[], key?: string) =>
    changes.run(() => level.write(client, next), undefined, key)
  const remove = useConfirm(
    (target: { rules: readonly ToolRule[]; index: number }) =>
      level.write(
        client,
        target.rules.filter((_, i) => i !== target.index),
      ),
    rules.reload,
  )
  return (
    <Stack>
      <Description>{props.description}</Description>
      <Loaded resource={rules} label="Loading the tool approvals">
        {({ rules: list }) => {
          const move = (index: number, by: -1 | 1) => {
            const next = [...list]
            const [rule] = next.splice(index, 1)
            if (rule === undefined) return
            next.splice(index + by, 0, rule)
            void save(next, `${index}:${by}`)
          }
          return (
            <>
              {list.length === 0 ? (
                <Empty>
                  No rule yet. Wica asks you before every tool that can change something. Add your
                  first rule below.
                </Empty>
              ) : (
                <Rows>
                  {list.map((rule, i) => (
                    <RowItem key={i}>
                      <RowWords>
                        <WebText style={text.cue}>{ruleWords(rule)}</WebText>
                        <Help>{ANSWERS[rule.answer]}</Help>
                        {rule.until === undefined ? null : (
                          <Help>Until {momentText(rule.until)}</Help>
                        )}
                        {rule.since === undefined || new Date(rule.since) <= new Date() ? null : (
                          <Help>Set aside until {momentText(rule.since)}</Help>
                        )}
                        {patternsOf(rule).some((pattern) =>
                          namesSomething(pattern, known),
                        ) ? null : (
                          <Help>{NAMES_NOTHING}</Help>
                        )}
                      </RowWords>
                      <Row gap={space[1]}>
                        <Button
                          variant="quiet"
                          busy={changes.on(`${i}:-1`)}
                          disabled={changes.busy || i === 0}
                          onClick={() => move(i, -1)}
                          label="Move up"
                        />
                        <Button
                          variant="quiet"
                          busy={changes.on(`${i}:1`)}
                          disabled={changes.busy || i === list.length - 1}
                          onClick={() => move(i, 1)}
                          label="Move down"
                        />
                        <Button
                          variant="quiet"
                          onClick={() => remove.ask({ rules: list, index: i })}
                          label="Remove"
                        />
                      </Row>
                    </RowItem>
                  ))}
                </Rows>
              )}
              <Failure>{changes.failure}</Failure>
              {list.length > 1 ? (
                <Help>The first rule that matches answers, so put the precise rules first.</Help>
              ) : null}
              <Fold
                key={list.length === 0 ? 'none' : 'some'}
                title="Add a rule"
                open={list.length === 0}
              >
                <AddRule
                  known={known}
                  onAdd={(rule) => save([...list, rule])}
                  busy={changes.on('')}
                />
              </Fold>
            </>
          )
        }}
      </Loaded>
      <Confirm
        {...remove.props}
        title="Remove a rule"
        question={`Remove the rule for ${remove.asked ? ruleWords(remove.asked.rules[remove.asked.index] as ToolRule) : ''}? The next rule that matches answers, or Wica asks you.`}
      />
    </Stack>
  )
}

/** The choice that opens a field for a name or a pattern the list does not hold. */
const BY_NAME = 'by name'

function AddRule(props: {
  readonly known: readonly KnownTool[]
  readonly busy: boolean
  readonly onAdd: (rule: ToolRule) => Promise<unknown>
}) {
  const [picked, setPicked] = useState('')
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState<string | null>(null)
  const byName = picked === BY_NAME
  const tool = byName ? patternOf(typed, props.known) : picked
  // The person adds a rule to be asked less: the answer starts on the one that does it, and
  // nothing is allowed until they press “Add the rule”, which names the tool.
  const [answer, setAnswer] = useState<Answer>('allow')
  const [reason, setReason] = useState('')
  const add = async () => {
    if (props.busy) return
    if (tool === '') return setWrong(byName ? 'Write a name.' : 'Choose a tool.')
    const rule: ToolRule =
      answer === 'deny'
        ? {
            tool,
            answer,
            reason: reason.trim() || 'The person never allows this tool.',
          }
        : { tool, answer }
    const done = await props.onAdd(rule)
    if (done === null) return
    setPicked('')
    setTyped('')
    setReason('')
  }
  return (
    <Panel label="Add a rule">
      <Select
        label="Tool"
        value={picked}
        error={byName ? undefined : wrong}
        onChange={(e) => {
          setWrong(null)
          setPicked(e.target.value)
        }}
        options={[
          { value: '', label: 'Choose a tool' },
          ...props.known.map(({ pattern, words }) => ({ value: pattern, label: words })),
          { value: BY_NAME, label: 'Another one, by its name' },
        ]}
      />
      {byName ? (
        <TextInput
          label="Name of the tool"
          hint="A star stands for any text: notion* covers every tool of Notion. In a room, open what a Wicamarade did to read the exact name of a tool."
          value={typed}
          error={wrong}
          onChange={(e) => {
            setWrong(null)
            setTyped(e.target.value)
          }}
          {...submitOnEnter(() => void add())}
        />
      ) : null}
      {tool === '' ? null : (
        <WebView role="status">
          <Help>
            {byName && !namesSomething(tool, props.known) ? (
              NAMES_NOTHING
            ) : (
              <>The rule holds {patternWords(tool)}.</>
            )}
          </Help>
        </WebView>
      )}
      <Choice
        label="Answer"
        options={(['allow', 'pending', 'deny'] as const).map((value) => ({
          value,
          label: ANSWERS[value],
        }))}
        value={answer}
        onChange={setAnswer}
      />
      {answer === 'deny' ? (
        <TextInput
          label="Reason"
          hint="Your Wicamarade reads this reason."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      ) : null}
      <Row>
        <Button
          variant="primary"
          busy={props.busy}
          onClick={() => void add()}
          label="Add the rule"
        />
      </Row>
    </Panel>
  )
}
