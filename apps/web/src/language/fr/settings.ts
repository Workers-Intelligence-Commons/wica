import type { settings as english } from '../en/settings.ts'
import type { Translated } from '../texts.ts'

export const settings: Translated<typeof english> = {
  appearance:
    'Wica prend l’apparence et la langue de ton système, sauf si tu choisis ici. Ton choix te suit sur tous tes appareils.',
  theme: 'Thème',
  asTheSystem: 'Comme le système',
  light: 'Clair',
  dark: 'Sombre',
  language: 'Langue',
  languageHint:
    'Tes Wicamarades te répondent dans la langue où tu leur écris, quel que soit ton choix.',
}
