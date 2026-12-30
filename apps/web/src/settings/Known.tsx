// What the Wicamarades know (ADR 0111): the notes of each one under its name, read a passage at a
// time. The person has a passage forgotten at once, puts it back, or corrects it where it is. No
// model is called.

import type { GatheredNotesView, NoteHeadView } from '@workers-intelligence-commons/wica-client'
import {
  cellsOf,
  correct,
  forget,
  type Forgotten,
  markdownOf,
  type NotePart,
  partsOf,
  putBack,
  wordsOf,
} from '@workers-intelligence-commons/wica-client/notes'
import { beginningOf } from '@workers-intelligence-commons/wica-client/passage'
import { useResource } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton, TextArea } from '@workers-intelligence-commons/components'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useWords } from '../language/i18n.ts'
import { Markdown } from '../markdown/Markdown.tsx'
import { LiveCrab } from '../rooms/Avatar.tsx'
import { Aside, Empty, Failure, Heading, P, Row, Stack, Unread } from '../ui/kit.tsx'
import { useFocusFirstField } from '../ui/focus.ts'
import { useReplaced } from '../ui/replaced.ts'
import { space, text } from '../ui/theme.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { Description, failureText, Fold, Loaded, Panel } from './frame.tsx'
import { type HeldNotes, type Outcome, useNote } from './use-note.ts'

/** The passages of a note shown before the person asks for the rest. */
const SHOWN = 30

export function Known() {
  const t = useWords()
  const gathered = useResource((client) => client.gatheredNotes())
  const kept = useRef<HeldNotes>(new Map())
  return (
    <Stack>
      <Description>{t('settings:knownExplained')}</Description>
      <P>{t('settings:knownPast')}</P>
      <Loaded resource={gathered} label={t('settings:knownLoading')}>
        {({ groups }) => <Groups groups={groups} kept={kept.current} />}
      </Loaded>
    </Stack>
  )
}

function Groups(props: { readonly groups: GatheredNotesView['groups']; readonly kept: HeldNotes }) {
  const t = useWords()
  const filled = props.groups.filter(({ notes }) => notes.length > 0)
  const without = props.groups.flatMap(({ agent, notes }) =>
    agent !== null && notes.length === 0 ? [agent.name] : [],
  )
  if (filled.length === 0) return <Empty>{t('settings:knownNothing')}</Empty>
  return (
    <>
      {filled.map(({ agent, notes }) => (
        <Fold
          key={agent?.id ?? ''}
          title={t('settings:knownBy', {
            who: agent?.name ?? t('settings:knownByAll'),
            count: notes.length,
          })}
          open={filled.length === 1}
        >
          {agent === null ? (
            <P>{t('settings:knownByAllWhat')}</P>
          ) : (
            <View aria-hidden>
              <LiveCrab id={agent.id} size={48} />
            </View>
          )}
          {notes.map((note) => (
            <Note key={note.path} note={note} kept={props.kept} />
          ))}
        </Fold>
      ))}
      {without.length === 0 ? null : (
        <P>{t('settings:knownWithout', { names: without.join(', ') })}</P>
      )}
    </>
  )
}

/** The name of a note under its root, without the ending of its file. */
function nameOf(path: string): string {
  const parts = path.split('/')
  return parts
    .slice(parts[0] === 'agent' ? 2 : 1)
    .join('/')
    .replace(/\.md$/u, '')
}

type Editing = { readonly from: number; readonly was: string; readonly words: string }

