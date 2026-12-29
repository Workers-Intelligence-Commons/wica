import type { Translated } from '@workers-intelligence-commons/wica-client/texts'
import type { notices as english } from '../en/notices.ts'

export const notices: Translated<typeof english> = {
  newsTitle: '{{name}} a quelque chose à te dire',
  newsText: 'Ouvre Wica pour le lire.',
  questionTitle: '{{name}} te pose une question',
  questionText: 'Ta réponse est attendue.',
  permissionTitle: '{{name}} t’attend',
  permissionText: 'Il te demande s’il peut utiliser {{tools}}.',
  checkText: 'Ce qu’il surveille, « {{note}} », a besoin de ton accord : {{services}}.',
  couldNotTitle: '{{name}} n’a pas pu continuer',
  couldNotText: 'Wica n’a pas pu le faire travailler : {{failure}}.',
  stoppedTitle: '{{name}} s’est arrêté',
  stoppedText: 'Le modèle n’a pas répondu : {{error}}',
  pausedTitle: '{{name}} est en pause',
  pausedText_one:
    'Il a appelé le modèle {{count}} fois pour une seule demande, et attend que tu le relances.',
  pausedText_other:
    'Il a appelé le modèle {{count}} fois pour une seule demande, et attend que tu le relances.',
  stuckTitle: '{{name}} est bloqué',
  stuckText:
    'La dernière étape est trop longue pour son modèle : arrête-le, ou donne-lui un modèle plus grand.',
  and: '{{names}} et {{last}}',
  heldTitle: '{{names}} t’attendent',
  heldText:
    'Ils se sont répondu beaucoup de fois sans toi, et continuent dès que tu les laisses faire.',
  testTitle: 'Les notifications marchent ici',
  testText: 'Tu as demandé cet essai à Wica.',

  shownNewsText: 'Appuie pour le lire.',
  shownQuestionTitle: '{{name}} te pose une question',
  shownAnswerText: 'Appuie pour répondre.',
  shownPermissionTitle: '{{name}} demande ton accord',
  shownHeldTitle: 'Tes Wicamarades attendent dans {{name}}',
  shownHeldText: 'Appuie pour les laisser continuer.',
  shownStoppedText: 'Appuie pour voir pourquoi.',
}
