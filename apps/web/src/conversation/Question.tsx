// What a Wicamarade asks the person: to allow a call, to answer an `ask_user` question in one of its
// five forms, or to answer the question an MCP server asked while its tool ran (MCP elicitation).
// The answer leaves through the callback; the journal then shows it settled.

import type { AskUserAnswer, AskUserInput } from '@workers-intelligence-commons/question-tools'
import type {
  SecretField as SecretFieldAsked,
  ToolAnswerBody,
  Wait,
  WicaClient,
} from '@workers-intelligence-commons/wica-client'
import {
  Button,
  Checkbox,
  Popover,
  Question as Sheet,
  SecretField,
  TextArea,
  TextInput,
} from '@workers-intelligence-commons/components'
import { HIDDEN } from '@workers-intelligence-commons/wica-client/api'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useBusy } from '../ui/busy.ts'
import { MenuRow, MenuRows } from '../ui/Menu.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { useForm } from './form.ts'
import { reveal } from './in-sight.ts'
import { OutLink } from '../Link.tsx'
import { Choice, OptionButton, P, Stack } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { describe } from '../failures.ts'
import { useNotice } from '../notices.tsx'
import { momentText } from '../settings/tree.ts'
import { plainSent } from './plain.ts'
import { SaidLine } from './Said.tsx'
import { toolAsk } from './tool-label.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import type { ServerQuestion } from './view.ts'

/** The submission of a sheet: the design system's `Question` sends its own form. */
const submitted = (send: () => void) => (event: { preventDefault(): void }) => {
  event.preventDefault()
  send()
}

/** The person's answer to a call; `joint` accepts the change of permission that goes with it. */
export type CallDecision = { answer: 'allow'; joint?: true } | { answer: 'deny'; reason: string }

/** Asks Wica for what a waiting call would send, with the secrets it hides everywhere else. */
export type WholeCall = () => ReturnType<WicaClient['waitingCall']>

/** What asks the person: a Wicamarade, or a program the person connected. */
export type Asker = 'Wicamarade' | 'program'

