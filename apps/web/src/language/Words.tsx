// A sentence that holds elements, such as a link or a name set apart: the text says where each one
// stands, with a tag of one letter, and `parts` gives the element of each tag.

import type { ReactElement } from 'react'
import { Trans } from 'react-i18next'
import { i18n, useWords } from './i18n.ts'

export function Words(props: {
  /** The area and the key of the text, such as `trash:empty`. */
  readonly of: Parameters<typeof i18n.exists>[0] & string
  readonly values?: Readonly<Record<string, unknown>>
  readonly parts: Readonly<Record<string, ReactElement>>
}) {
  useWords()
  return (
    <Trans
      i18n={i18n}
      i18nKey={props.of as never}
      // What a person wrote never counts as a tag of the text.
      values={props.values as never}
      tOptions={{ interpolation: { escapeValue: true } }}
      shouldUnescape
      components={props.parts}
    />
  )
}
