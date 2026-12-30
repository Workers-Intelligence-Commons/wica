import type { conversation as english } from '../en/conversation.ts'
import type { Translated } from '../texts.ts'

export const conversation: Translated<typeof english> = {
  wokenTimer: 'Réveillé par un minuteur. {{words}}',
  wokenCheck: 'Réveillé par une surveillance qu’il avait mise en place. {{words}}',
  wokenCheckCut:
    'Réveillé parce qu’une surveillance qu’il avait mise en place a été arrêtée en plein travail, pour voir où elle en était.',
  wokenCheckBroken: 'Réveillé parce qu’une surveillance qu’il avait mise en place ne marche plus.',
  wokenService: 'Réveillé par un autre service, par son adresse.',
  wokenServer: 'Réveillé par une notification de {{server}}.',
  pageSent: 'La page a envoyé : {{words}}',
  wokenBackground: 'Réveillé par la fin d’un travail en arrière-plan.',
  knewFromTheStart: 'Ce qu’il savait au départ',
  madeToKnow: 'Créé pour savoir ceci : {{words}}',
  answeredWith: 'Tu as répondu : {{answer}}',
  answered: 'C’est répondu.',
  wroteInstead: 'Tu as écrit au lieu de répondre.',
  youAllowed: 'Tu as autorisé.',
  youRefused: 'Tu as refusé.',
  ranBeforeChange: 'Avant ton changement, ces outils ont servi. Ce qu’ils ont fait reste fait.',
  aServer: 'un serveur',
  wokenTooMuch_one:
    'Sa limite de {{count}} réveil par jour est atteinte. Un minuteur qui sonne maintenant attend minuit UTC, quand le compte repart. Tout ce qui le réveillerait d’ici là est perdu. Il répond encore quand tu écris.',
  wokenTooMuch_other:
    'Sa limite de {{count}} réveils par jour est atteinte. Un minuteur qui sonne maintenant attend minuit UTC, quand le compte repart. Tout ce qui le réveillerait d’ici là est perdu. Il répond encore quand tu écris.',
  anotherWicamarade: 'Un autre Wicamarade',
  gaveTask: '{{who}} a donné cette tâche',
  asks: '{{who}} demande',
  says: '{{who}} dit',
  asksFor: '{{from}}, pour {{who}}',
  waitsForOthers_one: 'En attend {{count}} autre',
  waitsForOthers_other: 'En attend {{count}} autres',
  waitsForAnother: 'Attend un autre Wicamarade',
  waitsFor: 'Attend {{name}}',
  program: 'Programme{{rest}}',
  defaultModelThen: 'Le modèle par défaut d’alors',
  model: 'Modèle',
  reasoning: 'Réflexion',
  firstWordsAfter: 'Premiers mots après',
  wholeReplyIn: 'Réponse entière en',
  speed: 'Vitesse',
  unitsASecond: '{{units}} unités par seconde',
  read: 'Lu',
  wrote: 'Écrit',
  unitsReused: '{{units}} unités, dont {{reused}} réutilisées',
  units: '{{units}} unités',
  thought_asleep1: 'Encore cinq minutes…',
  thought_asleep2: 'Non, c’est toi la crevette…',
  thought_asleep3: 'Zzz… pince gauche… zzz…',
  thought_asleep4: 'J’ai classé l’océan à la lettre O…',
  thought_gum1: 'Record personnel. Personne n’a rien vu.',
  thought_gum2: 'Si ça éclate, je n’étais pas là.',
  thought_yoyo1: 'Il revient toujours. Comme les lundis.',
  thought_yoyo2: 'En bas. En haut. Je pourrais en faire mon métier.',
  thought_juggle1: 'Deux pinces, trois balles. Qui a eu cette idée ?',
  thought_juggle2: 'N’applaudis pas, je vais tout lâcher.',
  thought_plane1: 'C’était un document important.',
  thought_plane2: 'Prochain arrêt : l’autre bout de la plage.',
  thought_break1: 'Les poissons savent-ils qu’ils sont mouillés ?',
  thought_break2: 'Je marche de travers, mais je pense droit.',
  thought_break3: 'Il y a du sable partout. Je le dis à qui ?',
  thought_break4: 'Un château de sable, ça compte comme télétravail ?',
  aProgram: 'Un programme',
  aWicamarade: 'un Wicamarade',

  // conversation/RanBefore.tsx
  beforeYourChangeThisStaysDone: 'Avant ton changement, ceci reste fait',

  // conversation/Versions.tsx
  versionsOfThisMessage: 'Versions de ce message',
  showTheVersionBefore: 'Montrer la version d’avant',
  showTheVersionAfter: 'Montrer la version d’après',

  // conversation/Awaiting.tsx
  stopping: 'S’arrête…',
  stop: 'Arrêter',
  stop2: 'Arrêter {{replier}}',
  waitsFor2: '{{replier}} attend :',
  hasNotAnsweredYet: 'N’a pas encore répondu',
  goIntoItsRoom: '{{name}} : {{doing}}. Entre dans sa pièce.',

  // conversation/Earlier.tsx
  loadingAnEarlierConversation: 'Chargement d’une conversation d’avant',
  showTheConversationBefore: 'Montrer la conversation d’avant',

  // conversation/Once.tsx
  copyItNow: 'Copie-le maintenant',
  onlyYouSeeThisWicaWill: 'Toi seul vois ceci. Wica ne le montrera plus.',
  copy: 'Copier',
  iCopiedIt: 'Je l’ai copié',

  // conversation/Parts.tsx
  thisImageCouldNotBeShown: 'Cette image n’a pas pu s’afficher. <a>La télécharger</a>',
  file: 'Fichier {{mediaType}}',
  imageOf_one: 'Une image',
  imageOf_other: 'Image {{index}} sur {{count}}',

  // conversation/Pointer.tsx
  waitsForYou: '{{replier}} t’attend.',
  goToTheRequest: 'Aller à la demande',

  // conversation/ReplyFooter.tsx
  detailsOfThisReply: 'Détails de cette réponse',

  // conversation/RequestSheet.tsx
  asksYouToCheck: '{{agent}} te demande, pour vérifier : {{note}}',
  asksYou: '{{program}} te demande',
  isNowOnForYourWicamarades:
    '« {{named}} » est maintenant sur {{answer}} pour tes Wicamarades ; change-le dans les réglages, sous {{permissions}}.',
  itAsks: 'Il demande : {{question}}',
  waitsFor22: '{{replier}} attend {{who}}.',

  // conversation/Said.tsx
  theEndOfItIsMissing: 'La fin manque : elle a été coupée.',
  showLess: 'Montrer moins',
  showAllOfIt: 'Tout montrer',
  hideTheExactText: 'Cacher le texte exact',
  showTheExactText: 'Montrer le texte exact',

  // conversation/SentFiles.tsx
  file2: 'Fichier',
  keepThisFileOnTheShelf: 'Garder ce fichier sur l’étagère',
  filesOfThisMessage: 'Fichiers de ce message',

  // conversation/Shore.tsx
  isAsleep: '{{name}} dort',
  isOnABreak: '{{name}} est en pause',
  itWakesUpWhenSomeoneWrites: 'Il se réveille quand quelqu’un lui écrit.',
  canResumeIt: '{{who}} peut le relancer.',
  writeToWakeItUpIt: 'Écris pour le réveiller. Il commencera une nouvelle conversation.',
  whatYouWriteWaitsUntilYou: 'Ce que tu écris attend que tu le relances.',
  whatYouWriteWaitsUntilResumes: 'Ce que tu écris attend que {{resumer}} le relance.',
  resumeIt: 'Le relancer',

  // conversation/AnswerButtons.tsx
  allowOnce: 'Autoriser une fois',
  refuseOnce: 'Refuser une fois',
  alwaysAllow: 'Toujours autoriser',
  alwaysRefuse: 'Toujours refuser',

  // conversation/Question.tsx
  thisRequestWasAnsweredWhileYou: 'On a répondu à cette demande pendant que tu regardais.',
  mayItGoOn: 'Peut-il continuer ?',
  refuse: 'Refuser',
  back: 'Retour',
  refuseAndSayWhy: 'Refuser et dire pourquoi',
  alwaysIsForForAllYour: '« Toujours » vaut pour « {{named}} », pour tous tes Wicamarades.',
  showWhatWicaHides: 'Montrer ce que Wica cache',
  hideItAgain: 'Le cacher à nouveau',
  whyForTheProgram: 'Pourquoi, pour le programme',
  whyForTheWicamarade: 'Pourquoi, pour le Wicamarade',
  whatItWouldSend: 'Ce qu’il enverrait',
  nothingItSendsNoDetails: 'Rien : il n’envoie aucun détail.',
  yes: 'Oui',
  no: 'Non',
  answer: 'Répondre',
  yourAnswer: 'Ta réponse',
  onlyWicaReadsItNeverThe: 'Seul Wica le lit, jamais le programme.',
  onlyWicaReadsItNeverThe2: 'Seul Wica le lit, jamais le Wicamarade.',
  signInToToGoOn: 'Connecte-toi à {{name}} pour continuer',
  signIn: 'Se connecter',
  thePageOfOpensThenBrings: 'La page de {{name}} s’ouvre, puis te ramène ici.',
  signInToGoOn: 'Connecte-toi pour continuer : {{name}}',
  accept: 'Accepter',
  itLastsUntilYouChangeIt: 'Ça dure jusqu’à ce que tu le changes.',
  itEndsByItselfOn: 'Ça se termine tout seul le {{when}}.',
  why: 'Pourquoi : {{why}}',
  giveIt: 'Donner',
  needsYou: '{{tool}} a besoin de toi',
  send: 'Envoyer',
  notNow: 'Pas maintenant',
  openThenSendOnceDoneThere: '<a>Ouvre {{site}}</a>, puis envoie quand c’est fait là-bas.',

  // conversation/TurnView.tsx
  waitsFor222: 'Attend {{readsFor}}',
  thought: 'Pensée',
  sent: 'Envoyé',
  nothingItSentNoDetails: 'Rien : il n’a envoyé aucun détail.',
  received: 'Reçu',
  nothingCameBack: 'Rien n’est revenu.',
  withTheTool: '{{time}}, avec l’outil <a>{{tool}}</a>',
  goIntoItsRoom2: 'Aller dans sa pièce',
  askedAQuestion: 'A demandé : une question',
  asked: 'A demandé : {{question}}',
  askedYouAQuestion: 'T’a posé une question',
  askedYou: 'T’a demandé : {{question}}',
  theAnswer: 'La réponse',
  youAnswered: 'Tu as répondu',
  couldNotGoOn: 'N’a pas pu continuer',
  summarizedTheConversationUpToHere: '{{replier}} a résumé la conversation jusqu’ici.',

  // conversation/Conversation.tsx
  nothingYetWriteTheFirstMessage: 'Rien pour l’instant. Écris le premier message en dessous.',
  sayHelloBelowAndAskWhat:
    'Dis bonjour en dessous, et demande à {{wicamarade}} ce qu’il sait faire.',
  catchingUp: 'rattrape son retard',
  youMayNoLongerReadThis: 'tu ne peux plus lire ceci',
  loadingTheConversation: 'Chargement de la conversation',
  answerAgain: 'Répondre à nouveau',
  aMessageFromWhomYouBlocked: 'Un message de {{name}}, que tu as bloqué.',
  whatTheProviderSaid: 'Ce qu’a dit le fournisseur',
  conversation: 'Conversation',
  theMessagesOfThisRoomAre:
    'Les messages de cette pièce ne sont pas encore sur cet appareil. Ils s’affichent dès que Wica répond.',
  nothingWasSaidHereYet: 'Rien n’a encore été dit ici.',
  sentReadsItOnceYouAnswer: 'Envoyé. {{replier}} le lit dès que tu as répondu au-dessus.',
  sentReadsItOnceAnswersAbove:
    'Envoyé. {{replier}} le lit dès que {{readsFor}} a répondu au-dessus.',
  sentReadsItOnceYouResume: 'Envoyé. {{replier}} le lit dès que tu le relances.',
  sentReadsItRightAfterThis: 'Envoyé. {{replier}} le lit juste après.',
  orAnswerInYourOwnWords: 'Ou réponds avec tes mots',
  orWriteSomethingElse: 'Ou écris autre chose',
  editThisMessage: 'Modifier ce message',
  replyToThisMessage: 'Répondre à ce message',
  reply: 'Répondre',
  theConversationGoesOnFromYour:
    'La conversation repart de ton message modifié, et ce qui venait après s’en va. Ce que les outils ont déjà fait reste fait.',
  editedMessage: 'Message modifié',
  sendTheEdit: 'Envoyer',
  asksYou2: '{{replier}} te demande',

  // screens/Held.tsx
  answeredEachOtherManyTimesWithout:
    '{{names}} se sont répondu beaucoup de fois sans personne. {{who}} peut les laisser continuer.',
  theyWait: 'Ils attendent',
  answeredEachOtherManyTimesWithout2:
    '{{names}} se sont répondu beaucoup de fois sans toi. Chaque réponse peut coûter de l’argent, alors ils t’attendent.',
  letThemGoOn: 'Les laisser continuer',

  // screens/ChannelRoom.tsx
  nameOfTheChannel: 'Nom du salon',
  renameIt: 'Le renommer',
  whoIsInIt: 'Qui est dedans',
  actionsFor: 'Actions pour {{name}}',
  itsOwner: 'Son propriétaire',
  anAdminOf: 'Un admin de {{name}}',
  writeToEveryone: 'Écrire à tout le monde',
  writeToItOrNameOne: 'Écris ici, ou nomme quelqu’un avec @',
  waitsForToAnswerIt: '{{name}} attend que {{owner}} lui réponde.',
  isAnswering: '{{name}} répond',
  sentToEveryoneNoWicamaradeWakes:
    'Envoyé à tout le monde. Aucun Wicamarade ne se réveille sans son @.',
  nameSomeone: 'Nommer quelqu’un',
  call: 'Appeler {{name}}',
  name: 'Nommer {{name}}',
  showFewerNames: 'Montrer moins de noms',
  showEveryName: 'Montrer tous les noms',
  fewer: 'Moins',
  wicamarades: 'Wicamarades',
  newChannel: 'Nouveau salon',
  youAndTheWicamaradesYouPick:
    'Toi et les Wicamarades que tu choisis parlez ensemble. Mets un @ devant un nom pour demander à celui-là ; un message sans @ ne réveille personne. Tu pourras inviter des gens une fois le salon créé.',
  name2: 'Nom',
  makeAWicamaradeFirstAChannel:
    'Crée d’abord un Wicamarade : il en faut au moins un dans un salon.',
  makeTheChannel: 'Créer le salon',

  // screens/ConversationScreen.tsx
  thisRoomDidNotOpen: 'Cette pièce ne s’est pas ouverte',
  noSuchConversation: 'Cette conversation n’existe pas',
  backToHome: 'Retour à l’accueil',
  wicaIsOutOfReachAnd:
    'Wica est hors de portée, et cet appareil n’en garde pas de copie. Elle s’ouvre toute seule dès que Wica répond.',
  youCouldOpenItUntilNow:
    'Tu pouvais l’ouvrir jusqu’ici, et c’est fini. Il n’en reste rien sur cette page.',
  share: 'Partager',
  nameOfTheWicamarade: 'Nom du Wicamarade',
  pauseItUntilYouResumeIt: 'Le mettre en pause jusqu’à ce que tu le relances',
  closeYourTools: 'Fermer tes outils',
  giveItATool: 'Lui donner un outil',
  itsSettings: 'Ses réglages',
  giveACopy: 'En donner une copie',
  writeTo: 'Écris à {{name}}',
  quickQuestion: 'Question rapide',
  titleOfTheConversation: 'Titre de la conversation',
  renameIt2: 'La renommer',
  giveItAWicamarade: 'Lui donner un Wicamarade',
  writeAReply: 'Écris une réponse',
  newQuickQuestion: 'Nouvelle question rapide',
  askAnythingBelow: 'Demande ce que tu veux en dessous.',
  anOrganizationsModelsAnswerWithinIts:
    'Les modèles d’une organisation répondent, dans ses limites.',
  askAnything: 'Demande ce que tu veux',
  stopped: '{{who}} s’est arrêté',
  waits: '{{who}} attend',
  waitsForTheNetwork: 'Attend le réseau, puis partira tout seul.',
  mayHaveLeft:
    'Wica n’a pas confirmé ce message, donc il est peut-être arrivé. Il repartira tout seul, et n’arrivera qu’une fois.',
  sendingIt: 'Envoi en cours…',
  notSent: 'Pas envoyé. {{why}}',
  notSentHere: 'Pas envoyé.',
  cancelTheMessage: 'Annuler',
  putItBackInTheField: 'Remettre dans le champ',
  aMessageWasNotSent: 'Un message n’a pas été envoyé. Il est gardé dans sa conversation.',
  seeIt: 'Le voir',
}