export function Approval(props: {
  readonly tool: string
  /** What the call would send, without the secrets Wica hides everywhere it shows a call. */
  readonly input: unknown
  /** Asks Wica for what the call would send whole, which the person alone reads on asking. */
  readonly whole?: WholeCall
  /** The names of what the input gives by its identifier. */
  readonly names?: Readonly<Record<string, string>>
  /** Who asks, as the tape of the sheet says it. */
  readonly from?: string
  /** What asks, in the sentences of the sheet. */
  readonly asker?: Asker
  /** The two ways to allow it, when a change of permission goes with the call (ADR 0056). */
  readonly joint?: { readonly both: string; readonly alone: string } | undefined
  /** Until Wica said which ways there are, nothing is pressed: a button never changes its sense. */
  readonly unsure?: boolean
  /**
   * Allowing it for good: what the person then lets go ahead, which its button names, and what sets
   * it and allows the call; absent where no answer of theirs would spare them the next call.
   */
  readonly always?:
    | { readonly named: string; readonly onAlways: () => Promise<unknown> }
    | undefined
  readonly onDecide: (decision: CallDecision) => Promise<unknown>
}) {
  const { joint, always } = props
  const busy = useBusy()
  // Until Wica said which ways there are, nothing is pressed: a button never changes its sense.
  const waits = busy.any || props.unsure === true
  const [reason, setReason] = useForm('reason', '')
  const [refusing, setRefusing] = useState(reason !== '')
  // What the call would send decides the answer: each thing shows, and what is long unfolds.
  const [showing, setShowing] = useState(false)
  const notice = useNotice()
  // The one place that shows what a secret is: the call the person has to judge, on their asking.
  const [whole, setWhole] = useState<{ readonly input: unknown } | null>(null)
  const [fetching, setFetching] = useState(false)
  const hides = props.whole !== undefined && JSON.stringify(props.input ?? null).includes(HIDDEN)
  const sent = sentShown(
    plainSent(whole === null ? props.input : whole.input, props.names).lines,
    showing,
  )
  const reveals = async () => {
    if (props.whole === undefined) return
    setFetching(true)
    const found = await props.whole()
    setFetching(false)
    if (!found.ok) notice({ text: describe(found.failure), warn: true })
    else if (found.value.call === null)
      notice({ text: 'This request was answered while you looked.', warn: false })
    else setWhole({ input: found.value.call.input })
  }
  const why = useRef<unknown>(null)
  // The reason's field comes into view with the buttons under it, ready to be written in.
  useEffect(() => {
    if (!refusing) return
    const field = why.current as HTMLElement | null
    field?.querySelector('textarea')?.focus({ preventScroll: true })
    // A tall request does not fit with its field: the field and the buttons under it come first.
    reveal(field?.closest('.wic-question'))
    reveal(field)
    reveal(field?.closest('.wic-question')?.querySelector('.wic-question-actions'))
  }, [refusing])
  // A second way to allow makes the sheet taller, so its buttons come into view again.
  const body = useRef<unknown>(null)
  const ways = joint !== undefined || always !== undefined
  useEffect(() => {
    if (ways) reveal((body.current as HTMLElement | null)?.closest('.wic-question'))
  }, [ways])
  const phone = useLayout() === 'phone'
  /** The ways to answer after Allow and Refuse. */
  const others = [
    ...(always && !joint
      ? [
          {
            label: `Always allow “${always.named}”`,
            busy: busy.on('always'),
            run: () => void busy.run('always', always.onAlways),
          },
        ]
      : []),
    { label: 'Refuse and say why', busy: false, run: () => setRefusing(true) },
  ]
  return (
    <Sheet
      from={props.from ?? 'May it go on?'}
      question={toolAsk(props.tool, props.input)}
      onSubmit={submitted(
        () =>
          void busy.run('why', () =>
            props.onDecide({ answer: 'deny', reason: reason.trim() || 'Refused.' }),
          ),
      )}
      actions={
        refusing ? (
          <>
            <Button type="submit" variant="primary" busy={busy.on('why')} label="Refuse" />
            <Button disabled={busy.any} onClick={() => setRefusing(false)} label="Back" />
          </>
        ) : (
          <>
            {joint ? (
              <Button
                variant="primary"
                busy={busy.on('both')}
                disabled={waits}
                onClick={() =>
                  void busy.run('both', () => props.onDecide({ answer: 'allow', joint: true }))
                }
                label={joint.both}
              />
            ) : null}
            <Button
              variant={joint ? 'quiet' : 'primary'}
              busy={busy.on('allow')}
              disabled={waits}
              onClick={() => void busy.run('allow', () => props.onDecide({ answer: 'allow' }))}
              label={joint?.alone ?? 'Allow'}
            />
            {/* Allow and Refuse come first, side by side even on a phone, so a tall request keeps
                both in sight; the other ways follow, quiet, so the sheet has one red button and one
                ink one (with a change of permission, "only" is quiet too). A phone has no room
                for their words under a tall request: they wait behind one button with a word, unless only
                one remains, which is then the quiet button it is on a computer. */}
            <Button
              busy={busy.on('deny')}
              disabled={waits}
              onClick={() =>
                void busy.run('deny', () => props.onDecide({ answer: 'deny', reason: 'Refused.' }))
              }
              label="Refuse"
            />
            {phone && others.length > 1 ? (
              <Popover
                label="More ways to answer"
                side="below-end"
                trigger={(open, toggle) => (
                  <Button
                    variant="quiet"
                    label="More"
                    aria-label="More ways to answer"
                    aria-expanded={open}
                    onClick={toggle}
                  />
                )}
              >
                {(close) => (
                  <MenuRows>
                    {others.map((way) => (
                      <MenuRow
                        key={way.label}
                        disabled={waits}
                        onPress={() => {
                          close()
                          way.run()
                        }}
                        label={way.label}
                      />
                    ))}
                  </MenuRows>
                )}
              </Popover>
            ) : (
              others.map((way) => (
                <Button
                  key={way.label}
                  variant="quiet"
                  busy={way.busy}
                  disabled={waits}
                  onClick={way.run}
                  label={way.label}
                />
              ))
            )}
          </>
        )
      }
    >
      <WebView ref={body as never}>
        <Sent lines={sent.lines} />
      </WebView>
      {sent.cut || showing || hides || whole !== null ? (
        <WebView style={classes('wica-sent-more')}>
          {sent.cut || showing ? (
            <Button
              variant="quiet"
              onClick={() => setShowing(!showing)}
              label={showing ? 'Show less' : 'Show all of it'}
            />
          ) : null}
          {hides || whole !== null ? (
            <Button
              variant="quiet"
              busy={fetching}
              onClick={() => (whole === null ? void reveals() : setWhole(null))}
              label={whole === null ? 'Show what Wica hides' : 'Hide it again'}
            />
          ) : null}
        </WebView>
      ) : null}
      {refusing ? (
        <WebView ref={why as never}>
          <TextArea
            label={`Why, for the ${props.asker ?? 'Wicamarade'}`}
            value={reason}
            onChange={(e) => setReason(() => e.target.value)}
          />
        </WebView>
      ) : null}
    </Sheet>
  )
}

/** How much of each thing a call would send shows before the person asks for all of it. */
const SENT_SHOWN = 160

type SentLine = { readonly name: string | null; readonly value: string; readonly level: number }

/**
 * What a permission shows of what the call would send: every field of it, whole when `all`, else
 * each with its first `SENT_SHOWN` characters, with `cut` when something was left out. A long
 * field therefore never hides another, such as who would own what the call makes. A call that sends
 * one thing shows it without its field's name, which is the tool's own word, not the person's.
 */
