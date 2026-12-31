// The foot of a window that makes or gives something: what the act does, then the button that does
// it. Both stay in sight together while what is over them scrolls. A sentence so long that they
// would hide the window, such as with the largest text on a phone, ends the window instead: the
// person reads it on the way to the button.

import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { classes, WebView } from './web.ts'

/** The most of a window its foot covers, over what the person still chooses. */
const MOST = 0.6

export function WindowFoot(props: {
  /** What the act does, read next to its button. */
  readonly says?: ReactNode
  /** The button that acts. */
  readonly children: ReactNode
}) {
  const box = useRef<unknown>(null)
  const [tall, setTall] = useState(false)
  useLayoutEffect(() => {
    const foot = box.current as HTMLElement | null
    const window = foot?.closest('.wic-dialog-body')
    if (foot == null || window == null) return
    const measure = () => setTall(foot.offsetHeight > window.clientHeight * MOST)
    const sizes = new ResizeObserver(measure)
    sizes.observe(foot)
    sizes.observe(window)
    measure()
    return () => sizes.disconnect()
  }, [])
  return (
    <WebView
      ref={box as never}
      style={classes(`wica-share-act${tall ? ' wica-share-act-tall' : ''}`)}
    >
      {props.says}
      <WebView style={classes('wica-share-button')}>{props.children}</WebView>
    </WebView>
  )
}
