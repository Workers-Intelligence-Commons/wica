// Math written in TeX, read and set by Streamdown's math plugin (@streamdown/math), which runs
// KaTeX. Math takes `$$`, inside the text or on its own lines, or a ```math fence, and never a
// single `$`, so two prices in one sentence stay text.
//
// KaTeX writes only MathML, which browsers draw with their own math fonts: no stylesheet or font
// file of KaTeX loads. A formula cannot wrap, and the page scrolls only down, so one too wide for
// its column is set smaller until it fits.

import { createMathPlugin, type MathPlugin } from '@streamdown/math'

/**
 * The plugin, with a formula KaTeX cannot read shown as its source in `errorColor`.
 *
 * The plugin passes the options of its rehype plugin to KaTeX, as rehype-katex does, and lets
 * KaTeX write HTML beside the MathML, which only its stylesheet hides: the options below keep the
 * MathML alone, and keep off the commands that reach outside the formula, such as `\href` or
 * `\htmlClass`.
 */
function mathPlugin(errorColor: string): MathPlugin {
  const plugin = createMathPlugin({ singleDollarTextMath: false, errorColor })
  const [rehypeKatex, options] = plugin.rehypePlugin as [unknown, Record<string, unknown>]
  return {
    name: plugin.name,
    type: plugin.type,
    remarkPlugin: plugin.remarkPlugin,
    rehypePlugin: [
      rehypeKatex,
      { ...options, output: 'mathml', trust: false, strict: 'ignore' },
    ] as MathPlugin['rehypePlugin'],
  }
}

/** Math in a finished reply, where a formula KaTeX cannot read is a mistake, in red ink. */
export const mathInReply = mathPlugin('var(--red-ink)')

/** Math in a reply still streaming, where a formula may be only half written, in muted ink. */
export const mathWhileStreaming = mathPlugin('var(--ink-muted)')

/**
 * The factor a formula `width` pixels wide must be set at to fit in `room` pixels, 1 when it fits
 * already.
 */
export function fittingScale(width: number, room: number): number {
  if (room <= 0 || width <= room) return 1
  return Math.floor((room / width) * 1000) / 1000
}

/**
 * The block a formula is measured against: its own line for a formula on its own line, its
 * paragraph for a formula inside text. An inline element, such as a bold, has no width.
 */
function blockAround(katex: HTMLElement): HTMLElement | null {
  let box: HTMLElement | null = katex
  while (box !== null && getComputedStyle(box).display.startsWith('inline')) box = box.parentElement
  return box
}

/**
 * The width a formula draws over. A formula on its own line is a block as wide as its line, and
 * the parts of a formula may reach past the box of the part that holds them, so the width is the
 * span of all its parts.
 */
function drawnWidth(math: HTMLElement): number {
  let left = Infinity
  let right = -Infinity
  for (const part of math.querySelectorAll('*')) {
    const box = part.getBoundingClientRect()
    if (box.width === 0) continue
    left = Math.min(left, box.left)
    right = Math.max(right, box.right)
  }
  return right > left ? right - left : 0
}

/** The width inside a box's padding. */
function widthInside(box: HTMLElement): number {
  const style = getComputedStyle(box)
  return box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
}

/** The smallest size a formula is set at, as a part of its text's size, before it shows as TeX. */
const SMALLEST = 0.4

/**
 * Sets every formula under `root` at a size that fits its column: the width of its own line for a
 * formula on its own line, the width of its paragraph for a formula inside text. A formula that
 * would fit only below `SMALLEST` of its size, where it can no longer be read, shows its TeX
 * source instead, which wraps like code.
 */
export function fitFormulas(root: HTMLElement): void {
  for (const katex of root.querySelectorAll<HTMLElement>('.katex')) {
    const math = katex.querySelector<HTMLElement>(':scope > math')
    const room = blockAround(katex)
    if (math === null || room === null) continue
    delete katex.dataset['fit']
    math.style.fontSize = ''
    const fits = () => fittingScale(drawnWidth(math), widthInside(room))
    // Spacing in a formula does not all scale with its letters, and a browser draws no letter
    // under a smallest size of its own, so the size is narrowed a few times, until the formula
    // fits or reaches the smallest size.
    let percent = 100
    for (let i = 0; i < 6 && fits() < 1 && percent > SMALLEST * 100; i++) {
      percent = Math.max(SMALLEST * 100, Math.floor(percent * fits() * 10) / 10)
      math.style.fontSize = `${percent}%`
    }
    if (fits() < 1) {
      math.style.fontSize = ''
      katex.dataset['tex'] = math.querySelector('annotation')?.textContent?.trim() ?? ''
      katex.dataset['fit'] = 'source'
    }
  }
}

/**
 * Keeps the formulas under `root` fitting its width as the reply grows and as its column changes
 * width. Each change is answered before the page is drawn again, so no formula ever shows wider
 * than its column. Returns what stops it.
 */
export function keepFormulasFitting(root: HTMLElement): () => void {
  let width = -1
  const resized = new ResizeObserver(([entry]) => {
    // Setting a formula smaller changes only the reply's height, which must not fit it again.
    if (entry === undefined || entry.contentRect.width === width) return
    width = entry.contentRect.width
    fitFormulas(root)
  })
  const changed = new MutationObserver(() => fitFormulas(root))
  resized.observe(root)
  changed.observe(root, { childList: true, subtree: true, characterData: true })
  fitFormulas(root)
  return () => {
    resized.disconnect()
    changed.disconnect()
  }
}
