// The rules for tools of each level (ADR 0040): this Wica's, an organization's, the person's and a
// Wicamarade's. At each level the first rule that matches a tool answers; a level can only be
// stricter than the levels above it, and a tool no rule matches waits for the person.

import type { PermissionRule, WicaClient } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Ledger,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { Confirm, Description, Fold, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'

type Answer = PermissionRule['answer']

const ANSWERS: Record<Answer, string> = {
  allow: 'Allow without asking',
  pending: 'Ask me',
  deny: 'Never allow',
}

const toolText = (rule: PermissionRule) =>
  rule.tool === undefined ? '*' : [rule.tool].flat().join(', ')

/** Where a list of rules lives: how to read it and how to replace it. */
export type RulesLevel = {
  readonly read: (client: WicaClient) => ReturnType<WicaClient['permissionRules']>
  readonly write: (
    client: WicaClient,
    rules: readonly PermissionRule[],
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
  const client = useWicaClient()
  const rules = useResource((c) => level.read(c), level.key)
  const changes = useChanges(rules.reload)
  const save = (next: readonly PermissionRule[]) => changes.run(() => level.write(client, next))
  const remove = useConfirm(
    (target: { rules: readonly PermissionRule[]; index: number }) =>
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
            void save(next)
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
                      <Ledger>{toolText(rule)}</Ledger>
                      <Aside>{ANSWERS[rule.answer]}</Aside>
                      <Spacer />
                      <Row gap={space[1]}>
                        <Button
                          variant="quiet"
                          disabled={changes.busy || i === 0}
                          onClick={() => move(i, -1)}
                        >
                          Move up
                        </Button>
                        <Button
                          variant="quiet"
                          disabled={changes.busy || i === list.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          Move down
                        </Button>
                        <Button
                          variant="quiet"
                          onClick={() => remove.ask({ rules: list, index: i })}
                        >
                          Remove
                        </Button>
                      </Row>
                    </RowItem>
                  ))}
                </Rows>
              )}
              <Failure>{changes.failure}</Failure>
              {list.length > 1 ? (
                <Aside>The first rule that matches answers, so put the precise rules first.</Aside>
              ) : null}
              <Fold
                key={list.length === 0 ? 'none' : 'some'}
                title="Add a rule"
                open={list.length === 0}
              >
                <AddRule onAdd={(rule) => save([...list, rule])} busy={changes.busy} />
              </Fold>
            </>
          )
        }}
      </Loaded>
      <Confirm
        {...remove.props}
        title="Remove a rule"
        question={`Remove the rule for ${remove.asked ? toolText(remove.asked.rules[remove.asked.index] as PermissionRule) : ''}? Wica asks you again for this tool.`}
      />
    </Stack>
  )
}

function AddRule(props: {
  readonly busy: boolean
  readonly onAdd: (rule: PermissionRule) => Promise<unknown>
}) {
  const [tool, setTool] = useState('')
  // Allowing a tool without asking is a choice the person makes, never one already made for them.
  const [answer, setAnswer] = useState<Answer>('pending')
  const [reason, setReason] = useState('')
  const add = async () => {
    if (props.busy || !tool.trim()) return
    const rule: PermissionRule =
      answer === 'deny'
        ? {
            tool: tool.trim(),
            answer,
            reason: reason.trim() || 'The person never allows this tool.',
          }
        : { tool: tool.trim(), answer }
    const done = await props.onAdd(rule)
    if (done === null) return
    setTool('')
    setReason('')
  }
  return (
    <Panel label="Add a rule">
      <TextInput
        label="Tool"
        hint="The tool's name. A star stands for any text: notion* covers every tool of Notion."
        value={tool}
        onChange={(e) => setTool(e.target.value)}
        {...submitOnEnter(() => void add())}
      />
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
        <Button variant="primary" disabled={props.busy || !tool.trim()} onClick={() => void add()}>
          Add the rule
        </Button>
      </Row>
    </Panel>
  )
}
