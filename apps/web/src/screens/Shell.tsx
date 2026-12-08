// The frame of every page with a sidebar. On a wide screen the sidebar stays beside the page; on a
// narrow one it opens from a Menu button over the page, and closes when the page changes.

import { Button, Dialog } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useState } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { Link } from '../Link.tsx'
import { pathOf, type Route } from '../navigation.ts'
import { NoticeBar } from '../notices.tsx'
import { WicaMark } from '../ui/kit.tsx'
import { color, space } from '../ui/theme.ts'
import { WebView } from '../ui/web.ts'

/** Below this width, the sidebar opens over the page instead of beside it. */
export const NARROW = 800

export function Shell(props: {
  readonly route: Route
  readonly sidebar: ReactNode
  readonly children: ReactNode
}) {
  const { width } = useWindowDimensions()
  const [open, setOpen] = useState(false)
  const at = pathOf(props.route)
  // Following a link of the sidebar closes it.
  useEffect(() => setOpen(false), [at])

  if (width >= NARROW)
    return (
      <View style={styles.wide}>
        <View style={styles.beside}>{props.sidebar}</View>
        <WebView role="main" style={styles.main}>
          <NoticeBar />
          {props.children}
        </WebView>
      </View>
    )
  return (
    <View style={styles.narrow}>
      <WebView role="banner" style={styles.strip}>
        <Button variant="quiet" onClick={() => setOpen(true)}>
          Menu
        </Button>
        <Link to={{ page: 'home' }} label="Home">
          <WicaMark height={28} />
        </Link>
      </WebView>
      <WebView role="main" style={styles.main}>
        <NoticeBar />
        {props.children}
      </WebView>
      <Dialog placement="side" title="Menu" open={open} onClose={() => setOpen(false)}>
        {props.sidebar}
      </Dialog>
    </View>
  )
}

const styles = StyleSheet.create({
  wide: { flexDirection: 'row', width: '100%', height: '100dvh' as unknown as number },
  beside: { width: 300, borderRightWidth: 1, borderColor: color.line },
  narrow: { width: '100%', height: '100dvh' as unknown as number },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderBottomWidth: 1,
    borderColor: color.line,
  },
  main: { flex: 1, minWidth: 0, minHeight: 0, backgroundColor: color.paper },
})
