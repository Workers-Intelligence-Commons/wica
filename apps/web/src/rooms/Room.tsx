// A room (the wica-interface skill, "Wica is rooms you move through"): a wall at the top with the
// way back to the hall, the crab and the name of the room, its toast slot, its search and its
// actions; under it the conversation. A Wicamarade's wall takes a tool dropped on it, which gives
// the tool to the Wicamarade. On a phone the room takes the whole screen, and the way back to the
// hall says how many things wait elsewhere. The room opens like a door every time the person enters it, in under
// 500 ms, unless motion is reduced. Its dock is the back room: a column of icon tabs on the right
// edge, one view open at a time, closed whenever the person enters the room; the dock opens on the
// view they used last.

import { useWords } from '../language/i18n.ts'
import { keepView, lastView } from '../shell/display.ts'
import { cutWidth, widestWord } from '@workers-intelligence-commons/components'
import { BARE_ROOM, type RoomDecor } from '@workers-intelligence-commons/wica-client/api'
import type { IconName } from '@workers-intelligence-commons/icons'
import { Icon } from '@workers-intelligence-commons/icons'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ToastSlot } from '../notices.tsx'
import type { Route } from '../navigation.ts'
import { IconButton, IconLink } from '../ui/IconButton.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { type ExplanationKey, explains } from '../explain/explanations.ts'
import { LiveCrab } from './Avatar.tsx'
import { Decor } from './Decor.tsx'
import { useInks } from './looks.tsx'
import { ShelfContext } from '../shelf/place.ts'
import { SHELF_VIEW, useShelfOf } from '../shelf/room.ts'
import { SoughtWords } from '../conversation/sought.ts'
import { FindBar, useFindShortcut } from './Find.tsx'
import { giftPlace, type Receiver } from './Tools.tsx'
import { useWaitingCount } from './watch.tsx'

/** A view of the dock: its tab's icon and words, and what it shows once open. */
export type DockView = {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  /** The one word under its icon, which says what it is without a hover. */
  readonly word: string
  readonly render: () => ReactNode
}

/** The view the dock opens on: the last one used, when this room has it, otherwise the first. */
export const openingView = (views: readonly DockView[], last: string | null): string | null =>
  views.find((v) => v.id === last)?.id ?? views[0]?.id ?? null

