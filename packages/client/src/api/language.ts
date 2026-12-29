// The languages Wica speaks to a person (ADR 0096), and how one is picked among those they read.

export const LANGUAGES = ['en', 'fr'] as const
export type Language = (typeof LANGUAGES)[number]

/** What a person chooses: one language, or the one of the device they are on. */
export const LANGUAGE_CHOICES = ['system', ...LANGUAGES] as const
export type LanguageChoice = (typeof LANGUAGE_CHOICES)[number]

/** English is the source of every text, so it speaks to whoever reads none of the others. */
export const SOURCE_LANGUAGE: Language = 'en'

export const isLanguage = (value: unknown): value is Language =>
  (LANGUAGES as readonly unknown[]).includes(value)

/** The first language of `wanted` that Wica speaks, such as `fr` for `fr-CA`. */
export function firstSpoken(wanted: readonly string[]): Language {
  for (const tag of wanted) {
    const [primary = ''] = tag.trim().toLowerCase().split('-')
    if (isLanguage(primary)) return primary
  }
  return SOURCE_LANGUAGE
}
