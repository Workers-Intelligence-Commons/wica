// What a turn put or changed on the shelf, under its work: the person opens it from there in one
// press, instead of looking for it.

import { Paper } from '@workers-intelligence-commons/wica-crab'
import { useRef } from 'react'
import { useWords } from '../language/i18n.ts'
import { useStill } from '../ui/still.ts'
import { classes, WebPressable, WebText, WebView } from '../ui/web.ts'
import type { Step } from '../conversation/turns.ts'
import { touchedBy } from './touched.ts'
import { useShelfPlace } from './place.ts'

export function Kept(props: {
  readonly steps: readonly Step[]
  /** Whether the reply goes on, which still moves what stands in it. */
  readonly running: boolean
}) {
  const t = useWords()
  const list = useRef<unknown>(null)
  const still = useStill(list, props.running)
  const place = useShelfPlace()
  if (place === null) return null
  const touched = touchedBy(props.steps)
  const things = place.things.filter(({ id, kind }) => kind !== 'folder' && touched.has(id))
  if (things.length === 0) return null
  return (
    <WebView
      ref={list as never}
      role="list"
      style={classes(`wica-kept${still ? '' : ' wica-kept-waits'}`)}
      aria-label={t('shelf:onTheShelf')}
    >
      {things.map((thing) => (
        <WebView role="listitem" key={thing.id}>
          <WebPressable
            role="button"
            style={classes('wica-kept-thing wic-focus')}
            aria-label={t('shelf:openNamed', { name: thing.name })}
            aria-pressed={place.open === thing.id}
            onPress={() => place.show(thing.id)}
          >
            <Paper kind={thing.kind} words={thing.excerpt} className="wica-kept-paper" />
            <WebText style={classes('wica-kept-name')}>{thing.name}</WebText>
          </WebPressable>
        </WebView>
      ))}
    </WebView>
  )
}
