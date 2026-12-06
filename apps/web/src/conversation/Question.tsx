// What an agent asks the person: to allow a call, to answer an `ask_user` question in one of its
// five forms, or to answer the question an MCP server asked while its tool ran. The answer leaves through the callback; the journal then shows it settled.

import type { AskUserAnswer, AskUserInput } from '@workers-intelligence-commons/question-tools'
import type { ToolAnswerBody } from '@workers-intelligence-commons/wica-hub-client'
import {
  Button,
  Checkbox,
  Question as Sheet,
  Select,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import type { ServerQuestion } from './view.ts'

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

/** The answers to a server's question, one per request, as the hub takes them. */
export type ServerAnswers = ToolAnswerBody['answer']

type FieldSchema = {
  readonly type?: string
  readonly title?: string
  readonly description?: string
  readonly enum?: readonly string[]
}

/** The fields of a form request's schema, which MCP keeps flat: one value per property. */
function fieldsOf(schema: Record<string, unknown>): [string, FieldSchema][] {
  const properties = schema['properties']
  if (typeof properties !== 'object' || properties === null) return []
  return Object.entries(properties as Record<string, FieldSchema>)
}

/**
 * A question an MCP server asked while one of its tools ran: a form to fill, or a page of the
 * server to open, for each of its requests. The person sends, declines or dismisses it whole.
 */
export function ServerQuestionSheet(props: {
  readonly question: ServerQuestion
  readonly onAnswer: (answers: ServerAnswers) => Promise<unknown>
}) {
  const { question } = props
  const [busy, run] = useBusy()
  const [values, setValues] = useState<Record<string, Record<string, string | number | boolean>>>(
    {},
  )
  const requests = Object.entries(question.requests)
  const all = (action: 'decline' | 'cancel'): ServerAnswers =>
    Object.fromEntries(requests.map(([key]) => [key, { action }]))
  const set = (key: string, name: string, value: string | number | boolean) =>
    setValues((v) => ({ ...v, [key]: { ...v[key], [name]: value } }))
  return (
    <Sheet
      from={`${question.server} asks`}
      question={requests.map(([, r]) => r.message).join('\n') || `${question.tool} needs you`}
      onSubmit={(e) => {
        e.preventDefault()
        void run(() =>
          props.onAnswer(
            Object.fromEntries(
              requests.map(([key, r]) => [
                key,
                r.mode === 'form'
                  ? { action: 'accept', content: values[key] ?? {} }
                  : { action: 'accept' },
              ]),
            ),
          ),
        )
      }}
      actions={
        <>
          <Button type="submit" variant="primary" disabled={busy}>
            Send
          </Button>
          <Button disabled={busy} onClick={() => void run(() => props.onAnswer(all('decline')))}>
            Decline
          </Button>
          <Button disabled={busy} onClick={() => void run(() => props.onAnswer(all('cancel')))}>
            Dismiss
          </Button>
        </>
      }
    >
      {requests.map(([key, request]) =>
        request.mode === 'url' ? (
          <p key={key}>
            <a href={request.url} target="_blank" rel="noreferrer">
              Open {new URL(request.url).host}
            </a>
            , then send once done there.
          </p>
        ) : (
          fieldsOf(request.schema).map(([name, field]) => {
            const label = field.title ?? name
            const value = values[key]?.[name]
            if (field.type === 'boolean')
              return (
                <Checkbox
                  key={`${key}.${name}`}
                  label={label}
                  hint={field.description}
                  checked={value === true}
                  onChange={(e) => set(key, name, e.target.checked)}
                />
              )
            if (field.enum)
              return (
                <Select
                  key={`${key}.${name}`}
                  label={label}
                  hint={field.description}
                  value={String(value ?? '')}
                  onChange={(e) => set(key, name, e.target.value)}
                >
                  <option value="" />
                  {field.enum.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </Select>
              )
            const numeric = field.type === 'number' || field.type === 'integer'
            return (
              <TextInput
                key={`${key}.${name}`}
                label={label}
                hint={field.description}
                type={numeric ? 'number' : 'text'}
                value={String(value ?? '')}
                onChange={(e) => set(key, name, numeric ? Number(e.target.value) : e.target.value)}
              />
            )
          })
        ),
      )}
    </Sheet>
  )
}
