// The language Wica speaks on every device of the person (ADR 0096), beside the theme. Each
// language is named in itself, so that someone who reads only that one finds it.

import type { LanguageChoice } from '@workers-intelligence-commons/wica-client'
import { useLanguage } from '../language/choice.ts'
import { useWords } from '../language/i18n.ts'
import { Choice } from '../ui/kit.tsx'

// no translation: a language is named in itself, whatever the page shows.
const NAMES = { en: 'English', fr: 'Français' } as const

export function Language() {
  const t = useWords()
  const [language, setLanguage] = useLanguage()
  const options: readonly { readonly value: LanguageChoice; readonly label: string }[] = [
    { value: 'system', label: t('settings:asTheSystem') },
    { value: 'en', label: NAMES.en },
    { value: 'fr', label: NAMES.fr },
  ]
  return (
    <Choice
      label={t('settings:language')}
      hint={t('settings:languageHint')}
      options={options}
      value={language}
      onChange={setLanguage}
    />
  )
}
