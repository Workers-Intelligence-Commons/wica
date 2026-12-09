// The rules of the wica-interface skill that a browser can check, each measured on the page as it
// is drawn. `installRules` runs inside every page the checks open, before the page's own scripts,
// and gives the page `wicaRules`, whose functions return the problems they find as sentences.

export type Rules = {
  /** Scrolling is vertical only. */
  readonly horizontal: () => string[]
  /** Every click target is at least 44 by 44 pixels. */
  readonly targets: () => string[]
  /** The popover open lies inside the window, and nothing covers what it holds. */
  readonly popover: () => string[]
  /** The toast shown covers nothing a person can click. */
  readonly toast: () => string[]
  /** Nothing a person can click or read lies above where scrolling up can bring it. */
  readonly reachable: () => string[]
  /** A live region with nothing to say yet takes no room, so a form shows no empty gap. */
  readonly silent: () => string[]
}

declare global {
  var wicaRules: Rules
}

/**
 * Playwright sends this function's source into the page, so it uses nothing from outside it, and
 * its helpers stay inside it.
 */
/* oxlint-disable unicorn/consistent-function-scoping -- the helpers must stay inside installRules */
export function installRules(): void {
  /** The elements a person can click, tap or reach with the keyboard. */
  const INTERACTIVE = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    'summary',
    '[role="button"]',
    '[role="link"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="checkbox"]',
    '[role="radio"]',
    '[role="switch"]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(', ')

  /** An element as a person reading a failure finds it: tag, role, and name or text. */
  const describe = (element: Element): string => {
    const name =
      element.getAttribute('aria-label') ??
      element.getAttribute('title') ??
      element.textContent ??
      ''
    const role = element.getAttribute('role')
    const short = name.replace(/\s+/gu, ' ').trim().slice(0, 60)
    return `${element.tagName.toLowerCase()}${role ? `[role=${role}]` : ''}${short ? ` "${short}"` : ''}`
  }

  /** Whether an element shows on the page, so that a person can reach it. */
  const shown = (element: Element): boolean => {
    if (element.closest('[aria-hidden="true"], [inert]')) return false
    const style = getComputedStyle(element)
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0)
      return false
    const box = element.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }

  /**
   * The part of an element's box a person sees: its box cut by the window and by every box around
   * it that clips what overflows it, up to a box placed on the window itself, which nothing
   * around it clips.
   */
  const visibleBox = (element: Element) => {
    const box = element.getBoundingClientRect()
    let left = Math.max(box.left, 0)
    let right = Math.min(box.right, innerWidth)
    let top = Math.max(box.top, 0)
    let bottom = Math.min(box.bottom, innerHeight)
    let fixed = getComputedStyle(element).position === 'fixed'
    for (let around = element.parentElement; around && !fixed; around = around.parentElement) {
      const style = getComputedStyle(around)
      const clip = around.getBoundingClientRect()
      if (style.overflowX !== 'visible') {
        left = Math.max(left, clip.left)
        right = Math.min(right, clip.right)
      }
      if (style.overflowY !== 'visible') {
        top = Math.max(top, clip.top)
        bottom = Math.min(bottom, clip.bottom)
      }
      fixed = style.position === 'fixed'
    }
    return { left, right, top, bottom, width: right - left, height: bottom - top }
  }

  const interactive = (root: ParentNode = document) =>
    [...root.querySelectorAll<HTMLElement>(INTERACTIVE)].filter(shown)

  const outsideWindow = (box: DOMRect) =>
    box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight

  const round = (box: DOMRect) =>
    `${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)}`

  /**
   * The page is no wider than the window, no box scrolls sideways, and nothing in a reply reaches
   * past the reply's edges, which a box that clips its content would hide.
   */
  const horizontal = (): string[] => {
    const problems: string[] = []
    const page = document.documentElement
    if (page.scrollWidth > innerWidth)
      problems.push(`the page is ${page.scrollWidth}px wide in a window ${innerWidth}px wide`)
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      const style = getComputedStyle(element)
      if (style.display === 'none') continue
      const scrolls = style.overflowX === 'auto' || style.overflowX === 'scroll'
      if (scrolls && element.scrollWidth > element.clientWidth + 1)
        problems.push(
          `${describe(element)} scrolls sideways: ${element.scrollWidth}px of content in ${element.clientWidth}px`,
        )
    }
    // A button or a field cut at the side by the window or a box that clips it cannot be reached
    // without scrolling sideways. One hidden wholly, such as in a closed drawer, is not shown.
    for (const element of interactive()) {
      const box = element.getBoundingClientRect()
      const seen = visibleBox(element)
      if (seen.width > 0 && seen.height > 0 && seen.width < box.width - 1)
        problems.push(
          `${describe(element)} is cut at the side: ${Math.round(seen.width)} of its ${Math.round(box.width)}px show`,
        )
    }
    for (const reply of document.querySelectorAll<HTMLElement>('.wica-markdown')) {
      const box = reply.getBoundingClientRect()
      const past: Element[] = []
      for (const piece of reply.querySelectorAll<HTMLElement>('*')) {
        const at = piece.getBoundingClientRect()
        if (at.width === 0 && at.height === 0) continue
        // Only the outermost piece that reaches past is told, not each piece it holds.
        if (past.some((outer) => outer.contains(piece))) continue
        if (at.left < box.left - 1 || at.right > box.right + 1) {
          past.push(piece)
          problems.push(
            `${describe(piece)} reaches past its reply: it spans ${round(at)} in a reply spanning ${round(box)}`,
          )
        }
      }
    }
    return problems
  }

  /** The box a click reaches an element in: a field's box with the boxes of its labels. */
  const targetBox = (element: HTMLElement) => {
    const boxes = [
      element.getBoundingClientRect(),
      ...[...((element as HTMLInputElement).labels ?? [])].map((l) => l.getBoundingClientRect()),
    ]
    const left = Math.min(...boxes.map((b) => b.left))
    const right = Math.max(...boxes.map((b) => b.right))
    const top = Math.min(...boxes.map((b) => b.top))
    const bottom = Math.max(...boxes.map((b) => b.bottom))
    return { width: right - left, height: bottom - top }
  }

  /**
   * Every element a person can click is at least 44 by 44 pixels. A link inside the sentences of a
   * reply is left out, as the Web Content Accessibility Guidelines leave out a link inside a line
   * of text, whose size the line sets; so is a reply's task box, which is shown, not clicked.
   */
  const targets = (): string[] => {
    const problems: string[] = []
    for (const element of interactive()) {
      if (element.closest('.wica-markdown') && element.matches('a, :disabled')) continue
      const box = targetBox(element)
      if (box.width < 43.5 || box.height < 43.5)
        problems.push(
          `${describe(element)} is ${Math.round(box.width)} by ${Math.round(box.height)}px, under 44 by 44`,
        )
    }
    return problems
  }

  /**
   * The one popover open lies wholly inside the window, and each thing it holds that a person can
   * click is the element found at its own centre, so nothing covers it.
   */
  const popover = (): string[] => {
    const sheets = [...document.querySelectorAll<HTMLElement>('.wica-pop')]
    if (sheets.length !== 1) return [`${sheets.length} popovers are open instead of one`]
    const sheet = sheets[0]!
    const problems: string[] = []
    const box = sheet.getBoundingClientRect()
    if (outsideWindow(box))
      problems.push(
        `${describe(sheet)} leaves the window: it spans ${round(box)} in a window of ${innerWidth} by ${innerHeight}`,
      )
    for (const element of interactive(sheet)) {
      const at = element.getBoundingClientRect()
      const found = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)
      if (found === null || !(element === found || element.contains(found)))
        problems.push(
          `${describe(element)} cannot be clicked: ${found === null ? 'its centre is outside the window' : `${describe(found)} covers it`}`,
        )
    }
    return problems
  }

  /** The one toast shown lies inside the window, and no clickable element's box meets its box. */
  const toast = (): string[] => {
    const toasts = [...document.querySelectorAll<HTMLElement>('.wica-toast')].filter(shown)
    if (toasts.length !== 1) return [`${toasts.length} toasts show instead of one`]
    const shownToast = toasts[0]!
    const box = shownToast.getBoundingClientRect()
    const problems: string[] = []
    if (outsideWindow(box)) problems.push(`the toast leaves the window: it spans ${round(box)}`)
    for (const element of interactive()) {
      if (shownToast.contains(element) || element.contains(shownToast)) continue
      // An element scrolled out of its box, such as a message under the wall, is not covered.
      const at = visibleBox(element)
      const across = Math.min(at.right, box.right) - Math.max(at.left, box.left)
      const down = Math.min(at.bottom, box.bottom) - Math.max(at.top, box.top)
      if (at.width > 0 && at.height > 0 && across > 0 && down > 0)
        problems.push(`the toast covers ${describe(element)}`)
    }
    return problems
  }

  /**
   * Every element a person can click, and every heading and group of the page, can be scrolled
   * into view: a box scrolls only down from its
   * top, so an element whose top lies above its box's top, once that box is scrolled back up,
   * cannot be reached, as when a column centred in a screen too short for it is cut at the top.
   */
  const reachable = (): string[] => {
    const problems: string[] = []
    const parts = '[role="heading"], [role="group"], [role="region"], h1, h2, h3'
    for (const element of [
      ...interactive(),
      ...[...document.querySelectorAll(parts)].filter(shown),
    ]) {
      let top = element.getBoundingClientRect().top
      let fixed = false
      for (let around = element.parentElement; around; around = around.parentElement) {
        if (getComputedStyle(around).position === 'fixed') fixed = true
        top += around.scrollTop
      }
      top += scrollY
      if (!fixed && top < -1)
        problems.push(`${describe(element)} lies ${Math.round(-top)}px above the top of the page`)
    }
    return problems
  }

  /**
   * An empty alert or status, such as a form's failure before anything failed, adds no height and
   * no gap of its column. A slot of Wica's own, such as the toast slot of a wall, keeps its room
   * on purpose, so that what lies under it does not move.
   */
  const silent = (): string[] => {
    const problems: string[] = []
    for (const element of document.querySelectorAll('[role="alert"], [role="status"]')) {
      if (element.childElementCount > 0 || (element.textContent ?? '').trim() !== '') continue
      if (/(^|\s)wica-/u.test(element.getAttribute('class') ?? '')) continue
      if (element.closest('[aria-hidden="true"]')) continue
      const style = getComputedStyle(element)
      if (style.display === 'none') continue
      const around = element.parentElement ? getComputedStyle(element.parentElement) : null
      const inFlow = style.position !== 'absolute' && style.position !== 'fixed'
      const gapped =
        around !== null &&
        /flex|grid/u.test(around.display) &&
        (parseFloat(around.rowGap) > 0 || parseFloat(around.columnGap) > 0)
      if (element.getBoundingClientRect().height > 1 || (inFlow && gapped))
        problems.push(`an empty ${describe(element)} takes room in its column`)
    }
    return problems
  }

  globalThis.wicaRules = { horizontal, targets, popover, toast, reachable, silent }
}