function Note(props: { readonly note: NoteHeadView; readonly kept: HeldNotes }) {
  const t = useWords()
  const { path } = props.note
  const { read, held, working, change } = useNote(path, props.kept)
  const [all, setAll] = useState(false)
  const [editing, setEditing] = useState<Editing | null>(null)
  /** What did not change and why, said by the line it was asked at: a note is taller than the screen. */
  const [failure, setFailure] = useState<{ readonly why: string; readonly at: number } | null>(null)
  /** Words the person wrote for a passage that is gone, which they may want elsewhere. */
  const [unsaved, setUnsaved] = useState<string | null>(null)
  /** What was forgotten last, whose "Undo" takes the focus. */
  const [last, setLast] = useState<string | null>(null)
  /** What the person asked back last, whose words are shown to them when it lost its place. */
  const [asked, setAsked] = useState<string | null>(null)
  const box = useRef<HTMLElement | null>(null)
  const body = held?.text ?? ''
  const parts = useMemo(() => partsOf(body), [body])

  // Another passage comes under the pointer: a second press meant for the first never acts on it.
  useReplaced(
    `${held?.version}|${editing?.from}|${held?.forgotten.map(({ id }) => id).join()}`,
    () => box.current,
  )

  const writing = useRef(editing)
  writing.current = editing
  const saving = useRef(false)
  /** Finds the passage being corrected again, where the note changed around it. */
  const find = () => {
    const now = writing.current
    const latest = props.kept.get(path)?.text
    if (now === null || latest === undefined) return
    const same = partsOf(latest).filter((part) => wordsOf(latest, part) === now.was)
    if (same.some(({ from }) => from === now.from)) return
    if (same.length === 1) {
      setEditing({ ...now, from: same[0]!.from })
      return
    }
    setUnsaved(now.words)
    setEditing(null)
    setFailure({ why: t('settings:knownChanged'), at: now.from })
  }
  useEffect(() => {
    if (!saving.current) find()
    // Only a new text moves its passages.
  }, [body])

  const isGeneral = path.startsWith('agent/') && path.split('/').slice(2).join('/') === 'general.md'
  const title = isGeneral ? t('settings:knownInstructions') : nameOf(path)

  const tell = (outcome: Outcome | null, at: number) => {
    if (outcome?.kind === 'changed') setFailure({ why: t('settings:knownChanged'), at })
    if (outcome?.kind === 'failed') setFailure({ why: failureText(outcome.failure), at })
    return outcome?.kind === 'done'
  }
  const forgetPart = async (part: NotePart) => {
    setFailure(null)
    const id = crypto.randomUUID()
    setLast(id)
    tell(await change((state) => forget(state, part, id)), part.from)
  }
  const undo = async ({ id, at }: Forgotten) => {
    setFailure(null)
    setAsked(id)
    const outcome = await change((state) => {
      const next = putBack(state, id)
      return next === state ? null : next
    }, true)
    // One that lost its place is said where the note shows it, with its words.
    const placed = props.kept.get(path)?.forgotten.some((gone) => gone.id === id)
    if (outcome?.kind !== 'changed' || placed) tell(outcome, at)
  }
  const save = async (part: NotePart, words: string) => {
    setFailure(null)
    if (words === wordsOf(body, part)) {
      setEditing(null)
      return
    }
    saving.current = true
    const saved = tell(await change((state) => correct(state, part, words)), part.from)
    saving.current = false
    if (saved) setEditing(null)
    else find()
  }

  if (held === undefined)
    return read.state === 'failed' ? (
      <Unread onRetry={read.reload}>{failureText(read.failure)}</Unread>
    ) : (
      <Skeleton lines={2} label={t('settings:knownNoteLoading')} />
    )

  const shown = all || parts.length <= SHOWN + 5 ? parts : parts.slice(0, SHOWN)
  const holes = held.forgotten.filter(({ inside }) => inside === null)
  /** What was forgotten just before the passage at `index`, or after the last one. */
  const holesBefore = (index: number) => {
    const after = index === 0 ? -1 : parts[index - 1]!.from
    const until = parts[index]?.from ?? Number.POSITIVE_INFINITY
    return holes
      .filter(({ at }) => at > after && at <= until)
      .map((gone) => (
        <Gone
          key={gone.id}
          gone={gone}
          focused={gone.id === last}
          busy={working}
          onUndo={() => void undo(gone)}
        />
      ))
  }
  /** The passage the failure is said after; none when it is before them all. */
  const failedAt = failure === null ? -1 : shown.findLastIndex(({ from }) => from <= failure.at)
  const said = failure === null ? null : <Said key={failure.why}>{failure.why}</Said>
  return (
    <WebView ref={box as never} role="group" aria-label={title} style={styles.note}>
      <Heading level={3}>{title}</Heading>
      {failedAt === -1 ? said : null}
      {unsaved === null ? null : (
        <Words
          said={t('settings:knownUnsaved')}
          words={unsaved}
          comes
          onClose={() => setUnsaved(null)}
        />
      )}
      {held.lost.map((gone) => (
        <Words
          key={gone.id}
          said={t('settings:knownLost')}
          words={gone.lines.join('\n')}
          comes={gone.id === asked}
        />
      ))}
      {parts.length === 0 && holes.length === 0 ? <Empty>{t('settings:knownEmpty')}</Empty> : null}
      {shown.map((part, index) => (
        <Fragment key={part.from}>
          {holesBefore(index)}
          {editing?.from === part.from ? (
            <Correct
              words={editing.words}
              busy={working}
              onWrite={(words) => setEditing({ ...editing, words })}
              onSave={() => void save(part, editing.words)}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <Passage
              body={body}
              part={part}
              busy={working}
              onForget={() => void forgetPart(part)}
              onCorrect={
                editing === null
                  ? () => {
                      const was = wordsOf(body, part)
                      setEditing({ from: part.from, was, words: was })
                    }
                  : null
              }
            />
          )}
          {index === failedAt ? said : null}
        </Fragment>
      ))}
      {shown.length === parts.length ? (
        holesBefore(parts.length)
      ) : (
        <Row>
          <Button
            variant="quiet"
            onClick={() => setAll(true)}
            label={t('settings:knownRest')}
            aria-label={t('settings:knownRestOf', { name: title })}
          />
        </Row>
      )}
    </WebView>
  )
}

