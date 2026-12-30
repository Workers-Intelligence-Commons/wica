// A Wiconseil (ADR 0107): several Wicamarades answer one question, then one card gathers them.

import type { wiconseil as english } from '../en/wiconseil.ts'
import type { Translated } from '../texts.ts'

export const wiconseil: Translated<typeof english> = {
  // The window that starts one
  start: 'Nouveau Wiconseil',
  what: 'Chaque Wicamarade que tu choisis répond seul, sans voir ce que disent les autres. Ensuite, une seule fiche montre sur quoi ils sont d’accord et sur quoi ils ne le sont pas.',
  question: 'Ta question',
  questionHint: 'Dis ce qu’il faut savoir pour répondre : ils ne lisent que ça.',
  whoTakesPart: 'Qui participe',
  tooFew: 'Il te faut au moins deux Wicamarades ici.',
  chooseTwo: 'Choisis-en au moins deux.',
  willWrite:
    '{{name}}, le premier que tu as choisi, écrit aussi la fiche. Chacun utilise son propre modèle, et ce que ça coûte compte comme d’habitude.',
  ask: 'Leur demander',

  // Its room
  nameOfIt: 'Nom du Wiconseil',
  theCard: 'La fiche',
  answered_one: '{{count}} sur {{all}} a répondu.',
  answered_other: '{{count}} sur {{all}} ont répondu.',
  writesOnceAll: '{{name}} écrit la fiche dès qu’ils ont tous répondu.',
  isWriting: '{{name}} écrit la fiche.',
  wroteNone: '{{name}} n’a pas écrit la fiche.',
  notReachable: '{{name}} doit écrire la fiche, mais reste injoignable pour l’instant.',
  anotherLater:
    'Il est peut-être en train de l’écrire. S’il reste injoignable, tu pourras la faire écrire par un autre une heure après cette demande.',
  writeNow: 'Faire la fiche maintenant',
  fromThose: '{{name}} l’écrit à partir des réponses déjà données. La fiche dit qui manque.',
  withoutWaiting:
    'Ou n’attends pas : {{name}} l’écrit maintenant, à partir des réponses déjà données, et la fiche dit qui manque.',
  fromAll: '{{name}} l’écrit à partir de toutes les réponses.',
  writtenBy: 'Écrite par {{name}}.',
  without_one: 'Sans {{names}}, qui n’avait pas répondu.',
  without_other: 'Sans {{names}}, qui n’avaient pas répondu.',
  noOneYet: 'La fiche peut se faire dès que l’un d’eux a répondu.',

  // Each one who takes part
  each: 'Chaque réponse',
  hasAnswered: 'A répondu',
  answeredAfter: 'A répondu après la fiche',
  works: 'Répond',
  waitsForYou: 'T’attend',
  waitsFor: 'Attend {{who}}',
  onBreak: 'En pause : il répondra quand tu le relanceras',
  stopped: 'Arrêté avant d’avoir répondu',
  failed: 'N’a pas pu répondre',
  notReached: 'N’a pas pu répondre : la question ne lui est pas parvenue',
  notYet: 'N’a pas répondu',
  readAnswer: 'Lire la réponse de {{name}}',
  closeAnswer: 'Fermer la réponse de {{name}}',

  howTheyWorked: 'Voir comment ils ont travaillé',
  backToCard: 'Revenir à la fiche',
  oneQuestion:
    'Un Wiconseil pose une seule question. Pour continuer avec l’un d’eux, écris-lui dans sa pièce.',
}