export function sentShown(
  lines: readonly {
    readonly name: string | null
    readonly value: string
    readonly level?: number
  }[],
  all: boolean,
): { readonly lines: readonly SentLine[]; readonly cut: boolean } {
  const named: SentLine[] = lines.map((line) => ({
    ...line,
    level: line.level ?? 0,
    name: lines.length === 1 ? null : line.name,
  }))
  if (all) return { lines: named, cut: false }
  const long = (line: SentLine) => line.value.length > SENT_SHOWN
  return {
    lines: named.map((line) =>
      long(line) ? { ...line, value: `${line.value.slice(0, SENT_SHOWN).trimEnd()}…` } : line,
    ),
    cut: named.some(long),
  }
}

/** What a call would send, one line per thing, set apart from the buttons under it. */
function Sent(props: { readonly lines: readonly SentLine[] }) {
  const { lines } = props
  return (
    <WebView role="list" aria-label="What it would send" style={classes('wica-sent')}>
      {lines.length === 0 ? (
        <WebText style={classes('wica-sent-value')}>Nothing: it sends no details.</WebText>
      ) : (
        lines.map((line, i) => <SaidLine key={i} line={line} />)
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
  const busy = useBusy()
  const answer = (value: AskUserAnswer, key = '') => void busy.run(key, () => props.onAnswer(value))
  const [text, setText] = useForm('text', '')
  const [picked, setPicked] = useForm<string[]>('picked', [])
  const [values, setValues] = useForm<Record<string, string | number | boolean>>('values', {})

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
                busy={busy.on('true')}
                disabled={busy.any}
                onClick={() => answer({ kind: 'confirm', yes: true }, 'true')}
                label="Yes"
              />
              <Button
                busy={busy.on('false')}
                disabled={busy.any}
                onClick={() => answer({ kind: 'confirm', yes: false }, 'false')}
                label="No"
              />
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
                busy={busy.on(o.label)}
                disabled={busy.any}
                onPress={() => answer({ kind: 'choice', label: o.label }, o.label)}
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
          actions={<Button type="submit" variant="primary" busy={busy.any} label="Answer" />}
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
            <Button
              type="submit"
              variant="primary"
              busy={busy.any}
              disabled={!text.trim()}
              label="Answer"
            />
          }
        >
          <TextInput
            label="Your answer"
            value={text}
            onChange={(e) => setText(() => e.target.value)}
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
          actions={<Button type="submit" variant="primary" busy={busy.any} label="Answer" />}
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

/** What the person does about a call that waits for more than their agreement. */
export type WaitAnswer =
  | { readonly secrets: Readonly<Record<string, string>> }
  | {
      readonly decision:
        | CallDecision
        | { answer: 'allow'; secrets: Readonly<Record<string, string>> }
    }

/** What a sheet says under its question, apart from the buttons below. */
const Said = (props: { readonly children: ReactNode }) => (
  <View style={{ gap: space[4], paddingBottom: space[4] }}>{props.children}</View>
)

const given = (
  fields: readonly SecretFieldAsked[],
  values: Readonly<Record<string, string>>,
): boolean => fields.every((f) => f.optional === true || values[f.name]?.trim())

/** The fields only Wica reads, drawn by Wica and never by who asks. */
function SecretFields(props: {
  readonly fields: readonly SecretFieldAsked[]
  readonly asker: Asker
  readonly values: Readonly<Record<string, string>>
  readonly onChange: (name: string, value: string) => void
}) {
  return props.fields.map((field) =>
    field.options === undefined ? (
      <SecretField
        key={field.name}
        label={field.label}
        hint={`Only Wica reads it, never the ${props.asker}.`}
        value={props.values[field.name] ?? ''}
        onChange={(e) => props.onChange(field.name, e.target.value)}
      />
    ) : (
      <Choice
        key={field.name}
        label={field.label}
        options={field.options}
        value={props.values[field.name] ?? null}
        onChange={(value) => props.onChange(field.name, value)}
      />
    ),
  )
}

/**
 * A call of Wica's own that cannot go on alone: the person signs in at a service from its button,
 * gives a key in a field of Wica's, which who asks never sees, or accepts a change of what
 * is allowed, which a Wicamarade only proposes.
 */
export function WaitSheet(props: {
  readonly tool: string
  readonly input: unknown
  readonly names?: Readonly<Record<string, string>>
  /** Asks Wica for what the call would send whole, which the person alone reads on asking. */
  readonly whole?: WholeCall
  readonly wait: Wait
  /** Who asks, as the tape of the sheet says it. */
  readonly from: string
  readonly asker?: Asker
  readonly onSignIn: (connectorId: string, accountId: string, suite?: true) => Promise<unknown>
  readonly onModelSignIn: (wait: Extract<Wait, { for: 'model-sign-in' }>) => void
  readonly onAnswer: (answer: WaitAnswer) => Promise<unknown>
}) {
  const { wait, from, asker = 'Wicamarade', names = {} } = props
  const busy = useBusy()
  const [values, setValues] = useForm<Readonly<Record<string, string>>>('secrets', {}, true)
  const change = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }))
  const decide = (decision: CallDecision) => props.onAnswer({ decision })
  const refuse = (
    <Button
      busy={busy.on('deny')}
      disabled={busy.any}
      onClick={() => void busy.run('deny', () => decide({ answer: 'deny', reason: 'Refused.' }))}
      label="Refuse"
    />
  )
  switch (wait.for) {
    case 'agreement':
      return (
        <Approval
          from={from}
          tool={props.tool}
          input={props.input}
          names={names}
          asker={asker}
          {...(props.whole ? { whole: props.whole } : {})}
          joint={wait.joint}
          onDecide={decide}
        />
      )
    case 'sign-in':
      return (
        <Sheet
          from={from}
          question={`Sign in to ${wait.name} to go on`}
          actions={
            <>
              <Button
                variant="primary"
                busy={busy.on('sign-in')}
                disabled={busy.any}
                onClick={() =>
                  void busy.run('sign-in', () =>
                    props.onSignIn(wait.connector, wait.account, wait.suite),
                  )
                }
                label="Sign in"
              />
              {refuse}
            </>
          }
        >
          <Said>
            <P>The page of {wait.name} opens, then brings you back here.</P>
          </Said>
        </Sheet>
      )
    case 'model-sign-in':
      return (
        <Sheet
          from={from}
          question={`Sign in to go on: ${wait.name}`}
          actions={
            <>
              <Button
                variant="primary"
                disabled={busy.any}
                onClick={() => props.onModelSignIn(wait)}
                label="Sign in"
              />
              {refuse}
            </>
          }
        />
      )
    case 'proposal': {
      const fields = wait.fields ?? []
      return (
        <Sheet
          from={from}
          question={wait.says}
          onSubmit={submitted(
            () =>
              void busy.run('accept', () =>
                props.onAnswer({
                  decision:
                    fields.length === 0
                      ? { answer: 'allow' }
                      : { answer: 'allow', secrets: values },
                }),
              ),
          )}
          actions={
            <>
              <Button
                type="submit"
                variant="primary"
                busy={busy.on('accept')}
                disabled={busy.any || !given(fields, values)}
                label="Accept"
              />
              {refuse}
            </>
          }
        >
          <Said>
            <P>
              {wait.until === undefined
                ? 'It lasts until you change it.'
                : `It ends by itself on ${momentText(wait.until)}.`}
            </P>
            {wait.why === undefined ? null : <P>{`Why: ${wait.why}`}</P>}
            <SecretFields fields={fields} asker={asker} values={values} onChange={change} />
          </Said>
        </Sheet>
      )
    }
    case 'secret':
      return (
        <Sheet
          from={from}
          question={toolAsk(props.tool)}
          onSubmit={submitted(
            () => void busy.run('give', () => props.onAnswer({ secrets: values })),
          )}
          actions={
            <>
              <Button
                type="submit"
                variant="primary"
                busy={busy.on('give')}
                disabled={busy.any || !given(wait.fields, values)}
                label="Give it"
              />
              {refuse}
            </>
          }
        >
          <Said>
            <Sent lines={sentShown(plainSent(props.input, names).lines, true).lines} />
            <SecretFields fields={wait.fields} asker={asker} values={values} onChange={change} />
          </Said>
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
  const busy = useBusy()
  const [values, setValues] = useForm<Record<string, Record<string, string | number | boolean>>>(
    'answers',
    {},
  )
  const requests = Object.entries(question.requests)
  const all = (action: 'decline' | 'cancel'): ServerAnswers =>
    Object.fromEntries(requests.map(([key]) => [key, { action }]))
  const set = (key: string, name: string, value: string | number | boolean) =>
    setValues((v) => ({ ...v, [key]: { ...v[key], [name]: value } }))
  const send = () =>
    void busy.run('send', () =>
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
          <Button
            type="submit"
            variant="primary"
            busy={busy.on('send')}
            disabled={busy.any}
            label="Send"
          />
          <Button
            busy={busy.on('decline')}
            disabled={busy.any}
            onClick={() => void busy.run('decline', () => props.onAnswer(all('decline')))}
            label="Refuse"
          />
          {/* Not now leaves the question unanswered, where Refuse says no. */}
          <Button
            variant="quiet"
            busy={busy.on('cancel')}
            disabled={busy.any}
            onClick={() => void busy.run('cancel', () => props.onAnswer(all('cancel')))}
            label="Not now"
          />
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
