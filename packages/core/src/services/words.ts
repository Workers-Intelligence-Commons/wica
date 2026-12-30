// The words of the sentences Wica asks an agreement with (ADR 0056). What an agent, a program or
// another person wrote is always shown as a name between quotes, which it cannot close itself, so
// nothing in it reads as Wica's own words.

import {
  type InOthers,
  type Language,
  LANGUAGES,
  type SecretField,
  SOURCE_LANGUAGE,
} from '@workers-intelligence-commons/wica-client/api'
import { labelIn, type Say, sayIn } from '../texts/port.ts'

/**
 * What a person agrees to, before it is known which language they read (ADR 0098): it writes the
 * same thing in any of them, with the same values.
 */
export type Phrase = (say: Say, language: Language) => string

/** `phrase` in `language`, with the quotes of that language around the names. */
export function phraseIn(language: Language, phrase: Phrase): string {
  const said = phrase(sayIn(language), language)
  return language === 'fr' ? said.replaceAll('“', '«\u00a0').replaceAll('”', '\u00a0»') : said
}

/** What `write` gives in each language other than English, for words kept until someone reads them. */
export const inOthers = (write: (language: Language) => string): InOthers =>
  Object.fromEntries(LANGUAGES.filter((it) => it !== SOURCE_LANGUAGE).map((it) => [it, write(it)]))

/** A field the person fills in, with its names in every language. */
export const fieldInAll = ({ options, ...field }: SecretField): SecretField => ({
  ...field,
  labelIn: inOthers((language) => labelIn(language, field.label)),
  ...(options === undefined
    ? {}
    : {
        options: options.map((it) => ({
          ...it,
          labelIn: inOthers((language) => labelIn(language, it.label)),
        })),
      }),
})

/**
 * What draws nothing in a text, but for what some writing needs where it needs it: a joiner in a
 * script that joins or inside an emoji, and the mark that gives an emoji its colours. Anything else
 * could carry words to a model that no person sees.
 */
const JOINER =
  /(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})|(?<=(?![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Default_Ignorable_Code_Point}])[\p{L}\p{M}])[\u200C\u200D]/u
const COLOURED = /(?<=\p{Extended_Pictographic})\uFE0F|(?<=[0-9#*])\uFE0F(?=\u20E3)/u
const UNSEEN = new RegExp(
  `(?!${JOINER.source}|${COLOURED.source}|[\\n\\t])[\\p{C}\\p{Default_Ignorable_Code_Point}]`,
  'gu',
)

/** `text` without what nobody sees in it, its lines kept. */
export const seenOnly = (text: string): string => text.replaceAll(UNSEEN, '')

/** `name` between quotes, on one line, without any quote or invisible character of its own. */
export const quoted = (name: string): string =>
  `“${seenOnly(name.replaceAll(/[\p{C}\p{Z}]+/gu, ' '))
    .replaceAll(/ {2,}/gu, ' ')
    .replaceAll(/[“”„‟«»"]/gu, '')
    .trim()}”`

/**
 * The name of `one` between quotes, with its identifier when another of `all` reads the same: two
 * people, or two things, of one name must not make the same sentence.
 */
export function quotedAmong(
  one: { readonly id: string; readonly name: string },
  all: Iterable<{ readonly id: string; readonly name: string }>,
): string {
  const said = quoted(one.name)
  const reads = said.toLowerCase()
  for (const other of all)
    if (other.id !== one.id && quoted(other.name).toLowerCase() === reads)
      return `${said} (id ${quoted(one.id)})`
  return said
}

/** `names`, each between quotes. */
export const quotedList = (names: readonly string[]): string => names.map(quoted).join(', ')

const DAY = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
const TIME = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'UTC' })

/** An ISO 8601 date as the person reads it, in UTC: Wica does not know where they are. */
export const momentWords = (iso: string): string => {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? quoted(iso) : `${DAY.format(at)} at ${TIME.format(at)} UTC`
}
