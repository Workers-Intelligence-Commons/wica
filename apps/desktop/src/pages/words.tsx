// The texts of the pages, in the language the application speaks, which it gives with its state.

import {
  type ComponentWords,
  ComponentWordsContext,
} from '@workers-intelligence-commons/components'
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

/** The words the components write by themselves in these pages: those of a list to choose from. */
export function ListWords({ children }: { readonly children: ReactNode }) {
  const words: Partial<ComponentWords> = {
    choose: say('desktop', 'listChoose'),
    filter: say('desktop', 'listFilter'),
    filterInGroups: say('desktop', 'listFilterInGroups'),
    other: say('desktop', 'listOther'),
    nothingMatches: say('desktop', 'listNothingMatches'),
    filterOf: (label) => say('desktop', 'listFilterOf', { label }),
    groupsOf: (label) => say('desktop', 'listGroupsOf', { label }),
  }
  return <ComponentWordsContext value={words}>{children}</ComponentWordsContext>
}
