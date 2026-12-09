// The house crab, Wica's own (the wica-interface skill, "The house crab"): mute, it holds its text
// up on a paper card rather than saying it, so it has no bubble and no quoted sentence. It shows in
// setup, in an empty room, in the errors that block, and beside a part of the screen the person
// asks about.

import { Crab, drawCrab } from '@workers-intelligence-commons/wica-crab'
import type { ReactNode } from 'react'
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

/**
 * The house crab holding up its card. A text alone is set as the card's line; any other content is
 * laid on the card as it comes, such as a step of setup. `look` adds classes of Wica's stylesheet,
 * which sizes the drawing for its place; the card's text grows with the card.
 */
export function HouseCrab(props: {
  readonly children: ReactNode
  readonly size?: number
  readonly look?: string
}) {
  const size = props.size ?? SIZE
  const card = cardPlace(size)
  return (
    <WebView style={classes(`wica-house${props.look ? ` ${props.look}` : ''}`)}>
      <WebView style={classes('wica-house-drawing')}>
        <Crab house pose="card" size={size} />
        <WebView style={[classes('wica-house-card'), card]}>
          {typeof props.children === 'string' ? (
            <WebText style={classes('wica-house-text')}>{props.children}</WebText>
          ) : (
            props.children
          )}
        </WebView>
      </WebView>
    </WebView>
  )
}

/**
 * An error that blocks the person: the house crab holds up what went wrong on its card, the focal
 * point of the screen, and under it what to know and the one way on.
 */
export function Blocking(props: {
  readonly title: string
  readonly children?: ReactNode
  readonly action?: ReactNode
}) {
  return (
    <WebView role="alert" style={classes('wica-blocking')}>
      <HouseCrab size={320} look="wica-blocking-crab">
        <WebText role="heading" aria-level={1} style={classes('wica-house-title')}>
          {props.title}
        </WebText>
      </HouseCrab>
      {props.children ? (
        <WebText role="paragraph" style={classes('wica-blocking-text')}>
          {props.children}
        </WebText>
      ) : null}
      {props.action ? (
        <WebView style={classes('wica-blocking-action')}>{props.action}</WebView>
      ) : null}
    </WebView>
  )
}
