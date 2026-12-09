// The house crab, Wica's own (the wica-interface skill, "The house crab"): mute, it holds its text
// up on a paper card rather than saying it. It shows in an empty room, and later in setup and in
// the errors that block.

import { Crab, drawCrab } from '@workers-intelligence-commons/wica-crab'
import { classes, WebText, WebView } from '../ui/web.ts'

/** The crab's height, at which its card holds about three short lines. */
const SIZE = 260

const percent = (part: number, whole: number) => `${((part / whole) * 100).toFixed(2)}%`

/** Where the card lies on the drawing, in percents of its box, for the text set on it. */
export function cardPlace(size = SIZE) {
  const drawing = drawCrab('', { house: true, pose: 'card', size })
  const [x, y, w, h] = drawing.viewBox.split(' ').map(Number) as [number, number, number, number]
  const card = drawing.card ?? { x, y, w, h }
  return {
    left: percent(card.x - x, w),
    top: percent(card.y - y, h),
    width: percent(card.w, w),
    height: percent(card.h, h),
  }
}

export function HouseCrab(props: { readonly children: string }) {
  const card = cardPlace()
  return (
    <WebView style={classes('wica-house')}>
      <WebView style={classes('wica-house-drawing')}>
        <Crab house pose="card" size={SIZE} />
        <WebView style={[classes('wica-house-card'), card]}>
          <WebText style={classes('wica-house-text')}>{props.children}</WebText>
        </WebView>
      </WebView>
    </WebView>
  )
}
