import type { pages as english } from '../en/pages.ts'
import type { Translated } from '../texts.ts'

export const pages: Translated<typeof english> = {
  madeBy: 'Page faite par {{name}}',
  from: 'Page de {{name}}',
  opening: 'La page s’ouvre…',
  unread: 'La page n’a pas pu être lue là d’où elle vient.',
  closed: 'Tu as fermé la page de {{name}}.',
  showAgain: 'La remontrer',
  close: 'Fermer la page',
  asks: 'La page de {{name}} demande',
  openAddress: 'Ouvrir cette adresse ? {{url}}',
  open: 'Ouvrir',
  stay: 'Rester ici',
  noScripts:
    'Cette page s’affiche sans ses programmes : ce navigateur ne peut pas les empêcher d’envoyer ailleurs ce qu’elle montre.',
  letRun: 'La laisser marcher',

  pair: 'Relier une machine',
  pairAsked:
    'Un ordinateur demande à travailler pour tes Wicamarades. Accepte seulement si c’est toi qui l’as demandé, et s’il montre ce même code.',
  pairWrite: 'Écris le code que l’ordinateur montre, et il travaillera pour tes Wicamarades.',
  pairCode: 'Code montré par l’ordinateur',
  pairNoCode: 'Écris le code que l’ordinateur montre.',
  pairUnknown: 'Aucune machine n’attend avec ce code. Vérifie-le, ou recommence depuis la machine.',
  pairEnded: 'Cette demande est terminée. Recommence depuis la machine.',
  approve: 'Accepter cette machine',
  notApprove: 'Ne pas accepter',
  paired: '{{name}} est reliée',
  pairedWhy:
    'Tes Wicamarades peuvent s’en servir quand elle est allumée. Tu peux changer qui y a droit dans les réglages.',
  seeMachines: 'Voir tes machines',

  everyRight:
    'Elle pourrait faire tout ce que tu peux faire ici : lire tes conversations, écrire à tes Wicamarades et changer tes réglages.',
  someRights: 'Elle pourrait faire ceci pour toi, et rien d’autre : {{rights}}.',
  loadingRequest: 'La demande arrive',
  requestEnded: 'Cette demande est terminée',
  requestFailed: 'Cette demande ne s’est pas ouverte',
  requestEndedWhy:
    'Elle a déjà eu une réponse, ou a attendu trop longtemps. Pour continuer, recommence la connexion depuis l’application.',
  anApplication: 'Une application',
  asksToAct: '{{name}} demande à agir pour toi',
  allowOnlyIf:
    'Autorise seulement si tu viens de lancer ça toi-même. Ta réponse repart vers <a>{{address}}</a>.',
  fromEditor:
    'Depuis l’éditeur que tu relies avec elle, tu peux aussi autoriser ou refuser ce qu’un Wicamarade demande à faire.',
  allow: 'Autoriser',
  refuse: 'Refuser',

  refused: 'Tu as refusé',
  refusedWhy: 'L’application n’est pas connectée. Tu peux fermer cette page.',
  notFinished: 'La connexion n’est pas allée au bout',
  notFinishedWhy: 'Il n’y a pas de code à coller. Recommence la connexion depuis l’application.',
  goToWica: 'Aller sur Wica',
  pasteCode: 'Colle ce code là où tu as commencé la connexion',
  pasteCodeWhy:
    'L’application l’attend, par exemple le terminal où tu as lancé wica login. Il marche une seule fois, pendant quelques minutes.',
  copied: 'Copié',
  copyCode: 'Copier le code',
}
