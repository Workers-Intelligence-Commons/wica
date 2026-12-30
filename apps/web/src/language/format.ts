// Dates, numbers and lists as the language shown writes them (ADR 0098).

import type { Language } from '@workers-intelligence-commons/wica-client/api'
import { shownLanguage } from './i18n.ts'

/** English keeps the day before the month and the 24-hour clock it always had here. */
const LOCALES: Readonly<Record<Language, string>> = { en: 'en-GB', fr: 'fr-FR' }

/** One maker of a format per language, since making one takes a while. */
function perLanguage<Format>(make: (locale: string) => Format): () => Format {
  const made = new Map<Language, Format>()
  return () => {
    const language = shownLanguage()
    const known = made.get(language) ?? make(LOCALES[language])
    made.set(language, known)
    return known
  }
}

/** Writes a date in the language shown, such as `dates({ month: 'long' })(new Date())`. */
export function dates(options: Intl.DateTimeFormatOptions): (at: Date | number) => string {
  const format = perLanguage((locale) => new Intl.DateTimeFormat(locale, options))
  // French writes the first of a month "1er", which its formats leave out.
  const first = options.day === 'numeric' && /^(long|short)$/.test(options.month ?? '')
  return (at) => {
    if (!first || shownLanguage() !== 'fr') return format().format(at)
    const parts = format().formatToParts(at)
    return parts
      .map(({ type, value }) => (type === 'day' && value === '1' ? '1er' : value))
      .join('')
  }
}

/** Writes a number in the language shown. */
export function numbers(options: Intl.NumberFormatOptions = {}): (value: number) => string {
  const format = perLanguage((locale) => new Intl.NumberFormat(locale, options))
  return (value) => format().format(value)
}

/** Dollars, such as "$1.50" in English and "1,50 $" in French. */
export const dollars = (options: Intl.NumberFormatOptions = {}) =>
  numbers({ style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', ...options })

/** A whole date, such as "3 December 2026". */
export const wholeDay = dates({ day: 'numeric', month: 'long', year: 'numeric' })
/** The time of a day, such as "08:00". */
export const clock = dates({ hour: '2-digit', minute: '2-digit' })
/** A number with its thousands apart. */
export const count = numbers()

const all = perLanguage((locale) => new Intl.ListFormat(locale, { type: 'conjunction' }))
/** Names in a sentence, such as "Ada, Bob and Cleo". */
export const listed = (names: readonly string[]): string => all().format(names)

/** Words that begin a sentence, such as "An admin of Acme" for "an admin of Acme". */
export const upperFirst = (words: string) => words.charAt(0).toLocaleUpperCase() + words.slice(1)
