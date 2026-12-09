// Math written in TeX, set by KaTeX as MathML, which browsers draw with their own math fonts: no
// stylesheet or font file of KaTeX loads. KaTeX loads the first time a reply holds math.
//
// Streamdown reads math with the plugin below, which takes `$$` and never a single `$`, so two
// prices in one sentence stay text. A formula reaches the page as code in the language `math`,
// as GitHub writes it: inside the text for `$$x$$`, on its own line for a `$$` fence or a
// ```math fence.

import { mathFromMarkdown } from 'mdast-util-math'
import { math as mathSyntax } from 'micromark-extension-math'

/** What a remark plugin reaches of the processor it extends. */
type RemarkProcessor = { data(): Record<string, unknown> }

/**
 * A remark plugin that reads math in `$$`, inline or on its own lines, and not in a single `$`.
 * Unified calls it with the processor as `this`.
 */
function remarkMathPlugin(this: RemarkProcessor): void {
  const data = this.data()
  const add = (field: string, extension: unknown) => {
    const list = (data[field] ??= []) as unknown[]
    list.push(extension)
  }
  add('micromarkExtensions', mathSyntax({ singleDollarTextMath: false }))
  add('fromMarkdownExtensions', mathFromMarkdown())
}

export const remarkMath = remarkMathPlugin

type Katex = typeof import('katex').default

let katex: Promise<Katex> | null = null

export function loadKatex(): Promise<Katex> {
  katex ??= import('katex').then((module) => module.default)
  return katex
}

/**
 * The MathML of a formula. Commands that reach outside the formula, such as `\href` or
 * `\htmlClass`, stay off, and a formula KaTeX cannot read shows its source in red ink, or in
 * muted ink while the reply still streams, since the formula may be only half written.
 */
export function mathMarkup(
  engine: Katex,
  tex: string,
  display: boolean,
  streaming = false,
): string {
  return engine.renderToString(tex, {
    displayMode: display,
    output: 'mathml',
    throwOnError: false,
    trust: false,
    strict: 'ignore',
    errorColor: streaming ? 'var(--ink-muted)' : 'var(--red-ink)',
  })
}

/**
 * The factor a formula `width` pixels wide must be set at to fit in `room` pixels, 1 when it fits
 * already. A formula cannot wrap, and the page scrolls only down, so one too wide for its column is
 * set smaller.
 */
export function fittingScale(width: number, room: number): number {
  if (room <= 0 || width <= room) return 1
  return Math.floor((room / width) * 1000) / 1000
}

/**
 * Sets a formula's MathML in `box` at a size that fits the column: the box's own width for a
 * formula on its own line, its line's width for a formula inside text. Returns what stops
 * following the column's width.
 */
export function setFittingMath(box: HTMLElement, markup: string, display: boolean): () => void {
  box.innerHTML = markup
  const math = box.querySelector('math')
  const room = display ? box : box.parentElement
  if (math === null || room === null) return () => {}
  const fit = () => {
    math.style.fontSize = ''
    // Spacing in a formula does not all scale with its letters, so the size is narrowed a few
    // times until the formula fits.
    let percent = 100
    for (let i = 0; i < 4; i++) {
      const scale = fittingScale(math.getBoundingClientRect().width, room.clientWidth)
      if (scale === 1) break
      percent = Math.floor(percent * scale * 10) / 10
      math.style.fontSize = `${percent}%`
    }
  }
  fit()
  window.addEventListener('resize', fit)
  return () => window.removeEventListener('resize', fit)
}
