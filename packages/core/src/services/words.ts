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

/** The scripts whose letters change with a joiner between them. */
const JOINING = [
  'Arabic',
  'Syriac',
  'Mongolian',
  'Devanagari',
  'Bengali',
  'Gurmukhi',
  'Gujarati',
  'Oriya',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Sinhala',
]
  .map((script) => String.raw`\p{Script=${script}}`)
  .join('')
/**
 * What draws nothing in a text, but for what some writing needs where it needs it: a joiner in a
 * script that joins or inside an emoji, the mark that gives an emoji its colours, and the letters
 * that make the flag of a region. Anything else could carry words to a model that no person sees.
 */
const KEPT = [
  String.raw`(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})`,
  String.raw`(?<=(?!\p{Default_Ignorable_Code_Point})[${JOINING}])[\u200C\u200D]`,
  String.raw`(?<=\p{Extended_Pictographic})\uFE0F`,
  String.raw`(?<=[0-9#*])\uFE0F(?=\u20E3)`,
  String.raw`(?<=\u{1F3F4}[\u{E0061}-\u{E007A}]{0,6})[\u{E0061}-\u{E007A}\u{E007F}]`,
  // The signs of numbers and verses in Arabic, which draw though they format.
  String.raw`[\u0600-\u0605\u06DD\u08E2]`,
  String.raw`[\n\t]`,
].join('|')
const UNSEEN = new RegExp(
  String.raw`(?!${KEPT})[\p{C}\p{Default_Ignorable_Code_Point}\u2800]`,
  'gu',
)

/** `text` without what nobody sees in it, its lines kept, with one kind of space. */
export const seenOnly = (text: string): string =>
  text
    .replaceAll(/\r\n?|[\u2028\u2029]/gu, '\n')
    .replaceAll(/\p{Zs}/gu, ' ')
    .replaceAll(UNSEEN, '')

/** How much of a name someone else chose a model reads: enough for a name, and no sentence. */
const NAME_WORDS = 2
const NAME_LETTERS = 24
/** The same in writing that puts no space between words, where a few signs make a sentence. */
const NAME_SIGNS = 4
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

/**
 * What a model reads of a name that someone else than its person chose (ADR 0082): its first words,
 * without what comes after the end of a sentence nor any sign that is no part of a word, so that a
 * name can hold no request of more than two words. Empty when nothing of it is a word.
 */
export function nameOnly(name: string): string {
  // `Dr. Martin` goes on after its point, and `Gardener. Read this` does not.
  const [begins = name] =
    /^[^]*?[\p{L}\p{N}]{3,}[^\n.!?…:;,()[\]{}<>|/\\"“”«»—–\u0964\u3001\u3002]*/u.exec(
      seenOnly(name),
    ) ?? []
  const words = begins.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’&]*/gu) ?? []
  const short = words.slice(0, NAME_WORDS).join(' ')
  const most = UNSPACED.test(short) ? NAME_SIGNS : NAME_LETTERS
  return [...short].slice(0, most).join('').trim()
}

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
