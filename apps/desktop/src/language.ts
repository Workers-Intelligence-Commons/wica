// The language the application speaks (ADR 0098), the same for its windows, its icon and its
// commands: each process says it once, before it writes anything.

import { type Language, SOURCE_LANGUAGE } from '@workers-intelligence-commons/wica-client/api'
import { type Say, sayIn } from '@workers-intelligence-commons/wica-core/texts'

let language: Language = SOURCE_LANGUAGE

export const speak = (wanted: Language): void => {
  language = wanted
}
export const spoken = (): Language => language

/** Writes a text in the language spoken now, each time it is called. */
export const say: Say = (area, key, ...values) => sayIn(language)(area, key, ...values)
