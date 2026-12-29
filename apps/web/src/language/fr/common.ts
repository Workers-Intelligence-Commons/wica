import type { common as english } from '../en/common.ts'
import type { Translated } from '../texts.ts'

export const common: Translated<typeof english> = {
  cancel: 'Annuler',
  close: 'Fermer',
  tryAgain: 'Réessayer',
  chooseOne: 'Choisis',
  undo: 'Annuler',
  untitled: 'Sans titre',
  quoted: '« {{name}} »',
  andMore_one: '{{names}} et {{count}} autre',
  andMore_other: '{{names}} et {{count}} autres',
}
