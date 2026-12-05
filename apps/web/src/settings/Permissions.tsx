// The person's permission rules: which tools their agents call without asking, and which they
// never call. A call no rule decides waits for the person in the conversation.

import type { PermissionRule } from '@workers-intelligence-commons/wica-hub-client'
import { useHubClient } from '@workers-intelligence-commons/wica-hub-react'
import { Button, Select, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { describe } from '../failures.ts'
import { Shown, useLoad } from './load.tsx'

type Answer = 'allow' | 'deny'

const RULE_ANSWERS: Record<PermissionRule['answer'], string> = {
  allow: 'allowed',
  deny: 'never allowed',
  pending: 'asks you',
}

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
    <div className="settings-section">
      <p>
        A rule names a tool, or many with <code>*</code>, such as <code>notion__*</code>. A call
        that no rule decides waits for you in the conversation.
      </p>
      <Shown loaded={loaded} label="Loading your rules">
        {({ rules }) => (
          <>
            {rules.length === 0 ? <p className="empty">No rule: every call asks you.</p> : null}
            <ul className="rows">
              {rules.map((rule, i) => (
                <li key={i}>
                  <code>
                    {rule.tool === undefined ? 'every tool' : [rule.tool].flat().join(', ')}
                  </code>
                  <span className="aside">{RULE_ANSWERS[rule.answer]}</span>
                  <Button
                    variant="quiet"
                    onClick={() => void save(rules.filter((_, j) => j !== i))}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault()
                const rule: PermissionRule =
                  answer === 'allow'
                    ? { tool: tool.trim(), answer }
                    : { tool: tool.trim(), answer, reason: 'The person never allows this tool.' }
                void save([...rules, rule]).then((ok) => {
                  if (ok) setTool('')
                })
              }}
            >
              <TextInput
                label="Tool"
                value={tool}
                onChange={(e) => setTool(e.target.value)}
                required
              />
              <Select
                label="Answer"
                value={answer}
                onChange={(e) => setAnswer(e.target.value as Answer)}
              >
                <option value="allow">Allow without asking</option>
                <option value="deny">Never allow</option>
              </Select>
              <Button type="submit" disabled={!tool.trim()}>
                Add the rule
              </Button>
            </form>
          </>
        )}
      </Shown>
      <p className="failure" role="alert">
        {failure}
      </p>
    </div>
  )
}
