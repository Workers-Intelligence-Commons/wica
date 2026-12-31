import type { Translated } from '@workers-intelligence-commons/wica-client/texts'
import type { commands as english } from '../en/commands.ts'

export const commands: Translated<typeof english> = {
  mistake: 'wica : {{what}} Voir : wica help',
  mistakeOf: 'wica : {{what}} Voir : wica help {{command}}',
  needsAddress: 'il manque à wica {{command}} l’adresse d’un Wica, comme https://wica.example.',
  notAnAddress:
    '{{value}} n’est pas l’adresse d’un Wica : écris-en une comme https://wica.example.',
  needsValue: 'il manque une valeur après {{option}}.',
  noOptionOf: 'wica {{command}} n’a pas d’option {{option}}.',
  noArgument: 'wica {{command}} ne prend pas {{argument}}.',
  addOrRemove: 'wica folders prend add ou remove, pas {{word}}.',
  needsPath: 'il manque à wica folders {{verb}} le chemin d’un dossier.',
  versionAlone: '--version ne prend pas {{argument}}.',
  noCommand: 'la commande {{command}} n’existe pas.',
  noOption: 'l’option {{option}} n’existe pas.',
  helpOne: 'wica help prend une seule commande, {{word}} est en trop.',
  onOrOff: 'wica startup prend on ou off, pas {{word}}.',

  placeNotAnAddress: '{{address}} n’est pas une adresse. Écris-en une comme https://wica.example.',
  placeUnreachable:
    '{{address}} ne répond pas. Vérifie l’adresse, et vérifie que cet ordinateur est en ligne.',
  placeNotWica:
    '{{address}} répond, mais ce n’est pas Wica qui répond : il est peut-être arrêté, un proxy placé devant lui ne le joint peut-être pas, ou l’adresse n’est pas la bonne.',

  notAFolder: '{{path}} n’est pas un dossier de cet ordinateur.',
  notAFolderNear: '{{path}} n’est pas un dossier de cet ordinateur. Tu voulais dire {{near}} ?',
  linkedFolder: '{{path}} mène à un autre dossier. Donne plutôt celui-là : {{real}}',
  deniedFolder:
    '{{path}} ne s’ouvre jamais, parce que Wica y garde ses propres fichiers ou que tes réglages l’interdisent.',
  accountUnknown: 'Le système ne dit pas sous quel compte wica tourne.',
  nothingOpen:
    'Aucun dossier n’est encore ouvert à tes Wicamarades. Ouvres-en un avec : wica folders add <chemin>',
  folderChange: '{{path}} (lire et modifier)',
  folderRead: '{{path}} (lire)',

  againPair: 'relance wica pair {{wica}}',
  approveCode: 'Accepte le code {{code}} à cette adresse : {{url}}',
  codeExpires: 'Le code est valable 10 minutes.',
  codeExpiresAt: 'Le code est valable encore {{left}} min, jusqu’à {{until}}. Ctrl-C abandonne.',
  pairedConnect: 'Cet ordinateur est une machine de {{wica}}. Connecte-le avec : wica machine',
  paired: 'Cet ordinateur est une machine de {{wica}}.',

  alreadyRuns:
    'Cet ordinateur est déjà connecté par un autre wica (pid {{pid}}). Arrête-le d’abord, ou continue avec lui.',
  unpaired: 'Cet ordinateur n’est pas encore connecté à un Wica.',
  stopped: 'Cet ordinateur est une machine de {{wica}}, mais rien ne le connecte en ce moment.',
  connecting: 'Connexion à {{wica}}.',
  connected: 'Connecté à {{wica}}.',

  startsOn: 'Cet ordinateur se connecte à son Wica quand il démarre.',
  startsOff:
    'Cet ordinateur ne se connecte pas à son Wica quand il démarre. Pour changer ça : wica startup on.',
  startsUnavailable: 'Rien ici ne peut lancer la connexion au démarrage de l’ordinateur.',
  startsUnpaired:
    'Cet ordinateur n’est pas encore connecté à un Wica : lance d’abord wica pair <adresse>.',
  startsStopped: 'Cet ordinateur ne se connecte plus à son Wica quand il démarre.',
  startsAtSignIn: 'La connexion se lance quand tu ouvres ta session sur cet ordinateur.',
  startsWithLinger:
    'La connexion se lance quand tu ouvres ta session sur cet ordinateur. Pour qu’elle se lance dès le démarrage, exécute : sudo loginctl enable-linger $USER',
  noSystemd:
    'Aucun systemd de ce compte ne répond ici, donc rien ne peut se lancer au démarrage de l’ordinateur. Fais lancer « wica machine » par ce qui lance les programmes ici.',
  notWritten: 'Impossible d’écrire {{path}} ({{cause}}).',

  statusStarts: 'Il se connecte au démarrage.',
  statusStartsNot: 'Il ne se connecte pas au démarrage.',
  statusNoFolder: 'Aucun dossier n’est ouvert à tes Wicamarades.',
  statusFolders: 'Dossiers ouverts à tes Wicamarades : {{folders}}.',

  noWicaForEditor:
    'Cet ordinateur n’est pas connecté à un Wica : lance wica, ou donnes-en un avec --server.',
  editorStart: 'Connecte-le avec : wica startup on',
  editorPair: 'Connecte-le avec : wica pair {{wica}}',
  needTerminal:
    'Les écrans de wica ont besoin d’un terminal. Dans un script, utilise les commandes de : wica help',

  confirm: 'Un Wicamarade demande à cet ordinateur : {{request}}.\nTu acceptes ? [o/N] ',
  ask: 'Un Wicamarade demande à cet ordinateur : {{request}}.\nTes réglages ne disent ni oui ni non.\n  o  autoriser une fois\n  t  toujours autoriser : ajoute {{always}} dans settings.json\n  n  refuser une fois\n  j  toujours refuser (jamais) : ajoute {{never}} dans settings.json\nTa réponse ? [o/t/N/j] ',
  addition: '{{value}} à "{{list}}"',
  and: ' et ',
}
