// What just happened, said in a toast (the wica-interface skill, "Toasts, unless the person must
// act"): a conversation that went to the trash and its Undo, an
// action that failed. A toast is one sentence, an icon and a close button, in a
// slot kept for it in the wall of the place, so it never covers anything. One shows at a time,
// with the count of those waiting; each stays 6 seconds, and longer while it is hovered or
// focused. Every toast is kept with the place it was shown in, for the dock's "Notices".

import { Icon } from '@workers-intelligence-commons/icons'
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Pressable } from 'react-native'
import { useWords } from './language/i18n.ts'
import { countdown } from './ui/countdown.ts'
import { IconButton } from './ui/IconButton.tsx'
import { classes, WebText, WebView } from './ui/web.ts'

/** How long a toast stays while nobody looks at it. */
export const TOAST_MS = 6000

export type Notice = {
  readonly text: string
  /** The way to take it back, such as Undo, or to agree; the toast closes once it ran. */
  readonly action?: { readonly label: string; readonly run: () => Promise<unknown> | void }
  /** A warning, such as an action that failed, rather than news. */
  readonly warn?: boolean
  /**
   * Stays until the person closes it or acts, for an offer that is found nowhere else. A toast with
   * an Undo leaves like the others, because the trash keeps what it would bring back.
   */
  readonly stays?: boolean
}

/** A toast as it was shown: where, and when (an ISO 8601 date). */
export type ShownNotice = Notice & {
  readonly id: number
  readonly place: string
  readonly at: string
}

/** The toasts of the page: the queue shown in the slot, and the log kept for the dock. */
export type NoticeState = {
  readonly queue: readonly ShownNotice[]
  readonly log: readonly ShownNotice[]
}

/** The most toasts kept for the dock, the oldest leaving first. */
const KEPT = 200

/** The place a toast belongs to: the path of the page it was shown on. */
const placeNow = () => (typeof location === 'undefined' ? '/' : location.pathname)

/**
 * The toasts of the page, outside React, so that `show` and `close` stay the same functions while
 * the queue changes: an effect that shows a toast when an action failed then runs once per
 * failure, not again each time the queue moves.
 */
export function createNotices(place: () => string = placeNow, now: () => Date = () => new Date()) {
  let state: NoticeState = { queue: [], log: [] }
  let next = 0
  let windows = 0
  const listeners = new Set<() => void>()
  const set = (changed: NoticeState) => {
    state = changed
    for (const listener of listeners) listener()
  }
  return {
    /** Shows a toast, or closes the one shown now with `null`. */
    show: (notice: Notice | null) => {
      if (notice === null) return set({ ...state, queue: state.queue.slice(1) })
      const shown = { ...notice, id: ++next, place: place(), at: now().toISOString() }
      set({ queue: [...state.queue, shown], log: [...state.log, shown].slice(-KEPT) })
    },
    close: (id: number) => set({ ...state, queue: state.queue.filter((n) => n.id !== id) }),
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    snapshot: () => state,
    /** A window over the page holds the slot until the function it returns is called. */
    cover: () => {
      windows++
      set({ ...state })
      return () => {
        windows--
        set({ ...state })
      }
    },
    covered: () => windows > 0,
  }
}

export type NoticeStore = ReturnType<typeof createNotices>

const NoticesContext = createContext<NoticeStore>(createNotices())

export function NoticesProvider(props: { readonly children: ReactNode }) {
  const [store] = useState(() => createNotices())
  return <NoticesContext value={store}>{props.children}</NoticesContext>
}

const useNotices = (): NoticeState => {
  const store = useContext(NoticesContext)
  return useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot)
}

/** Shows a toast, or closes the one shown with `null`; the same function on every render. */
export const useNotice = () => useContext(NoticesContext).show

/** The toasts shown on the page at `place`, oldest first. */
export function useNoticeLog(place: string): readonly ShownNotice[] {
  const { log } = useNotices()
  return useMemo(() => log.filter((n) => n.place === place), [log, place])
}

/**
 * The slot of the toasts, in the wall of a place: empty, it keeps no room; with a toast, it holds
 * the first one and the count of the others. `over`: the slot of a window over the page, which has
 * the toasts while it is open, since nothing behind it can be pressed.
 */
export function ToastSlot({ over = false }: { readonly over?: boolean }) {
  const { close, cover, covered, subscribe } = useContext(NoticesContext)
  const { queue } = useNotices()
  const behind = useSyncExternalStore(subscribe, covered, covered) && !over
  useEffect(() => (over ? cover() : undefined), [over, cover])
  const current = queue[0]
  if (current === undefined || behind) return null
  return (
    <Toast
      key={current.id}
      notice={current}
      more={queue.length - 1}
      onClose={() => close(current.id)}
    />
  )
}

/** Whether a toast waits for the person rather than leaving after `TOAST_MS`. */
export const staysOpen = (notice: Notice) => notice.stays === true

export function Toast(props: {
  readonly notice: ShownNotice
  readonly more: number
  readonly onClose: () => void
}) {
  const t = useWords()
  const { notice, onClose } = props
  const [busy, setBusy] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const timer = useRef<ReturnType<typeof countdown> | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (staysOpen(notice)) return
    timer.current = countdown(TOAST_MS, () => close.current())
    return () => timer.current?.stop()
  }, [notice])
  useEffect(() => {
    if (hovered || focused) timer.current?.hold()
    else timer.current?.release()
  }, [hovered, focused])
  const { action } = notice
  return (
    <WebView
      role={notice.warn ? 'alert' : 'status'}
      style={classes(notice.warn ? 'wica-toast wica-toast-warn' : 'wica-toast')}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <Icon name={notice.warn ? 'warning' : 'info'} size={16} />
      <WebText style={classes('wica-toast-text')}>{notice.text}</WebText>
      {props.more > 0 ? (
        <WebText
          style={classes('wica-toast-more')}
          aria-label={t('common:more', { number: props.more })}
        >
          +{props.more}
        </WebText>
      ) : null}
      {action ? (
        <Pressable
          role="button"
          aria-busy={busy}
          style={classes('wica-toast-action wic-busy wic-focus')}
          onPress={() => {
            if (busy) return
            setBusy(true)
            void Promise.resolve(action.run()).finally(() => {
              setBusy(false)
              onClose()
            })
          }}
        >
          <WebText>{action.label}</WebText>
        </Pressable>
      ) : null}
      <IconButton
        icon="x"
        size={16}
        label={t('common:close')}
        tip="down"
        look="wica-toast-close"
        onPress={onClose}
      />
    </WebView>
  )
}
