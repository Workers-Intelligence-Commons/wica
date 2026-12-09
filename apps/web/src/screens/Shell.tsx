// The frame of every page, from the outside in (the wica-interface skill, "Global things on the
// outermost layer"): the rail, then the sidebar of the organization's rooms when the person is in a
// room, then the place itself. On a phone the rail is the top bar and the place takes the screen;
// the list of rooms opens over it from a button of the top bar, or from the Menu button of a guest,
// who has no rail.

import { Button, Dialog } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useState } from 'react'
import { Link } from '../Link.tsx'
import { pathOf, type Route } from '../navigation.ts'
import { ToastSlot } from '../notices.tsx'
import { WicaMark } from '../ui/kit.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebView } from '../ui/web.ts'

/** The pages that are rooms: they hold their own toast slot, in their wall. */
export const isRoom = (route: Route) =>
  route.page === 'agent' ||
  route.page === 'conversation' ||
  route.page === 'home' ||
  route.page === 'settings'

/**
 * Whether the list of rooms shows beside the page on a tablet or a desktop: in the hall and in
 * every room of a Wicamarade or a quick question, not in Settings or the trash. On a phone it
 * opens from the top bar on every page.
 */
export const withRooms = (route: Route) =>
  route.page === 'home' || route.page === 'agent' || route.page === 'conversation'

export function Shell(props: {
  readonly route: Route
  /** The rail, given the way to open the list of rooms on a phone; absent for a guest. */
  readonly rail?: (openRooms: (() => void) | null) => ReactNode
  /** The list of rooms: beside the page on a tablet or a desktop, over it on a phone. */
  readonly sidebar: ReactNode
  /** Whether the list shows beside this page on a tablet or a desktop; it does by default. */
  readonly beside?: boolean
  readonly children: ReactNode
}) {
  const layout = useLayout()
  const [open, setOpen] = useState(false)
  const at = pathOf(props.route)
  // Following a link of the list closes it.
  useEffect(() => setOpen(false), [at])
  const phone = layout === 'phone'
  const listed = props.sidebar !== null && props.sidebar !== undefined
  const rail = props.rail ? props.rail(phone && listed ? () => setOpen(true) : null) : null
  const side = listed && !phone && props.beside !== false
  return (
    <WebView
      style={classes(
        `wica-app wica-app-${layout}${rail === null ? ' wica-app-norail' : ''}${side ? ' wica-app-side' : ''}`,
      )}
    >
      {rail}
      {rail === null && phone ? (
        <WebView role="banner" style={classes('wica-strip')}>
          <Button variant="quiet" onClick={() => setOpen(true)}>
            Menu
          </Button>
          <Link to={{ page: 'home' }} label="Home">
            <WicaMark height={28} />
          </Link>
        </WebView>
      ) : null}
      {side ? props.sidebar : null}
      <WebView role="main" style={classes('wica-main')}>
        {isRoom(props.route) ? null : (
          <WebView style={classes('wica-main-slot')}>
            <ToastSlot />
          </WebView>
        )}
        {props.children}
      </WebView>
      {phone && listed ? (
        <Dialog
          placement="side"
          title={rail === null ? 'Menu' : 'Your rooms'}
          open={open}
          onClose={() => setOpen(false)}
        >
          {props.sidebar}
        </Dialog>
      ) : null}
    </WebView>
  )
}
