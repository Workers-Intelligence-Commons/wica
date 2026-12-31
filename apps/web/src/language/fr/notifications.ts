import type { notifications as english } from '../en/notifications.ts'
import type { Translated } from '../texts.ts'

export const notifications: Translated<typeof english> = {
  browserOn: '{{browser}} sur {{system}}',
  aBrowser: 'Un navigateur',
  wicaOn: 'Wica sur {{system}}',
}
