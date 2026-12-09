// Code coloured with Shiki in the design system's inks, not in a Shiki theme's colours. A theme of
// our own gives each kind of token a placeholder colour, and each placeholder names an ink:
// keywords in red ink, comments in muted ink and italics, strings and numbers in muted ink,
// everything else in ink. Shiki runs its JavaScript regex engine, so no WebAssembly loads, and each
// language's grammar loads the first time a reply uses it.

import type { HighlighterCore, ThemeRegistrationRaw } from 'shiki/core'

/** The ink of a piece of code, by the design system's token. */
export type Ink = 'ink' | 'red-ink' | 'ink-muted'

export type CodeToken = { readonly content: string; readonly ink: Ink; readonly italic: boolean }

const PLACEHOLDER: Record<string, Ink> = {
  '#000000': 'ink',
  '#000001': 'red-ink',
  '#000002': 'ink-muted',
}

const theme: ThemeRegistrationRaw = {
  name: 'wica-inks',
  type: 'light',
  settings: [
    { settings: { foreground: '#000000', background: '#ffffff' } },
    // Operators and punctuation stay in ink, or a line of code turns red all over.
    { scope: ['keyword.operator', 'punctuation'], settings: { foreground: '#000000' } },
    {
      scope: [
        'keyword',
        'storage',
        'keyword.control',
        'keyword.operator.new',
        'keyword.operator.expression',
        'keyword.operator.logical.python',
        'constant.language',
        'variable.language',
        'support.type.primitive',
        'entity.name.tag',
      ],
      settings: { foreground: '#000001' },
    },
    {
      scope: [
        'string',
        'constant.numeric',
        'constant.character',
        'markup.inline.raw',
        'entity.other.attribute-name',
      ],
      settings: { foreground: '#000002' },
    },
    {
      scope: ['comment', 'punctuation.definition.comment', 'string.quoted.docstring'],
      settings: { foreground: '#000002', fontStyle: 'italic' },
    },
  ],
}

let highlighter: Promise<HighlighterCore> | null = null
const loading = new Map<string, Promise<string | null>>()

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
    ])
    return createHighlighterCore({
      themes: [theme],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    })
  })()
  return highlighter
}

/** Loads the grammar a fence names, and gives its name, or null when Shiki has none. */
function loadLanguage(core: HighlighterCore, lang: string): Promise<string | null> {
  const known = loading.get(lang)
  if (known) return known
  const loaded = (async () => {
    const { bundledLanguages } = await import('shiki/langs')
    const load = bundledLanguages[lang as keyof typeof bundledLanguages]
    if (load === undefined) return null
    await core.loadLanguage(load)
    // An alias such as `ts` loads the grammar under its full name.
    return core.getLoadedLanguages().includes(lang) ? lang : null
  })().catch(() => null)
  loading.set(lang, loaded)
  return loaded
}

/**
 * The lines of a piece of code as tokens in the design system's inks, or null when its language
 * has no grammar.
 */
export async function highlight(code: string, lang: string): Promise<CodeToken[][] | null> {
  const core = await getHighlighter()
  const loaded = await loadLanguage(core, lang.toLowerCase())
  if (loaded === null) return null
  const { tokens } = core.codeToTokens(code, { lang: loaded, theme: theme.name! })
  return tokens.map((line) =>
    line.map((token) => ({
      content: token.content,
      ink: PLACEHOLDER[token.color?.toLowerCase() ?? ''] ?? 'ink',
      // Shiki's font style is a bit field, and 1 is italic.
      italic: ((token.fontStyle ?? 0) & 1) === 1,
    })),
  )
}
