// The sheet of a long errand (ADR 0102): a paper on the wall beside the calendar, which says how
// far the errand is, and its window, where the person ticks the steps, adds some and corrects them.

import { Button, Dialog, TextArea, TextInput } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import type { ClientResult, SheetStep, SheetView } from '@workers-intelligence-commons/wica-client'
import { useAround, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { explains } from '../explain/explanations.ts'
import { describe } from '../failures.ts'
import { Markdown } from '../markdown/Markdown.tsx'
import { ToastSlot, useNotice } from '../notices.tsx'
import { usePeople, useRooms, useSheet } from '../people/people.ts'
import { useShelfPlace } from '../shelf/place.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { Empty } from '../ui/kit.tsx'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import { answerStep, isWaiting, progressWords, writerOf } from './steps.ts'
import { type StepWaits, talkOf } from './waiting.ts'

export function Errand(props: {
  readonly room: string
  /** Whether the room is a channel, where a message calls who it is for. */
  readonly channel?: boolean
  readonly changes: boolean
}) {
  const t = useWords()
  const sheet = useSheet(props.room)
  const [open, setOpen] = useState(false)
  if (sheet === null && !open) return null
  return (
    <>
      {sheet === null ? null : (
        <WebPressable
          role="button"
          aria-haspopup="dialog"
          aria-label={t('rooms:seeSteps', { title: sheet.title, progress: progressWords(sheet) })}
          onPress={() => setOpen(true)}
          {...explains('errand')}
          style={classes('wica-errand wic-focus')}
        >
          <WebView style={classes('wica-errand-sheet')}>
            <WebText style={classes('wica-errand-title')}>{sheet.title}</WebText>
            <WebText style={classes('wica-errand-far')}>{progressWords(sheet)}</WebText>
            {sheet.steps.some(isWaiting) ? (
              <WebText style={classes('wica-step-waits')}>{t('rooms:stepWaits')}</WebText>
            ) : null}
          </WebView>
        </WebPressable>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={sheet?.title ?? t('rooms:sheetOff')}
      >
        {sheet === null ? (
          <Empty>{t('rooms:nothingHangs')}</Empty>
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
  const t = useWords()
  const { room, sheet, changes } = props
  const client = useWicaClient()
  const notice = useNotice()
  const { agents, channels } = useRooms()
  const { me, met } = usePeople()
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
  const here = new Set([room, ...(channels.find(({ id }) => id === room)?.members ?? [])])
  const writer = (step: SheetStep) =>
    writerOf(
      step,
      here,
      me?.id ?? null,
      ({ id }) => agents.find((it) => it.id === id)?.name ?? met.get(id)?.name,
    )
  const tick = (step: SheetStep) => {
    const by = agents.find(({ id }) => step.by.kind === 'agent' && id === step.by.id)
    const to = props.channel && by ? { id: by.id, name: by.name, owner: me?.id ?? '' } : undefined
    return run(step.id, async () =>
      isWaiting(step)
        ? answerStep(client, room, step, null, writer(step), to)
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
      text: t('rooms:stepRemoved', { name }),
      action: {
        label: t('rooms:putItBack'),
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
      text: t('rooms:sheetRemoved', { name: sheet.title }),
      action: {
        label: t('rooms:putItBack'),
        run: () => run('back', () => client.putBackSheet(room)),
      },
    })
  }
  return (
    <WebView style={classes('wica-steps')}>
      <WebText role="status" style={classes('wica-steps-far')}>
        {progressWords(sheet)}
      </WebText>
      <WebView role="list" aria-label={t('rooms:steps')} style={classes('wica-steps-list')}>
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
                disabled={!changes}
                // While it is written the box stays there, or the focus would leave it.
                onPress={() => (busy === null ? void tick(step) : undefined)}
                // The press of React Native takes Space on a button alone.
                onKeyDown={(event) => {
                  if (event.nativeEvent.key !== ' ') return
                  event.preventDefault()
                  if (!event.nativeEvent.repeat && changes && busy === null) void tick(step)
                }}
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
                    label={t('rooms:changeStep')}
                    onPress={() => setEditing(step.id)}
                  />
                  <IconButton
                    icon="x"
                    label={t('rooms:removeStep')}
                    onPress={() => void remove(step)}
                  />
                </WebView>
              ) : null}
              <WebView style={classes('wica-step-more')}>
                {writer(step) === null ? null : (
                  <WebText>{t('rooms:writtenBy', { name: writer(step)!.name })}</WebText>
                )}
                {isWaiting(step) ? (
                  <WebText style={classes('wica-step-waits')}>{t('rooms:stepWaits')}</WebText>
                ) : null}
                {step.description === '' ? null : <Markdown text={step.description} />}
                {place?.things
                  .filter(({ id }) => step.things.includes(id))
                  .map((thing) => (
                    <WebPressable
                      key={thing.id}
                      role="button"
                      aria-label={t('rooms:openThing', { name: thing.name })}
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
          <WebView style={classes('wica-steps-add')}>
            <TextInput
              label={t('rooms:anotherStep')}
              value={adding}
              maxLength={120}
              onChange={(event) => setAdding(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) void add()
              }}
            />
            <Button
              variant="ink"
              onClick={() => void add()}
              busy={busy === 'add'}
              disabled={adding.trim() === ''}
              label={t('rooms:addStep')}
            />
          </WebView>
          <WebView style={classes('wica-steps-foot')}>
            <Button
              variant="quiet"
              busy={busy === 'down'}
              onClick={() => void takeDown()}
              label={t('rooms:takeDown')}
            />
          </WebView>
        </>
      ) : null}
      {/* At the end, so that nothing a person aims at moves when a toast comes. */}
      <WebView style={classes('wica-stories-slot')}>
        <ToastSlot over />
      </WebView>
    </WebView>
  )
}

function EditStep(props: {
  readonly step: SheetStep
  readonly onCancel: () => void
  readonly onSave: (words: { name: string; description: string }) => Promise<void>
}) {
  const t = useWords()
  const [name, setName] = useState(props.step.name)
  const [description, setDescription] = useState(props.step.description)
  const [busy, setBusy] = useState(false)
  return (
    <WebView role="listitem" style={classes('wica-step-edit')}>
      <TextInput
        label={t('rooms:step')}
        value={name}
        maxLength={120}
        autoFocus
        onChange={(event) => setName(event.target.value)}
      />
      <TextArea
        label={t('rooms:moreAbout')}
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
          label={t('rooms:save')}
        />
        <Button variant="quiet" onClick={props.onCancel} label={t('common:cancel')} />
      </WebView>
    </WebView>
  )
}

/** Whom the answer to a step calls: the Wicamarade that waits for it, in a channel of several. */
export const calledFor = ({ agent, seat }: StepWaits) =>
  seat === undefined ? undefined : { id: agent.id, name: agent.name, owner: '' }

/** A step that waits for the person, as a story and in the hall: what it is, and that it is done. */
export function StepSheet({ waiting }: { readonly waiting: StepWaits }) {
  const t = useWords()
  const { step, title, writer } = waiting
  const client = useWicaClient()
  const notice = useNotice()
  const [busy, setBusy] = useState(false)
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{t('rooms:yourTurn', { title })}</WebText>
      {writer === null ? null : <WebText>{t('rooms:writtenBy', { name: writer.name })}</WebText>}
      <WebText style={classes('wica-step-story')}>{step.name}</WebText>
      {step.description === '' ? null : <Markdown text={step.description} />}
      <Button
        variant="primary"
        busy={busy}
        onClick={async () => {
          setBusy(true)
          const to = calledFor(waiting)
          const done = await answerStep(client, talkOf(waiting), step, null, writer, to)
          setBusy(false)
          if (!done.ok) notice({ text: describe(done.failure), warn: true })
        }}
        label={t('rooms:stepDone')}
      />
    </WebView>
  )
}