export function Room(props: {
  readonly title: string
  /** The Wicamarade whose crab stands on the wall; `null` for a quick question or Settings. */
  readonly crab: string | null
  /** What stands on the wall in place of a crab at rest, such as one that is being born. */
  readonly figure?: (size: number) => ReactNode
  /** The room takes the place of one the person is already in: no door opens. */
  readonly already?: boolean
  /** The icon on the wall of a room without a crab; a quick question's by default. */
  readonly icon?: IconName
  /** A line under the name, such as who started a Wichild. */
  readonly about?: ReactNode
  /** How the room of a Wicamarade is decorated (ADR 0108). */
  readonly decor?: RoomDecor
  /** The paper calendar of a Wicamarade that has something planned, beside its name. */
  readonly planned?: ReactNode
  /** The actions on the room itself, as icons. */
  readonly actions?: ReactNode
  readonly views: readonly DockView[]
  /** What the house crab says the room's body is, when the person asks; a conversation by default. */
  readonly explain?: ExplanationKey
  /** The conversation of the room, whose own requests the way back to the hall does not count. */
  readonly roomId?: string
  /** The Wicamarade a tool dropped on the wall goes to; none for a quick question. */
  readonly receiver?: Receiver
  /** Under the wall, above the conversation, such as the tray of tools. */
  readonly under?: ReactNode
  /** Whether the room has a conversation to search; a new one has none yet. */
  readonly find?: boolean
  /** Where the way back leads when it is not the hall, such as the list of Settings. */
  readonly back?: { readonly to: Route; readonly label: string; readonly word: string }
  /** The shelf of the room (ADR 0073), and whether the person may change it; a guest has none. */
  readonly shelf?: { readonly changes: boolean }
  /** The room is all of Wica the person has, as a guest: no way leads out of it. */
  readonly alone?: boolean
  readonly children: ReactNode
}) {
  const t = useWords()
  const layout = useLayout()
  const phone = layout === 'phone'
  // Every room opens with its dock closed.
  const [open, setOpen] = useState<string | null>(null)
  const [finding, setFinding] = useState(false)
  /** The words looked for, which open what folds them in the conversation. */
  const [sought, setSought] = useState('')
  const room = useRef<unknown>(null)
  const elsewhere = useWaitingCount(props.roomId ?? null)
  const backHome: string =
    elsewhere === 0 ? t('rooms:backHome') : t('rooms:backHomeWaiting', { count: elsewhere })
  const searchable = props.find !== false
  const roomElement = () => room.current as HTMLElement | null
  const scope = useCallback(() => {
    const body = (room.current as HTMLElement | null)?.querySelector<HTMLElement>('.wica-room-body')
    return body?.querySelector<HTMLElement>('.wic-messages') ?? body ?? null
  }, [])
  const startFinding = () => {
    setFinding(true)
    // Already open, the search takes the focus back.
    // no translation: the way to an element.
    roomElement()?.querySelector<HTMLElement>('.wica-find input')?.focus()
  }
  const stopFinding = () => {
    setFinding(false)
    setSought('')
    roomElement()?.querySelector<HTMLElement>('[data-find]')?.focus()
  }
  useFindShortcut(startFinding, searchable)
  const choose = (id: string | null) => {
    if (id !== null) keepView(id)
    setOpen(id)
  }
  const place = useShelfOf(props.shelf === undefined ? undefined : props.roomId, {
    changes: props.shelf?.changes === true,
    shown: open === SHELF_VIEW,
    onShow: () => choose(SHELF_VIEW),
  })
  // On a phone the open view covers the screen: Escape closes it, and the focus goes back to the
  // button that opened it.
  useEffect(() => {
    if (!phone || open === null) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(null)
      const element = room.current as HTMLElement | null
      element?.querySelector<HTMLElement>('[data-back-room]')?.focus()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [phone, open])
  const view = props.views.find((v) => v.id === open) ?? null
  const inkOf = useInks()
  const ink = props.crab === null ? 'ink' : inkOf(props.crab)
  const decor = props.decor ?? BARE_ROOM
  const painted = decor.wall === 'paper' ? '' : ` wica-painted wica-painted-${decor.wall}`
  return (
    <ShelfContext value={place}>
      <WebView
        ref={room as never}
        style={classes(`wica-room wica-room-${layout}${view ? ' wica-room-docked' : ''}`)}
      >
        <WebView style={classes(props.already ? 'wica-room-main' : 'wica-room-main wica-opening')}>
          <WebView
            role="banner"
            style={classes(
              `wica-wall wica-wall-${ink}${painted}${finding ? ' wica-wall-finding' : ''}`,
            )}
            dataSet={{
              explain: 'wall',
              ...(props.receiver ? giftPlace(props.receiver).dataSet : {}),
            }}
          >
            {props.alone === true ? null : (
              <WebView style={classes('wica-back')} {...explains('back')}>
                {props.back ? (
                  <IconLink
                    icon="arrow-left"
                    size={16}
                    word={props.back.word}
                    label={props.back.label}
                    tip="down"
                    to={props.back.to}
                  />
                ) : (
                  <IconLink
                    icon="arrow-left"
                    size={phone ? 24 : 16}
                    {...(phone ? {} : { word: t('hall:home') })}
                    label={backHome}
                    tip="down"
                    to={{ page: 'home' }}
                  />
                )}
                {/* Only a conversation's room hides the top bar on a phone, whose Home counts too. */}
                {phone && elsewhere > 0 && !props.back && props.roomId !== undefined ? (
                  <WebText style={classes('wica-count')} aria-hidden>
                    {elsewhere}
                  </WebText>
                ) : null}
              </WebView>
            )}
            <WebView
              style={classes(
                `wica-wall-crab${props.crab === null && !props.figure ? ' wica-wall-icon' : ''}${props.already ? ' wica-wall-there' : ''}`,
              )}
            >
              {props.figure ? (
                props.figure(phone ? 48 : 88)
              ) : props.crab === null ? (
                <Icon name={props.icon ?? 'chat-circle-dots'} size={24} />
              ) : (
                // On a painted wall the crab keeps a paper of its own, or its piece of that ink would vanish.
                <LiveCrab id={props.crab} size={phone ? 48 : 88} scrap={painted !== ''} />
              )}
            </WebView>
            <WebView
              style={classes('wica-wall-text')}
              // The widths of the name's widest word and of the whole name, which the stylesheet sizes
              // the lettering by: a name shrinks under 56px only when that word would not fit, or, on
              // a narrow screen, down to 36px to keep to one line (design system README).
              ref={(box: unknown) => {
                const style = (box as HTMLElement | null)?.style
                style?.setProperty(
                  '--wic-word',
                  String((widestWord(props.title) as Record<string, string>)['--wic-word']),
                )
                style?.setProperty('--wic-line', cutWidth(props.title).toFixed(3))
              }}
            >
              <WebText role="heading" aria-level={1} style={classes('wica-wall-name')}>
                {props.title}
              </WebText>
              {props.about ? (
                <WebView style={classes('wica-wall-about')}>{props.about}</WebView>
              ) : null}
            </WebView>
            {props.planned}
            <Decor decor={decor} />
            <WebView style={classes('wica-wall-right')}>
              <WebView style={classes('wica-wall-slot')}>
                <ToastSlot />
              </WebView>
              <WebView style={classes('wica-wall-actions')}>
                {searchable ? (
                  <IconButton
                    find
                    explain="find"
                    icon="magnifying-glass"
                    label={t('rooms:findKeys')}
                    tip="down"
                    expanded={finding}
                    onPress={() => (finding ? stopFinding() : startFinding())}
                  />
                ) : null}
                {props.actions}
                {/* From a tablet up, the dock's tabs stay on the edge and open it themselves. */}
                {props.views.length === 0 || !phone ? null : (
                  <IconButton
                    backRoom
                    explain="back-room-button"
                    icon="sidebar-simple"
                    label={view ? t('rooms:closeBackRoom') : t('rooms:openBackRoom')}
                    tip="down"
                    expanded={view !== null}
                    onPress={() => choose(view ? null : openingView(props.views, lastView()))}
                  />
                )}
              </WebView>
            </WebView>
            {finding ? <FindBar scope={scope} onSeek={setSought} onClose={stopFinding} /> : null}
          </WebView>
          {props.under}
          <WebView {...explains(props.explain ?? 'conversation')} style={classes('wica-room-body')}>
            <SoughtWords value={sought}>{props.children}</SoughtWords>
          </WebView>
        </WebView>
        {props.views.length === 0 ? null : (
          <Dock
            views={props.views}
            open={view}
            onChoose={choose}
            kept={place?.things.length ?? 0}
          />
        )}
      </WebView>
    </ShelfContext>
  )
}

/**
 * The tab the focus moves to from tab `at` of `count` for `key`: the arrows move to the next or
 * previous one, wrapping, Home and End to the first and last; `null` for any other key.
 */
export function nextTab(key: string, at: number, count: number): number | null {
  if (count === 0 || at < 0) return null
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return (at + 1) % count
    case 'ArrowUp':
    case 'ArrowLeft':
      return (at - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/** The dock: the open view beside its tabs, or over the room when the screen is narrower. */
function Dock(props: {
  readonly views: readonly DockView[]
  readonly open: DockView | null
  readonly onChoose: (id: string | null) => void
  /** How many things are on the shelf, which its tab says once there are some. */
  readonly kept: number
}) {
  const t = useWords()
  const { open } = props
  return (
    <WebView
      role="complementary"
      aria-label={t('rooms:behind')}
      {...explains('back-room')}
      style={classes(`wica-dock${open ? ' wica-dock-open' : ''}`)}
    >
      {open === null ? null : (
        <WebView
          role="tabpanel"
          nativeID={`dock-${open.id}`}
          aria-label={open.label}
          style={classes('wica-dock-view')}
        >
          <WebView style={classes('wica-dock-head')}>
            <WebText role="heading" aria-level={2} style={classes('wica-dock-title')}>
              {open.label}
            </WebText>
            <IconButton
              icon="x"
              label={t('common:close')}
              tip="left"
              onPress={() => props.onChoose(null)}
            />
          </WebView>
          <WebView style={classes('wica-dock-body')}>{open.render()}</WebView>
        </WebView>
      )}
      <WebView
        role="tablist"
        aria-orientation="vertical"
        aria-label={t('rooms:views')}
        style={classes('wica-dock-tabs')}
        onKeyDown={(event) => {
          const key = (event as unknown as { key: string }).key
          const target = (event as unknown as { target: HTMLElement }).target
          const tabs = [
            ...(target.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]') ??
              []),
          ]
          const to = nextTab(key, tabs.indexOf(target), tabs.length)
          if (to === null) return
          ;(event as unknown as { preventDefault(): void }).preventDefault()
          tabs[to]?.focus()
        }}
      >
        {props.views.map((v) => (
          <IconButton
            key={v.id}
            controls={v.id === open?.id ? `dock-${v.id}` : undefined}
            role="tab"
            icon={v.icon}
            label={v.label}
            word={v.word}
            {...(v.id === SHELF_VIEW && props.kept > 0 ? { count: props.kept } : {})}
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
