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

  goHome: 'Aller à l’accueil',
  backHome: 'Revenir à l’accueil',
  settings: 'Réglages',
  trash: 'Corbeille',
  contacts: 'Contacts',
  name: 'Nom',
  save: 'Enregistrer',
  rename: 'Renommer',
  done: 'Terminé',
  gotIt: 'Compris',
  you: 'Toi',
  loading: 'Chargement',
  houseCrab: 'Le crabe de la maison',
  unread_one: '{{count}} non lu',
  unread_other: '{{count}} non lus',
  more: 'encore {{number}}',

  broke: 'Cette page ne marche plus',
  loadAgain: 'La recharger',
  brokeSafe: 'Tes conversations sont intactes. Si ça recommence, va à l’accueil.',
  noAnswer: 'Wica ne répond pas',
  noAnswerWhy: 'Vérifie ta connexion. Cette page s’ouvrira toute seule dès que Wica répondra.',
  noPage: 'Cette page n’existe pas',
  noPageWhy:
    'Cette adresse ne mène à aucune page de Wica. Elle a peut-être changé, ou contient une faute de frappe.',

  ticked: 'Fait',
  toDo: 'À faire',
  image: 'Image : {{what}}',
  noDescription: 'sans description',
}
