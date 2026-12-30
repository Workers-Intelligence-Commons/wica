import type { settings as english } from '../en/settings.ts'
import type { Translated } from '../texts.ts'

export const settings: Translated<typeof english> = {
  appearance:
    'Ce que tu choisis ici te suit sur tous tes appareils. Tes Wicamarades peuvent aussi le changer, si tu leur demandes.',
  textSize: 'Taille du texte',
  usual: 'Normale',
  large: 'Grande',
  larger: 'Plus grande',
  largest: 'La plus grande',
  theme: 'Thème',
  asTheSystem: 'Comme le système',
  light: 'Clair',
  dark: 'Sombre',
  language: 'Langue',
  languageHint:
    'Tes Wicamarades te répondent dans la langue où tu leur écris, quel que soit ton choix.',

  save: 'Enregistrer',
  saved: 'C’est enregistré.',
  remove: 'Retirer',
  add: 'Ajouter',
  name: 'Nom',
  rename: 'Renommer',
  renameNamed: 'Renommer « {{name}} »',
  disconnect: 'Déconnecter',
  copied: 'Copié',
  emailAddress: 'Adresse e-mail',
  whoCanUse: 'Qui peut s’en servir',
  onlyYou: 'Toi seulement',
  membersOf: 'Les membres de {{name}}',
  wrongName: 'Écris un nom avec des lettres ou des chiffres.',
  removePlace: 'Retirer : {{name}}',
  signInAgain: 'Me reconnecter',
  createdOn: 'Créé le {{date}}',
  advanced: 'Avancé',

  profileTitle: 'Profil',
  appearanceTitle: 'Apparence',
  signInTitle: 'Connexion',
  wicamaradesTitle: 'Wicamarades',
  modelsTitle: 'Modèles',
  connectorsTitle: 'Connecteurs',
  skillsTitle: 'Compétences',
  machinesTitle: 'Machines',
  notificationsTitle: 'Notifications',
  permissionsTitle: 'Permissions',
  programsTitle: 'Programmes connectés',
  dataTitle: 'Tes données',
  membersTitle: 'Membres',
  usageLimitsTitle: 'Limites de dépenses',
  accountsTitle: 'Comptes',
  howPeopleSignIn: 'Comment on se connecte',
  organizationsTitle: 'Organisations',
  everyonesModels: 'Modèles pour tous',
  everyonesConnectors: 'Connecteurs pour tous',
  everyonesSkills: 'Compétences pour tous',
  everyonesPermissions: 'Permissions pour tous',
  emailTitle: 'E-mail',
  searchTitle: 'Recherche par le sens',
  filesTitle: 'Fichiers',
  subscriptionsTitle: 'Abonnements',
  registeredServices: 'Services enregistrés',
  limitsTitle: 'Limites',
  roleOwner: 'Propriétaire',
  roleAdmin: 'Admin',
  roleMember: 'Membre',
  roleViewer: 'Lecture seule',
  you: 'Toi',
  thisInstance: 'Cette instance de Wica',

  title: 'Réglages',
  version: 'Wica {{version}}',
  loading: 'Tes réglages arrivent',
  backToAll: 'Revenir à tous les réglages',
  organizationLoading: 'L’organisation arrive',
  noSection: 'Cette section n’existe pas',
  notYours: 'Cette section n’est pas pour toi. <a>Aller à « {{section}} »</a>.',
  wicaLoading: 'Les réglages de ce Wica arrivent',
  servicesToRegister: 'Services où t’enregistrer',
  otherLimits: 'Autres limites',
  aloneLimits:
    'Ce que tes Wicamarades peuvent faire d’eux-mêmes, et la taille maximale d’un fichier.',
  registered:
    'On ne peut se connecter à ces services qu’une fois ce Wica enregistré chez eux. Tu le fais une seule fois, sur leur site, puis tout le monde ici peut les connecter.',
  registeredAlone:
    'Tu ne peux te connecter à ces services qu’une fois ce Wica enregistré chez eux. Tu le fais une seule fois, sur leur site, puis tu peux les connecter.',

  sessionEnded: 'Ta connexion a pris fin. Reconnecte-toi pour continuer.',
  notNow: 'Wica n’a pas pu le faire pour l’instant. Réessaie dans un moment.',
  noLonger:
    'Tu ne peux plus changer ça. Si tu en as besoin, demande à un admin de {{organization}}.',

  notYourPassword: 'Ce n’est pas ton mot de passe.',
  noPasskeyUsed: 'Aucune clé d’accès n’a servi. Réessaie.',
  isItYou: 'C’est bien toi ?',
  isItYouWhy:
    'Tu es là depuis un moment. Avant de changer ce qui te permet d’entrer, Wica vérifie que c’est bien toi.',
  usePasskey: 'Utiliser ma clé d’accès',
  yourPassword: 'Ton mot de passe',
  goOn: 'Continuer',
  signInWithin: 'Reconnecte-toi, puis fais ce changement dans les 15 minutes.',

  limitWrong: 'Donne un montant de 0 ou plus, ou une part entre 0 et 100 %.',
  limitsOfOrganization:
    'Ce que {{name}} et chacun de ses membres peuvent dépenser au plus par mois avec les clés de {{name}}. Ce que quelqu’un paie avec sa propre clé ne compte pas ici. Un Wicamarade s’arrête quand une limite est atteinte, et reprend le premier du mois suivant.',
  limitsOfWica:
    'Ce que tout le monde réuni, et chaque compte, peuvent dépenser au plus par mois avec les clés de ce Wica. Ce que quelqu’un paie avec sa propre clé ne compte pas ici. Les limites repartent de zéro le premier de chaque mois.',
  limitsLoading: 'Les limites de dépenses de {{name}} arrivent',
  limitsLoadingHere: 'Les limites de dépenses de ce Wica arrivent',
  limitFor: 'Limite pour {{name}}',
  limitForHere: 'Limite pour ce Wica',
  limitsMembers: 'Membres',
  limitsAccounts: 'Comptes',
  limitAmount: 'Un montant',
  limitShare: 'Une part',
  limitNone: 'Aucune limite',
  dollarsPerMonth: 'Dollars américains par mois',
  percentOf: 'Pourcentage de la limite de {{name}}',
  percentOfWica: 'Pourcentage de la limite de ce Wica',
  percentOfLimit: 'Pourcentage de la limite',
  spent: '{{spent}} dépensés ce mois-ci',
  spentOf: '{{spent}} dépensés ce mois-ci, sur {{limit}}',

  matesExplained:
    'Chaque Wicamarade se sert de tout ce dont tu peux te servir, sauf d’une compétence écrite par quelqu’un d’autre, tant que tu n’as pas choisi pour lui ici, et te demande ton accord quand tu l’as décidé. Pour lui donner un outil, va dans sa pièce.',
  matesCrab:
    'Le crabe qui t’aide à installer Wica crée des Wicamarades avec toi. Ouvre ta conversation avec lui pour la relire, ou pour en demander d’autres.',
  talkToCrab: 'Parler au crabe',
  matesLoading: 'Tes Wicamarades arrivent',
  noMate: 'Pas encore de Wicamarade. Tu en crées un depuis l’accueil.',

  nameNotSaved: 'Ton nom n’est pas enregistré. Écris entre 1 et 100 caractères.',
  administers: 'Tu administres ce Wica.',
  nameAlone: 'Ton nom dans Wica.',
  nameSeen: 'Le nom que les autres voient sur ce Wica.',
  yourOrganizations: 'Tes organisations',
  signOut: 'Me déconnecter',
  usernameSaved: 'C’est enregistré. Tu es @{{username}}.',
  username: 'Nom d’utilisateur',
  usernameHint:
    'Ce qui permet aux autres de te trouver pour partager quelque chose. Ils ne voient jamais ton e-mail.',
  usernameSave: 'Enregistrer ce nom',

  waysLoading: 'Ta façon de te connecter arrive',
  waysSso:
    'Tu te connectes avec {{name}}. C’est là-bas que tu changes ton mot de passe et tes appareils, pas ici.',
  waysExplained:
    'Ce qui te permet d’entrer dans ce Wica. Gardes-en deux, pour pouvoir encore entrer si tu en perds un.',
  lettingInLoading: 'Ce qui te permet d’entrer arrive',
  unknownAccess: 'Quelque chose que tu ne connais pas',
  unknownAccessWhy:
    'Si quelqu’un d’autre a pu entrer dans ton compte, regarde ce qui y a accès et coupe cet accès.',
  seeAccess: 'Voir ce qui a accès',
  passkeySaved: 'Ta clé d’accès est enregistrée.',
  passkeys: 'Clés d’accès',
  passkeysExplained:
    'Avec une clé d’accès, tu entres depuis un appareil avec ton doigt, ton visage ou le code qui le déverrouille, en un geste et sans rien à retenir.',
  passkeyOn: 'Enregistrée le {{date}}',
  passkeyUsed: 'Enregistrée le {{date}}, utilisée la dernière fois le {{used}}',
  savePasskey: 'Créer une clé d’accès',
  saveAnotherPasskey: 'Créer une autre clé',
  passkeysNotHere:
    'Ce navigateur ne prend pas les clés d’accès. Ouvre Wica dans un autre pour en créer une.',
  passkeysNoAddress:
    'Les navigateurs n’acceptent les clés d’accès que d’un Wica qui a un nom et une adresse sécurisée, qui commence par https.',
  passkeyLeft: 'Aucune clé d’accès n’a été enregistrée. Réessaie quand tu veux.',
  removePasskey: 'Retirer une clé d’accès',
  removePasskeyAsk:
    'Retirer {{name}} ? Cette clé ne te permettra plus d’entrer. Retire-la aussi de ton appareil.',
  addressNone:
    'Confirme une adresse, et Wica pourra t’y envoyer un lien pour entrer si tu perds tout le reste.',
  addressKnown: 'Wica peut y envoyer un lien pour entrer, sur n’importe quel appareil.',
  change: 'Changer',
  yourAddress: 'Ton adresse e-mail',
  newAddress: 'Nouvelle adresse e-mail',
  addressSent:
    'Wica a envoyé un lien à {{address}}. Ouvre-le dans ce navigateur pour confirmer l’adresse. Il marche une seule fois, pendant 30 minutes.',
  confirmAddress: 'Confirmer cette adresse',
  sendAgain: 'Renvoyer le lien',
  passwordSet: 'Ton mot de passe est enregistré. Tes autres navigateurs sont déconnectés.',
  password: 'Mot de passe',
  passwordNone:
    'Tu n’as pas de mot de passe, et tu n’en as pas besoin tant qu’autre chose ici te permet d’entrer.',
  passwordWith: 'Tu l’écris avec {{address}}.',
  passwordAddress: 'L’adresse e-mail que tu écriras avec',
  newPassword: 'Nouveau mot de passe',
  savePassword: 'Enregistrer',
  choosePassword: 'Choisir un mot de passe',
  changePassword: 'Changer le mot de passe',
  removePassword: 'Retirer ton mot de passe',
  removePasswordAsk: 'Retirer ton mot de passe ? Il ne te permettra plus d’entrer.',

  anotherBrowser: 'Un autre navigateur',
  signedInOn: 'Connecté le {{date}}',
  accessPasskey: 'Clé d’accès enregistrée le {{date}}',
  accessPasskeyStays: 'Clé d’accès enregistrée le {{date}}, qui reste',
  accessKey: 'Programme avec une de tes clés d’API',
  accessProgram: 'Programme que tu as connecté',
  accessNotified: 'Reçoit tes notifications',
  othersEnded: 'Tout le reste est déconnecté.',
  stillAccess: 'Ce qui a encore accès',
  hasAccess: 'Ce qui a accès à ton compte',
  accessLoading: 'Ce qui a accès à ton compte arrive',
  accessNone: 'Rien d’autre n’a accès à ton compte, à part ce navigateur.',
  accessAfterChange:
    'Changer de mot de passe n’arrête rien de ce qui suit : tout a encore accès à ton compte. Si tu reconnais tout, garde tout.',
  accessBesides: 'En plus de ce navigateur, voici ce qui a accès à ton compte.',
  passkeysStay:
    'Tes clés d’accès restent, parce que rien d’autre ne te permet d’entrer. Retire celles que tu ne connais pas dans la liste de tes clés d’accès.',
  disconnectOthers: 'Déconnecter tout le reste',
  keepThem: 'Tout garder',

  programsExplained:
    'Ces programmes agissent pour toi dans Wica, par exemple un éditeur que tu as connecté ou un script avec une de tes clés. Déconnecte ceux dont tu ne te sers plus.',
  programsLoading: 'Tes programmes connectés arrivent',
  keysLoading: 'Tes clés d’API arrivent',
  noProgram: 'Aucun programme n’est connecté.',
  signedInAsYou: 'Connecté à ta place',
  usesKey: 'Utilise une clé d’API créée le {{date}}',
  revoke: 'Révoquer',
  disconnectProgram: 'Déconnecter un programme',
  disconnectProgramAsk:
    'Déconnecter « {{name}} » ? Il arrête tout de suite d’agir pour toi, jusqu’à ce que tu le reconnectes.',
  revokeKey: 'Révoquer une clé',
  revokeKeyAsk:
    'Révoquer la clé « {{name}} » ? Les programmes qui s’en servent s’arrêtent tout de suite, pour de bon.',
  worksUntil: 'Marche jusqu’au {{date}}',
  worksNoLonger: 'Ne marche plus depuis le {{date}}',
  withoutYou: 'Ce que {{name}} peut faire sans toi',

  reachAll: 'Tout ce que tu peux faire',
  reachMates: 'Tes Wicamarades seulement',
  createKey: 'Créer une clé',
  createKeyWhy:
    'Une clé permet à un script ou à une autre application d’utiliser Wica à ta place. Toute personne qui a la clé le peut aussi, alors garde-la secrète.',
  keyNameHint: 'Pour reconnaître cette clé, par exemple le script qui s’en sert.',
  keyReach: 'Ce qu’elle peut faire',
  newKey: 'Ta nouvelle clé',
  copyKeyNow: 'Copie cette clé maintenant. Wica ne la montrera plus.',
  copy: 'Copier',
  copiedIt: 'Je l’ai copiée',

  unasked:
    'Peut-il envoyer des messages à tes Wicamarades et régler des minuteurs sans te demander à chaque fois ?',
  unaskedHint: 'Tu pourras le changer plus tard dans les réglages, sous « Programmes connectés ».',
  unaskedAsk: 'Me demander à chaque fois',
  unaskedAllow: 'Sans demander',
  yours:
    'Choisis ce que tes Wicamarades font sans toi. « Non » refuse, « Demander » attend ton accord à chaque fois, et « YOLO » fonce. Un Wicamarade peut avoir ses propres réponses, dans ses réglages.',
  ofWica:
    'Choisis ce que chaque Wicamarade de ce Wica fait sans demander. Les organisations et les personnes peuvent être plus strictes que ce que tu règles ici, jamais plus larges.',
  ofOrganization:
    'Choisis ce que les Wicamarades qui travaillent pour cette organisation font sans demander. Ses membres peuvent être plus stricts que ce que tu règles ici, jamais plus larges.',
  ofMate:
    'Choisis ce que {{name}} fait sans toi. Ce que tu laisses « comme au-dessus » suit ce que tu as choisi pour tous tes Wicamarades.',
  ofProgram:
    'Choisis ce que {{name}} fait sans te demander. Le YOLO de tes Wicamarades ne compte pas pour un programme.',
  yoloTitle: 'Activer YOLO ?',
  yoloWhat:
    'Avec YOLO, personne ne te demande avant. Ce que tu as choisi se fait tout de suite, en ton nom : un message part, un fichier change, un achat est fait. Tu le vois après coup dans la conversation.',
  yoloStill:
    'Seul ce qui efface pour toujours te demande encore ton accord : un compte, une conversation, une chose sur une étagère ou une compétence. Tu peux enlever YOLO quand tu veux. Wica ne le dit qu’une fois.',
  yoloOn: 'Activer YOLO',
  permissionsLoading: 'Les permissions arrivent',
  everything: 'Tout',
  services: 'Services',
  permissionMachines: 'Machines',
  inWica: 'Ce qu’ils font dans Wica, point par point',
  gone: 'Disparu depuis',
  oneByOne: '{{name}}, point par point',
  proposes:
    'Un Wicamarade ne change jamais une permission de lui-même. Il te propose le changement, et tu acceptes ou tu refuses.',
  findAction: 'Chercher une action',
  findActionHint: 'Par exemple : message, compétence, clé.',
  noAction: 'Rien ne contient ces mots.',
  alwaysAsks: 'Ça efface pour toujours, donc ça te demande toujours.',
  showAll: 'Tout voir ({{all}})',

  no: 'Non',
  ask: 'Demander',
  yolo: 'YOLO',
  fromWica: 'selon ce Wica',
  fromNamed: 'selon {{name}}',
  fromOrganization: 'selon l’organisation',
  fromOwner: 'selon son propriétaire',
  fromMates: 'comme tous tes Wicamarades',
  fromEverything: 'selon « Tout »',
  fromItsLine: 'selon sa propre ligne',
  fromMachine: 'selon la machine',
  fromService: 'selon le service',
  byDefault: 'par défaut',
  readFreely: 'lire librement, Demander avant de changer',
  ownFreely: 'YOLO sur ses affaires, Demander sur les tiennes',
  held: '{{answer}}, {{from}}',
  defaultIs: 'Par défaut : {{held}}',
  aboveIs: 'Comme au-dessus : {{held}}',
  staysOn: 'Ça reste sur {{held}} : personne ne peut l’élargir ici.',
  stricter_one: 'Une réponse plus bas est plus stricte que YOLO, et compte encore.',
  stricter_other: '{{count}} réponses plus bas sont plus strictes que YOLO, et comptent encore.',
  removeStricter_one: 'Retirer cette réponse',
  removeStricter_other: 'Retirer ces {{count}} réponses',

  accountsExplained: 'Tous les comptes de ce Wica, et qui peut en créer un.',
  accounts: 'Comptes',
  accountsLoading: 'Les comptes de ce Wica arrivent',
  notThrough: 'Doit encore se connecter avec {{sso}}',
  adminUntil: 'Administre ce Wica jusqu’au {{date}}',
  notAdminUntil: 'N’administre pas ce Wica jusqu’au {{date}}',
  administrator: 'Administration',
  noAccessSince: 'N’a plus accès depuis le {{date}}',
  removeAdmin: 'Retirer l’administration',
  makeAdmin: 'Donner l’administration',
  giveBack: 'Redonner l’accès',
  linkToSso: 'Relier au SSO',
  letThemIn: 'Faire entrer',
  removeAdminTitle: 'Retirer l’administration',
  makeAdminTitle: 'Donner l’administration',
  makeAdminAsk:
    'Donner l’administration à {{name}} ? Cette personne pourra alors gérer tous les comptes, les organisations et les réglages de ce Wica.',
  stopAdminAsk: 'Ne plus administrer ce Wica ? Tu perds l’accès à ces réglages.',
  removeAdminAsk:
    'Retirer l’administration à {{name}} ? Cette personne perd l’accès aux réglages de ce Wica.',
  giveBackAsk:
    'Redonner à {{name}} l’accès à ce Wica ? Cette personne retrouve tout ce qu’elle avait. Si elle n’a aucun moyen de se connecter, crée-lui un lien avec « Faire entrer ».',
  asking: 'Demandes de compte',
  askedOn: 'Demandé le {{date}}',
  accept: 'Accepter',
  refuse: 'Refuser',
  turnedAway:
    'Wica envoie un nombre limité d’e-mails par heure aux nouvelles personnes, et le {{date}} il y a eu plus de demandes. Si tu n’attends pas autant de monde, désactive plus bas la création de compte par n’importe qui, et invite les personnes que tu veux : leurs e-mails partent toujours. Sinon, ça se règle tout seul.',
  late: '{{name}} doit encore se connecter avec {{sso}}.',
  latePeople: '{{people}} personnes doivent encore se connecter avec {{sso}}.',
  lateUntil: '{{name}} doit encore se connecter avec {{sso}}, au plus tard le {{date}}.',
  latePeopleUntil:
    '{{people}} personnes doivent encore se connecter avec {{sso}}, au plus tard le {{date}}.',
  nobodyLoses:
    'Personne ne perd son accès avant qu’une personne qui administre ce Wica soit entrée par là. Fais-le en premier, pour voir si ça marche.',
  afterThatDay:
    'Après ce jour, leurs navigateurs, clés, programmes et minuteurs s’arrêtent jusqu’à ce que ce soit fait. Rien n’est effacé.',
  lost_one:
    '{{sso}} ne trouve pas le compte de {{names}} par une adresse confirmée des deux côtés. Donne un lien à cette personne : ouvert une fois, il relie son compte à {{sso}}.',
  lost_other:
    '{{sso}} ne trouve pas les comptes de {{names}} par une adresse confirmée des deux côtés. Donne un lien à chaque personne : ouvert une fois, il relie son compte à {{sso}}.',
  beforeMove: 'Avant que ce Wica passe aux comptes d’une entreprise : {{people}} à préparer',
  noAddressYou: 'Tu n’as pas d’adresse confirmée.',
  noAddressYouAnd: '{{names}}, vous n’avez pas d’adresse confirmée.',
  noAddress_one: '{{names}} n’a pas d’adresse confirmée.',
  noAddress_other: '{{names}} n’ont pas d’adresse confirmée.',
  noAddressWhy:
    'Un SSO retrouve le compte de quelqu’un par cette adresse, donc il faut d’abord la confirmer, dans les réglages sous « Profil », une fois que ce Wica envoie des e-mails. Après le passage, un lien que tu crées ici relie aussi un compte au SSO.',
  letInAgain: 'Faire entrer {{name}} à nouveau',
  tieTo: 'Relier un compte à {{sso}}',
  letInWhy:
    'Pour quelqu’un qui a perdu son mot de passe ou son appareil : un lien qui le fait entrer, une seule fois, dans la journée. La personne qui l’ouvre entre à la place de {{name}}, alors ne le donne à personne d’autre.',
  tieOwnWhy:
    'Pour toi, quand {{sso}} ne trouve pas ton compte : un lien qui mène à {{sso}}, une seule fois, dans la journée. La personne qui l’ouvre et se connecte là-bas a ensuite le compte de {{name}}, alors garde-le pour toi.',
  tieWhy:
    'Pour {{name}}, quand {{sso}} ne trouve pas son compte : un lien qui mène à {{sso}}, une seule fois, dans la journée. La personne qui l’ouvre et se connecte là-bas a ensuite le compte de {{name}}, alors ne le donne à personne d’autre.',
  makeLink: 'Créer le lien',
  copyLinkOwn: 'Copie ce lien maintenant et ouvre-le dans ce navigateur. Wica ne le montrera plus.',
  copyLinkFor: 'Copie ce lien maintenant et donne-le à {{name}}. Wica ne le montrera plus.',
  copyLink: 'Copier le lien',

  signUpLoading: 'Qui peut créer un compte arrive',
  whoMayJoin: 'Qui peut créer un compte',
  ssoJoins: 'Toute personne connectée par ton SSO peut avoir un compte',
  anyoneJoins: 'N’importe qui peut créer un compte sur ce Wica',
  ssoJoinsHint:
    'Convient au SSO de ton entreprise. Désactive-le si n’importe qui peut s’y créer un compte.',
  anyoneJoinsHint:
    'Toute personne qui trouve l’adresse de ce Wica peut entrer et se servir de ses modèles.',
  invitedJoin:
    'Seules les adresses que tu invites plus bas, et les invités que tu acceptes, peuvent créer un compte, une seule fois.',
  inviteAddress: 'Inviter une adresse e-mail',
  invite: 'Inviter',
  invitedOn: 'Invitation envoyée le {{date}}',
  withdraw: 'Annuler l’invitation',
  nobodyInvited: 'Aucune invitation en attente.',

  viewerMay: 'Tu peux lire ce que {{organization}} partage avec ses membres.',
  memberMay:
    'Tu peux parler aux Wicamarades de {{organization}} et te servir de ses modèles, machines, connecteurs et compétences.',
  adminMay: 'Tu peux aussi les gérer, avec les membres et les limites de dépenses.',
  ownerMay: 'Tu peux aussi nommer et retirer des propriétaires.',
  lastOwner: 'Il faut au moins un propriétaire dans {{name}}. Nomme d’abord quelqu’un d’autre.',
  ownersOnly: 'Il faut être propriétaire pour nommer ou retirer un propriétaire.',
  managedAsAdmin: 'Tu gères {{name}} parce que tu administres ce Wica.',
  yourRole: 'Ton rôle : {{role}}.',
  membersLoading: 'Les membres de {{name}} arrivent',
  memberYou: '{{name}} (toi)',
  roleUntil: '{{role}} jusqu’au {{date}}',
  roleOf: 'Rôle de {{name}}',
  notMemberUntil: 'Hors de l’organisation jusqu’au {{date}}',
  leaveOrganization: 'Quitter cette organisation',
  removeMember: 'Retirer un membre',
  removeMemberAsk:
    'Retirer {{name}} de {{organization}} ? Cette personne perd l’accès à ce que {{organization}} partage.',
  changeOwnRole: 'Changer ton propre rôle',
  changeMyRole: 'Changer mon rôle',
  becomeAsk:
    'Prendre le rôle « {{role}} » dans {{name}} ? Tu ne pourras peut-être pas revenir en arrière sans l’aide de quelqu’un.',
  leave: 'Quitter',
  leaveAsk:
    'Quitter {{name}} ? Tu perds l’accès à ce que l’organisation partage, jusqu’à ce qu’un admin t’ajoute à nouveau.',
  addressUnconfirmed:
    'Aucun compte de ce Wica n’a confirmé cette adresse. Choisis la personne dans la liste plus bas.',
  addMember: 'Ajouter un membre',
  memberNoEmail:
    'Ce Wica n’envoie pas d’e-mail, donc les nouveaux comptes ne confirment pas d’adresse. Choisis la personne dans la liste plus bas.',
  memberAddress:
    'Une adresse que la personne a confirmée sur son compte. Il lui faut d’abord un compte sur ce Wica.',
  role: 'Rôle',
  candidatesLoading: 'Les comptes arrivent',
  allMembers: 'Tout le monde sur ce Wica est déjà membre.',
  addNamed: 'Ajouter {{name}}',

  idWrong: 'Écris un identifiant avec des lettres ou des chiffres.',
  idReserved: 'Les adresses de Wica utilisent déjà ce mot. Choisis un autre identifiant.',
  idTaken: 'Une organisation utilise déjà cet identifiant.',
  idLetters: 'Utilise des minuscules, des chiffres et des tirets.',
  organizationsLoading: 'Les organisations de ce Wica arrivent',
  noOrganization: 'Pas encore d’organisation.',
  organizationCreated: 'Créée le {{date}}',
  newOrganization: 'Nouvelle organisation',
  identifier: 'Identifiant',
  identifierHint:
    'Des minuscules, des chiffres et des tirets, utilisés dans les adresses. Il ne pourra plus changer. Si tu le laisses vide, il vient du nom.',
  create: 'Créer',
  becomeOwner: 'Tu en deviens propriétaire.',

  download: 'Télécharger',
  downloadWhat:
    'Tout ce que contient ton compte, dans un fichier ZIP. Il ne contient ni clé ni mot de passe.',
  whatIsIn: 'Ce qu’il contient',
  whatIsInIt:
    'Ton compte, tes conversations avec leurs messages et leurs fichiers, tes compétences, connecteurs, permissions et réglages.',
  downloadMine: 'Télécharger mes données',
  yourFiles: 'Place pour tes fichiers',
  yourFilesLoading: 'La place que prennent tes fichiers arrive',
  filesTake:
    'Tes fichiers prennent {{used}} Mo sur les {{most}} Mo que ce Wica garde pour chaque personne.',
  filesRoom:
    'Pour faire de la place, efface pour de bon des conversations ou des fichiers de tes étagères dont tu n’as plus besoin. Ce qui est dans la corbeille compte encore.',
  accepted: 'Textes que tu as acceptés',
  acceptedLoading: 'Les textes que tu as acceptés arrivent',
  textVersion: 'Version {{version}}',
  acceptedOn: 'Accepté le {{date}}',
  notDeleted: 'Ton compte n’est pas supprimé, et rien n’est effacé. Réessaie.',
  deleteAccount: 'Supprimer ton compte',
  deleteWhat:
    'Tout ce que contient ton compte est effacé, et tu ne pourras pas revenir en arrière.',
  whatIsErased: 'Ce qui est effacé',
  whatIsErasedIt: 'Tes conversations, Wicamarades, compétences, connecteurs et clés.',
  openAgain: 'Rouvre d’abord Wica comme tu l’as lancé, puis reviens ici dans les 5 minutes.',
  whyAndHow: 'Pourquoi, et comment',
  whyOpenAgain:
    'Ça empêche quelqu’un d’autre sur cet ordinateur de supprimer ton compte. Ferme cette fenêtre, puis ouvre Wica depuis son icône près de l’horloge, ou comme n’importe quelle application.',
  signInFirst: 'Reconnecte-toi d’abord, puis supprime ton compte dans les 5 minutes.',
  deleteMine: 'Supprimer mon compte',
  deleteAsk_one:
    'Supprimer ton compte et effacer {{count}} conversation ? Tu ne pourras pas revenir en arrière.',
  deleteAsk_other:
    'Supprimer ton compte et effacer {{count}} conversations ? Tu ne pourras pas revenir en arrière.',

  skillsYours:
    'Une compétence apprend à tes Wicamarades à faire un type de tâche. Ils la lisent quand une tâche correspond à sa description.',
  skillsOrganization: 'Les compétences dont les Wicamarades de tous les membres peuvent se servir.',
  skillsWica: 'Les compétences dont tous les Wicamarades de ce Wica peuvent se servir.',
  skillsLoading: 'Tes compétences arrivent',
  skillsLoadingOf: 'Les compétences de {{name}} arrivent',
  skillsLoadingHere: 'Les compétences de ce Wica arrivent',
  noSkill:
    'Pas encore de compétence. Écris-en une, ou demande à un Wicamarade de l’écrire pour toi : il te demande avant de l’enregistrer.',
  noSkillShared: '{{organization}} ne partage pas encore de compétence.',
  yoursAlone: 'À toi',
  skillFrom: 'De {{who}}',
  skillWaits:
    'Elle attend : aucun de tes Wicamarades ne s’en sert tant que tu ne l’as pas lue et donnée à l’un d’eux.',
  skillGivenTo: 'Tu l’as donnée à : {{names}}.',
  skillNewText:
    'Elle a un nouveau texte, qui attend que tu l’aies lu et accepté. Continuent avec celui que tu as accepté : {{names}}.',
  chooseWho: 'Choisir qui s’en sert',
  readNewText: 'Lire le nouveau texte',
  edit: 'Modifier',
  newSkill: 'Nouvelle compétence',
  removeSkill: 'Retirer une compétence',
  removeSkillAsk:
    'Retirer la compétence « {{name}} » ? Tes Wicamarades ne pourront plus s’en servir.',
  whenWrong: 'Dis quand s’en servir, en 1024 caractères au plus.',
  skillTaken: 'Tu as déjà une compétence qui s’appelle « {{name}} ».',
  editSkill: 'Modifier {{name}}',
  skillNameHint:
    'Des minuscules, des chiffres et des tirets, par exemple rapport-hebdo. Un espace devient un tiret.',
  when: 'Quand s’en servir',
  whenHint:
    'Tes Wicamarades lisent ce texte pour savoir quand s’en servir. 1024 caractères au plus.',
  instructions: 'Consignes',
  inMarkdown: 'En Markdown.',
  saveSkill: 'Enregistrer la compétence',

  passesAll: 'Tout',
  passesNormal: 'Normales et urgentes',
  passesUrgent: 'Urgentes seulement',
  emailTo: 'E-mail à {{address}}',
  ntfyTo: 'Sujet ntfy {{topic}} sur {{server}}',
  placeConfirmed: '{{address}} est confirmée.',
  placeExpired: 'Ce lien a expiré ou a déjà servi. Ajoute l’adresse à nouveau.',
  notificationsExplained:
    'Là où Wica te prévient qu’un Wicamarade a besoin de toi ou a du nouveau.',
  notificationsLoading: 'Tes notifications arrivent',
  sendsNone: 'Ce Wica n’envoie pas de notifications.',
  otherPlaces: 'Autres endroits',
  noneYet: 'Wica ne t’envoie pas encore de notifications.',
  placeWaits: 'En attente : ouvre le lien envoyé à {{address}}.',
  removeAPlace: 'Retirer un endroit',
  removePlaceAsk: 'Retirer « {{name}} » ? Wica arrête d’y envoyer des notifications.',
  testSent: 'Envoyé à : {{places}}. Ça s’affiche dans un instant.',
  testMissed:
    'Pas reçu par : {{places}}. Réactive les notifications là-bas, ou réessaie plus tard.',
  sendTest: 'M’envoyer un test',
  addPlace: 'Ajouter un endroit',
  where: 'Où',
  channelEmail: 'E-mail',
  server: 'Serveur',
  topic: 'Sujet',
  which: 'Quelles notifications',
  hourWrong: 'Écris chaque heure comme 22:00.',
  quietHours: 'Heures calmes',
  holdBack: 'Retenir les notifications la nuit',
  from: 'De',
  to: 'À',
  letThrough: 'Laisser quand même passer',
  passesNothing: 'Rien',

  insecure:
    'Les navigateurs n’affichent des notifications que depuis une adresse sécurisée, et celle-ci commence par http. Ouvre Wica à une adresse qui commence par https, ou passe par l’e-mail ou ntfy plus bas.',
  applePhone:
    'Sur un iPhone ou un iPad, seul Wica posé sur l’écran d’accueil montre des notifications. Dans Safari, appuie sur Partager, puis sur « Sur l’écran d’accueil », et ouvre Wica depuis là. Ou passe par l’e-mail ou ntfy plus bas.',
  unsupported:
    'Ce navigateur ne peut pas afficher de notifications, ou une fenêtre privée l’en empêche. Ouvre Wica dans Firefox, Chrome, Edge ou Safari sur un ordinateur, ou passe par l’e-mail ou ntfy plus bas.',
  unconnected:
    'Cet ordinateur n’est pas encore connecté à ce Wica. Connecte-le dans les réglages de l’application, puis reviens ici.',
  blocked:
    'Ce navigateur bloque les notifications de Wica. Appuie sur l’icône à côté de l’adresse en haut du navigateur, autorise les notifications pour ce site, puis reviens ici.',
  unanswered:
    'Ton navigateur n’a reçu ni oui ni non. Appuie encore sur le bouton, puis choisis « Autoriser ». S’il ne demande rien, appuie sur l’icône à côté de l’adresse en haut du navigateur et autorise les notifications.',
  unreached:
    'Ce navigateur n’a pas pu joindre le service qui transporte ses notifications. Vérifie ta connexion et réessaie. Dans Brave, active d’abord « Utiliser les services Google pour la messagerie push » dans ses réglages de confidentialité.',
  yourDevices: 'Tes appareils',
  notifyWhy:
    'Wica peut te prévenir ici quand un Wicamarade a besoin de toi ou a quelque chose à te dire, même quand sa page est fermée. La notification montre qui, jamais ce qui a été dit.',
  browserAsks: 'Ton navigateur te demandera de l’autoriser.',
  notifyHere: 'Me prévenir ici',
  thisDevice: 'Cet appareil',
  addedOn: 'Ajouté le {{date}}',

  knownTitle: 'Ce que savent tes Wicamarades',
  knownExplained:
    'Tes Wicamarades notent ce dont ils doivent se souvenir, sur toi et sur ton travail. Tout est ici. Tu peux corriger un passage, ou le faire oublier tout de suite.',
  knownPast:
    '« Oublier » retire un passage des notes, pas de tes anciennes conversations : un Wicamarade peut encore l’y retrouver. Une conversation déjà ouverte peut aussi l’avoir encore.',
  knownLoading: 'Ce que savent tes Wicamarades arrive',
  knownNoteLoading: 'La note arrive',
  knownNothing: 'Tes Wicamarades n’ont encore rien noté.',
  knownBy_one: '{{who}}, {{count}} note',
  knownBy_other: '{{who}}, {{count}} notes',
  knownByAll: 'Tous tes Wicamarades',
  knownByAllWhat: 'Chacun de tes Wicamarades peut lire ces notes.',
  knownWithout: 'Pas encore de notes : {{names}}.',
  knownInstructions: 'Qui il est et comment il se comporte',
  knownEmpty: 'Cette note est vide.',
  knownRest: 'Montrer la suite',
  knownRestOf: 'Montrer la suite : {{name}}',
  knownChanged:
    'Cette note a changé depuis que tu l’as ouverte, donc rien n’a été effacé ni corrigé. La voici comme elle est maintenant.',
  knownUnsaved: 'Ta correction n’est pas enregistrée, car son passage a changé. Tu avais écrit :',
  knownLost:
    'La note a changé depuis, donc ce passage oublié ne peut plus revenir à sa place. Il disait :',
  forget: 'Oublier',
  forgetThis: 'Oublier : {{words}}',
  forgetWith_one: 'Oublier, avec le passage en dessous : {{words}}',
  forgetWith_other: 'Oublier, avec les {{count}} passages en dessous : {{words}}',
  forgetUnder_one: '« Oublier » emporte aussi celui en dessous',
  forgetUnder_other: '« Oublier » emporte aussi les {{count}} en dessous',
  forgotten: 'Oublié',
  undoForget: 'Annuler',
  undoForgetThis: 'Annuler, remettre : {{words}}',
  correct: 'Corriger',
  correctThis: 'Corriger : {{words}}',
  correctWords: 'Ce passage',
}
