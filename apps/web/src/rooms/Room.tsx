// A room (the wica-interface skill, "Wica is rooms you move through"): a wall at the top with the
// way back to the hall, the crab and the name of the room, its toast slot and its actions; under
// it the conversation. The room opens like a door every time the person enters it, in under
// 500 ms, unless motion is reduced. Its dock is the back room: a column of icon tabs on the right
// edge, one view open at a time, closed whenever the person enters the room; the dock opens on the
// view they used last.

import { Crab } from '@workers-intelligence-commons/wica-crab'
import type { IconName } from '@workers-intelligence-commons/icons'
import { Icon } from '@workers-intelligence-commons/icons'
import { type ReactNode, useState } from 'react'
import { ToastSlot } from '../notices.tsx'
import { IconButton, IconLink } from '../ui/IconButton.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { inkOf } from './Avatar.tsx'

/** A view of the dock: its tab's icon and words, and what it shows once open. */
export type DockView = {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly render: () => ReactNode
}

const LAST_VIEW = 'wica:dock'

/** The view the person used last, in any room, kept by this browser. */
export const lastView = (): string | null =>
  typeof localStorage === 'undefined' ? null : localStorage.getItem(LAST_VIEW)

const keepView = (id: string) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_VIEW, id)
}

/** The view the dock opens on: the last one used, when this room has it, otherwise the first. */
export const openingView = (views: readonly DockView[], last: string | null): string | null =>
  views.find((v) => v.id === last)?.id ?? views[0]?.id ?? null

export function Room(props: {
  readonly title: string
  /** The Wicamarade whose crab stands on the wall; `null` for a quick question. */
  readonly crab: string | null
  /** A line under the name: who started a Wichild, or what the Wicamarade does now. */
  readonly about?: ReactNode
  /** The actions on the room itself, as icons. */
  readonly actions?: ReactNode
  readonly views: readonly DockView[]
  readonly children: ReactNode
}) {
  const layout = useLayout()
  // Every room opens with its dock closed.
  const [open, setOpen] = useState<string | null>(null)
  const choose = (id: string | null) => {
    if (id !== null) keepView(id)
    setOpen(id)
  }
  const view = props.views.find((v) => v.id === open) ?? null
  const ink = props.crab === null ? 'ink' : inkOf(props.crab)
  return (
    <WebView style={classes(`wica-room wica-room-${layout}${view ? ' wica-room-docked' : ''}`)}>
      <WebView style={classes('wica-room-main wica-opening')}>
        <WebView role="banner" style={classes(`wica-wall wica-wall-${ink}`)}>
          <IconLink
            icon="arrow-left"
            size={16}
            word="Home"
            label="Back to Home"
            tip="down"
            to={{ page: 'home' }}
            look="wica-back"
          />
          <WebView style={classes('wica-wall-crab')}>
            {props.crab === null ? (
              <Icon name="chat-circle-dots" size={24} />
            ) : (
              <Crab seed={props.crab} size={layout === 'phone' ? 48 : 88} />
            )}
          </WebView>
          <WebView style={classes('wica-wall-text')}>
            <WebText role="heading" aria-level={1} style={classes('wica-wall-name')}>
              {props.title}
            </WebText>
            {props.about ? (
              <WebText style={classes('wica-wall-about')}>{props.about}</WebText>
            ) : null}
          </WebView>
          <WebView style={classes('wica-wall-right')}>
            <WebView style={classes('wica-wall-slot')}>
              <ToastSlot />
            </WebView>
            <WebView style={classes('wica-wall-actions')}>
              {props.actions}
              {props.views.length === 0 ? null : (
                <IconButton
                  icon="sidebar-simple"
                  label={view ? 'Close the back room' : 'Open the back room'}
                  tip="down"
                  expanded={view !== null}
                  onPress={() => choose(view ? null : openingView(props.views, lastView()))}
                />
              )}
            </WebView>
          </WebView>
        </WebView>
        <WebView style={classes('wica-room-body')}>{props.children}</WebView>
      </WebView>
      {props.views.length === 0 ? null : <Dock views={props.views} open={view} onChoose={choose} />}
    </WebView>
  )
}

/** The dock: the open view beside its tabs, or over the room when the screen is narrower. */
function Dock(props: {
  readonly views: readonly DockView[]
  readonly open: DockView | null
  readonly onChoose: (id: string | null) => void
}) {
  const { open } = props
  return (
    <WebView
      role="complementary"
      aria-label="Behind this room"
      style={classes(`wica-dock${open ? ' wica-dock-open' : ''}`)}
    >
      {open === null ? null : (
        <WebView role="tabpanel" aria-label={open.label} style={classes('wica-dock-view')}>
          <WebView style={classes('wica-dock-head')}>
            <WebText role="heading" aria-level={2} style={classes('wica-dock-title')}>
              {open.label}
            </WebText>
            <IconButton icon="x" label="Close" tip="left" onPress={() => props.onChoose(null)} />
          </WebView>
          <WebView style={classes('wica-dock-body')}>{open.render()}</WebView>
        </WebView>
      )}
      <WebView
        role="tablist"
        aria-orientation="vertical"
        aria-label="Views"
        style={classes('wica-dock-tabs')}
      >
        {props.views.map((v) => (
          <IconButton
            key={v.id}
            role="tab"
            icon={v.icon}
            label={v.label}
            tip="left"
            selected={v.id === open?.id}
            // Clicking the open tab closes it.
            onPress={() => props.onChoose(v.id === open?.id ? null : v.id)}
          />
        ))}
      </WebView>
    </WebView>
  )
}
