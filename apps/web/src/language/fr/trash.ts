import type { trash as english } from '../en/trash.ts'
import type { Translated } from '../texts.ts'

export const trash: Translated<typeof english> = {
  title: 'Corbeille',
  loading: 'La corbeille arrive',
  explained_one:
    'Ce que tu supprimes attend ici {{count}} jour, puis Wica l’efface. D’ici là, tu peux le reprendre tel qu’il était.',
  explained_other:
    'Ce que tu supprimes attend ici {{count}} jours, puis Wica l’efface. D’ici là, tu peux le reprendre tel qu’il était.',
  empty: 'La corbeille est vide.',

  put: 'Mettre « {{name}} » à la corbeille',
  putIt: 'Mettre à la corbeille',
  went: '« {{name}} » est à la corbeille, et sera effacé le {{date}}.',

  quickQuestion: 'question rapide',
  channel: 'salon',
  wicamarade: 'Wicamarade',
  erasedOn: '{{kind}} · effacé le {{date}}',

  chosenItems: 'Ce que tu as choisi',
  selectAll: 'Tout choisir',
  choose: 'Choisis ce que tu veux reprendre ou effacer maintenant.',
  chosen_one: '{{count}} choisi sur {{all}}',
  chosen_other: '{{count}} choisis sur {{all}}',
  restore: 'Reprendre',
  restoreNamed: 'Reprendre « {{name}} »',
  eraseNow: 'Effacer maintenant',
  failed: 'Wica n’a pas pu le faire pour {{names}}. Réessaie.',

  items_one: '{{count}} élément',
  items_other: '{{count}} éléments',
  erased_one: 'Tout est effacé maintenant, messages compris. Tu ne pourras pas revenir en arrière.',
  erased_other:
    'Tout est effacé maintenant, messages compris. Tu ne pourras pas revenir en arrière.',
  endsTimers:
    'Effacer un Wicamarade arrête aussi ce qu’il avait prévu, et les adresses par lesquelles d’autres services le réveillent.',

  inTheTrash: 'à la corbeille',
  conversationUntil:
    'Cette conversation est à la corbeille. Wica l’efface le {{date}}, sauf si tu la reprends.',
  conversationSoon: 'Cette conversation est à la corbeille. Wica l’efface, sauf si tu la reprends.',
  wicamaradeUntil:
    'Ce Wicamarade est à la corbeille. Wica l’efface le {{date}}, sauf si tu le reprends.',
  wicamaradeSoon: 'Ce Wicamarade est à la corbeille. Wica l’efface, sauf si tu le reprends.',

  otherName: 'Reprendre sous un autre nom',
  nameTaken:
    'Un autre de tes Wicamarades s’appelle maintenant « {{name}} ». Donne un autre nom à celui-ci pour le reprendre.',
  newName: 'Nouveau nom',
}
