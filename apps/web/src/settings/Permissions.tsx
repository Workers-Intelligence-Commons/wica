// The person's permission rules: which tools their agents call without asking, and which they
// never call. A call no rule decides waits for the person in the conversation.

import type { PermissionRule } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import {
  Aside,
  Choice,
  Empty,
  Failure,
  Ledger,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { Shown, useLoad } from './load.tsx'

type Answer = 'allow' | 'deny'

const RULE_ANSWERS: Record<PermissionRule['answer'], string> = {
  allow: 'allowed',
  deny: 'never allowed',
  pending: 'asks you',
}

const ANSWERS = [
  { value: 'allow', label: 'Allow without asking' },
  { value: 'deny', label: 'Never allow' },
] as const satisfies readonly { value: Answer; label: string }[]

export function Permissions() {
  const client = useHubClient()
  const [loaded, reload] = useLoad(client.permissionRules)
  const [tool, setTool] = useState('')
  const [answer, setAnswer] = useState<Answer>('allow')
  const [failure, setFailure] = useState<string | null>(null)

  const save = async (rules: readonly PermissionRule[]) => {
    const saved = await client.setPermissionRules(rules)
    setFailure(saved.ok ? null : describe(saved.failure))
    await reload()
    return saved.ok
  }

  return (
    <Stack>
      <P>
        A rule names a tool, or many with <Ledger>*</Ledger>, such as <Ledger>notion__*</Ledger>. A
        call that no rule decides waits for you in the conversation.
      </P>
      <Shown loaded={loaded} label="Loading your rules">
        {({ rules }) => {
          const add = () => {
            if (!tool.trim()) return
            const rule: PermissionRule =
              answer === 'allow'
                ? { tool: tool.trim(), answer }
                : { tool: tool.trim(), answer, reason: 'The person never allows this tool.' }
            void save([...rules, rule]).then((ok) => {
              if (ok) setTool('')
            })
          }
          return (
            <>
              {rules.length === 0 ? <Empty>No rule: every call asks you.</Empty> : null}
              <Rows>
                {rules.map((rule, i) => (
                  <RowItem key={i}>
                    <Ledger>
                      {rule.tool === undefined ? 'every tool' : [rule.tool].flat().join(', ')}
                    </Ledger>
                    <Aside>{RULE_ANSWERS[rule.answer]}</Aside>
                    <Spacer />
                    <Button
                      variant="quiet"
                      onClick={() => void save(rules.filter((_, j) => j !== i))}
                    >
                      Remove
                    </Button>
                  </RowItem>
                ))}
              </Rows>
              <TextInput
                label="Tool"
                value={tool}
                onChange={(e) => setTool(e.target.value)}
                required
                {...submitOnEnter(add)}
              />
              <Choice label="Answer" options={ANSWERS} value={answer} onChange={setAnswer} />
              <Row>
                <Button disabled={!tool.trim()} onClick={add}>
                  Add the rule
                </Button>
              </Row>
            </>
          )
        }}
      </Shown>
      <Failure>{failure}</Failure>
    </Stack>
  )
}
