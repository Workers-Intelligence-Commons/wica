// Code coloured by Streamdown's code plugin (@streamdown/code), which runs Shiki with its
// JavaScript regex engine and loads each language's grammar the first time a reply uses it. The
// colours are the design system's inks, not a Shiki theme's: the theme below names an ink's
// variable for each kind of token, keywords in red ink, comments in muted ink and italics, strings
// and numbers in muted ink, everything else in ink. The inks change with the light or dark theme
// of the page, so the same theme serves both.

import { createCodePlugin, type ThemeInput } from '@streamdown/code'
import type { CodeHighlighterPlugin } from 'streamdown'

/** The page's colour of each ink, the design system's own variable. */
const INK = 'var(--ink)'
const RED_INK = 'var(--red-ink)'
const MUTED_INK = 'var(--ink-muted)'

export const inksTheme: ThemeInput = {
  name: 'wica-inks',
  type: 'light',
  settings: [
    // A code block's ground is the stylesheet's, so the theme sets none.
    { settings: { foreground: INK, background: 'transparent' } },
    // Operators and punctuation stay in ink, or a line of code turns red all over.
    { scope: ['keyword.operator', 'punctuation'], settings: { foreground: INK } },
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
      settings: { foreground: RED_INK },
    },
    {
      scope: [
        'string',
        'constant.numeric',
        'constant.character',
        'markup.inline.raw',
        'entity.other.attribute-name',
      ],
      settings: { foreground: MUTED_INK },
    },
    {
      scope: ['comment', 'punctuation.definition.comment', 'string.quoted.docstring'],
      settings: { foreground: MUTED_INK, fontStyle: 'italic' },
    },
  ],
}

const shiki = createCodePlugin({ themes: [inksTheme, inksTheme] })

/**
 * The highlighter Streamdown asks for the tokens of a code block. A block whose fence is still
 * open stays plain until it closes, so its colours do not change under the reader's eyes as each
 * token arrives, and a block that names no language stays plain.
 */
export const codeInInks: CodeHighlighterPlugin = {
  ...shiki,
  highlight(options, callback) {
    if (options.isIncomplete === true || options.language === '') return null
    // Streamdown names a fence's language as written; the plugin reads a language it does not
    // know as plain text.
    return shiki.highlight(options as Parameters<typeof shiki.highlight>[0], callback)
  },
}
