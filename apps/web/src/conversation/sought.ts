// The words the person looks for in the room (its find bar), for the folds of the conversation: one
// that holds them opens while they are looked for, so that the search finds what is folded.

import { createContext, useContext } from 'react'
import { findAll } from '@workers-intelligence-commons/wica-client/said'

/** The fewest letters that open a fold, so that the first one typed does not open them all. */
const ENOUGH = 2

const Sought = createContext('')
export const SoughtWords = Sought.Provider

/** Says whether a text holds the words the person looks for now. */
export function useSought(): (text: string) => boolean {
  const query = useContext(Sought).trim()
  return (text) => query.length >= ENOUGH && findAll(text, query).length > 0
}
