// What a Wicamarade asks the person: to allow a call, to answer an `ask_user` question in one of its
// five forms, or to answer the question an MCP server asked while its tool ran (MCP elicitation).
// The answer leaves through the callback; the journal then shows it settled.

import type { AskUserAnswer, AskUserInput } from '@workers-intelligence-commons/question-tools'
import type { ToolAnswerBody } from '@workers-intelligence-commons/wica-client'
import {
  Button,
  Checkbox,
  Question as Sheet,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { OutLink } from '../Link.tsx'
import { Choice, OptionButton, P, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { inputLines, toolAsk } from './tool-label.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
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

/** The submission of a sheet: the design system's `Question` sends its own form. */
const submitted = (send: () => void) => (event: { preventDefault(): void }) => {
  event.preventDefault()
  send()
}

export function Approval(props: {
  readonly tool: string
  readonly input: unknown
  /** Who asks, as the tape of the sheet says it. */
  readonly from?: string
  readonly onDecide: (
    decision: { answer: 'allow' } | { answer: 'deny'; reason: string },
  ) => Promise<unknown>
}) {
  const [busy, run] = useBusy()
  const [refusing, setRefusing] = useState(false)
  const [reason, setReason] = useState('')
  // What the call would send decides the answer, so its beginning shows; the rest unfolds.
  const [showing, setShowing] = useState(false)
  const sent = sentShown(inputLines(props.input), showing)
  return (
    <Sheet
      from={props.from ?? 'May it go on?'}
      question={toolAsk(props.tool)}
      onSubmit={submitted(
        () =>
          void run(() => props.onDecide({ answer: 'deny', reason: reason.trim() || 'Refused.' })),
      )}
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
      <Sent lines={sent.lines} />
      {sent.cut || showing ? (
        <WebView style={classes('wica-sent-more')}>
          <Button variant="quiet" onClick={() => setShowing(!showing)}>
            {showing ? 'Show less' : 'Show all of it'}
          </Button>
        </WebView>
      ) : null}
      {refusing ? (
        <TextArea
          label="Why, for the Wicamarade"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      ) : null}
    </Sheet>
  )
}

/** How much of what a call would send a permission shows before the person asks for all of it. */
const SENT_SHOWN = 160

type SentLine = { readonly name: string | null; readonly value: string }

/**
 * What a permission shows of what the call would send: all of it when `all`, else its first
 * `SENT_SHOWN` characters, with `cut` when something was left out. A call that sends one thing
 * shows it without its field's name, which is the tool's own word, not the person's.
 */
export function sentShown(
  lines: readonly { readonly name: string; readonly value: string }[],
  all: boolean,
): { readonly lines: readonly SentLine[]; readonly cut: boolean } {
  const named: SentLine[] =
    lines.length === 1 ? [{ name: null, value: lines[0]?.value ?? '' }] : [...lines]
  if (all) return { lines: named, cut: false }
  const shown: SentLine[] = []
  let left = SENT_SHOWN
  for (const line of named) {
    if (left <= 0) return { lines: shown, cut: true }
    if (line.value.length <= left) {
      shown.push(line)
      left -= line.value.length
    } else {
      shown.push({ ...line, value: `${line.value.slice(0, left).trimEnd()}…` })
      return { lines: shown, cut: true }
    }
  }
  return { lines: shown, cut: false }
}

/** What a call would send, one line per field, set apart from the buttons under it. */
function Sent(props: { readonly lines: readonly SentLine[] }) {
  const { lines } = props
  return (
    <WebView role="list" aria-label="What it would send" style={classes('wica-sent')}>
      {lines.length === 0 ? (
        <WebText style={classes('wica-sent-value')}>Nothing: it sends no details.</WebText>
      ) : (
        lines.map((line) => (
          <WebView key={line.name ?? ''} role="listitem" style={classes('wica-sent-line')}>
            {line.name === null ? null : (
              <WebText style={classes('wica-sent-name')}>{line.name}</WebText>
            )}
            <WebText style={classes('wica-sent-value')}>{line.value}</WebText>
          </WebView>
        ))
      )}
    </WebView>
  )
}

export function AskUser(props: {
  readonly input: AskUserInput
  /** Who asks, as the tape of the sheet says it. */
  readonly from?: string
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
          from={props.from}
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
        <Sheet from={props.from} question={input.question}>
          <Stack gap={space[2]}>
            {input.options.map((o) => (
              <OptionButton
                key={o.label}
                label={o.label}
                description={o.description}
                disabled={busy}
                onPress={() => answer({ kind: 'choice', label: o.label })}
              />
            ))}
          </Stack>
        </Sheet>
      )
    case 'multiple':
      return (
        <Sheet
          from={props.from}
          question={input.question}
          onSubmit={submitted(() => answer({ kind: 'multiple', labels: picked }))}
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
          from={props.from}
          question={input.question}
          onSubmit={submitted(() => answer({ kind: 'text', text }))}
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
          from={props.from}
          question={input.question}
          onSubmit={submitted(() => answer({ kind: 'form', values }))}
          actions={
            <Button type="submit" variant="primary" disabled={busy}>
              Answer
            </Button>
          }
        >
          <Stack gap={space[4]}>
            {input.fields.map((f) =>
              f.type === 'boolean' ? (
                <Checkbox
                  key={f.name}
                  label={f.label}
                  checked={values[f.name] === true}
                  onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.checked }))}
                />
              ) : f.type === 'choice' ? (
                <Choice
                  key={f.name}
                  label={f.label}
                  options={(f.options ?? []).map((o) => ({ value: o, label: o }))}
                  value={typeof values[f.name] === 'string' ? (values[f.name] as string) : null}
                  onChange={(value) => setValues((v) => ({ ...v, [f.name]: value }))}
                />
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
          </Stack>
        </Sheet>
      )
  }
}

/** The answers to a server's question, one per request, as Wica takes them. */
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
  /** Who asks, as the tape of the sheet says it; the server's name by default. */
  readonly from?: string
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
  const send = () =>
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
  return (
    <Sheet
      from={props.from ?? `${question.server} asks`}
      question={requests.map(([, r]) => r.message).join('\n') || `${question.tool} needs you`}
      onSubmit={submitted(send)}
      actions={
        <>
          <Button type="submit" variant="primary" disabled={busy}>
            Send
          </Button>
          <Button disabled={busy} onClick={() => void run(() => props.onAnswer(all('decline')))}>
            Refuse
          </Button>
          {/* Not now leaves the question unanswered, where Refuse says no. */}
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => void run(() => props.onAnswer(all('cancel')))}
          >
            Not now
          </Button>
        </>
      }
    >
      <Stack gap={space[4]}>
        {requests.map(([key, request]) =>
          request.mode === 'url' ? (
            <P key={key}>
              <OutLink href={request.url} newTab>
                Open {new URL(request.url).host}
              </OutLink>
              , then send once done there.
            </P>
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
                  <Choice
                    key={`${key}.${name}`}
                    label={label}
                    hint={field.description}
                    options={field.enum.map((o) => ({ value: o, label: o }))}
                    value={typeof value === 'string' ? value : null}
                    onChange={(chosen) => set(key, name, chosen)}
                  />
                )
              const numeric = field.type === 'number' || field.type === 'integer'
              return (
                <TextInput
                  key={`${key}.${name}`}
                  label={label}
                  hint={field.description}
                  type={numeric ? 'number' : 'text'}
                  value={String(value ?? '')}
                  onChange={(e) =>
                    set(key, name, numeric ? Number(e.target.value) : e.target.value)
                  }
                />
              )
            })
          ),
        )}
      </Stack>
    </Sheet>
  )
}
