// What just happened, said in a toast (the wica-interface skill, "Toasts, unless the person must
// act"): a conversation that went to the trash and its Undo, the conversations a guest brought to
// their account, an action that failed. A toast is one sentence, an icon and a close button, in a
// slot kept for it in the wall of the place, so it never covers anything. One shows at a time,
// with the count of those waiting; each stays 6 seconds, and longer while it is hovered or
// focused. Every toast is kept with the place it was shown in, for the dock's "What it did".

import { Icon } from '@workers-intelligence-commons/icons'
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Pressable } from 'react-native'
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
  /** Stays until the person closes it or acts, for an offer that is found nowhere else. */
  readonly stays?: boolean
}

/** A toast as it was shown: where, and when (an ISO 8601 date). */
export type ShownNotice = Notice & {
  readonly id: number
  readonly place: string
  readonly at: string
}

type Notices = {
  readonly show: (notice: Notice | null) => void
  readonly close: (id: number) => void
  readonly queue: readonly ShownNotice[]
  readonly log: readonly ShownNotice[]
}

const NoticesContext = createContext<Notices>({
  show: () => {},
  close: () => {},
  queue: [],
  log: [],
})

/** The most toasts kept for the dock, the oldest leaving first. */
const KEPT = 200

/** The place a toast belongs to: the path of the page it was shown on. */
const placeNow = () => (typeof location === 'undefined' ? '/' : location.pathname)

export function NoticesProvider(props: { readonly children: ReactNode }) {
  const [queue, setQueue] = useState<readonly ShownNotice[]>([])
  const [log, setLog] = useState<readonly ShownNotice[]>([])
  const next = useRef(0)
  const value = useMemo<Notices>(
    () => ({
      show: (notice) => {
        // `null` closes the toast shown now.
        if (notice === null) return setQueue((now) => now.slice(1))
        const shown = {
          ...notice,
          id: ++next.current,
          place: placeNow(),
          at: new Date().toISOString(),
        }
        setQueue((now) => [...now, shown])
        setLog((now) => [...now, shown].slice(-KEPT))
      },
      close: (id) => setQueue((now) => now.filter((n) => n.id !== id)),
      queue,
      log,
    }),
    [queue, log],
  )
  return <NoticesContext value={value}>{props.children}</NoticesContext>
}

/** Shows a toast, or closes the one shown with `null`. */
export const useNotice = () => useContext(NoticesContext).show

/** The toasts shown on the page at `place`, oldest first. */
export function useNoticeLog(place: string): readonly ShownNotice[] {
  const { log } = useContext(NoticesContext)
  return useMemo(() => log.filter((n) => n.place === place), [log, place])
}

/**
 * The slot of the toasts, in the wall of a place: empty, it keeps no room; with a toast, it holds
 * the first one and the count of the others.
 */
export function ToastSlot() {
  const { queue, close } = useContext(NoticesContext)
  const current = queue[0]
  if (current === undefined) return null
  return (
    <Toast
      key={current.id}
      notice={current}
      more={queue.length - 1}
      onClose={() => close(current.id)}
    />
  )
}

export function Toast(props: {
  readonly notice: ShownNotice
  readonly more: number
  readonly onClose: () => void
}) {
  const { notice, onClose } = props
  const [busy, setBusy] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const timer = useRef<ReturnType<typeof countdown> | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (notice.stays) return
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
      role="status"
      style={classes(notice.warn ? 'wica-toast wica-toast-warn' : 'wica-toast')}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <Icon name={notice.warn ? 'warning' : 'info'} size={16} />
      <WebText style={classes('wica-toast-text')}>{notice.text}</WebText>
      {props.more > 0 ? (
        <WebText style={classes('wica-toast-more')} aria-label={`${props.more} more`}>
          +{props.more}
        </WebText>
      ) : null}
      {action ? (
        <Pressable
          role="button"
          disabled={busy}
          style={classes('wica-toast-action wic-focus')}
          onPress={() => {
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
        label="Close"
        tip="down"
        look="wica-toast-close"
        onPress={onClose}
      />
    </WebView>
  )
}