/** How a passage begins, for the name of its buttons, without what draws a table. */
const nameOfPart = (kind: NotePart['kind'], words: string) =>
  beginningOf(
    kind === 'row' || kind === 'table' ? cellsOf(words.split('\n')[0]!).join(', ') : words,
  )

/** Why nothing changed, brought on the screen as it comes. */
function Said(props: { readonly children: string }) {
  const box = useRef<HTMLElement | null>(null)
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <WebView ref={box as never}>
      <Failure>{props.children}</Failure>
    </WebView>
  )
}

/** How far a passage stands from the edge, under those it belongs to. */
const inset = (depth: number) => ({ marginLeft: Math.min(depth, 3) * space[4] })

/** A passage, with what the person may do with it. */
function Passage(props: {
  readonly body: string
  readonly part: NotePart
  readonly busy: boolean
  readonly onForget: () => void
  /** `null` while another passage of the note is being corrected. */
  readonly onCorrect: (() => void) | null
}) {
  const t = useWords()
  const { part } = props
  const written = markdownOf(props.body, part)
  const words = nameOfPart(part.kind, wordsOf(props.body, part))
  return (
    <WebView style={[styles.passage, inset(part.depth)]}>
      <View style={styles.words}>
        {part.kind === 'row' ? (
          <WebText style={text.body}>{cellsOf(written).join(' · ')}</WebText>
        ) : (
          <Markdown text={written} />
        )}
      </View>
      <Row gap={space[1]}>
        <Button
          variant="quiet"
          disabled={props.busy}
          onClick={props.onForget}
          label={t('settings:forget')}
          aria-label={
            part.under === 0
              ? t('settings:forgetThis', { words })
              : t('settings:forgetWith', { words, count: part.under })
          }
        />
        <Button
          variant="quiet"
          disabled={props.busy || props.onCorrect === null}
          onClick={() => props.onCorrect?.()}
          label={t('settings:correct')}
          aria-label={t('settings:correctThis', { words })}
        />
        {part.under === 0 ? null : (
          <Aside>{t('settings:forgetUnder', { count: part.under })}</Aside>
        )}
      </Row>
    </WebView>
  )
}

/** Where a passage was, until the person leaves the page. */
function Gone(props: {
  readonly gone: Forgotten
  readonly focused: boolean
  readonly busy: boolean
  readonly onUndo: () => void
}) {
  const t = useWords()
  const words = nameOfPart(props.gone.kind, props.gone.lines.join('\n'))
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (props.focused) button.current?.focus()
    // Only as it comes.
  }, [])
  return (
    <WebView role="status" style={inset(props.gone.depth)}>
      <Row>
        <Aside>{t('settings:forgotten')}</Aside>
        <Button
          ref={button}
          variant="ink"
          disabled={props.busy}
          onClick={props.onUndo}
          label={t('settings:undoForget')}
          aria-label={t('settings:undoForgetThis', { words })}
        />
      </Row>
    </WebView>
  )
}

function Correct(props: {
  readonly words: string
  readonly busy: boolean
  readonly onWrite: (words: string) => void
  readonly onSave: () => void
  readonly onCancel: () => void
}) {
  const t = useWords()
  const box = useFocusFirstField()
  return (
    <Panel box={box}>
      <TextArea
        label={t('settings:correctWords')}
        rows={Math.min(12, Math.max(3, props.words.split('\n').length + 1))}
        value={props.words}
        onChange={(event) => props.onWrite(event.target.value)}
      />
      <Row>
        <Button
          busy={props.busy}
          disabled={props.words.trim() === ''}
          onClick={props.onSave}
          label={t('common:save')}
        />
        <Button variant="quiet" onClick={props.onCancel} label={t('common:cancel')} />
      </Row>
    </Panel>
  )
}

/** Words that are no longer in the note, for the person to take back. */
function Words(props: {
  readonly said: string
  readonly words: string
  /** They come from what the person just did, so they are brought on the screen. */
  readonly comes: boolean
  readonly onClose?: () => void
}) {
  const t = useWords()
  const { comes } = props
  const box = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (comes) box.current?.scrollIntoView({ block: 'nearest' })
  }, [comes])
  return (
    <Panel box={box}>
      <P>{props.said}</P>
      <WebText style={classes('wica-pre')}>{props.words}</WebText>
      {props.onClose === undefined ? null : (
        <Row>
          <Button variant="quiet" onClick={props.onClose} label={t('common:close')} />
        </Row>
      )}
    </Panel>
  )
}

const styles = StyleSheet.create({
  note: { gap: space[3] },
  passage: { gap: space[1] },
  words: { minWidth: 0, maxWidth: '100%' },
})
