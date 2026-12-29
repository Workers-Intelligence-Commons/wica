// What waits for the person cannot be missed: while a request is out of sight in the conversation,
// a line under it says so and one press brings the person to it (the wica-interface skill, "The
// whole conversation, in the order it happened").

import { useWords } from '../language/i18n.ts'
import { Button } from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { classes, WebText, WebView } from '../ui/web.ts'
import { reveal } from './in-sight.ts'

/** The request that waits, last of the conversation, as the page draws it. */
const REQUEST = '[data-explain="request"]'
/** How much of a request must show for the person to see it, in pixels. */
const SEEN = 96

const listIn = (box: unknown): HTMLElement | null =>
  box instanceof Element ? box.querySelector<HTMLElement>('.wic-messages') : null

const lastRequest = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(REQUEST)].at(-1)

/**
 * Whether a box that starts at `box.top` and ends at `box.bottom` shows enough in `view`: its top
 * `SEEN` pixels, or all of it when it is lower than that.
 */
export function inSight(
  box: { readonly top: number; readonly bottom: number },
  view: { readonly top: number; readonly bottom: number },
): boolean {
  const shown = Math.min(box.bottom, view.bottom) - Math.max(box.top, view.top)
  return shown >= Math.min(SEEN, box.bottom - box.top)
}

/** Whether a request waits in the conversation inside `box` and is out of sight. */
function useOutOfSight(box: { readonly current: unknown }, waiting: boolean): boolean {
  const [away, setAway] = useState(false)
  useEffect(() => {
    const list = listIn(box.current)
    if (!waiting || list === null) return setAway(false)
    const look = () => {
      const request = lastRequest(list)
      setAway(
        request !== undefined &&
          !inSight(request.getBoundingClientRect(), list.getBoundingClientRect()),
      )
    }
    look()
    list.addEventListener('scroll', look, { passive: true })
    const watch = new ResizeObserver(look)
    watch.observe(list)
    const changes = new MutationObserver(look)
    changes.observe(list, { childList: true, subtree: true })
    return () => {
      list.removeEventListener('scroll', look)
      watch.disconnect()
      changes.disconnect()
    }
  }, [box, waiting])
  return away
}

/** The line that brings the person to the request that waits, shown only while it is out of sight. */
export function RequestPointer(props: {
  readonly box: { readonly current: unknown }
  readonly waiting: boolean
  readonly replier: string
}) {
  const t = useWords()

  const away = useOutOfSight(props.box, props.waiting)
  if (!away) return null
  return (
    <WebView role="status" style={classes('wica-pointer')}>
      <WebText style={classes('wica-pointer-words')}>
        {t('conversation:waitsForYou', { replier: props.replier })}
      </WebText>
      <Button
        label={t('conversation:goToTheRequest')}
        onClick={() => {
          const list = listIn(props.box.current)
          const request = list === null ? undefined : lastRequest(list)
          reveal(request)
          request?.querySelector<HTMLElement>('button, textarea, input')?.focus({
            preventScroll: true,
          })
        }}
      />
    </WebView>
  )
}
