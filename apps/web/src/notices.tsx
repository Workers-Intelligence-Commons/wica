// What just happened, said at the top of the page with the way to take it back: a conversation
// that went to the trash and its Undo, or the conversations a guest brought to their account.
// One notice at a time: the next one replaces it, and the person closes it.

import { Button } from '@workers-intelligence-commons/components'
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'
import { StyleSheet } from 'react-native'
import { P, Spacer } from './ui/kit.tsx'
import { color, space } from './ui/theme.ts'
import { WebView } from './ui/web.ts'

export type Notice = {
  readonly text: string
  /** The way to take it back, such as Undo, or to agree; the notice closes once it ran. */
  readonly action?: { readonly label: string; readonly run: () => Promise<unknown> | void }
}

type Notices = {
  readonly show: (notice: Notice | null) => void
  /** Closes `notice` unless another one replaced it, as its action may show. */
  readonly close: (notice: Notice) => void
  readonly current: Notice | null
}

const NoticesContext = createContext<Notices>({ show: () => {}, close: () => {}, current: null })

export function NoticesProvider(props: { readonly children: ReactNode }) {
  const [current, show] = useState<Notice | null>(null)
  const value = useMemo(
    () => ({
      show,
      close: (notice: Notice) => show((now) => (now === notice ? null : now)),
      current,
    }),
    [current],
  )
  return <NoticesContext value={value}>{props.children}</NoticesContext>
}

/** Shows a notice, or closes the one shown with `null`. */
export const useNotice = () => useContext(NoticesContext).show

/** The notice shown now, as a bar with its action and Close. */
export function NoticeBar() {
  const { current, show, close } = useContext(NoticesContext)
  const [busy, setBusy] = useState(false)
  if (current === null) return null
  const { action } = current
  return (
    <WebView role="status" style={styles.bar}>
      <P style={styles.text}>{current.text}</P>
      <Spacer />
      {action ? (
        <Button
          variant="ink"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void Promise.resolve(action.run()).finally(() => {
              setBusy(false)
              close(current)
            })
          }}
        >
          {action.label}
        </Button>
      ) : null}
      <Button variant="quiet" onClick={() => show(null)}>
        Close
      </Button>
    </WebView>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[2],
    paddingHorizontal: space[4],
    borderBottomWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paperRaised,
  },
  text: { flexShrink: 1 },
})
