// The person's rules for tools: the first rule that matches a tool answers for them, and a tool
// no rule matches waits for them in the conversation.

import type { PermissionRule } from '@workers-intelligence-commons/wica-client'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Heading,
  Ledger,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { Confirm, Description, Loaded, Panel, useChanges, useConfirm } from './frame.tsx'

type Answer = PermissionRule['answer']

const ANSWERS: Record<Answer, string> = {
  allow: 'Allow without asking',
  pending: 'Ask me',
  deny: 'Never allow',
}

const toolText = (rule: PermissionRule) =>
  rule.tool === undefined ? '*' : [rule.tool].flat().join(', ')

export function ToolApprovals() {
  const client = useWicaClient()
  const rules = useResource((c) => c.permissionRules())
  const changes = useChanges(rules.reload)
  const save = (next: readonly PermissionRule[]) =>
    changes.run(() => client.setPermissionRules(next))
  const remove = useConfirm(
    (target: { rules: readonly PermissionRule[]; index: number }) =>
      client.setPermissionRules(target.rules.filter((_, i) => i !== target.index)),
    rules.reload,
  )
  return (
    <Stack>
      <Description>
        When an agent wants to use a tool that can change something, Wica asks you first. A rule
        answers in your place. The first rule that matches answers, so put the precise rules first.
      </Description>
      <Loaded resource={rules} label="Loading your tool approvals">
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
                  No rule yet. Wica asks you before every tool that can change something.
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
              <AddRule onAdd={(rule) => save([...list, rule])} busy={changes.busy} />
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
      <Heading level={3}>Add a rule</Heading>
      <TextInput
        label="Tool"
        hint="The tool's name, such as notion__create_page, or notion_work__create_page for the account labelled work. A star stands for any text, so notion* matches every tool of every Notion account."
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
          hint="Your agent reads this reason."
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
