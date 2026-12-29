// The French of what the machine and its programs say, under the English line their code writes
// (ADR 0098).

export const lines = {
  // The pairing
  'Could not reach {{wica}} ({{cause}}). Check the address and that the server runs, then {{again}}.':
    '{{wica}} ne répond pas ({{cause}}). Vérifie l’adresse et que le serveur est allumé, puis {{again}}.',
  'Could not reach {{wica}} ({{cause}}). Check the address and that the server runs, then run {{again}} again.':
    '{{wica}} ne répond pas ({{cause}}). Vérifie l’adresse et que le serveur est allumé, puis relance {{again}}.',
  '{{wica}} answered {{what}} with status {{status}}, which is not an answer of Wica: the server may be down, a proxy in front of it may not reach it, or the address may be wrong.':
    '{{wica}} a répondu à {{what}} avec le code {{status}}, et ce n’est pas une réponse de Wica : le serveur est peut-être arrêté, un proxy placé devant lui ne le joint peut-être pas, ou l’adresse n’est pas la bonne.',
  'the pairing request to {{path}}': 'la demande de connexion de cet ordinateur ({{path}})',
  '{{wica}} refused the pairing ({{why}}).':
    '{{wica}} a refusé de connecter cet ordinateur ({{why}}).',
  'status {{status}}': 'code {{status}}',
  '{{wica}} asks for machine keys of the suite {{suite}}, which this wica cannot make. Update Wica on this computer, then {{again}}.':
    '{{wica}} demande des clés de type {{suite}}, que ce wica ne sait pas créer. Mets Wica à jour sur cet ordinateur, puis {{again}}.',
  "No key store could keep this machine's key ({{cause}}).":
    'La clé de cet ordinateur n’a pu être gardée nulle part ({{cause}}).',
  'The code expired before anyone approved it. To get a new code, {{again}}.':
    'Personne n’a accepté le code à temps. Pour en avoir un nouveau, {{again}}.',
  'The pairing stopped, and {{wica}} no longer accepts its code.':
    'La connexion de cet ordinateur est abandonnée, et {{wica}} n’accepte plus son code.',
  '{{wica}} approved this machine, but {{path}} could not be written ({{cause}}). Make its folder writable, then {{again}}.':
    '{{wica}} a accepté cet ordinateur, mais le fichier {{path}} n’a pas pu être écrit ({{cause}}). Autorise l’écriture dans son dossier, puis {{again}}.',
  'The local server refused to approve this machine (status {{status}}).':
    'Le Wica de cet ordinateur a refusé de l’accepter (code {{status}}).',
  'run wica pair {{wica}} again': 'relance wica pair {{wica}}',
  'try again': 'réessaie',
  'connect this computer again': 'connecte à nouveau cet ordinateur',
  'start Wica again': 'relance Wica',

  // The sign-in
  'the registration of the command line': 'l’inscription de la ligne de commande',
  'the request for the tokens': 'la demande de connexion',
  'the renewal of the tokens': 'le renouvellement de la connexion',
  '{{wica}} refused {{step}} ({{error}}). Run {{again}} again.':
    '{{wica}} a refusé {{step}} ({{error}}). Relance {{again}}.',
  'The command line was refused in the browser, so it is not signed in to {{wica}}.':
    'La ligne de commande a été refusée dans le navigateur : elle n’est pas connectée à {{wica}}.',
  'No code was pasted, so the command line is not signed in to {{wica}}.':
    'Aucun code n’a été collé : la ligne de commande n’est pas connectée à {{wica}}.',
  'The browser came back without a sign-in ({{error}}). Run {{again}} again.':
    'Le navigateur est revenu sans te connecter ({{error}}). Relance {{again}}.',
  'The sign-in stopped; the command line is not signed in to {{wica}}.':
    'La connexion est abandonnée : la ligne de commande n’est pas connectée à {{wica}}.',
  'No answer came from the browser within {{time}}, so the sign-in stopped. Run {{again}} again, or {{again}} --no-browser to allow it from a browser on another computer.':
    'Le navigateur n’a pas répondu en {{time}}, la connexion est donc abandonnée. Relance {{again}}, ou {{again}} --no-browser pour l’autoriser depuis le navigateur d’un autre ordinateur.',
  '{{count}} minutes': '{{count}} minutes',
  '{{count}} seconds': '{{count}} secondes',
  'No browser opens here ({{why}}): you will paste a code instead.':
    'Aucun navigateur ne peut s’ouvrir ici ({{why}}) : tu colleras un code à la place.',
  'this is an SSH session': 'c’est une connexion SSH',
  'this computer has no display': 'cet ordinateur n’a pas d’écran',
  'Allow the command line in the browser that opens. If none does, open: {{url}}\nWaiting up to {{time}}. Without a browser here, run: wica login {{wica}} --no-browser':
    'Autorise la ligne de commande dans le navigateur qui s’ouvre. S’il ne s’ouvre pas, va sur : {{url}}\nJ’attends {{time}} au plus. Sans navigateur ici, lance : wica login {{wica}} --no-browser',
  'Open this address in a browser, sign in to {{wica}} there, and allow the command line:\n  {{url}}':
    'Ouvre cette adresse dans un navigateur, connecte-toi à {{wica}}, puis autorise la ligne de commande :\n  {{url}}',
  'Then paste here the code the page shows (within {{time}}):':
    'Colle ensuite ici le code que la page affiche (tu as {{time}}) :',
  'Could not save the credentials in {{path}}.':
    'La connexion n’a pas pu être enregistrée dans {{path}}.',
  'The command line is signed in to {{wica}}. Editors reach it with: wica acp --server {{wica}}':
    'La ligne de commande est connectée à {{wica}}. Un éditeur y accède avec : wica acp --server {{wica}}',

  // The files of this computer
  'Could not read {{path}} ({{cause}}).': 'Impossible de lire {{path}} ({{cause}}).',
  'Could not read {{path}}.': 'Impossible de lire {{path}}.',
  'Could not write {{path}} ({{cause}}).': 'Impossible d’écrire {{path}} ({{cause}}).',
  '{{path}} is not valid: {{problems}}. Fix it, then start again.':
    'Le fichier {{path}} contient une erreur : {{problems}}. Corrige-le, puis recommence.',
  '{{path}} is damaged: remove it, then pair this machine again.':
    'Le fichier {{path}} est abîmé : supprime-le, puis connecte à nouveau cet ordinateur.',
  'This machine is not connected to a Wica yet.':
    'Cet ordinateur n’est pas encore connecté à un Wica.',
  '{{failure}} The earlier settings still hold.':
    '{{failure}} Les réglages d’avant restent en place.',
  'Could not add your answer to {{path}} ({{why}}): it holds this time only.':
    'Ta réponse n’a pas pu être ajoutée à {{path}} ({{why}}) : elle ne vaut que pour cette fois.',
  'the file is not JSON': 'ce n’est pas du JSON',
  'the file must hold an object': 'le fichier doit contenir un objet JSON',
  'the file is not a JSON object the machine can change':
    'ce n’est pas un objet JSON que Wica sait modifier',
  'folders must be a list': '« folders » doit être une liste',
  '{{field}} must be a list of strings': '« {{field}} » doit être une liste de textes',
  '{{field}} must be a path or { "path", "readOnly" }':
    '« {{field}} » doit être un chemin ou { "path", "readOnly" }',
  '{{field}} must be absolute or start with ~/':
    '« {{field}} » doit être un chemin complet ou commencer par ~/',
  'shell must be the name of an account': '« shell » doit être le nom d’un compte',
  'confirm holds "{{action}}", which is none of {{actions}}':
    '« confirm » contient "{{action}}", qui n’est pas dans cette liste : {{actions}}',
  'destinations must be { "allow": [...], "deny": [...] }':
    '« destinations » doit s’écrire { "allow": [...], "deny": [...] }',
  '{{field}} must be [http:// or https://]host[:port], such as http://100.80.0.1:8080':
    '« {{field}} » doit s’écrire [http:// ou https://]hôte[:port], comme http://100.80.0.1:8080',
  'computer must be { "use": "none", "apps" or "all", "apps": [...] }':
    '« computer » doit s’écrire { "use": "none", "apps" ou "all", "apps": [...] }',

  // The tools of an editor
  'Editors cannot add their tools to this machine: another machine of this computer takes them at {{path}}.':
    'Un éditeur ne peut pas prêter ses outils ici : une autre connexion de cet ordinateur les reçoit déjà, à {{path}}.',
  'Editors cannot add their tools to this machine: {{path}} could not be opened ({{cause}}).':
    'Un éditeur ne peut pas prêter ses outils ici : {{path}} n’a pas pu être ouvert ({{cause}}).',
  'Editors cannot add their tools to this machine: {{path}} is a symbolic link, so another account of this computer could reach or redirect it. Remove it or make it yours, then start again.':
    'Un éditeur ne peut pas prêter ses outils ici : {{path}} est un lien symbolique, et un autre compte de cet ordinateur pourrait y accéder ou le détourner. Supprime-le ou deviens-en propriétaire, puis recommence.',
  'Editors cannot add their tools to this machine: {{path}} is not a folder, so another account of this computer could reach or redirect it. Remove it or make it yours, then start again.':
    'Un éditeur ne peut pas prêter ses outils ici : {{path}} n’est pas un dossier, et un autre compte de cet ordinateur pourrait y accéder ou le détourner. Supprime-le ou deviens-en propriétaire, puis recommence.',
  'Editors cannot add their tools to this machine: {{path}} is a file the machine did not leave, so another account of this computer could reach or redirect it. Remove it or make it yours, then start again.':
    'Un éditeur ne peut pas prêter ses outils ici : {{path}} est un fichier qui ne vient pas de Wica, et un autre compte de cet ordinateur pourrait y accéder ou le détourner. Supprime-le ou deviens-en propriétaire, puis recommence.',
  'Editors cannot add their tools to this machine: {{path}} belongs to another account, so another account of this computer could reach or redirect it. Remove it or make it yours, then start again.':
    'Un éditeur ne peut pas prêter ses outils ici : {{path}} appartient à un autre compte de cet ordinateur, qui pourrait y accéder ou le détourner. Supprime-le ou deviens-en propriétaire, puis recommence.',
  '{{folder}} was open to other accounts of this computer (mode {{mode}}): it is now yours alone (mode 0700).':
    'Le dossier {{folder}} était ouvert aux autres comptes de cet ordinateur (mode {{mode}}) : il n’est plus qu’à toi (mode 0700).',

  // The connection
  'Connected to {{wica}}.': 'Connecté à {{wica}}.',
  'Disconnected from {{wica}}: {{why}}. Trying again in {{delay}}.':
    'Déconnecté de {{wica}} : {{why}}. Nouvel essai dans {{delay}}.',
  'another copy of this machine connected': 'une autre copie de cet ordinateur s’est connectée',
  'the server stopped answering': 'le serveur ne répond plus',
  'the server could not be reached': 'le serveur est injoignable',
  'the server went away': 'le serveur s’est arrêté',
  'the connection dropped': 'la connexion a été coupée',
  'the server failed': 'le serveur a eu une panne',
  'the server restarted': 'le serveur a redémarré',
  'the connection closed with code {{code}}': 'la connexion s’est fermée avec le code {{code}}',
  '{{wica}} refused this machine: {{why}}.': '{{wica}} a refusé cet ordinateur : {{why}}.',
  'it no longer knows this machine; pair it again': 'il ne le connaît plus, connecte-le à nouveau',
  'this wica speaks only older versions of the machine protocol; update wica on this computer':
    'ce wica est trop ancien pour lui, mets wica à jour sur cet ordinateur',
  "this wica speaks only newer versions of the machine protocol than the server's; update the server":
    'ce wica est trop récent pour lui, c’est le serveur qu’il faut mettre à jour',
  "it no longer accepts this machine's key suite; pair it again":
    'il n’accepte plus ce type de clé, connecte à nouveau cet ordinateur',
  "this machine's key does not match the one it holds; pair it again":
    'sa clé n’est pas celle qu’il connaît, connecte-le à nouveau',
  'This machine now proves itself with a key of the suite {{suite}}.':
    'Cet ordinateur utilise maintenant une clé de type {{suite}}.',
  'This machine keeps its key: the move to a new one failed ({{why}}).':
    'Cet ordinateur garde sa clé, parce que le passage à une nouvelle a échoué ({{why}}).',
  'the machine was not connected': 'il n’était pas connecté',
  'this wica cannot make keys of the new suite': 'ce wica ne sait pas créer ce nouveau type de clé',
  'the new key could not be kept': 'la nouvelle clé n’a pas pu être gardée',
  'the server refused the new key': 'le serveur a refusé la nouvelle clé',
  'state.json could not be written': 'state.json n’a pas pu être écrit',

  // What serves an editor
  'No sign-in to {{wica}} is kept here: run wica login {{wica}}.':
    'La ligne de commande n’est pas connectée à {{wica}} : lance wica login {{wica}}.',
  'The sign-in to {{wica}} is from an earlier version: run wica login {{wica}} again.':
    'La connexion à {{wica}} date d’une version plus ancienne : relance wica login {{wica}}.',
  "Wica's agents cannot use the editor's files and terminal: {{why}}.":
    'Tes Wicamarades ne peuvent pas utiliser les fichiers et le terminal de l’éditeur : {{why}}.',
  "Wica's agents cannot use the editor's files and terminal ({{why}}).":
    'Tes Wicamarades ne peuvent pas utiliser les fichiers et le terminal de l’éditeur ({{why}}).',
  'this computer is not connected to {{wica}} now. {{help}}':
    'cet ordinateur n’est pas connecté à {{wica}} en ce moment. {{help}}',
  'this computer is not paired with {{wica}}. {{help}}':
    'cet ordinateur n’est pas connecté à {{wica}}. {{help}}',
  'Wica could not be reached: check that the server runs and that this computer reaches it.':
    'Wica ne répond pas : vérifie que le serveur est allumé et que cet ordinateur a accès au réseau.',
  'The server answered with status {{status}}, which is not an answer of Wica: it may be down, or a proxy in front of it may not reach it.':
    'Le serveur a répondu avec le code {{status}}, et ce n’est pas une réponse de Wica : il est peut-être arrêté, ou un proxy placé devant lui ne le joint pas.',
  'Wica refused: {{why}}': 'Wica a refusé : {{why}}',
  'Wica refused ({{why}}).': 'Wica a refusé ({{why}}).',
  'The conversation cannot be followed: {{why}}.':
    'La suite de la conversation ne peut pas s’afficher : {{why}}.',
  'Wica did not open the stream in time': 'Wica a mis trop de temps à répondre',
  'Wica refused the stream': 'Wica a refusé de la montrer',
  'Wica stopped serving the stream': 'Wica a cessé de la montrer',
  'Could not record the session in {{path}}.':
    'Cette conversation n’a pas pu être notée dans {{path}} : l’éditeur ne la retrouvera pas la prochaine fois.',
  'Answer this one in Wica.': 'Réponds à celle-ci dans Wica.',
} as const

/** What an agent asks of this computer: how its line begins, and the same words in French. */
export const requests: readonly (readonly [RegExp, string])[] = [
  [/^write (\d+) characters to (.+)$/su, 'écrire $1 caractères dans $2'],
  [/^start the Local server (.+)$/su, 'démarrer le programme $1'],
  [
    /^pass on to Wica the tools that the program (.+) lends$/su,
    'transmettre à Wica les outils prêtés par le programme $1',
  ],
  // The folder is after the last ` in `, so that a command keeps every word of its own.
  [/^run "(.+)" in (.+)$/su, 'lancer "$1" dans $2'],
  [/^start "(.+)" in (.+)$/su, 'démarrer "$1" dans $2'],
  [/^read (.+)$/su, 'lire $1'],
  [/^list (.+)$/su, 'voir ce que contient $1'],
  [/^edit (.+)$/su, 'modifier $1'],
  [/^send (.+)$/su, 'envoyer $1'],
]
