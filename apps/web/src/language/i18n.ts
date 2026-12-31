// The texts of the interface in the language it shows (ADR 0098), each named by its area and its
// key, such as `trash:empty`. A component reads them with `useWords`, which draws it again when the
// language changes; a function that only makes words reads them with `say`, each time it is called,
// so no constant of a file ever holds one.

import {
  firstSpoken,
  isLanguage,
  type Language,
  SOURCE_LANGUAGE,
} from '@workers-intelligence-commons/wica-client/api'
import { createInstance } from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import { en } from './en/index.ts'
import { fr } from './fr/index.ts'

/** The first language of the browser or the system that Wica speaks. */
export function systemLanguage(): Language {
  if (typeof navigator === 'undefined') return SOURCE_LANGUAGE
  const { languages, language } = navigator
  return firstSpoken(languages?.length ? languages : [language ?? ''])
}

export const i18n = createInstance()
// Its texts are given here and nothing loads, so it is ready as soon as this returns.
void i18n.use(initReactI18next).init({
  resources: { en, fr },
  lng: SOURCE_LANGUAGE,
  fallbackLng: SOURCE_LANGUAGE,
  ns: Object.keys(en),
  defaultNS: 'common',
  initAsync: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
})
// `{{doing, inside}}` sets words that begin a sentence elsewhere inside one.
i18n.services.formatter?.add(
  'inside',
  (words: string) => words.charAt(0).toLowerCase() + words.slice(1),
)

/** Writes a text in the language shown now, for a function that is no component. */
export const say = i18n.t

/** Writes a text in a component, which is drawn again when the language changes. */
export const useWords = (): typeof say => useTranslation().t

/** The language the interface shows now. */
export const shownLanguage = (): Language =>
  isLanguage(i18n.resolvedLanguage) ? i18n.resolvedLanguage : SOURCE_LANGUAGE

/** Shows the interface in `language`, and tells the browser, for its voice and its hyphens. */
export function showLanguage(language: Language): void {
  if (typeof document !== 'undefined') document.documentElement.lang = language
  if (language !== shownLanguage()) void i18n.changeLanguage(language)
}
