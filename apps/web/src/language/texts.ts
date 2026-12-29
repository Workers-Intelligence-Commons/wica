// The shape of the texts of the interface: English says which there are, and another language says
// each of them (ADR 0098).

import type { en } from './en/index.ts'

/** The texts of one area in another language: the same keys, with any words. */
export type Translated<Area> = { readonly [Key in keyof Area]: string }
export type Texts = { readonly [Area in keyof typeof en]: Translated<(typeof en)[Area]> }

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common'
    resources: typeof en
  }
}
