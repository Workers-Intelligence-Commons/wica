// The tray of the person's tools (the wica-interface skill, "Play, not a display"), opened from the
// hall and from a Wicamarade's wall. Each tool is a scrap of paper the person drags onto a door, a
// row of the list of rooms or the wall of a room, which gives the tool to that Wicamarade. Some
// people cannot drag, so the same gift is a click or a key away: in a room, a press gives the
// tool to its Wicamarade, or takes it back; in the hall, it opens the choice of a Wicamarade. The
// drag follows the pointer, so a mouse, a finger and a pen drag alike.

import type { ConnectorView } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useRef } from 'react'
import { Pressable } from 'react-native'
import { describe } from '../failures.ts'
import { Link } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import { Popover } from '@workers-intelligence-commons/components'
import { momentText } from '../settings/tree.ts'
import { Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { LiveCrab } from './Avatar.tsx'
import { drags, GIFT_TO, giftTargetOf, giftWords, usable, usesNow } from './gift.ts'

/** A Wicamarade a tool can go to. */
export type Receiver = { readonly id: string; readonly name: string }

/** The attributes that make a door, a row or a wall take a tool dropped on it. */
export const giftPlace = (receiver: Receiver) => ({
  dataSet: { giftTo: receiver.id, giftName: receiver.name },
})

/**
 * Gives a tool to a Wicamarade, or takes it back with `take`, and says in a toast what changes;
 * answers whether its list changed.
 */
export function useGiveTool() {
  const client = useWicaClient()
  const notice = useNotice()
  return async (
    receiver: Receiver,
    tool: Pick<ConnectorView, 'id' | 'name'>,
    take = false,
  ): Promise<boolean> => {
    const agent = await client.agent(receiver.id)
    if (!agent.ok) {
      notice({ text: describe(agent.failure), warn: true })
      return false
    }
    const name = receiver.name || agent.value.name
    const { uses, until } = usesNow(agent.value, 'connector', tool.id)
    if (uses !== take && until === null) {
      notice({ text: giftWords(take ? 'lacked' : 'had', name, tool.name) })
      return false
    }
    const change = take ? client.takeFromAgent : client.giveToAgent
    const saved = await change(receiver.id, 'connector', tool.id)
    if (!saved.ok) {
      notice({ text: describe(saved.failure), warn: true })
      return false
    }
    notice({ text: giftWords(take ? 'taken' : 'given', name, tool.name) })
    return true
  }
}

/** The id of the root element, where the scrap that follows the pointer is drawn. */
const ROOT = 'root'
const OVER = 'data-gift-over'

/**
 * Makes `element` a tool that drags: past a few pixels, a scrap of paper follows the pointer, the
 * places that take a tool are marked, and the one under the pointer lights up; letting go there
 * calls `onDrop`, and Escape drops it nowhere. A press that did not drag calls `onPress`.
 */
function useDraggable(
  ref: { readonly current: unknown },
  tool: Pick<ConnectorView, 'name'>,
  onDrop: (receiver: Receiver) => void,
  onPress: () => void,
) {
  const latest = useRef({ onDrop, onPress, name: tool.name })
  latest.current = { onDrop, onPress, name: tool.name }
  useEffect(() => {
    const element = ref.current as HTMLElement | null
    if (!element) return
    let start: { x: number; y: number; id: number } | null = null
    let ghost: HTMLElement | null = null
    let over: Element | null = null
    let dragged = false
    const root = document.getElementById(ROOT) ?? document.body
    const mark = (place: Element | null) => {
      if (place === over) return
      over?.removeAttribute(OVER)
      place?.setAttribute(OVER, '')
      over = place
    }
    const end = () => {
      ghost?.remove()
      ghost = null
      mark(null)
      root.classList.remove('wica-dragging')
      start = null
    }
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return
      dragged = false
      start = { x: event.clientX, y: event.clientY, id: event.pointerId }
      // The tool keeps the pointer, so that a quick move off it still drags it.
      element.setPointerCapture?.(event.pointerId)
    }
    const move = (event: PointerEvent) => {
      if (start === null || event.pointerId !== start.id) return
      const at = { x: event.clientX, y: event.clientY }
      if (ghost === null) {
        if (!drags(start, at)) return
        dragged = true
        ghost = document.createElement('div')
        ghost.className = 'wica-ghost'
        ghost.setAttribute('aria-hidden', 'true')
        ghost.textContent = latest.current.name
        root.append(ghost)
        root.classList.add('wica-dragging')
      }
      event.preventDefault()
      ghost.style.transform = `translate(${at.x + 12}px, ${at.y + 12}px)`
      const under = document.elementFromPoint(at.x, at.y)
      mark(under?.closest(`[${GIFT_TO}]`) ?? null)
    }
    const up = (event: PointerEvent) => {
      if (start === null || event.pointerId !== start.id) return
      const receiver = ghost === null ? null : giftTargetOf(over)
      end()
      if (receiver) latest.current.onDrop(receiver)
    }
    const click = () => {
      // The click that ends a drag is not a press.
      if (dragged) dragged = false
      else latest.current.onPress()
    }
    // Enter and Space press the tool as a click does: the page makes them a click on a button.
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && ghost !== null) end()
    }
    element.addEventListener('pointerdown', down)
    element.addEventListener('pointermove', move)
    element.addEventListener('pointerup', up)
    element.addEventListener('pointercancel', end)
    element.addEventListener('click', click)
    element.addEventListener('keydown', key)
    return () => {
      end()
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('pointermove', move)
      element.removeEventListener('pointerup', up)
      element.removeEventListener('pointercancel', end)
      element.removeEventListener('click', click)
      element.removeEventListener('keydown', key)
    }
  }, [ref])
}

