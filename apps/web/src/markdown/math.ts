// Math written in TeX, set by KaTeX as MathML, which browsers draw with their own math fonts: no
// stylesheet or font file of KaTeX loads. KaTeX loads the first time a reply holds math.

type Katex = typeof import('katex').default

let katex: Promise<Katex> | null = null

export function loadKatex(): Promise<Katex> {
  katex ??= import('katex').then((module) => module.default)
  return katex
}

/**
 * The MathML of a formula. Commands that reach outside the formula, such as `\href` or
 * `\htmlClass`, stay off, and a formula KaTeX cannot read shows its source in red ink.
 */
export function mathMarkup(engine: Katex, tex: string, display: boolean): string {
  return engine.renderToString(tex, {
    displayMode: display,
    output: 'mathml',
    throwOnError: false,
    trust: false,
    strict: 'ignore',
    errorColor: 'var(--red-ink)',
  })
}
