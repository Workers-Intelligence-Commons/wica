// The frame of every page, from the outside in (the wica-interface skill, "Global things on the
// outermost layer"): the rail, then the sidebar of the organization's rooms when the person is in a
// room, then the place itself. On a phone, Wica is one place at a time, like a messaging app: the
// rail is the top bar over the hall, which is the list of rooms, over Settings and the trash; a
// room takes the whole screen, and its wall leads back to the hall. A guest, who has no rail,
// opens their list from the Menu button.

import { Button, Dialog } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useState } from 'react'
import { Link } from '../Link.tsx'
import { pathOf, type Route } from '../navigation.ts'
import { ToastSlot } from '../notices.tsx'
import { ConnectionLine } from '../shell/ConnectionLine.tsx'
import { MessageFieldContext } from '../shell/message-field.ts'
import { useWaitingCount } from '../rooms/watch.tsx'
import { WicaMark } from '../ui/kit.tsx'
import type { Layout } from '../ui/layout.ts'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { Pressable } from 'react-native'
import { hushTips } from '@workers-intelligence-commons/components'
import { drawTips } from '../ui/tips.ts'

/** The pages that are rooms: they hold their own toast slot, in their wall. */
export const isRoom = (route: Route) =>
  route.page === 'agent' ||
  route.page === 'conversation' ||
  route.page === 'home' ||
  route.page === 'settings' ||
  route.page === 'trash'

/**
 * Whether the list of rooms shows beside the page on a tablet or a desktop: in the hall and in
 * every room of a Wicamarade or a quick question, not in Settings or the trash. On a phone the
 * hall is the list.
 */
export const withRooms = (route: Route) =>
  route.page === 'home' || route.page === 'agent' || route.page === 'conversation'

/**
 * Whether the page takes the whole screen without the rail: a conversation's room, on a phone, and
 * the conversation with the house crab, as setup does.
 */
export const fullScreen = (route: Route, layout: Layout) =>
  route.page === 'house' ||
  (layout === 'phone' && (route.page === 'agent' || route.page === 'conversation'))

/** Past the rail and the list of rooms, for a person who moves with the keyboard. */
const toComposer = () =>
  document.querySelector<HTMLElement>('.wica-main .wic-composer-field')?.focus()

/** Past the rail and the list of rooms, to the conversation of a room that has no message field. */
const toConversation = () => document.querySelector<HTMLElement>('.wica-main [role="log"]')?.focus()

/**
 * Past the rail and the list of rooms, to the request or the failure the hall leads with: its first
 * control a person can use. While its controls wait, such as a request whose answers Wica still
 * checks, the sheet itself takes the focus, and Tab goes on into it.
 */
function toWhatWaits() {
  const focal = document.querySelector<HTMLElement>('.wica-main .wica-focal')
  if (focal === null) return
  const control = [...focal.querySelectorAll<HTMLElement>('button, a[href], input, textarea')].find(
    (element) => !element.matches(':disabled'),
  )
  if (control !== undefined) return control.focus()
  focal.tabIndex = -1
  focal.focus()
}

/**
 * The way past the lists, for a keyboard: to the message field of a room, or to its conversation
 * where there is no field, and to what waits in the hall.
 */
function SkipLink(props: { readonly route: Route; readonly writes: boolean }) {
  const waiting = useWaitingCount() > 0
  const { page } = props.route
  const room = page === 'agent' || page === 'conversation'
  if (!room && !(page === 'home' && waiting)) return null
  return (
    <Pressable
      role="button"
      onPress={room ? (props.writes ? toComposer : toConversation) : toWhatWaits}
      style={classes('wica-skip wic-focus')}
    >
      <WebText>
        {room
          ? props.writes
            ? 'Go to the message field'
            : 'Go to the conversation'
          : 'Go to what waits for you'}
      </WebText>
    </Pressable>
  )
}

export function Shell(props: {
  readonly route: Route
  /** The rail; absent for a guest. */
  readonly rail?: ReactNode
  /** The list of rooms: beside the page on a tablet or a desktop; on a phone, a guest's menu. */
  readonly sidebar: ReactNode
  /** Whether the list shows beside this page on a tablet or a desktop; it does by default. */
  readonly beside?: boolean
  readonly children: ReactNode
}) {
  const layout = useLayout()
  const [open, setOpen] = useState(false)
  const [writes, setWrites] = useState(true)
  const at = pathOf(props.route)
  // Following a link of the list closes it.
  useEffect(() => setOpen(false), [at])
  useEffect(() => (typeof document === 'undefined' ? undefined : hushTips(document)), [])
  useEffect(() => (typeof document === 'undefined' ? undefined : drawTips(document)), [])
  const phone = layout === 'phone'
  const listed = props.sidebar !== null && props.sidebar !== undefined
  const full = fullScreen(props.route, layout)
  const rail = props.rail === undefined || full ? null : props.rail
  const side = listed && !phone && props.beside !== false
  // A guest's list opens over the page on a phone; a person's is the hall.
  const menu = phone && listed && props.rail === undefined
  return (
    <WebView
      style={classes(
        `wica-app wica-app-${layout}${rail === null ? ' wica-app-norail' : ''}${side ? ' wica-app-side' : ''}${full && !menu ? ' wica-app-full' : ''}`,
      )}
    >
      <SkipLink route={props.route} writes={writes} />
      {rail}
      {menu ? (
        <WebView role="banner" style={classes('wica-strip')}>
          <Button variant="quiet" onClick={() => setOpen(true)} label="Menu" />
          <Link to={{ page: 'home' }} label="Home">
            <WicaMark height={28} />
          </Link>
        </WebView>
      ) : null}
      {side ? props.sidebar : null}
      <WebView role="main" style={classes('wica-main')}>
        <ConnectionLine />
        {isRoom(props.route) ? null : (
          <WebView style={classes('wica-main-slot')}>
            <ToastSlot />
          </WebView>
        )}
        <MessageFieldContext value={setWrites}>{props.children}</MessageFieldContext>
      </WebView>
      {menu ? (
        <Dialog placement="side" title="Menu" open={open} onClose={() => setOpen(false)}>
          {props.sidebar}
        </Dialog>
      ) : null}
    </WebView>
  )
}
