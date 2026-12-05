// What an agent asks the person: to allow a call, or to answer an `ask_user` question in one of
// its five forms. The answer leaves through the callback; the journal then shows it settled.

import type { AskUserAnswer, AskUserInput } from '@workers-intelligence-commons/question-tools'
import {
  Button,
  Checkbox,
  Question as Sheet,
  Select,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'

/** Runs an answer while its buttons wait. */
function useBusy() {
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
    } finally {
      setBusy(false)
    }
  }
  return [busy, run] as const
}

export function Approval(props: {
  readonly tool: string
  readonly input: unknown
  readonly onDecide: (
    decision: { answer: 'allow' } | { answer: 'deny'; reason: string },
  ) => Promise<unknown>
}) {
  const [busy, run] = useBusy()
  const [refusing, setRefusing] = useState(false)
  const [reason, setReason] = useState('')
  return (
    <Sheet
      from="approval needed"
      question={`Allow ${props.tool}?`}
      onSubmit={(e) => {
        e.preventDefault()
        void run(() => props.onDecide({ answer: 'deny', reason: reason.trim() || 'Refused.' }))
      }}
      actions={
        refusing ? (
          <>
            <Button type="submit" variant="primary" disabled={busy}>
              Refuse
            </Button>
            <Button disabled={busy} onClick={() => setRefusing(false)}>
              Back
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => void run(() => props.onDecide({ answer: 'allow' }))}
            >
              Allow
            </Button>
            <Button disabled={busy} onClick={() => setRefusing(true)}>
              Refuse
            </Button>
          </>
        )
      }
    >
      <pre>{JSON.stringify(props.input, null, 2)}</pre>
      {refusing ? (
        <TextArea
          label="Why, for the agent"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      ) : null}
    </Sheet>
  )
}

export function AskUser(props: {
  readonly input: AskUserInput
  readonly onAnswer: (answer: AskUserAnswer) => Promise<unknown>
}) {
  const { input } = props
  const [busy, run] = useBusy()
  const answer = (value: AskUserAnswer) => void run(() => props.onAnswer(value))
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [values, setValues] = useState<Record<string, string | number | boolean>>({})

  switch (input.kind) {
    case 'confirm':
      return (
        <Sheet
          question={input.question}
          actions={
            <>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => answer({ kind: 'confirm', yes: true })}
              >
                Yes
              </Button>
              <Button disabled={busy} onClick={() => answer({ kind: 'confirm', yes: false })}>
                No
              </Button>
            </>
          }
        />
      )
    case 'choice':
      return (
        <Sheet question={input.question}>
          <ul className="options">
            {input.options.map((o) => (
              <li key={o.label}>
                <button
                  type="button"
                  className="option wic-focus"
                  disabled={busy}
                  onClick={() => answer({ kind: 'choice', label: o.label })}
                >
                  {o.label}
                  {o.description ? <span>{o.description}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )
    case 'multiple':
      return (
        <Sheet
          question={input.question}
          onSubmit={(e) => {
            e.preventDefault()
            answer({ kind: 'multiple', labels: picked })
          }}
          actions={
            <Button type="submit" variant="primary" disabled={busy}>
              Answer
            </Button>
          }
        >
          {input.options.map((o) => (
            <Checkbox
              key={o.label}
              label={o.label}
              hint={o.description}
              checked={picked.includes(o.label)}
              onChange={(e) =>
                setPicked((p) =>
                  e.target.checked ? [...p, o.label] : p.filter((l) => l !== o.label),
                )
              }
            />
          ))}
        </Sheet>
      )
    case 'text':
      return (
        <Sheet
          question={input.question}
          onSubmit={(e) => {
            e.preventDefault()
            answer({ kind: 'text', text })
          }}
          actions={
            <Button type="submit" variant="primary" disabled={busy || !text.trim()}>
              Answer
            </Button>
          }
        >
          <TextInput
            label="Your answer"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={input.placeholder}
          />
        </Sheet>
      )
    case 'form':
      return (
        <Sheet
          question={input.question}
          onSubmit={(e) => {
            e.preventDefault()
            answer({ kind: 'form', values })
          }}
          actions={
            <Button type="submit" variant="primary" disabled={busy}>
              Answer
            </Button>
          }
        >
          {input.fields.map((f) =>
            f.type === 'boolean' ? (
              <Checkbox
                key={f.name}
                label={f.label}
                checked={values[f.name] === true}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.checked }))}
              />
            ) : f.type === 'choice' ? (
              <Select
                key={f.name}
                label={f.label}
                required={f.required}
                value={String(values[f.name] ?? '')}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              >
                <option value="" />
                {(f.options ?? []).map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </Select>
            ) : (
              <TextInput
                key={f.name}
                label={f.label}
                type={f.type === 'number' ? 'number' : 'text'}
                required={f.required}
                value={String(values[f.name] ?? '')}
                onChange={(e) =>
                  setValues((v) => ({
                    ...v,
                    [f.name]: f.type === 'number' ? Number(e.target.value) : e.target.value,
                  }))
                }
              />
            ),
          )}
        </Sheet>
      )
  }
}
