import type { agreements as english } from '../en/agreements.ts'
import type { Translated } from '../translated.ts'

export const agreements: Translated<typeof english> = {
  // What a person agrees to on this computer
  openFolderWrite:
    'Laisser tes Wicamarades lire, changer et supprimer tout ce qui est dans le dossier {{path}}.',
  openFolderRead:
    'Laisser tes Wicamarades lire tout ce qui est dans le dossier {{path}}, sans rien y changer.',
  closeFolder: 'Fermer le dossier {{path}} à tes Wicamarades.',
  openTerminal:
    'Laisser tes Wicamarades lancer n’importe quelle commande sur cet ordinateur, avec le compte {{account}}. Ils pourront alors faire tout ce que ce compte peut faire : lire, changer ou supprimer n’importe lequel de ses fichiers, y compris ceux de Wica.',
  closeTerminal: 'Empêcher tes Wicamarades de lancer des commandes sur cet ordinateur.',
  approveMachine:
    'Relier l’ordinateur qui montre le code {{code}}, pour que tes Wicamarades puissent y travailler.',

  // Contacts
  takeUsername: 'Prendre le nom d’utilisateur @{{username}}, par lequel les autres te trouvent.',
  askContact: 'Demander à {{who}} d’être ton contact.',
  acceptContact: 'Accepter {{who}} dans tes contacts.',
  refuseContact: 'Refuser {{who}} dans tes contacts.',
  withdrawContact: 'Reprendre ta demande à {{who}}.',
  removeContact: 'Retirer {{who}} de tes contacts. Ce que vous partagez l’un avec l’autre reste.',
  blockPerson:
    'Bloquer {{who}}. Chacun de vous perd ce que l’autre a partagé, et cette personne perd tout ce qu’elle a de toi, peu importe qui le lui a donné. Elle n’en est pas prévenue.',
  unblockPerson:
    'Débloquer {{who}}. Ce qui était partagé avec cette personne reste arrêté, sauf ce qu’ont tous les membres d’une organisation où elle est, ou toutes les personnes de ce Wica.',

  // Things that are shared, given and taken back
  agent: 'le Wicamarade',
  channel: 'le salon',
  machine: 'la machine',
  connector: 'l’outil',
  skill: 'la compétence',
  model: 'l’accès aux modèles',
  folder: 'le dossier',
  bank: 'la banque',
  seeIt: 'le voir',
  useIt: 'le voir et l’utiliser',
  manageIt: 'le voir, l’utiliser et tout régler à son sujet, y compris qui d’autre y a accès',
  seeHer: 'la voir',
  useHer: 'la voir et l’utiliser',
  manageHer: 'la voir, l’utiliser et tout régler à son sujet, y compris qui d’autre y a accès',
  everyoneHere: 'chaque personne qui a un compte sur ce Wica',
  everyoneIn: 'chaque personne de {{name}}',
  anyoneWithLink: 'Toute personne qui a le lien',
  shareRoom: 'Partager {{thing}} {{name}} avec {{who}}. {{gives}}',
  shareBank:
    'Partager la banque {{name}} avec {{who}}, qui pourra alors dépenser ce qu’elle contient, sur ta clé. Cette personne ne voit jamais la clé.',
  shareThing: 'Partager {{thing}} {{name}} avec {{who}}, qui pourra alors {{does}}.',
  onceAccepted: 'L’accès s’ouvre quand {{who}} accepte d’être ton contact.',
  ownKeyPays: 'Ta propre clé paie ce qui y est demandé.',
  bankPays: 'Ta banque {{name}} paie ce qui y est demandé.',
  takeBack:
    'Reprendre ce que {{who}} a reçu de {{giver}} sur {{thing}} {{name}}, et ce que d’autres en ont obtenu. Ce que {{who}} a reçu de quelqu’un d’autre reste.',
  takeBackFromYou:
    'Reprendre ce que tu as reçu de {{giver}} sur {{thing}} {{name}}, et ce que d’autres en ont obtenu. Ce que tu as reçu de quelqu’un d’autre reste.',
  you: 'toi',
  stopSharing:
    'Ne plus partager {{thing}} {{name}} avec {{who}}, ni avec les personnes à qui {{who}} l’a donné.',
  stopSharingYou:
    'Ne plus partager {{thing}} {{name}} avec toi, ni avec les personnes à qui tu l’as donné.',
  linkToBank:
    'Créer un lien vers la banque {{name}}. Toute personne qui a le lien peut dépenser ce qu’elle contient, sur ta clé, avec ses propres Wicamarades. Elle ne voit jamais la clé.',
  linkTo: 'Créer un lien vers {{name}}. {{gives}}',
  closeLinkNobody: 'Fermer le lien vers {{name}}. Personne n’est venu par ce lien.',
  closeLink_one:
    'Fermer le lien vers {{name}}. La personne qui est venue par ce lien ne peut plus l’ouvrir.',
  closeLink_other:
    'Fermer le lien vers {{name}}. Les {{count}} personnes qui sont venues par ce lien ne peuvent plus l’ouvrir.',

  // Giving a copy of a Wicamarade
  copyLinkTo:
    'Créer un lien qui donne une copie de {{agent}}, nommée {{name}}. Toute personne qui a le lien peut en faire un Wicamarade à elle. Elle ne parle jamais avec le tien, et ne reçoit ni ses notes, ni ses conversations, ni ses accès.',
  copyAbout: 'Elle lit à quoi il sert : {{about}}.',
  copyText: 'Ce texte part comme consignes : {{text}}.',
  copyNoText: 'Aucune consigne ne part avec.',
  copyNeeds: 'Elle lit qu’il marche mieux avec {{needs}}.',
  cutCopyLink:
    'Couper le lien qui donne une copie de {{name}}. Les copies déjà faites restent aux personnes qui les ont faites.',
  takeCopy:
    'Faire un Wicamarade à toi à partir de {{name}}, que donne {{who}}. Aucun service ni aucun ordinateur n’y est connecté, et il tourne sur ton modèle, à tes frais.',
  takeCopyFor:
    'Faire un Wicamarade à partir de {{name}}, que donne {{who}}. Il travaille pour {{organization}}, comme celui qui le propose, et ce qu’il dépense y est compté. Aucun service ni aucun ordinateur n’y est connecté.',
  takeText: 'Il suit ces consignes, écrites par {{who}} : {{text}}.',
  takeNoText: 'Il vient sans consignes.',
  takeSkills: 'Il vient avec ces compétences, dont tu peux déjà te servir : {{skills}}.',
  takeNeeds: 'Il marche mieux avec {{needs}}.',

  // Connecting a service
  serviceAt: '{{name}} à l’adresse {{host}}',
  connectBoth: 'Connecter {{service}} et le donner à {{agent}}',
  connectAlone: 'Connecter {{service}} seulement',

  // Accounts, organizations and administrators
  owner: 'propriétaire',
  admin: 'administrateur',
  member: 'membre',
  viewer: 'lecteur',
  removeFrom: 'Retirer {{who}} de {{where}}.',
  giveRole: 'Donner à {{who}} le rôle de {{role}} dans {{where}}.',
  makeAdministrator:
    'Donner à {{who}} l’administration de ce Wica, donc la gestion des comptes, des limites et des règles de tout le monde.',
  endAdministrator: 'Retirer à {{who}} l’administration de ce Wica.',
  firstAdministrator: 'Te confier l’administration de ce Wica, en premier.',
  leave: 'Quitter {{where}}.',
  signUpOpen: 'Laisser n’importe qui créer un compte sur ce Wica.',
  signUpInvited:
    'Laisser seulement les personnes invitées par un administrateur créer un compte sur ce Wica.',
  invite: 'Laisser {{email}} créer un compte sur ce Wica.',
  withdrawInvitation: 'Reprendre l’invitation de {{email}} à créer un compte sur ce Wica.',
  acceptAccount: 'Accepter la demande de {{email}}, qui pourra alors créer un compte sur ce Wica.',
  linkToTie:
    'Créer un lien qui donne le compte de {{who}} à la personne qui l’ouvre et entre par le SSO, une seule fois, dans la journée qui suit.',
  linkToEnter:
    'Créer un lien qui laisse la personne qui l’ouvre entrer à la place de {{who}}, une seule fois, dans la journée qui suit.',
  accessBack: 'Rendre à {{who}} son accès à ce Wica, avec tout ce qui était à cette personne.',

  // The directory behind the SSO
  scimToken:
    'Donner un nouveau jeton à l’annuaire derrière le SSO : avec lui, l’annuaire crée et supprime des personnes ici, et l’ancien jeton ne marche plus.',
  groupGives: 'le groupe {{group}} donne à ses membres le rôle de {{role}} dans {{organization}}',
  noGroups: 'Faire qu’aucun groupe de l’annuaire ne donne plus de rôle dans une organisation.',
  groups:
    'Laisser l’annuaire décider seul qui est dans ces organisations : {{given}}. Aucun autre groupe ne donne de rôle.',
  scimClaim:
    'Reconnaître les personnes de l’annuaire par le champ {{claim}} du SSO, qui décide dans quel compte quelqu’un entre.',
  removeScim:
    'Empêcher l’annuaire de créer et de supprimer des personnes ici. Celles qu’il a créées restent, et entrent par le SSO.',

  // Permissions
  wholeWica: 'chaque personne de ce Wica',
  allYours: 'tous tes Wicamarades',
  key: 'la clé {{name}}',
  program: 'le programme {{name}}',
  programAt: 'le programme {{name}}, à l’adresse {{host}}',
  everything: 'tout',
  everythingOn: 'tout sur {{where}}',
  actionOn: '{{action}} sur {{where}}',
  unknownAction: '{{action}} (aucun outil de Wica ne porte ce nom)',
  no: 'est toujours refusé',
  ask: 'te demande d’abord',
  yolo: 'se fait sans te demander',
  readsFreely: 'lit librement et te demande avant de changer quoi que ce soit',
  ownOnly: 'se fait seulement sur ce qui est au Wicamarade lui-même, et te demande sinon',
  answers: 'Pour {{whose}} : {{what}} {{does}}.',
  stricter_one: 'La seule réponse plus stricte disparaît.',
  stricter_other: 'Les {{count}} réponses plus strictes disparaissent.',
  erasesAsk: 'Seul ce qui efface pour toujours demande encore.',
  answersAbove:
    'Pour {{whose}}, reprendre la réponse du niveau au-dessus pour {{what}}, qui ensuite {{does}}.',

  // Banks and prices
  makeBank:
    'Créer une banque nommée {{name}} : jusqu’à {{amount}} peuvent être dépensés sur ta clé {{provider}} par les personnes avec qui tu la partages. Elles ne voient jamais la clé.',
  makeBankEach:
    'Créer une banque nommée {{name}} : jusqu’à {{amount}} peuvent être dépensés sur ta clé {{provider}} par les personnes avec qui tu la partages, {{each}} au plus par personne. Elles ne voient jamais la clé.',
  changeBank: 'Changer la banque {{name}}.',
  nameBank: 'La nommer {{name}}.',
  eachAll: 'Chaque personne peut dépenser tout ce qu’elle contient.',
  eachMost: 'Chaque personne peut en dépenser {{amount}}.',
  fillBank:
    'Ajouter {{amount}} à la banque {{name}}, que les personnes qui l’ont peuvent dépenser sur ta clé.',
  guestWhoAsks: 'l’invité qui demande',
  addNothing: 'Ne rien ajouter à la banque {{name}} pour {{who}}.',
  addCredit: 'Ajouter {{amount}} à la banque {{name}}.',
  spendMore: 'Laisser {{who}} en dépenser {{amount}} de plus.',
  payOwn: 'Payer pour {{room}} avec ta propre clé.',
  payBank: 'Faire payer la banque {{bank}} pour {{room}}.',
  yourKeys: 'tes clés',
  wicaKeys: 'les clés de ce Wica',
  keysOf: 'les clés de {{name}}',
  forgetPrice: 'Oublier le prix donné pour {{model}} sur {{keys}}.',
  countPrice:
    'Compter {{model}} sur {{keys}} à {{read}} $ le million de jetons lus et {{output}} $ le million écrits, {{cacheRead}} $ pour ceux qui sont relus et {{cacheWrite}} $ pour ceux qui sont gardés pour l’être. Les limites et les banques s’y fient.',

  // What has access to the account
  disconnectAll:
    'Déconnecter tout ce qui a accès à ton compte : tes clés d’accès, tes clés, tes programmes, et tous les navigateurs sauf celui où tu acceptes ceci.',
  notificationsStay: 'Les notifications de {{name}} restent.',
  makeKey:
    'Créer une clé nommée {{name}} qui laisse un programme faire dans Wica tout ce que tu peux faire, avec ses propres permissions.',
  makeKeyFor:
    'Créer une clé nommée {{name}} qui laisse un programme agir pour toi, seulement pour : {{rights}}.',
  revokeKey:
    'Supprimer la clé {{name}} : les programmes qui l’utilisent s’arrêtent tout de suite, pour de bon.',
  disconnectProgram: 'Déconnecter {{name}} : ce programme arrête tout de suite d’agir pour toi.',

  // What a Wicamarade may use, and what reaches the person
  connectors: 'outils : {{names}}',
  machines: 'machines : {{names}}',
  skills: 'compétences : {{names}}',
  models: 'accès aux modèles : {{names}}',
  everyOne: 'tout ce que tu peux utiliser',
  everySkill:
    'toutes celles que tu peux utiliser et, parmi celles que d’autres partagent avec toi, seulement celles que tu lui as données',
  none: 'aucun accès',
  grants: 'Changer ce que {{agent}} peut utiliser, et rien d’autre. {{each}}.',
  writtenBy:
    '{{who}} a écrit {{skill}} et peut la modifier. En voici la description : {{description}}. Son texte entier n’est pas montré ici : pour le lire avant d’accepter, ouvre Réglages, puis Wicamarades, puis {{agent}}, et appuie sur {{skill}}.',
  giveToAgent: 'Laisser {{agent}} utiliser {{thing}} {{name}}.',
  takeFromAgent: 'Empêcher {{agent}} d’utiliser {{thing}} {{name}}.',
  newAddress:
    'Donner une nouvelle adresse à {{agent}} : toute personne qui l’a réveille ce Wicamarade, et l’ancienne adresse ne marche plus.',
  emailPlace: 'l’adresse {{address}}',
  topicPlace: 'le sujet {{topic}} sur {{server}}',
  forAll: 'pour tout',
  forNormal: 'pour ce qui est d’une urgence normale ou plus',
  forHigh: 'seulement pour ce qui est urgent',
  passLow: 'tout arrive quand même',
  passNormal: 'seul arrive ce qui est d’une urgence normale ou plus',
  passHigh: 'seul arrive ce qui est urgent',
  passNothing: 'rien n’arrive',
  notQuiet: 'Tu n’as pas d’heures calmes.',
  quiet:
    'Tes heures calmes vont de {{from}} à {{to}}, à l’heure de {{timeZone}} : pendant ce temps, {{passes}}.',
  notify: 'Envoyer tes notifications à ces endroits : {{places}}. {{quiet}}',
  notifyNowhere: 'N’envoyer tes notifications nulle part. {{quiet}}',
  separator: ' ; ',
}