/** A tool on its scrap of paper, which drags, and which a press or a key acts on. */
function ToolTag(props: {
  readonly tool: ConnectorView
  readonly label: string
  /** When what it shows ends by itself, after its name. */
  readonly until?: string | undefined
  /** In a room: whether its Wicamarade has the tool, which a press changes. */
  readonly pressed?: boolean
  /** In the hall: whether the choice of a Wicamarade it opens is open. */
  readonly expanded?: boolean
  readonly onDrop: (receiver: Receiver) => void
  readonly onPress: () => void
}) {
  const ref = useRef<unknown>(null)
  useDraggable(ref, props.tool, props.onDrop, props.onPress)
  const a11y = {
    'aria-label': props.label,
    ...(props.pressed === undefined ? {} : { 'aria-pressed': props.pressed }),
    ...(props.expanded === undefined
      ? {}
      : { 'aria-expanded': props.expanded, 'aria-haspopup': 'dialog' }),
  }
  return (
    <WebView
      ref={ref as never}
      role="button"
      focusable
      {...(a11y as object)}
      style={classes(`wica-tool wic-focus${props.pressed ? ' wica-tool-on' : ''}`)}
    >
      <Icon name={props.pressed ? 'check' : 'plug'} size={16} />
      <WebText style={classes('wica-tool-name')}>
        {props.until === undefined ? props.tool.name : `${props.tool.name}, ${props.until}`}
      </WebText>
    </WebView>
  )
}

/** The tray: its hint, then one tag per tool, or the way to add a first one. */
function Tray(props: {
  readonly hint: string
  readonly children: (connectors: readonly ConnectorView[]) => ReactNode
}) {
  const list = useResource((client) => client.connectors())
  // Only a tool that works is offered: one still waiting for its sign-in is not.
  const tools = list.state === 'ready' ? list.value.connectors.filter(usable) : []
  return (
    <WebView role="region" aria-label="Your tools" style={classes('wica-tray')}>
      {list.state === 'loading' ? (
        <Skeleton lines={1} label="Loading your tools" />
      ) : list.state === 'failed' ? (
        <Unread onRetry={list.reload}>{describe(list.failure)}</Unread>
      ) : tools.length === 0 ? (
        <WebText style={classes('wica-tray-hint')}>
          You have no tools yet. Add one in{' '}
          <Link to={{ page: 'settings', place: { group: 'you', section: 'connectors' } }}>
            Settings, under Connectors
          </Link>
          , then give it here.
        </WebText>
      ) : (
        <>
          <WebText style={classes('wica-tray-hint')}>{props.hint}</WebText>
          <WebView role="list" style={classes('wica-tray-tags')}>
            {props.children(tools)}
          </WebView>
        </>
      )}
    </WebView>
  )
}

