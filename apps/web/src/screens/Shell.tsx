// The frame of every page, from the outside in (the wica-interface skill, "Global things on the
// outermost layer"): the rail, then the sidebar of the organization's rooms when the person is in a
// room, then the place itself. On a phone the rail is the top bar and the place takes the screen;
// a guest, who has no rail, opens their list from a Menu button.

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
  route.page === 'agent' || route.page === 'conversation' || route.page === 'home'

export function Shell(props: {
  readonly route: Route
  /** The rail, `null` for a guest. */
  readonly rail?: ReactNode
  /** The list of rooms, beside the room on a tablet or a desktop. */
  readonly sidebar: ReactNode
  readonly children: ReactNode
}) {
  const layout = useLayout()
  const [open, setOpen] = useState(false)
  const at = pathOf(props.route)
  // Following a link of the guest's menu closes it.
  useEffect(() => setOpen(false), [at])
  const rail = props.rail ?? null
  const phone = layout === 'phone'
  const side = props.sidebar !== null && !phone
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
      {rail === null && phone ? (
        <Dialog placement="side" title="Menu" open={open} onClose={() => setOpen(false)}>
          {props.sidebar}
        </Dialog>
      ) : null}
    </WebView>
  )
}
