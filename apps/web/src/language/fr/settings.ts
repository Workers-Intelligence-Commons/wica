import type { settings as english } from '../en/settings.ts'
import type { Translated } from '../texts.ts'

export const settings: Translated<typeof english> = {
  appearance:
    'Ce que tu choisis ici te suit sur tous tes appareils. Tes Wicamarades peuvent aussi le changer, si tu leur demandes.',
  textSize: 'Taille du texte',
  usual: 'Normale',
  large: 'Grande',
  larger: 'Plus grande',
  largest: 'La plus grande',
  theme: 'Thème',
  asTheSystem: 'Comme le système',
  light: 'Clair',
  dark: 'Sombre',
  language: 'Langue',
  languageHint:
    'Tes Wicamarades te répondent dans la langue où tu leur écris, quel que soit ton choix.',
}
