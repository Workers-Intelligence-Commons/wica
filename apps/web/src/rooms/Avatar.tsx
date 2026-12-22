// A Wicamarade's crab with the dot of its presence: a breathing round dot while it works, a
// triangle pointing up while it waits for the person, a short bar once stopped, nothing when idle.
// The dot's word is its accessible name and its tooltip.

import { Crab, partsFor, PALETTES } from '@workers-intelligence-commons/wica-crab'
import { type Presence, PRESENCE_WORDS } from './presence.ts'
import { useRoomState } from './watch.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

/** The ink of a Wicamarade's door and wall: the ink of its crab's shell. */
export const inkOf = (id: string): 'red' | 'ochre' => PALETTES[partsFor(id).palette]!.shell

export function PresenceDot(props: { readonly presence: Presence }) {
  if (props.presence === 'idle') return null
  const word = PRESENCE_WORDS[props.presence]
  return (
    <WebView
      role="img"
      aria-label={word}
      style={classes(`wica-dot wic-tipped wica-dot-${props.presence}`)}
    >
      <WebText style={classes('wic-tip')} aria-hidden>
        {word}
      </WebText>
    </WebView>
  )
}

/** A Wicamarade's crab doing what the Wicamarade does now, the same wherever it shows. */
export function LiveCrab(props: {
  readonly id: string
  readonly size: number
  readonly scrap?: boolean
}) {
  const state = useRoomState(props.id)?.crab ?? 'rest'
  return <Crab seed={props.id} size={props.size} state={state} scrap={props.scrap ?? false} />
}

export function Avatar(props: {
  readonly id: string
  /** What the dot says when it is not what the room's watcher saw. */
  readonly presence?: Presence
  readonly size?: number
  /** On its own scrap, for a ground cut from one of its inks, such as the current row. */
  readonly scrap?: boolean
}) {
  const seen = useRoomState(props.id)?.presence
  return (
    <WebView style={classes('wica-avatar')}>
      <LiveCrab id={props.id} size={props.size ?? 28} scrap={props.scrap ?? false} />
      <PresenceDot presence={props.presence ?? seen ?? 'idle'} />
    </WebView>
  )
}
