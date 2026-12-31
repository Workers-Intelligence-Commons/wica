// The language of the command line (ADR 0098): the one of the terminal, or English when Wica does not
// speak it. The names of the commands, of the options and what `--json` prints are the same in all.

import { type Language, SOURCE_LANGUAGE } from '@workers-intelligence-commons/wica-client/api'
import { filled, type Given } from '@workers-intelligence-commons/wica-client/texts'
import { lineIn, requestIn } from '@workers-intelligence-commons/wica-machine/programs'
import { commands } from './en/commands.ts'
import { help } from './en/help.ts'
import { screens } from './en/screens.ts'
import { commands as commandsFr } from './fr/commands.ts'
import { help as helpFr } from './fr/help.ts'
import { screens as screensFr } from './fr/screens.ts'

const en = { commands, help, screens } as const
type Texts = typeof en
const texts: Readonly<
  Record<Language, Readonly<Record<keyof Texts, Readonly<Record<string, string>>>>>
> = { en, fr: { commands: commandsFr, help: helpFr, screens: screensFr } }

let language: Language = SOURCE_LANGUAGE

/** Said once, before anything is printed. */
export const speak = (wanted: Language): void => {
  language = wanted
}
export const spoken = (): Language => language

/** Writes the text `key` of `area` in the language spoken now, with the values it names. */
export const say = <Area extends keyof Texts, Key extends keyof Texts[Area] & string>(
  area: Area,
  key: Key,
  ...values: Given<Texts[Area][Key]>
): string => filled(texts[language][area][key] ?? (en[area][key] as string), values[0])

/** A line of the machine, which it writes in English, in the language spoken now. */
export const line = (english: string): string => lineIn(language, english)

/** What an agent asks of this computer, in the language spoken now. */
export const request = (summary: string): string => requestIn(language, summary)
