// Dragging a thing of the shelf onto a folder, for who has a mouse. The same is a few presses away
// with "Put in a folder", for a finger, a keyboard and a hand that cannot drag. The browser's own
// dragging starts after a few pixels and takes the press away, so a hand that slides would open
// nothing: this one starts only clearly beyond that, and a press stays a press until then.

import { type RefObject, useEffect, useRef } from 'react'
import { slid } from './slide.ts'

const OVER = 'wica-thing-over'
const DRAGGED = 'wica-thing-dragged'

const objectAt = (at: Element | null) => at?.closest<HTMLElement>('[data-thing]') ?? null

const stop = (event: Event) => {
  event.stopPropagation()
  event.preventDefault()
}

export function useDragToFolder(
  shelf: RefObject<unknown>,
  enabled: boolean,
  onDrop: (thing: string, folder: string) => void,
) {
  const dropped = useRef(onDrop)
  dropped.current = onDrop
  useEffect(() => {
    const element = shelf.current as HTMLElement | null
    if (element === null || !enabled) return
    let thing: HTMLElement | null = null
    let from: readonly [number, number] = [0, 0]
    let dragging = false
    let over: HTMLElement | null = null
    const mark = (folder: HTMLElement | null) => {
      over?.classList.remove(OVER)
      folder?.classList.add(OVER)
      over = folder
    }
    const end = () => {
      thing?.classList.remove(DRAGGED)
      thing?.style.removeProperty('transform')
      thing = null
      dragging = false
      mark(null)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', drop)
      removeEventListener('pointercancel', end)
      removeEventListener('keydown', key, true)
    }
    const move = (event: PointerEvent) => {
      if (thing === null) return
      if (event.buttons === 0) return end()
      if (!dragging && !slid(from, event)) return
      dragging = true
      thing.classList.add(DRAGGED)
      thing.style.transform = `translate(${event.clientX - from[0]}px, ${event.clientY - from[1]}px)`
      const under = objectAt(document.elementFromPoint(event.clientX, event.clientY))
      mark(under?.dataset['kind'] === 'folder' && element.contains(under) ? under : null)
    }
    const drop = () => {
      const [held, folder, was] = [thing?.dataset['thing'], over?.dataset['thing'], dragging]
      if (was) {
        // The press that ends a drag opens nothing.
        addEventListener('click', stop, { capture: true, once: true })
        setTimeout(() => removeEventListener('click', stop, { capture: true }), 0)
      }
      end()
      if (was && held !== undefined && folder !== undefined) dropped.current(held, folder)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dragging) return
      event.stopPropagation()
      end()
    }
    const down = (event: PointerEvent) => {
      const at = objectAt(event.target as Element | null)
      if (at === null || event.pointerType !== 'mouse' || event.button !== 0) return
      if (at.dataset['kind'] === 'folder') return
      thing = at
      from = [event.clientX, event.clientY]
      addEventListener('pointermove', move)
      addEventListener('pointerup', drop)
      addEventListener('pointercancel', end)
      addEventListener('keydown', key, true)
    }
    // The browser drags no picture nor chosen word of the shelf in its place.
    const still = (event: Event) => event.preventDefault()
    element.addEventListener('pointerdown', down)
    element.addEventListener('dragstart', still)
    return () => {
      end()
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('dragstart', still)
    }
  }, [shelf, enabled])
}