/** The tray in the hall: a tool goes to the door it is dropped on, or to the Wicamarade chosen. */
export function HallTray(props: { readonly receivers: readonly Receiver[] }) {
  const give = useGiveTool()
  return (
    <Tray hint="Drag a tool onto a Wicamarade to give it, or press the tool to choose one.">
      {(connectors) =>
        connectors.map((tool) => (
          <WebView key={tool.id} role="listitem">
            <Popover
              label={`Give ${tool.name} to`}
              side="below"
              trigger={(open, toggle) => (
                <ToolTag
                  tool={tool}
                  label={`${tool.name}: drag it onto a Wicamarade, or press to choose one`}
                  expanded={open}
                  onDrop={(receiver) => void give(receiver, tool)}
                  onPress={toggle}
                />
              )}
            >
              {(close) => (
                <WebView style={classes('wic-menu')}>
                  <WebText style={classes('wica-menu-head')}>Give {tool.name} to</WebText>
                  {props.receivers.length === 0 ? (
                    <WebText style={classes('wica-tray-hint')}>No Wicamarade here yet.</WebText>
                  ) : null}
                  {props.receivers.map((receiver) => (
                    <GiftChoice
                      key={receiver.id}
                      receiver={receiver}
                      tool={tool}
                      onChoose={(take) => {
                        close()
                        void give(receiver, tool, take)
                      }}
                    />
                  ))}
                </WebView>
              )}
            </Popover>
          </WebView>
        ))
      }
    </Tray>
  )
}

/**
 * A Wicamarade in the hall's choice for a tool: checked when it already uses the tool, which a
 * press then takes back, as a press in its room does.
 */
function GiftChoice(props: {
  readonly receiver: Receiver
  readonly tool: ConnectorView
  readonly onChoose: (take: boolean) => void
}) {
  const { receiver, tool } = props
  const agent = useResource((client) => client.agent(receiver.id), receiver.id)
  const has = agent.state === 'ready' && usesNow(agent.value, 'connector', tool.id).uses
  return (
    <Pressable
      role="button"
      aria-pressed={has}
      aria-label={has ? `${receiver.name} uses ${tool.name}: take it back` : receiver.name}
      onPress={() => props.onChoose(has)}
      style={classes('wic-menu-item wica-menu-crab wic-focus')}
    >
      <LiveCrab id={receiver.id} size={24} />
      <WebText style={classes('wica-menu-grow')}>{receiver.name}</WebText>
      {has ? <Icon name="check" size={16} /> : null}
    </Pressable>
  )
}

/**
 * The tray in a Wicamarade's room: the tools it has are pressed. A press gives a tool or takes it
 * back; a tool dropped on the wall goes to this Wicamarade, and one dropped on a row of the list
 * of rooms goes to that row's.
 */
export function RoomTray(props: { readonly receiver: Receiver }) {
  const { receiver } = props
  const give = useGiveTool()
  const agent = useResource((client) => client.agent(receiver.id), receiver.id)
  const change = async (to: Receiver, tool: ConnectorView, take: boolean) => {
    if (await give(to, tool, take)) void agent.reload()
  }
  return (
    <Tray
      hint={`Drag a tool onto the wall to give it to ${receiver.name}, or press it. A pressed tool is one ${receiver.name} uses.`}
    >
      {(connectors) =>
        connectors.map((tool) => {
          const { uses: on, until } =
            agent.state === 'ready'
              ? usesNow(agent.value, 'connector', tool.id)
              : { uses: false, until: null }
          return (
            <WebView key={tool.id} role="listitem">
              <ToolTag
                tool={tool}
                label={
                  on
                    ? `${tool.name}: ${receiver.name} uses it; press to take it back`
                    : `${tool.name}: press to give it to ${receiver.name}, or drag it onto the wall`
                }
                until={
                  until === null
                    ? undefined
                    : `${on ? '' : 'taken back '}until ${momentText(until)}`
                }
                pressed={on}
                onDrop={(to) => void change(to, tool, false)}
                onPress={() => void change(receiver, tool, on)}
              />
            </WebView>
          )
        })
      }
    </Tray>
  )
}
