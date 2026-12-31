import type { instance as english } from '../en/instance.ts'
import type { Translated } from '../texts.ts'

export const instance: Translated<typeof english> = {
  save: 'Enregistrer',
  saved: 'C’est enregistré.',
  change: 'Modifier',
  remove: 'Retirer',
  copy: 'Copier',
  setUp: 'Régler',
  advanced: 'Réglages avancés',
  notWorking: 'Ça ne marche pas',
  changeIt: 'Modifier',
  at: 'À l’adresse {{address}}.',
  address: 'Adresse',
  apiKey: 'Clé d’API, s’il en faut une',
  giveServiceAddress: 'Donne l’adresse du service.',
  giveModelName: 'Donne le nom du modèle.',
  secretKept: 'Il y en a déjà un d’enregistré. Laisse ce champ vide pour le garder.',
  secretLost: 'Wica n’arrive plus à lire ce qui était enregistré. Donne-le à nouveau.',
  secretNew: 'Wica le chiffre et ne le montre plus jamais.',

  clientMissing: 'Déclare ce Wica là-bas pour proposer {{names}}.',
  clientOffers: 'Permet de proposer {{names}}.',
  clientLost:
    'Wica n’arrive plus à lire le secret du client. Donne-le à nouveau pour proposer {{names}}.',
  setUpNamed: 'Régler {{name}}',
  changeNamed: 'Modifier {{name}}',
  removeNamed: 'Retirer {{name}}',
  removeRegistration: 'Retirer la déclaration',
  removeClientAsk:
    'Retirer la déclaration de ce Wica chez {{name}} ? Les comptes que les gens ont connectés grâce à elle ne marcheront plus tant qu’elle n’est pas revenue.',
  giveClientId: 'Donne l’identifiant du client.',
  giveClientSecret: 'Donne le secret du client.',
  clientSaved: 'On peut maintenant connecter {{names}}.',
  registerWith: 'Déclarer ce Wica chez {{name}}',
  registerHow:
    'Sur le site {{name}}, crée une application OAuth pour ce Wica. Quand on te demande l’adresse de retour, donne celle-ci :',
  addressCopied: 'L’adresse est copiée.',
  copyAddress: 'Copier l’adresse',
  openSite: 'Ouvrir le site {{name}}',
  clientId: 'Identifiant du client (client ID)',
  clientIdHint: '{{name}} le donne avec le secret.',
  clientSecret: 'Secret du client (client secret)',

  tlsFromStart: 'TLS dès le début',
  noEncryption: 'Aucun',
  emailMeanwhile: 'En attendant, aucun email ne part de ce Wica.',
  emailForSeveral:
    'Avec sa propre adresse email, ce Wica envoie les liens qui font entrer les gens, et écrit à ceux qui ont demandé à être prévenus par email.',
  emailForOne: 'Avec une adresse d’envoi, Wica peut t’écrire quand un Wicamarade a besoin de toi.',
  emailNowhere:
    'Là où ce Wica tourne, rien ne peut encore envoyer d’email. Sur Cloudflare, ajoute l’envoi d’emails (email binding) à sa configuration, puis reviens ici.',
  sentByPlatform: 'Envoyés par le service d’emails de l’endroit où ce Wica tourne.',
  sentBy: 'Envoyés par {{host}}.',
  sentByAs: 'Envoyés par {{host}}, avec le compte {{user}}.',
  stopEmails: 'Ne plus envoyer d’emails',
  stopSending: 'Ne plus envoyer',
  stopEmailsSeveralAsk:
    'Ne plus envoyer d’emails ? Les liens qui font entrer les gens et les notifications par email s’arrêtent tout de suite. Avec une clé d’accès ou un mot de passe, on entre toujours. Pour les autres, tu crées un lien à la main dans « Comptes ».',
  stopEmailsOneAsk: 'Ne plus envoyer d’emails ? Wica ne t’écrira plus par email.',
  emailForm: 'Comment ce Wica envoie ses emails',
  emailSaved: 'Wica envoie des emails à partir de maintenant.',
  giveFrom: 'Donne l’adresse d’où partent les emails.',
  giveHost: 'Donne le nom du serveur d’emails.',
  from: 'Les emails partent de',
  fromHint: 'Une adresse, ou un nom et une adresse : Wica <wica@example.org>.',
  host: 'Serveur d’emails',
  hostHint: 'Ton fournisseur d’emails l’appelle le serveur SMTP, par exemple smtp.example.org.',
  user: 'Compte sur ce serveur',
  userHint: 'C’est souvent l’adresse email elle-même. Laisse vide si le serveur n’en demande pas.',
  userPassword: 'Mot de passe de ce compte',
  encryption: 'Chiffrement',
  encryptionHint:
    'La plupart des serveurs utilisent STARTTLS. Ne choisis « Aucun » que pour un serveur de ton propre réseau.',
  port: 'Port',
  emailChangesSignIn:
    'Une fois que les emails partent, on entre avec un lien envoyé à son adresse, et les nouveaux comptes se créent comme ça. Un mot de passe déjà choisi marche toujours.',
  giveTrialAddress: 'Donne l’adresse qui doit recevoir l’email.',
  trialSent: 'Envoyé à {{address}}. S’il n’arrive pas, regarde dans les indésirables.',
  trialTitle: 'Voir un email arriver',
  trialTo: 'Envoyer un email d’essai à',
  sendTrial: 'Envoyer un essai',

  placeHere: 'Là où ce Wica tourne',
  placeBucket: 'Le bucket {{bucket}}',
  keptHere: 'Les fichiers sont maintenant gardés là où ce Wica tourne.',
  keptBucket: 'Les fichiers sont maintenant gardés dans le bucket {{bucket}}.',
  filesOtherServer:
    'Aucun fichier n’est perdu, mais quand on passe par ce serveur, Wica dit que les fichiers ne sont pas là.',
  filesMeanwhileHere:
    'En attendant, on ne peut ni ouvrir ni ajouter de fichier. Aucun n’est perdu.',
  filesMeanwhileBucket:
    'En attendant, on ne peut ni ouvrir ni ajouter de fichier. Si le service est peut-être juste en panne, attends : tous les fichiers reviennent dès qu’il remarche.',
  leaveForGood: 'Le quitter pour de bon',
  notMoved: 'Rien n’a été déplacé',
  filesAbout:
    'Les fichiers que les gens et les Wicamarades ajoutent sont gardés là où ce Wica tourne, sauf si tu choisis un service S3. Beaucoup d’hébergeurs en proposent un, et il y a plus de place.',
  nothingToSet: 'Rien à régler.',
  atRegion: 'À l’adresse {{address}}, région {{region}}.',
  useS3: 'Utiliser un service S3',
  keepHereAgain: 'Les ramener ici',
  lostWith_one:
    '{{count}} fichier a été perdu avec le bucket {{bucket}}, que ce Wica a quitté. Si ce service remarche, utilise-le à nouveau ici : Wica retrouvera le fichier.',
  lostWith_other:
    '{{count}} fichiers ont été perdus avec le bucket {{bucket}}, que ce Wica a quitté. Si ce service remarche, utilise-le à nouveau ici : Wica retrouvera les fichiers.',
  largestFile: 'Le plus gros fichier',
  leaveService: 'Quitter ce service',
  leaveIt: 'Le quitter',
  loseFiles_one: 'Perdre {{count}} fichier',
  loseFiles_other: 'Perdre {{count}} fichiers',
  waitInstead: 'Attends plutôt, si le bucket {{bucket}} est peut-être juste en panne.',
  noneOnlyThere: 'Aucun fichier n’est seulement là-bas, donc aucun n’est perdu.',
  onlyThere_one:
    '{{count}} fichier n’est que là-bas. Si tu quittes ce service, il est perdu, et il ne pourra revenir que si le service revient.',
  onlyThere_other:
    '{{count}} fichiers ne sont que là-bas. Si tu quittes ce service, ils sont perdus, et ils ne pourront revenir que si le service revient.',
  newFilesHere: 'Les nouveaux fichiers seront ensuite gardés là où ce Wica tourne.',
  newFilesBucket: 'Les nouveaux fichiers seront ensuite gardés dans le bucket {{bucket}}.',
  keepHere: 'Garder les fichiers ici',
  copyBack: 'Les recopier ici',
  copyBackAsk:
    'Recopier tous les fichiers du bucket {{bucket}} là où ce Wica tourne, puis ne plus utiliser le bucket ? Vérifie d’abord qu’il y a assez de place.',
  personFilesTitle: 'Tous les fichiers d’une personne',
  personFiles: 'Mégaoctets pour tous les fichiers d’une personne',
  personFilesHint:
    'Laisse vide pour ne pas mettre de limite. Au-delà, un nouveau fichier est refusé et Wica explique pourquoi. Rien de ce que la personne a déjà n’est effacé.',
  fileSize: 'Mégaoctets pour un fichier',
  fileSizeHint: 'Un fichier plus gros est refusé, et Wica explique pourquoi. 4000 au maximum.',

  triesAgain: 'Wica réessaie tout seul.',
  checkingFiles: 'Wica vérifie qu’aucun fichier n’est oublié',
  copied_one: '{{copied}} sur {{count}} fichier copié',
  copied_other: '{{copied}} sur {{count}} fichiers copiés',
  movesWithout_one:
    'Wica change d’endroit dans un instant, sans {{count}} fichier qu’il ne trouve pas.',
  movesWithout_other:
    'Wica change d’endroit dans un instant, sans {{count}} fichiers qu’il ne trouve pas.',
  notFound_one: '{{count}} fichier introuvable',
  notFound_other: '{{count}} fichiers introuvables',
  lookedHere_one:
    'Wica a cherché là où il tourne et ne l’a pas trouvé, alors il attend. Démarre le serveur qui a ce fichier, ou remets le fichier à sa place : Wica cherche à nouveau tout seul. Tu peux aussi continuer sans lui.',
  lookedHere_other:
    'Wica a cherché là où il tourne et ne les a pas trouvés, alors il attend. Démarre le serveur qui a ces fichiers, ou remets les fichiers à leur place : Wica cherche à nouveau tout seul. Tu peux aussi continuer sans eux.',
  lookedBucket_one:
    'Wica a cherché dans le bucket {{bucket}} et ne l’a pas trouvé, alors il attend. Démarre le serveur qui a ce fichier, ou remets le fichier à sa place : Wica cherche à nouveau tout seul. Tu peux aussi continuer sans lui.',
  lookedBucket_other:
    'Wica a cherché dans le bucket {{bucket}} et ne les a pas trouvés, alors il attend. Démarre le serveur qui a ces fichiers, ou remets les fichiers à leur place : Wica cherche à nouveau tout seul. Tu peux aussi continuer sans eux.',
  copyingHere:
    'Wica copie les fichiers là où il tourne, et changera d’endroit une minute après le dernier. En attendant, tous les fichiers s’ouvrent encore, et tu peux quitter cette page.',
  copyingBucket:
    'Wica copie les fichiers dans le bucket {{bucket}}, et changera d’endroit une minute après le dernier. En attendant, tous les fichiers s’ouvrent encore, et tu peux quitter cette page.',
  emptying: 'Wica vide l’ancien endroit',
  stillToFind_one: 'Encore {{count}} fichier à retrouver',
  stillToFind_other: 'Encore {{count}} fichiers à retrouver',
  bringsHere_one:
    'Wica le cherche là où il tourne, à l’ancien endroit, et l’apportera dès que possible. Démarre le serveur qui a ce fichier, ou remets le fichier à sa place.',
  bringsHere_other:
    'Wica les cherche là où il tourne, à l’ancien endroit, et les apportera dès que possible. Démarre le serveur qui a ces fichiers, ou remets les fichiers à leur place.',
  bringsBucket_one:
    'Wica le cherche dans le bucket {{bucket}}, l’ancien endroit, et l’apportera dès que possible. Démarre le serveur qui a ce fichier, ou remets le fichier à sa place.',
  bringsBucket_other:
    'Wica les cherche dans le bucket {{bucket}}, l’ancien endroit, et les apportera dès que possible. Démarre le serveur qui a ces fichiers, ou remets les fichiers à leur place.',
  safeHere: 'Tous les fichiers sont en sécurité là où ce Wica tourne.',
  safeBucket: 'Tous les fichiers sont en sécurité dans le bucket {{bucket}}.',
  ifGoneHere:
    'Si l’ancien endroit, là où ce Wica tourne, ne reviendra plus, oublie-le : les copies qu’il contient y restent.',
  ifGoneBucket:
    'Si le bucket {{bucket}} ne reviendra plus, oublie-le : les copies qu’il contient y restent.',
  arriving_one:
    'Tous les fichiers sont à leur nouvel endroit. {{count}} fichier avait commencé à arriver à l’ancien avant le changement, alors Wica l’attend, une heure au plus.',
  arriving_other:
    'Tous les fichiers sont à leur nouvel endroit. {{count}} fichiers avaient commencé à arriver à l’ancien avant le changement, alors Wica les attend, une heure au plus.',
  removingHere:
    'Tous les fichiers sont à leur nouvel endroit. Wica efface les copies restées là où il tourne.',
  removingBucket:
    'Tous les fichiers sont à leur nouvel endroit. Wica efface les copies restées dans le bucket {{bucket}}.',
  waiting: 'En attente',
  movingFiles: 'Les fichiers déménagent',
  stopMoving: 'Arrêter, ne rien changer',
  goOnWithout_one: 'Continuer sans lui',
  goOnWithout_other: 'Continuer sans eux',
  forgetPlace: 'Oublier cet endroit',
  goOnTitle: 'Continuer sans ces fichiers',
  goOn: 'Continuer',
  goOnAsk_one:
    'Changer d’endroit sans {{count}} fichier ? Quand on l’ouvrira, Wica dira qu’il n’est pas là. Wica continue de le chercher à l’ancien endroit.',
  goOnAsk_other:
    'Changer d’endroit sans {{count}} fichiers ? Quand on les ouvrira, Wica dira qu’ils ne sont pas là. Wica continue de les chercher à l’ancien endroit.',
  forgetIt: 'L’oublier',
  forgetAsk: 'Oublier l’ancien endroit des fichiers ? Les copies qu’il contient y restent.',
  forgetLoses_one: '{{count}} fichier qui n’est que là-bas sera perdu pour de bon pour Wica.',
  forgetLoses_other:
    '{{count}} fichiers qui ne sont que là-bas seront perdus pour de bon pour Wica.',
  forgetArriving_one:
    '{{count}} fichier encore en route vers cet endroit sera à ajouter à nouveau.',
  forgetArriving_other:
    '{{count}} fichiers encore en route vers cet endroit seront à ajouter à nouveau.',

  giveBucket: 'Donne le nom du bucket.',
  giveAccessKeyId: 'Donne l’identifiant de la clé d’accès au service.',
  giveSecretKey: 'Donne la clé secrète.',
  bucketForm: 'Un service S3 pour les fichiers',
  copyThere: 'Y copier les fichiers',
  newKeyUsed: 'Wica utilise la nouvelle clé.',
  bucketWorks: 'Le bucket marche, et Wica l’utilise.',
  endpoint: 'Adresse du service',
  endpointHint:
    'Par exemple https://s3.eu-west-3.example.org. Écris {bucket} là où va le nom du bucket, si ton hébergeur le met dans l’adresse.',
  bucket: 'Bucket',
  region: 'Région',
  regionHint: 'Par exemple eu-west-3. Laisse vide si ton hébergeur n’en donne pas.',
  accessKeyId: 'Identifiant de la clé (access key ID)',
  secretKey: 'Clé secrète (secret access key)',
  bucketTried:
    'Wica commence par y écrire, lire et effacer un petit fichier. Si ça échoue, rien ne change.',

  searchMeanwhile: 'En attendant, les Wicamarades ne cherchent que par les mots.',
  searchAbout:
    'Les Wicamarades retrouvent ce qui a été dit grâce aux mots employés. Avec le service que tu règles ici, ils le retrouvent aussi quand c’était dit avec d’autres mots. Ce service reçoit ce que les gens et les Wicamarades ont écrit.',
  searchForm: 'Le service qui cherche par le sens',
  searchSaved: 'Les Wicamarades cherchent par le sens à partir de maintenant.',
  priceWrong: 'Le prix est un nombre de dollars, à partir de 0.',
  searchAddressHint:
    'Celle d’un service compatible avec l’API d’embeddings d’OpenAI, par exemple https://api.example.org/v1.',
  searchModel: 'Modèle d’embeddings',
  searchPrice: 'Prix d’un million de jetons, en dollars',
  searchPriceHint:
    'Laisse vide si tu ne sais pas : le prix s’affiche alors comme inconnu, jamais comme gratuit.',
  stopSearch: 'Ne plus chercher par le sens',
  stopSearching: 'Ne plus chercher',
  stopSearchAsk:
    'Ne plus chercher par le sens ? Les Wicamarades retrouvent toujours ce qui a été dit grâce aux mots employés.',

  dailyWakes: 'Réveils par jour pour un Wicamarade',
  dailyWakesHint:
    'Il se réveille tout seul pour ce qu’il a prévu ou ce qu’il surveille. Au-delà de ce nombre, il attend le lendemain, sauf s’il a sa propre limite.',
  visitorMessages: 'Messages par jour pour un visiteur',
  visitorMessagesHint:
    'Un visiteur écrit sans avoir de compte. Avec 0, il faut un compte pour écrire.',
  giveWhole: 'Donne un nombre entier de {{min}} à {{max}}.',

  wayNoEmail:
    'Wica fait entrer les gens lui-même, avec une clé d’accès ou un mot de passe. Il n’envoie pas encore d’emails, alors si quelqu’un perd les deux, il lui faut un lien de ta part.',
  wayEmail:
    'Wica fait entrer les gens lui-même : avec un lien envoyé par email, une clé d’accès ou un mot de passe.',
  setUpEmails: 'Régler les emails',
  companyInstead: 'Utiliser plutôt les comptes de ton entreprise',
  companyHow:
    'Wica peut confier la connexion à un SSO qui parle OpenID Connect, comme Keycloak ou Zitadel. La personne qui s’occupe du serveur met <c>sso</c> dans <c>WICA_SIGN_IN</c>, avec l’adresse du SSO, puis redémarre Wica. Chacun garde son compte si Wica et le SSO connaissent la même adresse email confirmée, ou avec un lien que tu lui donnes. Dès que quelqu’un qui administre ce Wica est entré par là, les autres ont deux semaines pour le faire.',
  ssoMeanwhile: 'En attendant, certaines personnes ne peuvent pas entrer, ou même aucune.',
  ssoAbout:
    'On se connecte avec le SSO de ton entreprise. C’est le serveur de ce Wica qui l’a choisi en démarrant, alors ça se change là-bas, pas ici.',
  ssoAddress: 'Adresse du SSO',
  ssoClient: 'Identifiant du client',
  ssoReturn: 'Adresse de retour, que le SSO demande',

  directory: 'Annuaire de l’entreprise',
  directoryAbout:
    'Sans lui, Wica demande au SSO toutes les heures si chaque personne a encore accès. Avec lui, ton annuaire crée et retire les gens au fil des arrivées et des départs (SCIM).',
  connectDirectory: 'Connecter l’annuaire',
  directoryAddress: 'Adresse à donner à ton annuaire',
  newToken: 'Nouveau jeton',
  disconnect: 'Déconnecter',
  makeToken: 'Créer un nouveau jeton',
  makeTokenAsk:
    'Créer un nouveau jeton ? L’ancien cesse de marcher tout de suite, et l’annuaire avec lui, jusqu’à ce que tu lui donnes le nouveau.',
  disconnectDirectory: 'Déconnecter l’annuaire',
  disconnectDirectoryAsk:
    'Déconnecter l’annuaire ? Les personnes qu’il a créées restent, et se connectent toujours avec le SSO.',
  directoryToken: 'Le jeton de ton annuaire',
  copyToken: 'Copie ce jeton dans ton annuaire maintenant. Wica ne le montrera plus.',
  copiedIt: 'C’est copié',
  cannotSignIn: 'Si des gens envoyés par ton annuaire n’arrivent pas à se connecter',
  samePerson:
    'Ton annuaire donne à chaque personne un identifiant, qu’il envoie à Wica sous le nom <c>externalId</c>. Le SSO doit donner le même identifiant quand cette personne se connecte. La plupart le donnent dans le champ (claim) <c>sub</c>. Certains le donnent dans un autre : la page de ton SSO sur ses jetons d’identité (ID tokens) dit lequel.',
  claim: 'Champ (claim) qui contient l’identifiant',
  claimHint:
    'Il doit désigner une seule personne pour toujours, contrairement à un nom ou à une adresse email.',
  saveClaim: 'Enregistrer le champ',
  giveGroup: 'Écris le nom du groupe.',
  giveOrganization: 'Écris l’organisation.',
  groups: 'Ce que donne chaque groupe',
  groupsAbout:
    'Un groupe de ton annuaire peut donner à ses membres un rôle dans une organisation. Dans cette organisation, c’est alors l’annuaire seul qui décide qui est membre.',
  roleIn: '{{role}} dans {{organization}}',
  group: 'Groupe de l’annuaire',
  organization: 'Organisation',
  organizationHint: 'Son identifiant, par exemple ventes. Wica la crée si elle n’existe pas.',
  role: 'Rôle',
  addGroup: 'Ajouter le groupe',

  visitors: 'Comment Wica distingue les visiteurs',
  unknownVisitors: 'Visiteurs inconnus',
  proxySilent:
    'Le proxy que tu as réglé ne dit plus qui a ouvert cette page. Pour Wica, tous ceux qui passent par là se ressemblent.',
  addressUnseen:
    'Wica ne voit pas d’où tu viens. Pour lui, tous ceux qui passent par là se ressemblent.',
  addressPrivate:
    'Tu arrives sur ce Wica depuis {{address}}, une adresse à l’intérieur d’un réseau privé. Si d’autres gens viennent d’internet, ils ont tous cette même adresse pour Wica.',
  unknownRisk:
    'Un inconnu qui essaie beaucoup de mots de passe peut alors empêcher tout le monde d’utiliser le sien sur un nouvel appareil. Les liens, les clés d’accès et les appareils déjà connus marchent toujours.',
  unknownRemedy:
    'Si seuls des gens de ton propre réseau ouvrent ce Wica, il n’y a rien à faire. S’il est derrière un proxy, comme nginx ou Traefik, dis à Wica lequel. S’il tourne sur Docker en mode rootless, Docker cache les adresses, et sa page sur le mode rootless dit comment les garder.',
  setTheProxy: 'Régler le proxy',
  changeTheProxy: 'Modifier le proxy',
  seenAt:
    'Wica te voit à l’adresse <c>{{address}}</c>, et compte à part les mots de passe essayés depuis chaque adresse. Si ce n’est pas ton adresse sur internet, il y a un proxy devant ce Wica, et tu peux dire ici comment il désigne ses visiteurs.',
  proxyHeader: 'Le proxy les écrit dans {{header}}',
  proxies_one: 'Un seul proxy y écrit.',
  proxies_other: '{{count}} proxys y écrivent.',
  proxiesFrom_one: 'Un seul proxy y écrit, depuis {{addresses}}.',
  proxiesFrom_other: '{{count}} proxys y écrivent, depuis {{addresses}}.',
  setAProxy: 'Régler un proxy',
  removeProxy: 'Retirer le proxy',
  removeProxyAsk:
    'Ne plus demander au proxy qui sont les visiteurs ? Wica verra alors l’adresse du proxy pour tous ceux qui passent par lui.',
  proxyForm: 'Le proxy devant ce Wica',
  proxySaved: 'Wica lit maintenant dans le proxy qui sont les visiteurs.',
  giveHeader: 'Donne le nom de l’en-tête.',
  header: 'En-tête qui contient l’adresse du visiteur',
  headerHint:
    'La plupart des proxys écrivent X-Forwarded-For. Cloudflare devant ton serveur écrit CF-Connecting-IP.',
  proxyCount: 'Proxys l’un derrière l’autre',
  proxyCountHint:
    'Sans compter celui qui est fourni avec Wica. Si le nombre est trop petit, tout le monde a l’adresse d’un proxy. S’il est trop grand, un visiteur peut choisir l’adresse que Wica voit.',
  proxyAddresses: 'Adresses du proxy',
  proxyNeeded:
    'Nécessaires si le proxy est sur internet. Cette page est arrivée à Wica depuis {{address}}. Des plages comme 203.0.113.0/24 marchent aussi.',
  proxyOptional:
    'Seulement pour un proxy sur internet. Laisse vide s’il est sur le réseau de ce Wica.',
  tryIt: 'Essayer',
  wouldSee:
    'Avec ça, Wica te voit à l’adresse <c>{{address}}</c>. Enregistre si c’est bien la tienne. Si c’est celle d’un proxy, augmente le nombre.',
  proxyWarning:
    'Ne règle ça que si tout le monde passe par le proxy. Quelqu’un qui arrive sur ce Wica sans passer par lui pourrait écrire n’importe quelle adresse dans cet en-tête.',

  ownModel: 'Un modèle propre à ce Wica',
  ownModelMeanwhile: 'En attendant, les Wicamarades qui l’utilisent ne répondent pas.',
  ownModelAbout:
    'Si tu fais tourner un modèle toi-même, ou si tu en loues un pour tout le monde ici, on peut l’utiliser sans rien connecter.',
  setAddress: 'Donner son adresse',
  removeModel: 'Retirer le modèle',
  removeModelAsk:
    'Retirer {{model}} ? Les Wicamarades qui l’utilisaient prennent un autre modèle auquel ils ont accès, ou ne répondent plus tant qu’aucun n’est connecté.',
  theModel: 'le modèle',
  priceInput: 'Ce qu’il lit',
  priceOutput: 'Ce qu’il écrit',
  priceCacheRead: 'Ce qu’il relit',
  priceCacheWrite: 'Ce qu’il garde pour le relire',
  ownModelForm: 'Le modèle de ce Wica',
  ownModelSaved: 'Tout le monde peut utiliser ce modèle à partir de maintenant.',
  giveModelAddress: 'Donne l’adresse du modèle.',
  pricesWrong: 'Donne les quatre prix, chacun en dollars et à partir de 0, ou n’en donne aucun.',
  ownModelAddressHint:
    'Celle d’un serveur qui parle l’API Open Responses, par exemple https://models.example.org/v1.',
  modelName: 'Nom du modèle',
  modelNameHint: 'Celui que lui donne son serveur.',
  costs: 'Ce qu’il coûte',
  costsAbout:
    'En dollars américains pour un million de jetons, soit environ 750 000 mots. Les limites de dépense comptent avec ces prix. Laisse les quatre vides si tu ne sais pas : la dépense s’affiche alors avec un prix inconnu, et personne ne peut utiliser ce modèle avec une limite de dépense. 0, c’est pour ce qui est gratuit.',
  costsInvented:
    'Avant, Wica écrivait 1 $ partout quand personne ne donnait de prix. Si ce n’est pas ce que coûte ce modèle, change-le, ou vide les quatre.',

  offered: 'Ce qu’on peut connecter',
  offeredAbout:
    'Les gens et les organisations connectent leur propre accès à ces fournisseurs. Si tu en désactives un, plus personne ne l’utilise, et ce qui était connecté revient si tu le réactives.',
  conditioned: 'Deux abonnements ne sont ouverts qu’à certains Wicas :',
  subscriptions:
    'Deux abonnements ne peuvent écrire tes réponses qu’à une condition fixée par leur fournisseur. Une fois activés, connecte le tien dans « Modèles ».',

  billingClientId: 'Identifiant du client de l’application OAuth',
  billingRule: 'Règle de fédération',
  billingOrganization: 'Organisation de l’opérateur',
  billingAccount: 'Compte de service',
  billingWorkspace: 'Espace de travail, si la règle en couvre plusieurs',
  linked: 'Organisations Claude reliées',
  linkedAbout:
    'Les gens relient leur organisation Claude, et Anthropic lui facture ensuite ce qu’ils utilisent ici.',
  linkedForm: 'La déclaration chez Anthropic',
  linkedSaved: 'On peut maintenant relier son organisation Claude.',
  giveFour: 'Donne les quatre identifiants de la déclaration.',
  setRegistration: 'Régler la déclaration',
  changeRegistration: 'Modifier la déclaration',
  removeLinkedAsk:
    'Ne plus proposer de relier son organisation Claude ? Ceux qui en ont relié une n’auront plus accès à ses modèles.',
}
