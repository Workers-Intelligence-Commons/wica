// When the tooltips that keyboard focus shows are hushed. A tooltip shows on hover and on keyboard
// focus (the wica-interface skill, "Shown or hidden"), but it must not stay over the screen once
// the person is done with its button: Escape hides it, as WCAG 1.4.13 asks, and so does pressing
// the button, after which the focus the program puts back or leaves behind shows no tooltip. The
// next key that moves the focus (Tab or an arrow) brings tooltips back. Hover is never hushed.

/** The class on the document's root while focus shows no tooltip. */
export const HUSHED = 'wica-tips-hushed'

const MOVES = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

/** Whether a key hushes the tooltips (`true`), wakes them (`false`), or leaves them (`null`). */
export function hushAfterKey(key: string): boolean | null {
  if (key === 'Escape') return true
  if (MOVES.has(key)) return false
  return null
}

/** Listens on `document` for the whole life of the page; returns what stops it. */
export function hushTips(document: Document): () => void {
  const root = document.documentElement
  const onKey = (event: KeyboardEvent) => {
    const hush = hushAfterKey(event.key)
    if (hush !== null) root.classList.toggle(HUSHED, hush)
  }
  const onPress = () => root.classList.add(HUSHED)
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('click', onPress, true)
  return () => {
    document.removeEventListener('keydown', onKey, true)
    document.removeEventListener('click', onPress, true)
  }
}
