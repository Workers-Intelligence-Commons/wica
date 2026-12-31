// The house crab, Wica's own (the wica-interface skill, "The house crab"): mute, it holds its text
// up on a paper card rather than saying it, so it has no bubble and no quoted sentence. It shows in
// setup, in an empty room, in the errors that block, and beside a part of the screen the person
// asks about.

import { Crab } from '@workers-intelligence-commons/wica-crab'
import type { ReactNode } from 'react'
import { classes, WebText, WebView } from '../ui/web.ts'

/**
 * The house crab holding up its card. A text alone is set as the card's line; any other content is
 * laid on the card as it comes, such as a step of setup. The card is as tall as what it holds, and
 * the claws under it only reach its empty edge, so no name is too long for it. `look` adds classes
 * of Wica's stylesheet, which gives the crab its height (`--crab`) for its place.
 */
export function HouseCrab(props: { readonly children: ReactNode; readonly look?: string }) {
  return (
    <WebView style={classes(`wica-house${props.look ? ` ${props.look}` : ''}`)}>
      <WebView style={classes('wica-house-card')}>
        {typeof props.children === 'string' ? (
          <WebText style={classes('wica-house-text')}>{props.children}</WebText>
        ) : (
          props.children
        )}
      </WebView>
      <WebView style={classes('wica-house-drawing')}>
        <Crab house pose="hold" size={200} />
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
      <HouseCrab look="wica-blocking-crab">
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
