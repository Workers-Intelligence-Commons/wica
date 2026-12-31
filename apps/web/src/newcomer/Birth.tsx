// The birth of a Wicamarade made in front of the person (ADR 0074): in its room, where the white
// crab stood, it takes its colours from its feet up, then its hat. The room is ready meanwhile, and
// nothing waits for the end. A person who asked for reduced motion sees the white give way in place.

import { Crab } from '@workers-intelligence-commons/wica-crab'
import { useEffect, useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { LiveCrab } from '../rooms/Avatar.tsx'
import { useWears } from '../rooms/looks.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

/** How long the birth lasts, a little more than its animations in the stylesheet. */
const BIRTH_MS = 1200

let bornNow: { readonly id: string; readonly at: number } | null = null

/** Says that this page just saw `id` made, before it moves to its room. */
export function sawBorn(id: string) {
  bornNow = { id, at: performance.now() }
}

/** Whether this page just saw `id` made: a room entered later opens as any other. */
export const bornHere = (id: string): boolean =>
  bornNow?.id === id && performance.now() - bornNow.at < BIRTH_MS

/** The Wicamarade's own crab under the white one, which leaves; then its crab as everywhere. */
export function BornCrab(props: { readonly id: string; readonly size: number }) {
  const t = useWords()
  const wears = useWears(props.id)
  const [over, setOver] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), BIRTH_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <>
      <WebText role="status" style={classes('wica-hidden')}>
        {t('setup:born')}
      </WebText>
      {over ? (
        <LiveCrab id={props.id} size={props.size} />
      ) : (
        <WebView style={classes('wica-born')}>
          <Crab seed={props.id} wears={wears} size={props.size} state="rest" />
          <WebView style={classes('wica-born-white')}>
            <Crab blank size={props.size} state="rest" />
          </WebView>
        </WebView>
      )}
    </>
  )
}
