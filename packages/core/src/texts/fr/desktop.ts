import type { desktop as english } from '../en/desktop.ts'
import type { Translated } from '../translated.ts'

export const desktop: Translated<typeof english> = {
  chooseTitle: 'Où vit Wica',
  chooseLead:
    'Tes Wicamarades ont besoin d’un endroit où vivre. Tu peux en changer plus tard, et chaque endroit garde ses propres conversations.',
  linked:
    'Le lien que tu as ouvert mène à un Wica que tu n’as pas choisi, à l’adresse {{address}}. Choisis-le plus bas seulement si tu sais qui s’en occupe.',
  onlineTitle: 'Wica en ligne',
  onlineText:
    'Tu retrouves les mêmes Wicamarades ici, sur ton téléphone et sur n’importe quel autre ordinateur. Ils travaillent même quand cet ordinateur est éteint. Tu te connectes avec ton adresse e-mail.',
  onlineUse: 'Utiliser Wica en ligne',
  hereTitle: 'Cet ordinateur',
  hereText:
    'Wica garde tout ici, et tu n’as pas à te connecter. Tes Wicamarades travaillent tant que cet ordinateur est allumé, et tu ne peux pas leur parler depuis ton téléphone.',
  hereUse: 'Utiliser cet ordinateur',
  otherTitle: 'Un autre Wica',
  otherText:
    'Quelqu’un que tu connais, ou l’endroit où tu travailles, a son Wica et t’a donné son adresse.',
  otherAddress: 'Adresse',
  otherUse: 'Ouvrir ce Wica',
  keepPresent: 'Garder celui que j’ai',

  notAnAddress: 'Écris une adresse, comme wica.example.org.',
  unreachable:
    'Rien ne répond à cette adresse. Vérifie-la, et vérifie que cet ordinateur est en ligne.',
  notWica: 'Quelque chose répond à cette adresse, mais ce n’est pas Wica. Vérifie l’adresse.',

  askedFrom: 'sur cet ordinateur',
  askedTitle: 'Un Wicamarade demande à utiliser cet ordinateur',
  allowOnce: 'Autoriser une fois',
  refuse: 'Refuser une fois',
  onceAndForAll: 'Ou décide une fois pour toutes : {{what}}',
  allowAlways: 'Toujours autoriser',
  refuseAlways: 'Toujours refuser',
  coversChange: 'lire et modifier les fichiers de {{path}}',
  coversRead: 'lire les fichiers de {{path}}',
  coversAnything: 'tout ce qui est dans {{path}}',
  coversProgram: 'utiliser le programme {{name}}',
  coversTools: 'utiliser les outils de {{name}}',
  coversConnect: 'se connecter à {{address}} depuis cet ordinateur',

  microphoneTitle: 'Un Wica te demande quelque chose',
  microphoneAsk: 'Un Wica demande à utiliser ton micro',
  microphoneText:
    'Il pourra alors écouter tant que sa fenêtre est ouverte. Tu peux changer ta réponse dans les réglages de cet ordinateur.',
  microphoneAllow: 'Autoriser',
  microphoneRefuse: 'Refuser',
  dictation: 'Dictée',
  dictationAllow: 'Laisser ce Wica utiliser le micro',
  dictationHint:
    '{{address}} écoute pendant que tu dictes un message. Sinon, tu ne peux pas y dicter.',

  quitTitle: 'Quitter Wica',
  quitElsewhere:
    'Les rappels ne sonneront plus sur cet ordinateur, et tes Wicamarades n’y auront plus accès. Ils continuent de travailler ailleurs.',
  quitHere:
    'Tes rappels ne sonneront plus, et tes Wicamarades arrêtent de travailler. Ce qui était prévu entre-temps se fera quand tu rouvriras Wica.',
  quit: 'Quitter',
  quitKeep: 'Laisser ouvert',

  stoppedTitle: 'Wica est arrêté',
  otherRuns:
    'La commande wica tourne déjà sur cet ordinateur. Arrête-la, puis ouvre à nouveau Wica.',
  databaseInUse:
    'Un autre programme utilise déjà les conversations de cet ordinateur, par exemple un ancien Wica. Arrête-le, puis ouvre à nouveau Wica.',
  databaseNewer:
    'Les conversations de cet ordinateur viennent d’une version plus récente de Wica. Mets cette application à jour pour les ouvrir.',
  copyFailed:
    'Avant de changer la façon dont tes conversations sont gardées, Wica en fait une copie, et il n’a pas pu l’écrire dans {{folder}}. Rien n’a changé. Vérifie qu’il reste de la place sur le disque, puis ouvre à nouveau Wica.',

  runsHere: 'Ton Wica est sur cet ordinateur, {{computer}}.',
  runsAt: 'Ton Wica est sur {{host}}.',
  reachedAs: 'Tes Wicamarades connaissent cet ordinateur sous le nom {{computer}}.',
  connecting: 'Wica se connecte à cet ordinateur.',
  notYet:
    'Tes Wicamarades ne peuvent pas encore utiliser cet ordinateur. Connecte-le, puis accepte-le dans la fenêtre de Wica.',
  connect: 'Connecter cet ordinateur',
  accept: 'Accepte cet ordinateur dans la fenêtre de Wica. Le code affiché là-bas est {{code}}.',
  copyKept:
    'Une copie de tes conversations, telles qu’elles étaient avant cette version, est dans {{path}}.',
  openWica: 'Ouvrir Wica',
  chooseAnother: 'Choisir un autre Wica',

  usedHere: 'Ce que tes Wicamarades utilisent ici',
  noFolder: 'Aucun dossier de cet ordinateur ne leur est ouvert.',
  folderChange: '{{path}} à lire et à modifier',
  folderRead: '{{path}} à lire',
  close: 'Fermer',
  closeOne: 'Fermer {{path}}',
  addRead: 'Dossier à lire',
  addReadHint: 'Choisis un dossier qu’ils peuvent lire, sans rien y changer',
  addChange: 'Dossier à modifier',
  addChangeHint: 'Choisis un dossier où ils peuvent lire, modifier et supprimer des fichiers',
  commands: 'Les laisser lancer des commandes',
  commandsHint:
    'Ils peuvent alors faire tout ce que peut faire le compte {{account}} : lire, modifier ou supprimer n’importe lequel de ses fichiers, ceux de Wica compris.',
  commandsHintUnknown:
    'Ils peuvent alors faire tout ce que peut faire le compte ouvert ici : lire, modifier ou supprimer n’importe lequel de ses fichiers, ceux de Wica compris.',

  computerTitle: 'Utiliser cet ordinateur',
  computerAsk: 'Tes Wicamarades peuvent-ils utiliser ses applications, comme toi avec une souris ?',
  useNone: 'Non',
  useNoneHint: 'Ils ne voient aucune de tes fenêtres.',
  useSome: 'Seulement ces applications',
  useSomeHint:
    'Ils voient les fenêtres de ces applications, y cliquent, y écrivent, et peuvent les ouvrir. Avec un gestionnaire de fichiers ou un terminal, ils ont accès à tous tes fichiers.',
  useAll: 'Toutes, sans me demander',
  useAllHint:
    'Ils agissent à ta place dans toutes les applications, sur tous les comptes que tu y as ouverts. Une page ou un message qu’ils y lisent peut chercher à les tromper. Seules les fenêtres de Wica leur restent fermées.',
  chooseOne: 'Choisis-en au moins une : d’ici là, ils n’en utilisent aucune.',
  remove: 'Retirer',
  removeOne: 'Retirer {{name}}',
  addApplication: 'Ajouter une application',
  notInList: 'Une application absente de la liste ne peut pas être autorisée toute seule.',
  applicationGone: 'Cette application n’est plus sur cet ordinateur.',
  notAnApplication: 'Ce fichier n’est pas une application.',
  cannotDo: 'Wica ne sait pas faire ça.',
  restarted: 'Wica a dû redémarrer. Réessaie.',
  notRunning: 'Wica est arrêté pour l’instant.',

  whenRuns: 'Quand Wica est ouvert',
  startWith: 'Démarrer avec l’ordinateur',
  startWithHint:
    'Wica démarre sans fenêtre, et son icône apparaît près de l’horloge. Sinon, tes rappels ne sonnent qu’une fois que tu l’as ouvert.',

  settings: 'Réglages de cet ordinateur',
  asksTitle: 'Un Wicamarade te demande quelque chose',
  statusNone: 'Pas encore configuré',
  statusFailed: 'Arrêté : ouvre-le pour voir pourquoi',
  statusStarting: 'Démarrage',
  statusHere: 'Ouvert sur cet ordinateur',
  statusConnected: 'Connecté à {{host}}',
  statusTrying: 'Essaie de joindre {{host}}',
  statusNotConnected: 'Pas encore connecté à {{host}}',
  tip: 'Wica : {{status}}',

  staysTitle: 'Wica reste ouvert',
  staysText:
    'Son icône près de l’horloge le rouvre. Pour l’arrêter, choisis Quitter Wica à cet endroit.',
  missedTitle: 'Quelque chose t’attend dans Wica',
  missedText: 'Appuie pour le voir.',
  gatheredTitle: '{{name}} a {{things}} choses pour toi',
  gatheredText: 'Appuie pour ouvrir la plus récente.',

  usage: `Utilisation : wica [commande]

  wica                                    ouvre l’application
  wica acp [--server <adresse>]           sert l’éditeur qui la lance, par l’Agent
                                          Client Protocol, avec le Wica de
                                          l’application ou celui que tu donnes
  wica login <adresse> [--no-browser]     connecte la ligne de commande à un Wica,
                                          pour que wica acp y ait accès
  wica help                               affiche cette aide
  wica --version                          affiche la version`,
  mistake: 'wica : {{what}} Voir : wica help',
  mistakeAcp: 'wica acp prend --server <adresse>, et rien d’autre.',
  mistakeLogin: 'wica login prend l’adresse d’un Wica, comme https://wica.example.',
  mistakeCommand: 'la commande {{command}} n’existe pas.',
  serverSilent:
    '{{address}} ne répond pas. Vérifie l’adresse, et vérifie que cet ordinateur est en ligne.',
  serverNotWica: 'Il n’y a pas de Wica à l’adresse {{address}}. Vérifie l’adresse.',
  editorStart: 'Ouvre Wica sur cet ordinateur',
  editorPair: 'Connecte-le dans Wica, dans les réglages de cet ordinateur',
  editorChoose: 'Ouvre d’abord Wica sur cet ordinateur et choisis où il vit.',
  editorNotStarted: 'Wica n’a pas démarré sur cet ordinateur. Ouvre-le pour voir pourquoi.',
}
