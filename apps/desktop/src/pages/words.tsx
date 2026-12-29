// The texts of the pages, in the language the application speaks, which it gives with its state.

import type { ReactNode } from 'react'
import { say } from '../language.ts'

export { say }

/** What stands for the element of a sentence until the sentence is written: no text holds it. */
export const HERE = '\u0000'

/** A sentence with `children` where it holds `HERE`. */
export function Around({
  text,
  children,
}: {
  readonly text: string
  readonly children: ReactNode
}) {
  const [before, after] = text.split(HERE)
  return (
    <>
      {before}
      {children}
      {after}
    </>
  )
}
