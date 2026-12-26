// Dragging a thing of the shelf onto a folder, for who has a mouse. The same is a few presses away
// with "Put in a folder", for a finger, a keyboard and a hand that cannot drag.

import { type RefObject, useEffect, useRef } from 'react'

const DRAGGED = 'application/x-wica-thing'
const OVER = 'wica-thing-over'

const objectAt = (event: Event) =>
  (event.target as Element | null)?.closest<HTMLElement>('[data-thing]') ?? null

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
    let over: HTMLElement | null = null
    const mark = (folder: HTMLElement | null) => {
      over?.classList.remove(OVER)
      folder?.classList.add(OVER)
      over = folder
    }
    const folderAt = (event: DragEvent) => {
      const at = objectAt(event)
      return event.dataTransfer?.types.includes(DRAGGED) && at?.dataset['kind'] === 'folder'
        ? at
        : null
    }
    const down = (event: PointerEvent) => {
      const at = objectAt(event)
      if (at !== null)
        at.draggable = event.pointerType === 'mouse' && at.dataset['kind'] !== 'folder'
    }
    const start = (event: DragEvent) => {
      const thing = objectAt(event)?.dataset['thing']
      if (thing === undefined || event.dataTransfer === null) return
      event.dataTransfer.setData(DRAGGED, thing)
      event.dataTransfer.effectAllowed = 'move'
    }
    const move = (event: DragEvent) => {
      const folder = folderAt(event)
      mark(folder)
      if (folder !== null) event.preventDefault()
    }
    const drop = (event: DragEvent) => {
      const folder = folderAt(event)?.dataset['thing']
      const thing = event.dataTransfer?.getData(DRAGGED)
      mark(null)
      if (folder === undefined || !thing) return
      event.preventDefault()
      dropped.current(thing, folder)
    }
    const end = () => mark(null)
    element.addEventListener('pointerdown', down)
    element.addEventListener('dragstart', start)
    element.addEventListener('dragover', move)
    element.addEventListener('drop', drop)
    element.addEventListener('dragend', end)
    return () => {
      element.removeEventListener('pointerdown', down)
      element.removeEventListener('dragstart', start)
      element.removeEventListener('dragover', move)
      element.removeEventListener('drop', drop)
      element.removeEventListener('dragend', end)
    }
  }, [shelf, enabled])
}
