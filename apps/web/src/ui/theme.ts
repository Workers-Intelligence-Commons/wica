// The design system's tokens as React Native styles. Colours and fonts name the tokens' CSS
// variables, so the theme follows the system's light or dark setting the way the design system's
// components do; spacing takes the tokens' values.

import { StyleSheet } from 'react-native'

export const color = {
  paper: 'var(--paper)',
  paperRaised: 'var(--paper-raised)',
  line: 'var(--line)',
  lineStrong: 'var(--line-strong)',
  ink: 'var(--ink)',
  inkMuted: 'var(--ink-muted)',
  redInk: 'var(--red-ink)',
  ochre: 'var(--ochre)',
  onOchre: 'var(--on-ochre)',
} as const

export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48 } as const

const font = {
  gothic: 'var(--font-gothic)',
  serif: 'var(--font-serif)',
  typewriter: 'var(--font-typewriter)',
} as const

/** The text styles of the design system that the interface uses. */
export const text = StyleSheet.create({
  heading: {
    fontFamily: font.gothic,
    fontWeight: '800',
    fontSize: 32,
    lineHeight: 38,
    color: color.ink,
  },
  /** The name at the top of a page, kept on one line. */
  pageTitle: {
    fontFamily: font.gothic,
    fontWeight: '800',
    fontSize: 19,
    lineHeight: 24,
    color: color.ink,
  },
  title: {
    fontFamily: font.gothic,
    fontWeight: '800',
    fontSize: 24,
    lineHeight: 30,
    color: color.ink,
  },
  cue: {
    fontFamily: font.gothic,
    fontWeight: '700',
    fontSize: 17,
    lineHeight: 22,
    color: color.ink,
  },
  body: {
    fontFamily: font.serif,
    fontSize: 18,
    lineHeight: 30,
    color: color.ink,
  },
  aside: {
    fontFamily: font.serif,
    fontStyle: 'italic',
    fontSize: 17,
    lineHeight: 24,
    color: color.inkMuted,
  },
  // A sentence that explains something, such as what a page is for or why a list is empty: the
  // plain reading face at the ink of the page, because the italic aside is for a few words at
  // most (vendor/wic-design-system/README.md, "Type").
  help: {
    fontFamily: font.serif,
    fontSize: 17,
    lineHeight: 26,
    color: color.ink,
  },
  ledger: {
    fontFamily: font.typewriter,
    fontSize: 15,
    lineHeight: 23,
    color: color.ink,
  },
  failure: {
    fontFamily: font.gothic,
    fontWeight: '700',
    fontSize: 15,
    lineHeight: 24,
    minHeight: 24,
    color: color.redInk,
  },
  link: {
    color: color.ink,
    textDecorationLine: 'underline',
  },
})
