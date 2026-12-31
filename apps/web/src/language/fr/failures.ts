import type { failures as english } from '../en/failures.ts'
import type { Translated } from '../texts.ts'

export const failures: Translated<typeof english> = {
  model_keyRefused: '{{provider}} a refusé la clé.',
  todo_keyRefused: 'Corrige la clé dans les réglages, puis reprends.',
  model_tooLong: 'La conversation est maintenant trop longue pour ce modèle.',
  todo_tooLong: 'Commence une nouvelle conversation, ou choisis un modèle qui lit plus.',
  model_slowDown: '{{provider}} demande de ralentir, ou il n’y a plus de crédit.',
  todo_slowDown: 'Attends un peu, puis reprends.',
  model_unreached: 'Wica n’a pas pu joindre {{within}}.',
  todo_unreached: 'Vérifie la connexion, puis reprends.',
  model_busy: '{{provider}} est débordé ou en panne pour le moment.',
  todo_busy: 'Reprends dans un moment.',
  model_modelGone: '{{provider}} ne propose plus ce modèle.',
  todo_modelGone: 'Choisis un autre modèle sous le champ du message.',
  model_blocked: '{{provider}} a refusé de répondre à ce message.',
  todo_blocked: 'Écris-le autrement.',
  model_crashed: 'Quelque chose s’est mal passé dans Wica.',
  todo_crashed: 'Reprends pour réessayer.',
  model_none: 'Le modèle n’a pas pu répondre.',
  theProvider: 'Le fournisseur',
  theProviderWithin: 'le fournisseur',
  stop_quota: 'La limite de dépense de ce mois est atteinte.',
  stop_bankEmpty: 'La banque qui paie est vide.',
  stop_bankLow: 'La banque qui paie n’a plus assez pour continuer.',
  stop_bankBusy: 'D’autres réponses retiennent ce qui reste dans la banque jusqu’à leur fin.',
  stop_quotaBusy:
    'D’autres réponses retiennent ce qui reste de la limite de dépense jusqu’à leur fin.',
  stop_bankLimit: 'Tu as dépensé ce que la banque laisse à chaque personne.',
  stop_bankClosed: 'La banque qui payait est fermée.',
  stop_takenAway: 'Ce qui payait a été retiré pendant que la réponse s’écrivait.',
  startsAgain: 'Elle repart le {{day}}. {{who}} peut l’augmenter avant ; ensuite, reprends.',
  whoeverSetIt: 'La personne qui l’a fixée',
  wasAsked: '{{who}} a reçu une demande de crédit, et ça repart tout seul dès qu’il y en a.',
  whoeverKeepsIt: 'La personne qui la gère',
  chooseOrAskKeeper: 'Choisis ce qui paie maintenant, ou demande à la personne qui la gérait.',
  chooseOrAsk: 'Choisis ce qui paie maintenant, ou demande à {{who}}.',
  unpriced:
    'Personne n’a dit à Wica combien coûte {{model}}, donc aucune limite ne peut s’y appliquer. {{who}}',
  pricedByOwner: 'La personne à qui il appartient peut donner son prix sur la page des dépenses.',
  pricedByOrganization:
    'La personne qui gère l’organisation peut donner son prix sur la page des dépenses.',
  pricedByWica: 'Un administrateur de ce Wica peut donner son prix.',
  bankOnlyFor: 'La banque {{bank}} ne paie que les modèles de {{provider}}. Choisis l’un d’eux.',
  bankKeyGone: 'La clé {{provider}} de la banque {{bank}} n’est plus là.',
  paysAgain:
    'Elle paiera de nouveau quand la personne qui la gère aura connecté la clé ; ensuite, reprends.',

  // failures.ts
  thisWicaCreatesAccountsOnInvitation:
    'Ce Wica crée des comptes sur invitation. Demande à son administrateur d’inviter ton adresse.',
  wicaRefusedWhatWasSentCheck: 'Wica a refusé l’envoi : vérifie les champs.',
  youAreSignedOutSignIn: 'Tu es déconnecté. Connecte-toi à nouveau.',
  youMayNotDoThis: 'Tu n’as pas le droit de faire ça.',
  thisConversationDoesNotExistOr: 'Cette conversation n’existe pas, ou n’est pas à toi.',
  thisConversationHasNoWicamaradeGive:
    'Cette conversation n’a pas de Wicamarade : donne-lui-en un d’abord.',
  thisConversationAlreadyHasAWicamarade: 'Cette conversation a déjà un Wicamarade.',
  giveANameOf1To: 'Donne un nom de 1 à 100 caractères.',
  aKeyCannotDoMoreThan: 'Une clé ne peut pas faire plus que toi.',
  thisDoesNotExistAnyMore: 'Ça n’existe plus.',
  thisDoesNotWaitForYou: 'Ça ne t’attend plus.',
  thisMessageIsNoLongerIn: 'Ce message n’est plus dans la conversation.',
  thisVersionIsNoLongerIn: 'Cette version n’est plus dans la conversation.',
  thisNoteIsNotThereAny: 'Cette note n’est plus là.',
  thisIsNotOnTheShelf: 'Ce n’est plus sur l’étagère.',
  thisChangedMeanwhileTryAgain: 'Ça a changé entre-temps. Réessaie.',
  thisNoteChangedMeanwhileOpenIt:
    'Cette note a changé entre-temps. Rouvre-la pour voir le nouveau texte.',
  whatThisShowsHasChangedRead: 'Ce qui est affiché a changé. Relis avant de répondre.',
  whatWasProposedChanged:
    'Ce qui était proposé a changé depuis : cette demande est terminée et rien n’a été fait. Elle peut t’être proposée à nouveau.',
  itIsWorkingTryAgainOnce: 'Il travaille. Réessaie quand il aura fini.',
  itIsOnABreakResume: 'Il est en pause. Reprends-le d’abord.',
  itsTimeHasJustChanged: 'Son heure vient de changer.',
  thisWicamaradeAlreadyWatchesForAs:
    'Ce Wicamarade surveille déjà autant de choses qu’il peut. Arrête une surveillance, puis réessaie.',
  wicaRefusedThisValue: 'Wica a refusé cette valeur.',
  yourRoleInThisOrganizationDoes:
    'Ton rôle dans cette organisation ne le permet pas. Demande à un de ses admins de le changer.',
  thisWicaDoesNotOfferThis: 'Ce Wica ne propose pas ça.',
  theTextChangedSinceYouRead: 'Le texte a changé depuis que tu l’as lu.',
  thisOrganizationDoesNotExist: 'Cette organisation n’existe pas.',
  anOrganizationWithThisIdentifierExists: 'Une organisation avec cet identifiant existe déjà.',
  theOrganizationNeedsAnotherOwnerFirst: 'Il faut d’abord un autre propriétaire à l’organisation.',
  thisWicaNeedsAnotherAdministratorFirst:
    'Il faut d’abord un autre administrateur à ce Wica. Nomme quelqu’un d’autre administrateur, puis réessaie.',
  thisCodeIsNotValidOr: 'Ce code n’est pas valable, ou il a déjà servi.',
  youSentYourMessagesOfThe: 'Tu as envoyé tes messages du jour. Reviens demain, ou connecte-toi.',
  thisToolDoesNotExistOr: 'Cet outil n’existe pas, ou tu ne peux pas le voir.',
  thisAccountIsNotOnThis: 'Ce compte n’est plus sur cet outil.',
  aToolKeepsOneAccountAt: 'Un outil garde au moins un compte. Retire plutôt l’outil.',
  wicaDoesNotKnowThisService: 'Wica ne connaît pas ce service.',
  aToolWithThisNameExists: 'Un outil porte déjà ce nom. Choisis un autre nom.',
  thisNameIsTakenChooseAnother: 'Ce nom est pris : {{reason}} Choisis-en un autre.',
  thisFileDoesNotExistAny: 'Ce fichier n’existe plus, ou n’est pas à toi.',
  thisFileIsLargerThanThis: 'Ce fichier est plus gros que ce que ce Wica garde.',
  thisFileDoesNotFit: 'Il n’y a plus de place pour ce fichier.',
  nobodyConnectedAVoiceForThis: 'Personne n’a connecté de voix pour cette conversation.',
  theVoiceDidNotAnswerTry: 'La voix n’a pas répondu. Réessaie.',
  thisServerOfWicaCannotKeep:
    'Ce serveur de Wica ne peut pas garder de fichiers en ce moment. Préviens la personne qui gère ce Wica.',
  thisSkillDoesNotExistOr: 'Cette compétence n’existe pas, ou tu ne peux pas la voir.',
  thisDeviceDoesNotReceiveNotifications:
    'Cet appareil ne reçoit plus de notifications. Recharge la page.',
  aTestWasSentJustNow: 'Un essai vient d’être envoyé. Réessaie dans dix secondes.',
  thisConfirmationLinkIsUsedUp:
    'Ce lien de confirmation a servi ou a été remplacé. Ajoute l’adresse à nouveau.',
  thisMachineDoesNotExistOr: 'Cette machine n’existe pas, ou n’est pas à toi.',
  thisPairingDoesNotExistStart: 'Cette association n’existe pas. Recommence-la depuis la machine.',
  thisPairingCodeExpiredOrWas:
    'Ce code d’association a expiré ou a servi. Recommence depuis la machine.',
  theServiceRefusedTheSignIn:
    'Le service a refusé la connexion. Réessaie, ou vérifie le compte du côté du service.',
  theMachineThisGoesThroughCould: 'La machine par laquelle ça passe n’a pas pu joindre le service.',
  wicaDoesNotSendThisKey:
    'Wica n’envoie pas cette clé ou cette connexion par cette machine, car la personne à qui elle appartient ne la gère pas.',
  thisProviderDoesNotExistOr:
    'Ce fournisseur n’existe pas, ou ne peut pas se connecter de cette façon.',
  theProviderRefusedThisKeyCheck:
    'Le fournisseur a refusé cette clé : {{reason}} Vérifie-la et réessaie.',
  theProviderRefusedThisKeyCheck2: 'Le fournisseur a refusé cette clé. Vérifie-la et réessaie.',
  wicaCouldNotReachTheProvider:
    'Wica n’a pas pu joindre le fournisseur pour vérifier cette clé, donc il ne l’a pas gardée. Réessaie dans un moment.',
  thisSignInEndedStartIt: 'Cette connexion est terminée. Recommence-la.',
  thisButtonIsNotThereAny: 'Ce bouton n’est plus là.',
  youHaveAsManyButtonsAs: 'Tu as autant de boutons que Wica en garde. Retires-en un d’abord.',
  thisBankDoesNotExistAny: 'Cette banque n’existe plus, ou ne t’est pas ouverte.',
  thisModelServerIsNotOn: 'Ce serveur de modèles n’est plus sur ce Wica.',
  thisConversationIsInTheTrash:
    'Cette conversation est dans la corbeille. Sors-la pour y écrire à nouveau.',
  onlyAConversationInTheTrash:
    'On ne peut effacer qu’une conversation dans la corbeille. Mets-la d’abord à la corbeille.',
  signInAgainFirstSoThat: 'Reconnecte-toi d’abord, pour que Wica sache que c’est toi.',
  noAccountOnThisWicaUses: 'Aucun compte de ce Wica n’utilise cette adresse.',
  nothingElseLetsYouInAdd:
    'Rien d’autre ne te permet d’entrer. Ajoute d’abord une autre façon, puis retire celle-ci.',
  thisIsNotYourPassword: 'Ce n’est pas ton mot de passe.',
  thisPasskeyDidNotWorkTry:
    'Cette clé d’accès n’a pas marché. Réessaie, ou entre d’une autre façon.',
  tooManyWrongPasswordsWereTried:
    'Trop de mauvais mots de passe ont été essayés. Attends quelques minutes.',
  chooseAnotherPassword: 'Choisis un autre mot de passe.',
  theServerThatSignsPeopleIn:
    'Le serveur qui connecte les gens ne répond pas. Réessaie dans un moment, ou préviens ton administrateur.',
  thisLinkWasUsedAlreadyOr: 'Ce lien a déjà servi, ou il est trop vieux.',
  thisLinkIsForAnotherAccount: 'Ce lien est pour un autre compte que celui connecté ici.',
  thisAccountHasNoAccessTo:
    'Ce compte n’a plus accès à ce Wica. Demande à un administrateur de ce Wica.',
  thisWicaCannotSendEmailsNow:
    'Ce Wica ne peut pas envoyer d’e-mails en ce moment. Réessaie plus tard, ou préviens son administrateur.',
  thisDoesNotWorkYetCheck: 'Ça ne marche pas encore : vérifie ce que tu as écrit.',
  wicaCouldNotDoThisRight: 'Wica n’a pas pu le faire à l’instant. Réessaie dans un moment.',
  wicaDidNotAnswerCheckYour: 'Wica n’a pas répondu. Vérifie ta connexion.',
  wicaAnsweredInAWayThis:
    'Wica a répondu d’une façon que cette page ne comprend pas (statut {{status}}).',
  thisSignInExpiredOrWas: 'Cette connexion a expiré ou a déjà servi. Recommence-la.',
  chatgptRefusedThisAccountMostOften:
    'ChatGPT a refusé ce compte. Le plus souvent, c’est qu’il n’a pas de formule ChatGPT payante qui laisse d’autres applications s’en servir.',
  connectAnOpenaiApiKeyInstead:
    'Connecte plutôt une clé d’API OpenAI, ou connecte-toi avec un compte qui a cette formule.',
  theCodeDidNotMatchThis: 'Le code ne correspond pas à cette connexion.',
  copyTheWholeCodeAgainOr: 'Copie à nouveau le code en entier, ou recommence.',
  theSignInWasRefusedOn: 'La connexion a été refusée sur la page du fournisseur.',
  startAgainToRetry: 'Recommence pour réessayer.',
  wicaCouldNotReachTheProvider2: 'Wica n’a pas pu joindre le fournisseur.',
  checkTheConnectionThenStartAgain: 'Vérifie la connexion, puis recommence.',
  theProviderDidNotAcceptThe: 'Le fournisseur n’a pas accepté la connexion.',
  startAgain: 'Recommence.',
  goBackToWicaAndStart: 'Retourne dans Wica et recommence la connexion.',
  thisSignInHasEnded: 'Cette connexion est terminée',
  itEndedOrItWasAlready:
    'Elle a pris fin, ou elle était déjà terminée, donc cette page n’a plus rien à faire.',
  goBackToWicaAndStart2: 'Retourne dans Wica et recommence-la.',
  wicaIsStillFinishing: 'Wica n’a pas encore fini',
  wicaReceivedSAnswerAndIs: 'Wica a reçu la réponse de {{name}} et termine la connexion.',
  lookAtTheWicaWindowIt: 'Regarde la fenêtre de Wica : elle dit quand la connexion est faite.',
  isConnected: '{{name}} est connecté',
  wicaCanUseFromNowOn: 'Wica peut maintenant utiliser {{name}}.',
  youCanCloseThisPageAnd: 'Tu peux fermer cette page et retourner dans Wica.',
  nothingCameBackFromTheProvider: 'Le fournisseur n’a rien renvoyé à temps.',
  theWicaWindowThatStartedIt: 'La fenêtre de Wica qui l’avait commencée a été fermée ou quittée.',
  youDidNotConnect: 'Tu n’as pas connecté {{name}}',
  youRefusedOnSPageSo: 'Tu as refusé sur la page de {{name}}, donc Wica ne garde rien.',
  toConnectGoBackToWica: 'Pour connecter {{name}}, retourne dans Wica et recommence la connexion.',
  isNotConnected: '{{name}} n’est pas connecté',
  inWicaConnectAnOpenaiApi:
    'Dans Wica, connecte plutôt une clé d’API OpenAI, ou connecte-toi avec un compte qui a cette formule.',

  // conversation/FailureSheet.tsx
  anAdminOf: 'un admin de {{organization}}',
  theOrganization: 'l’organisation',
  itIsYourBankAddCredit: 'C’est ta banque : ajoute du crédit, et ça repart tout seul.',
  askWhoeverKeptItWithAn:
    'Demande à la personne qui la gérait. Avec un compte, une clé à toi peut payer.',
  askWhoChoosesWhatPays: 'Demande à {{who}}, qui choisit ce qui paie.',
  itIsTheKeyThisWica:
    'C’est la clé que ce Wica donne à tout le monde : corrige-la dans les réglages, puis reprends.',
  itIsTheKeyThisWica2:
    'C’est la clé que ce Wica donne à tout le monde : demande à son administrateur de la corriger, ou connecte un modèle à toi.',
  askAnAdminOfTheOrganization:
    'Demande à un admin de l’organisation de corriger la clé, puis reprends.',
  askAnAdminOfToFix: 'Demande à un admin de {{organization}} de corriger la clé, puis reprends.',
  openSettings: 'Ouvrir les réglages',
  goToSpending: 'Voir les dépenses',
  addCredit: 'Ajouter du crédit',
  chooseWhatPays: 'Choisir ce qui paie',
  resume: 'Reprendre',
  whatTheProviderSaid: 'Ce qu’a dit le fournisseur',
  whatPaysFor: 'Ce qui paie pour {{who}}',
}
