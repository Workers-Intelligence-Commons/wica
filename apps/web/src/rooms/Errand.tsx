// The sheet of a long errand (ADR 0093): a paper on the wall beside the calendar, which says how
// far the errand is, and its window, where the person ticks the steps, adds some and corrects them.

import { Button, Dialog, TextArea, TextInput } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import type { ClientResult, SheetStep, SheetView } from '@workers-intelligence-commons/wica-client'
import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useState } from 'react'
import { explains } from '../explain/explanations.ts'
import { describe } from '../failures.ts'
import { Markdown } from '../markdown/Markdown.tsx'
import { useNotice } from '../notices.tsx'
import { usePeople, useRooms, useSheet } from '../people/people.ts'
import { useShelfPlace } from '../shelf/place.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty } from '../ui/kit.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { answerStep, isWaiting, progressWords } from './steps.ts'
import { type StepWaits, talkOf } from './waiting.ts'

export function Errand(props: {
  readonly room: string
  /** Whether the room is a channel, where a message calls who it is for. */
  readonly channel?: boolean
  readonly changes: boolean
}) {
  const sheet = useSheet(props.room)
  const [open, setOpen] = useState(false)
  if (sheet === null && !open) return null
  return (
    <>
      {sheet === null ? null : (
        <WebPressable
          role="button"
          aria-haspopup="dialog"
          aria-label={`${sheet.title}: ${progressWords(sheet)}. See the steps`}
          onPress={() => setOpen(true)}
          {...explains('errand')}
          style={classes('wica-errand wic-focus')}
        >
          <WebView style={classes('wica-errand-sheet')}>
            <WebText style={classes('wica-errand-title')}>{sheet.title}</WebText>
            <WebText style={classes('wica-errand-far')}>{progressWords(sheet)}</WebText>
            {sheet.steps.some(isWaiting) ? (
              <WebText style={classes('wica-step-waits')}>Waits for you</WebText>
            ) : null}
          </WebView>
        </WebPressable>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={sheet?.title ?? 'The sheet is off the wall'}
      >
        {sheet === null ? (
          <Empty>Nothing hangs here any more.</Empty>
        ) : (
          <Steps {...props} sheet={sheet} onClose={() => setOpen(false)} />
        )}
      </Dialog>
    </>
  )
}

function Steps(props: {
  readonly room: string
  readonly channel?: boolean
  readonly changes: boolean
  readonly sheet: SheetView
  readonly onClose: () => void
}) {
  const { room, sheet, changes } = props
  const client = useWicaClient()
  const notice = useNotice()
  const { agents } = useRooms()
  const { me } = usePeople()
  const { reload } = useAround()
  const place = useShelfPlace()
  const [adding, setAdding] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (what: string, change: () => ClientResult<unknown>) => {
    setBusy(what)
    const done = await change()
    setBusy(null)
    // A sheet of someone else comes with what they share, which no stream tells.
    void reload()
    if (!done.ok) notice({ text: describe(done.failure), warn: true })
    return done.ok
  }
  const tick = (step: SheetStep) => {
    const by = agents.find(({ id }) => step.by.kind === 'agent' && id === step.by.id)
    const to = props.channel && by ? { id: by.id, name: by.name, owner: me?.id ?? '' } : undefined
    return run(step.id, async () =>
      isWaiting(step)
        ? answerStep(client, room, step, null, to)
        : client.changeStep(room, step.id, { state: step.state === 'done' ? 'to_do' : 'done' }),
    )
  }
  const add = async () => {
    const name = adding.trim()
    if (name === '') return
    if (await run('add', () => client.addSteps(room, { steps: [{ name }] }))) setAdding('')
  }
  const remove = async (step: SheetStep) => {
    const after = sheet.steps[sheet.steps.indexOf(step) + 1]?.id
    if (!(await run(step.id, () => client.removeStep(room, step.id)))) return
    const { name, description, state, things } = step
    notice({
      text: `“${name}” is off the sheet.`,
      action: {
        label: 'Put it back',
        run: () =>
          run('add', () =>
            client.addSteps(room, {
              steps: [{ name, description, state, things }],
              ...(after === undefined ? {} : { before: after }),
            }),
          ),
      },
    })
  }
  const takeDown = async () => {
    if (!(await run('down', () => client.takeDownSheet(room)))) return
    props.onClose()
    notice({
      text: `“${sheet.title}” is off the wall.`,
      action: { label: 'Put it back', run: () => run('back', () => client.putBackSheet(room)) },
    })
  }
  return (
    <WebView style={classes('wica-steps')}>
      <WebText role="status" style={classes('wica-steps-far')}>
        {progressWords(sheet)}
      </WebText>
      <WebView role="list" aria-label="Steps" style={classes('wica-steps-list')}>
        {sheet.steps.map((step) =>
          editing === step.id ? (
            <EditStep
              key={step.id}
              step={step}
              onCancel={() => setEditing(null)}
              onSave={async (words) => {
                if (await run(step.id, () => client.changeStep(room, step.id, words)))
                  setEditing(null)
              }}
            />
          ) : (
            <WebView
              key={step.id}
              role="listitem"
              style={classes(`wica-step wica-step-${step.state}`)}
            >
              <WebPressable
                role="checkbox"
                aria-checked={step.state === 'done'}
                aria-label={step.name}
                aria-busy={busy === step.id}
                disabled={!changes || busy !== null}
                onPress={() => void tick(step)}
                style={classes('wica-step-tick wic-focus')}
              >
                <WebView style={classes('wica-step-box')}>
                  {step.state === 'done' ? <Icon name="check" size={20} /> : null}
                </WebView>
                <WebText style={classes('wica-step-name')}>{step.name}</WebText>
              </WebPressable>
              {changes ? (
                <WebView style={classes('wica-step-acts')}>
                  <IconButton
                    icon="pencil-simple"
                    label="Change this step"
                    onPress={() => setEditing(step.id)}
                  />
                  <IconButton
                    icon="x"
                    label="Take this step off"
                    onPress={() => void remove(step)}
                  />
                </WebView>
              ) : null}
              <WebView style={classes('wica-step-more')}>
                {isWaiting(step) ? (
                  <WebText style={classes('wica-step-waits')}>Waits for you</WebText>
                ) : null}
                {step.description === '' ? null : <Markdown text={step.description} />}
                {place?.things
                  .filter(({ id }) => step.things.includes(id))
                  .map((thing) => (
                    <WebPressable
                      key={thing.id}
                      role="button"
                      aria-label={`Open ${thing.name}`}
                      onPress={() => {
                        props.onClose()
                        place.show(thing.id)
                      }}
                      style={classes('wica-step-thing wic-focus')}
                    >
                      <Icon name="paperclip" size={16} />
                      <WebText style={classes('wica-step-thing-name')}>{thing.name}</WebText>
                    </WebPressable>
                  ))}
              </WebView>
            </WebView>
          ),
        )}
      </WebView>
      {changes ? (
        <>
          <form
            className="wica-steps-add"
            onSubmit={(event) => {
              event.preventDefault()
              void add()
            }}
          >
            <TextInput
              label="Another step"
              value={adding}
              maxLength={120}
              onChange={(event) => setAdding(event.target.value)}
            />
            <Button
              type="submit"
              variant="ink"
              busy={busy === 'add'}
              disabled={adding.trim() === ''}
              label="Add it"
            />
          </form>
          <WebView style={classes('wica-steps-foot')}>
            <Button
              variant="quiet"
              busy={busy === 'down'}
              onClick={() => void takeDown()}
              label="Take the sheet down"
            />
          </WebView>
        </>
      ) : null}
    </WebView>
  )
}

function EditStep(props: {
  readonly step: SheetStep
  readonly onCancel: () => void
  readonly onSave: (words: { name: string; description: string }) => Promise<void>
}) {
  const [name, setName] = useState(props.step.name)
  const [description, setDescription] = useState(props.step.description)
  const [busy, setBusy] = useState(false)
  return (
    <WebView role="listitem" style={classes('wica-step-edit')}>
      <TextInput
        label="Step"
        value={name}
        maxLength={120}
        autoFocus
        onChange={(event) => setName(event.target.value)}
      />
      <TextArea
        label="More about it"
        value={description}
        maxLength={2000}
        rows={3}
        onChange={(event) => setDescription(event.target.value)}
      />
      <WebView style={classes('wica-owns-acts')}>
        <Button
          variant="ink"
          busy={busy}
          disabled={name.trim() === ''}
          onClick={() => {
            setBusy(true)
            void props
              .onSave({ name: name.trim(), description: description.trim() })
              .finally(() => setBusy(false))
          }}
          label="Save"
        />
        <Button variant="quiet" onClick={props.onCancel} label="Cancel" />
      </WebView>
    </WebView>
  )
}

/** Whom the answer to a step calls: the Wicamarade that waits for it, in a channel of several. */
export const calledFor = ({ agent, seat }: StepWaits) =>
  seat === undefined ? undefined : { id: agent.id, name: agent.name, owner: '' }

/** A step that waits for the person, as a story and in the hall: what it is, and that it is done. */
export function StepSheet({ waiting }: { readonly waiting: StepWaits }) {
  const { step, title } = waiting
  const client = useWicaClient()
  const notice = useNotice()
  const [busy, setBusy] = useState(false)
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{`${title}: your turn`}</WebText>
      <WebText style={classes('wica-step-story')}>{step.name}</WebText>
      {step.description === '' ? null : <Markdown text={step.description} />}
      <Button
        variant="primary"
        busy={busy}
        onClick={async () => {
          setBusy(true)
          const done = await answerStep(client, talkOf(waiting), step, null, calledFor(waiting))
          setBusy(false)
          if (!done.ok) notice({ text: describe(done.failure), warn: true })
        }}
        label="It is done"
      />
    </WebView>
  )
}
