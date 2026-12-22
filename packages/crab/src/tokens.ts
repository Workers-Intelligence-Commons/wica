// The colour tokens of the design system that the crab is drawn in. Each
// name is a token of tokens.json and a CSS variable of tokens.css, so the
// crab follows the theme by itself, like the Mark does.
export const TOKENS = [
  'paper',
  'paper-raised',
  'ink',
  'red',
  'red-soft',
  'on-red',
  'ochre',
  'on-ochre',
  'line-strong',
] as const

export type Token = (typeof TOKENS)[number]

// The three inks a scrap of the crab can be cut from.
export type Ink = 'ink' | 'red' | 'ochre'

// The ink that marks on a fill must use, by the design system's rules:
// text and marks on red are on-red, on ochre they are on-ochre.
export function on(fill: 'red' | 'ochre'): Token {
  return fill === 'red' ? 'on-red' : 'on-ochre'
}
