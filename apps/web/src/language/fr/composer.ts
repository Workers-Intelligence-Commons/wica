import type { composer as english } from '../en/composer.ts'
import type { Translated } from '../texts.ts'

export const composer: Translated<typeof english> = {
  levelOff: 'Sans réflexion',
  levelMinimal: 'Réflexion minimale',
  levelLow: 'Réflexion légère',
  levelMedium: 'Réflexion moyenne',
  levelHigh: 'Réflexion poussée',
  levelXhigh: 'Réflexion très poussée',
  levelMax: 'Réflexion maximale',
  chipOff: 'Aucune',
  chipMinimal: 'Minimale',
  chipLow: 'Légère',
  chipMedium: 'Moyenne',
  chipHigh: 'Poussée',
  chipXhigh: 'Très poussée',
  chipMax: 'Maximale',
  theDefaultModel: 'le modèle par défaut',
  loadingModels: 'Chargement des modèles',
  default: 'Par défaut',
  changeModel: '{{text}}, par {{provider}}. Changer de modèle.',
  modelNotYours:
    '{{text}}, par {{provider}}. Seules les personnes qui le gèrent changent son modèle.',

  // composer/Attach.tsx
  addAPhotoOrAFile: 'Ajouter une photo ou un fichier',
  takeAPhoto: 'Prendre une photo',
  photo: 'Photo',
  addedToYourMessage: 'Ajouté à ton message',
  takeItOffTheMessage: 'Le retirer du message',
  sendWithoutWords: 'Envoyer sans rien écrire',

  // composer/MessageComposer.tsx
  message: 'Message',
  modelAndReasoning: 'Modèle et réflexion',
  filterTheModels: 'Filtrer les modèles',
  findAModelOrAProvider: 'Trouve un modèle ou un fournisseur',
  providers: 'Fournisseurs',
  nothingMatches: 'Rien ne correspond.',
  model: 'Modèle',
  reasoning: 'Réflexion',

  // composer/Passages.tsx
  passageOf: 'Passage de {{name}} : {{begins}}',
  removeThisPassage: 'Retirer ce passage',
  thisTextCannotBeOpenedHere: 'Ce texte ne peut pas s’ouvrir ici. Voici les mots :',
  thisTextIsNotOnThe: 'Ce texte n’est plus sur l’étagère. Voici ce qu’étaient les mots :',
  passagesYouCommentOn: 'Passages que tu commentes',
  theWordsBefore: 'Les mots d’avant',
  about: 'À propos de {{words}}',

  // voice/Dictate.tsx
  yourBrowserDoesNotLetWica:
    'Ton navigateur ne laisse pas Wica utiliser le micro. Autorise-le pour cette page, puis réessaie.',
  nothingWasHeardTryAgainA: 'Rien n’a été entendu. Réessaie, un peu plus près.',
  noWordWasHeardTryAgain: 'Aucun mot n’a été entendu. Réessaie, un peu plus près.',
  yourBrowserCouldNotReadWhat:
    'Ton navigateur n’a pas pu lire ce qu’il a enregistré. Réessaie, ou écris plutôt.',
  stopAndWriteItDown: 'Arrêter et l’écrire',
  dictate: 'Dicter',
  forgetWhatISaid: 'Oublier ce que j’ai dit',
  recording: 'Enregistrement',
  writingDownWhatYouSaid: 'Écrit ce que tu as dit',

  // voice/Talk.tsx
  talkOutLoud: 'Parler à voix haute',
  stopTalkingOutLoud: 'Arrêter de parler à voix haute',
  listening: 'Écoute',
  waitingForTheAnswer: 'Attend la réponse',
  readingTheAnswer: 'Lit la réponse',
  stopReadingAndSpeak: 'Arrêter la lecture et parler',
  speak: 'Parler',
  noLongerListening: 'L’écoute s’est arrêtée. {{why}}',
  asksOnTheScreen: '{{who}} demande quelque chose. Réponds à l’écran.',
  couldNotAnswer: '{{who}} n’a pas pu répondre. La conversation dit pourquoi.',
  theMicrophoneStopped: 'Le micro s’est arrêté.',
  theMessageWasTakenBack: 'Le message a été annulé avant de partir.',
  anotherAnswerIsRead: 'Une autre réponse est lue à voix haute.',

  // voice/Listen.tsx
  yourBrowserCouldNotPlayThe: 'Ton navigateur n’a pas pu lire la voix.',
  stopReadingItAloud: 'Arrêter la lecture à voix haute',
  listenToThisAnswer: 'Écouter cette réponse',
  stop: 'Arrêter',
  oneMoment: 'Un instant…',
  listen: 'Écouter',
  modelsOf: 'Modèles de {{provider}}',
  thisFileRefused: '« {{file}} » : {{why}}',
  filesNeedTheNetwork:
    'Les fichiers ont besoin du réseau. Ton message reste ici, et tu pourras l’envoyer dès que Wica répond.',
}
