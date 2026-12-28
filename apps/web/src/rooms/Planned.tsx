// The paper calendar on the wall of a Wicamarade that has something planned, and its window: every
// moment it wakes by itself, what for and how often, each with a way to postpone it and to stop it.
// Both follow the person's index, so they stay true while they are looked at.

import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import type { ClientFailure, TimerRow } from '@workers-intelligence-commons/wica-client'
import type { CheckView } from '@workers-intelligence-commons/wica-client/api'
import { Icon } from '@workers-intelligence-commons/icons'
import {
  usePlanned,
  useResource,
  useWatching,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable } from 'react-native'
import { explains } from '../explain/explanations.ts'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import { useRooms } from '../people/people.ts'
import { Failure, P, submitOnEnter } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import {
  calendarPage,
  caughtUp,
  fieldValue,
  followed,
  followingOf,
  isCheck,
  laterChoices,
  type Line,
  lineKey,
  linesOf,
  lookWords,
  momentWords,
  type Moved,
  movedTo,
  onPaper,
  placeWords,
  type PlannedRow,
  repeatWords,
  short,
  type Taken,
  wasWords,
  watchingWords,
  watchWords,
  whenWords,
} from './planned.ts'

/** The time, read again often enough for "now" and "tomorrow" to stay true. */
function useClock(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

type Of = {
  readonly agentId: string
  readonly name: string
  /** The organization whose role lets the person only read this room; `null` when they may change it. */
  readonly reads: { readonly name: string } | null
  readonly paused: boolean
}

/** The calendar and, once it is clicked, its window; nothing when nothing is planned. */
export function Planned(props: Of) {
  const { channels } = useRooms()
  const planned = usePlanned(props.agentId)
  const watching = useWatching(props.agentId)
  // What it planned in a channel waits while that channel is in the trash.
  const rows = useMemo(
    (): readonly PlannedRow[] =>
      [...planned, ...watching].filter(
        ({ channelId }) => channelId === undefined || channels.some(({ id }) => id === channelId),
      ),
    [planned, watching, channels],
  )
  const [open, setOpen] = useState(false)
  const now = useClock()
  // A check that looks every few minutes mostly wakes nobody, so the paper never gives its next look.
  const next = onPaper(rows)
  const checks = rows.filter(isCheck)
  return (
    <>
      {rows.length === 0 ? null : (
        <Calendar
          next={next}
          watched={watchingWords(checks, props.paused)}
          now={now}
          onPress={() => setOpen(true)}
          {...props}
        />
      )}
      {open ? (
        <PlannedWindow
          {...props}
          rows={rows}
          now={now}
          placeOf={(id) => {
            const channel = channels.find((one) => one.id === id)
            const title = channel?.title || 'Untitled'
            return placeWords(title, channel?.stopped === true && !props.paused)
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  )
}

function Calendar(props: {
  readonly name: string
  /** The next wake-up the person can count on. */
  readonly next: TimerRow | undefined
  /** What it says without one, of what its Wicamarade watches for. */
  readonly watched: string
  readonly now: Date
  readonly onPress: () => void
}) {
  const at = props.next === undefined ? null : new Date(props.next.nextAt)
  const words = at === null ? props.watched : whenWords(at, props.now)
  const page = at === null ? null : calendarPage(at)
  return (
    <Pressable
      role="button"
      aria-haspopup="dialog"
      aria-label={`${at === null ? '' : 'Next: '}${words}. See what ${props.name} has planned`}
      onPress={props.onPress}
      {...explains('planned')}
      style={classes('wica-planned wic-focus')}
    >
      <WebView style={classes('wica-planned-sheet')}>
        <WebText style={classes('wica-planned-month')}>{page?.month ?? ''}</WebText>
        <WebText style={classes('wica-planned-day')}>
          {page?.day ?? <Icon name="eye" size={24} />}
        </WebText>
        <WebText style={classes('wica-planned-when')}>{words}</WebText>
      </WebView>
    </Pressable>
  )
}

/** Why a line did not move, and whether the time it was asked for is over. */
type Refused = { readonly said: string; readonly over: boolean }

function PlannedWindow(
  props: Of & {
    readonly rows: readonly PlannedRow[]
    readonly now: Date
    readonly placeOf: (channelId: string) => string
    readonly onClose: () => void
  },
) {
  const { name, rows, now, reads } = props
  const client = useWicaClient()
  const notice = useNotice()
  const [taken, setTaken] = useState<ReadonlyMap<string, Taken>>(new Map())
  const [order, setOrder] = useState<readonly string[]>([])
  /** When each line woke before the person moved it in this window. */
  const [before, setBefore] = useState<ReadonlyMap<string, string>>(new Map())
  const [said, setSaid] = useState('')
  const held = caughtUp(taken, rows)
  if (held !== taken) setTaken(held)
  const timers = rows.filter((row): row is TimerRow => !isCheck(row))
  /** What was moved here, kept as the server answered until its list shows it. */
  const [moved, setMoved] = useState<ReadonlyMap<string, Moved>>(new Map())
  const ahead = followed(moved, timers)
  if (ahead !== moved) setMoved(ahead)
  const lines = linesOf(
    order,
    rows.map((row) => ahead.get(lineKey(row))?.row ?? row),
    held,
  )
  const keys = lines.map(({ key }) => key)
  if (keys.join('\n') !== order.join('\n')) setOrder(keys)

  // However the person leaves, the browser's way back included, what they stopped can still be put
  // back: the calendar may be gone with the last of it. What the server has not answered yet
  // speaks for itself once it does.
  const away = useRef(false)
  const latest = useRef(held)
  useEffect(() => {
    latest.current = held
  })
  useEffect(() => {
    away.current = false
    return () => {
      away.current = true
      const gone = [...latest.current.values()].filter(({ state }) => state === 'stopped')
      if (gone.length > 0)
        offer(
          client,
          notice,
          gone.map(({ row }) => row),
          name,
        )
    }
  }, [client, notice, name])

  const looks = useLooks(rows, now)
  const take = (row: PlannedRow, state: Taken['state'] | null) =>
    setTaken((all) => {
      const next = new Map(all)
      const key = lineKey(row)
      if (state === null) next.delete(key)
      else next.set(key, { row, state, left: all.get(key)?.left ?? false })
      return next
    })
  const stop = async (row: PlannedRow) => {
    take(row, 'stopping')
    const done = await client.cancelTimer(row.conversationId, row.id)
    // It may have fired or been stopped just before: then there is nothing to put back.
    const stopped = done.ok && done.value.cancelled
    take(row, stopped ? 'stopped' : null)
    if (stopped) setSaid(`Stopped: ${row.note}`)
    if (away.current) {
      if (stopped) offer(client, notice, [row], name)
      else if (!done.ok) notice({ text: describe(done.failure), warn: true })
    }
    return done.ok ? null : describe(done.failure)
  }
  const putBack = async (row: PlannedRow) => {
    take(row, 'returning')
    const done = await client.restoreTimer(row.conversationId, row.id)
    if (!done.ok) {
      take(row, 'stopped')
      if (away.current) refusedBack(client, notice, [{ row, failure: done.failure }], name)
      return notBack(done.failure, name)
    }
    // One whose moment has passed wakes the Wicamarade at once, and may never show again.
    take(row, isCheck(row) || new Date(row.nextAt) > new Date() ? 'back' : null)
    setSaid(`Put back: ${row.note}`)
    return null
  }
  const postpone = async (row: TimerRow, to: Date): Promise<Refused | null> => {
    const done = await client.postponeTimer(row.conversationId, row.id, {
      from: row.nextAt,
      at: to.toISOString(),
    })
    if (!done.ok) {
      const { failure } = done
      if (failure._tag === 'InvalidTimer')
        return { said: `It did not move: it has just woken ${name}, or was stopped.`, over: true }
      if (failure._tag !== 'TimerMoved') return { said: describe(failure), over: false }
      setMoved((all) => new Map([...all].filter(([key]) => key !== lineKey(row))))
      // The list this window follows may not show it yet.
      const planned = await client.timers(row.conversationId)
      const changed = planned.ok ? planned.value.timers.find(({ id }) => id === row.id) : undefined
      const shown =
        changed === undefined ? '' : `, to ${momentWords(new Date(changed.nextAt), new Date())}`
      return { said: `It did not move: its time has just changed${shown}.`, over: true }
    }
    setMoved((all) => {
      const key = lineKey(row)
      return new Map([...all, [key, movedTo(row, done.value.nextAt, all.get(key))]])
    })
    setBefore((all) =>
      all.has(lineKey(row)) ? all : new Map([...all, [lineKey(row), row.nextAt]]),
    )
    setSaid(`Moved to ${momentWords(to, new Date())}`)
    return null
  }
  return (
    <Dialog title={`What ${name} has planned`} open onClose={props.onClose}>
      <WebView style={classes('wica-plans')}>
        {reads !== null ? (
          <P>{`Your role in ${reads.name} lets you read this, and what is planned waits meanwhile. An admin of it can change your role.`}</P>
        ) : props.paused ? (
          <P>
            {timers.length === 0 && rows.length > 0
              ? `${name} is paused, and watches for nothing until you resume it.`
              : `${name} is paused. What comes due leaves this list, and ${name} does it once you resume it.`}
          </P>
        ) : null}
        {lines.length === 0 ? (
          <P>
            {props.paused ? 'Nothing else is planned.' : `${name} has nothing planned any more.`}
          </P>
        ) : null}
        {lines.length === 0 ? null : (
          <WebView role="list" style={classes('wica-plans-list')}>
            {lines.map((line) => (
              <PlannedLine
                key={line.key}
                line={line}
                now={now}
                channel={
                  line.row.channelId === undefined ? null : props.placeOf(line.row.channelId)
                }
                before={before.get(line.key) ?? null}
                last={looks.get(line.key)?.last}
                askedBy={looks.get(line.key)?.askedBy ?? null}
                name={name}
                paused={props.paused}
                fixed={reads !== null}
                onStop={() => stop(line.row)}
                onPutBack={() => putBack(line.row)}
                onPostpone={postpone}
              />
            ))}
          </WebView>
        )}
        <WebText role="status" style={classes('wic-unseen')}>
          {said}
        </WebText>
      </WebView>
    </Dialog>
  )
}

const notBack = (failure: ClientFailure, name: string) =>
  failure._tag === 'InvalidTimer'
    ? 'It can no longer be put back.'
    : failure._tag === 'TooManyChecks'
      ? `${name} already watches for as many things as it can. Stop one of them, then put this one back.`
      : describe(failure)

/** Says why some were not put back, and offers again those that only lack room. */
function refusedBack(
  client: ReturnType<typeof useWicaClient>,
  notice: ReturnType<typeof useNotice>,
  refused: readonly { readonly row: PlannedRow; readonly failure: ClientFailure }[],
  name: string,
) {
  const full = refused.filter(({ failure }) => failure._tag === 'TooManyChecks')
  const other = refused.find((one) => !full.includes(one))
  if (other) notice({ text: notBack(other.failure, name), warn: true })
  if (full[0])
    offer(
      client,
      notice,
      full.map(({ row }) => row),
      name,
      notBack(full[0].failure, name),
    )
}

/** Offers to put back what was stopped, once its line is out of sight. */
function offer(
  client: ReturnType<typeof useWicaClient>,
  notice: ReturnType<typeof useNotice>,
  gone: readonly PlannedRow[],
  name: string,
  said?: string,
) {
  const [first] = gone
  if (first === undefined) return
  notice({
    text:
      said ??
      (gone.length === 1
        ? `Stopped: “${short(first.note)}”`
        : `${gone.length} planned things stopped`),
    ...(said === undefined ? {} : { warn: true }),
    stays: true,
    action: {
      label: gone.length === 1 ? 'Put it back' : 'Put them back',
      run: async () => {
        const done = await Promise.all(
          gone.map((row) => client.restoreTimer(row.conversationId, row.id)),
        )
        refusedBack(
          client,
          notice,
          done.flatMap((one, i) => (one.ok ? [] : [{ row: gone[i]!, failure: one.failure }])),
          name,
        )
      },
    },
  })
}

/**
 * Who asked for each line, and what each check last answered, by the key of the line. The list the
 * window follows leaves them out, because an answer changes at every look, so they are read here
 * again as the clock of the window goes on.
 */
function useLooks(rows: readonly PlannedRow[], now: Date): ReadonlyMap<string, Look> {
  const conversations = [...new Set(rows.map((row) => row.conversationId))].toSorted()
  const states = rows.map((row) => `${row.id} ${isCheck(row) ? row.state : ''}`).join()
  const looks = useResource(async (client) => {
    const read = await Promise.all(
      conversations.map(async (id) => ({ id, answer: await client.timers(id) })),
    )
    const refused = read.find(({ answer }) => !answer.ok)?.answer
    if (refused && !refused.ok) return refused
    const found = new Map<string, Look>()
    for (const { id, answer } of read)
      if (answer.ok)
        for (const one of [...answer.value.timers, ...answer.value.checks])
          found.set(lineKey({ conversationId: id, id: one.id }), {
            askedBy: one.askedBy,
            ...('last' in one ? { last: one.last } : {}),
          })
    return { ok: true as const, value: found }
  }, conversations.join())
  const { reload } = looks
  const some = conversations.length > 0
  useEffect(() => {
    if (some) void reload()
  }, [some, reload, now, states])
  return looks.state === 'ready' ? looks.value : NOT_READ
}

type Look = { readonly askedBy: string | null; readonly last?: CheckView['last'] }

const NOT_READ: ReadonlyMap<string, Look> = new Map()

function PlannedLine(props: {
  readonly line: Line
  readonly now: Date
  /** The channel it wakes in, by its name; `null` in its own room. */
  readonly channel: string | null
  readonly before: string | null
  /** The last answer of a check, once it is read. */
  readonly last: CheckView['last'] | undefined
  /** The name of who asked for it, when that is not the owner of the Wicamarade. */
  readonly askedBy: string | null
  readonly name: string
  readonly paused: boolean
  /** Whether the person may only read it. */
  readonly fixed: boolean
  readonly onStop: () => Promise<string | null>
  readonly onPutBack: () => Promise<string | null>
  readonly onPostpone: (seen: TimerRow, to: Date) => Promise<Refused | null>
}) {
  const { row, stopped } = props.line
  /**
   * The line as it was when the person began to choose a later moment. The choice is about that
   * time even if it comes or changes meanwhile, and is then refused instead of moving another one.
   */
  const [seen, setSeen] = useState<TimerRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const line = useRef<unknown>(null)
  /** The button the focus goes to once the one that was pressed has left. */
  const [next, setNext] = useState<string | null>(null)
  useEffect(() => {
    if (next === null) return
    const button = (line.current as HTMLElement | null)?.querySelector<HTMLElement>(
      `[data-plan="${next}"]`,
    )
    if (!button) return
    button.focus()
    setNext(null)
  })
  const run = async (what: () => Promise<string | null>, then: string) => {
    if (busy) return
    setBusy(true)
    setFailure(null)
    const failed = await what()
    setBusy(false)
    setFailure(failed)
    if (failed !== null) return
    setSeen(null)
    setNext(then)
  }
  const choose = async (from: TimerRow, to: Date) => {
    let over = false
    await run(async () => {
      const refused = await props.onPostpone(from, to)
      over = refused?.over ?? false
      return refused?.said ?? null
    }, 'postpone')
    // What was offered was about a time that is gone: choosing again starts from the new one.
    if (!over) return
    setSeen(null)
    setNext('postpone')
  }
  const check = isCheck(row) ? row : null
  const timer = isCheck(row) ? null : row
  const at = timer === null ? null : new Date(timer.nextAt)
  const how = [
    `${check === null ? '' : 'looks '}${repeatWords(row.everyMs)}`,
    ...(timer?.movedFrom === undefined
      ? []
      : [`moved this once from ${momentWords(new Date(timer.movedFrom), props.now)}`]),
    ...(props.channel === null ? [] : [`in ${props.channel}`]),
    ...(props.askedBy === null ? [] : [`asked by ${props.askedBy}`]),
  ]
  return (
    <WebView
      ref={line as never}
      role="listitem"
      style={classes(`wica-plan${stopped ? ' wica-plan-stopped' : ''}`)}
    >
      <WebView style={classes('wica-plan-text')}>
        <WebText style={classes('wica-plan-when')}>
          {stopped
            ? 'Stopped'
            : check === null
              ? at && whenWords(at, props.now)
              : watchWords(check.state, props.paused)}
          <WebText style={classes('wica-plan-how')}>
            {` · ${[...(stopped && at ? [wasWords(at, props.now)] : []), ...how].join(', ')}`}
          </WebText>
        </WebText>
        <WebText role="paragraph" style={classes('wica-plan-note')}>
          {row.note}
        </WebText>
        {check === null || stopped ? null : (
          <WebText role="paragraph" style={classes('wica-plan-look')}>
            {lookWords(props.last, props.now, check.state === 'stopped', props.name)}
          </WebText>
        )}
        {check !== null && !stopped && props.last?.answer === 'failed' ? (
          <Wrong note={row.note} text={props.last.text ?? ''} />
        ) : null}
      </WebView>
      {props.fixed ? null : (
        // Stop keeps the right place and nothing takes it once pressed, so that a second click
        // that slips undoes nothing.
        <WebView style={classes('wica-plan-buttons')}>
          <WebView style={classes('wica-plan-slot')}>
            {stopped ? (
              <Button
                data-plan="back"
                variant="ink"
                busy={busy}
                label="Put back"
                aria-label={`Put back: ${row.note}`}
                onClick={() => void run(props.onPutBack, check === null ? 'postpone' : 'stop')}
              />
            ) : timer === null ? (
              check?.state === 'waiting' ? (
                <LinkButton look="ink" to={{ page: 'home' }} label="Answer" />
              ) : null
            ) : (
              <Button
                data-plan="postpone"
                variant="quiet"
                disabled={busy}
                label="Postpone"
                aria-label={`Postpone: ${row.note}`}
                aria-expanded={seen !== null}
                onClick={() => {
                  setSeen(seen === null ? timer : null)
                  setFailure(null)
                }}
              />
            )}
          </WebView>
          <WebView style={classes('wica-plan-slot')}>
            {stopped ? null : (
              <Button
                data-plan="stop"
                variant="quiet"
                disabled={busy}
                label="Stop"
                aria-label={`Stop: ${row.note}`}
                onClick={() => void run(props.onStop, 'back')}
              />
            )}
          </WebView>
        </WebView>
      )}
      {seen !== null && !stopped && !props.fixed ? (
        <Later
          at={new Date(seen.nextAt)}
          now={props.now}
          following={() => followingOf(seen, new Date())}
          before={seen.everyMs === null ? props.before : (seen.movedFrom ?? null)}
          busy={busy}
          onChoose={(to) => void choose(seen, to)}
        />
      ) : null}
      {failure === null ? null : <Failure>{failure}</Failure>}
    </WebView>
  )
}

/** The exact text of a failure, once the person asks for it: it is about the script. */
function Wrong(props: { readonly note: string; readonly text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <WebView style={classes('wica-plan-wrong')}>
      <Button
        variant="quiet"
        label="What went wrong"
        aria-label={`What went wrong: ${props.note}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      {open ? (
        <WebText role="paragraph" style={classes('wica-plan-error')}>
          {props.text}
        </WebText>
      ) : null}
    </WebView>
  )
}

/** The moments a line can move to: ready ones to click, and a date of one's own. */
function Later(props: {
  readonly at: Date
  readonly now: Date
  /** The time after it, of what repeats: only this one moves, and no later than that. */
  readonly following: () => Date | null
  readonly before: string | null
  readonly busy: boolean
  readonly onChoose: (to: Date) => void
}) {
  const { at, now } = props
  const following = props.following()
  const choices = laterChoices(at, now, following)
  const back = props.before === null ? null : new Date(props.before)
  const [own, setOwn] = useState<string | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  const chooseOwn = () => {
    const to = new Date(own ?? '')
    if (Number.isNaN(to.getTime())) return setWrong('Pick a day and a time.')
    const last = props.following()
    // The field has no seconds: in the minute of the next one, it means the next one.
    if (last !== null && own === fieldValue(last)) return props.onChoose(last)
    if (to <= new Date()) return setWrong('This moment has passed. Pick a later one.')
    if (last !== null && to > last)
      return setWrong(`The next one comes ${momentWords(last, now)}. Pick a moment before it.`)
    props.onChoose(to)
  }
  return (
    <WebView role="group" aria-label="Postpone it to" style={classes('wica-plan-later')}>
      {following === null ? null : (
        <P>{`Only this time moves. The next one still comes ${momentWords(following, now)}.`}</P>
      )}
      <WebView style={classes('wica-plan-choices')}>
        {[
          ...choices,
          ...(back !== null && back > now && back.getTime() !== at.getTime()
            ? [{ label: 'As it was before', at: back }]
            : []),
        ].map((choice) => (
          <Pressable
            key={choice.label}
            role="button"
            disabled={props.busy}
            onPress={() => props.onChoose(choice.at)}
            style={classes('wica-option wica-plan-choice wic-focus')}
          >
            <WebText style={classes('wica-option-label')}>{choice.label}</WebText>
            <WebText style={classes('wica-option-text')}>{whenWords(choice.at, now)}</WebText>
          </Pressable>
        ))}
        {own === null ? (
          <Pressable
            role="button"
            disabled={props.busy}
            onPress={() => setOwn(fieldValue((choices[1] ?? choices[0])?.at ?? at))}
            style={classes('wica-option wica-plan-choice wic-focus')}
          >
            <WebText style={classes('wica-option-label')}>Another date</WebText>
            <WebText style={classes('wica-option-text')}>you pick it</WebText>
          </Pressable>
        ) : null}
      </WebView>
      {own === null ? null : (
        <WebView style={classes('wica-plan-own')}>
          <TextInput
            label="The day and the time"
            // The browser's own field for a date and a time, which the design system does not name.
            type={'datetime-local' as 'text'}
            autoFocus
            value={own}
            min={fieldValue(now)}
            {...(following === null ? {} : { max: fieldValue(following) })}
            error={wrong}
            onChange={(e) => {
              setOwn(e.target.value)
              setWrong(null)
            }}
            {...submitOnEnter(chooseOwn)}
          />
          <Button variant="ink" busy={props.busy} label="Move it there" onClick={chooseOwn} />
        </WebView>
      )}
    </WebView>
  )
}
