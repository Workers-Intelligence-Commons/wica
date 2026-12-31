import type { people as english } from '../en/people.ts'
import type { Translated } from '../texts.ts'

export const people: Translated<typeof english> = {
  someone: 'Quelqu’un',
  aWicamarade: 'Un Wicamarade',
  isHere: 'est là',
  openPage: '{{who}} : ouvrir sa page',
  seeOthers: 'Voir les {{number}} autres',
  of: 'de {{who}}',
  yours: 'à toi',
  crabOf: '{{name}} de {{owner}}',
  crabAtWork: '{{name}} (au travail)',
  personHere: '{{name}} (est là)',
  anyoneWithLink: 'toute personne qui a le lien',
  withLink_one: '{{count}} personne avec le lien',
  withLink_other: '{{count}} personnes avec le lien',
  with: 'Avec {{names}}',
  answering: '{{name}} répond',
  answeringMany: '{{names}} répondent',
  visiting: '{{name}} est en visite',
  visitingGo: '{{name}} est en visite : aller dans leur salon',

  accept: 'Accepter',
  refuse: 'Refuser',
  block: 'Bloquer',
  unblock: 'Débloquer',
  takeBack: 'Retirer la demande',
  seeWhoElse: 'Voir les autres demandes',
  remove: 'Retirer',
  accountRequest: 'Demande de compte',
  accountAsked: '{{email}} aimerait un compte sur ce Wica.',
  accountGives:
    'Cette personne est arrivée par un lien. Si tu acceptes, cette adresse peut créer un compte, et la personne garde ce qu’elle a ici.',
  accountAccepted: 'C’est accepté. {{email}} peut créer un compte.',
  accountRefused: 'C’est refusé. {{email}} le saura.',
  requestGone: 'Cette demande n’attend plus de réponse.',
  accountWaits:
    'Tu as demandé un compte avec {{email}}. Une personne qui administre ce Wica doit l’accepter, et tu peux continuer ici en attendant.',
  accountYes: 'Ton compte est accepté.',
  accountNo:
    'Ta demande de compte n’a pas été acceptée. Tu peux en refaire une à partir du {{date}}.',
  createAccount: 'Créer un compte',
  createMine: 'Créer mon compte',
  changeAddress: 'Changer l’adresse',
  yourEmail: 'Ton adresse email',
  askAccount: 'Demander un compte',
  haveAccount: 'J’ai déjà un compte',
  yourAccount: 'Un compte à toi',
  askExplained:
    'Une personne qui administre ce Wica lit ta demande. Avec un compte, tu gardes ce que tu as ici.',
  seeRequest: 'Voir ta demande',
  readAnswer: 'Lire la réponse',

  contacts: 'Contacts',
  contactsAlone:
    'Ce Wica ne tourne que pour toi, sur cet ordinateur : il n’y a personne à ajouter ici.',
  contactsLoading: 'Tes contacts arrivent',
  contactRequest: 'Demande de contact',
  contactAsked: '{{name}}, @{{username}}, aimerait être dans tes contacts.',
  contactGives:
    'Si tu acceptes, vous pourrez partager un Wicamarade ou un salon entre vous en un clic. Rien n’est partagé pour l’instant, et {{name}} ne voit pas ton email.',
  contactAccepted: '{{name}} est dans tes contacts.',
  contactRefused: 'C’est refusé. {{name}} n’en saura rien.',
  contactBlocked: 'Tu as bloqué {{name}}, qui n’en saura rien.',
  contactsAsk: 'D’autres aimeraient être dans tes contacts',
  contactAsk: 'Demander à quelqu’un d’être ton contact',
  contactAskHint: 'Écris son nom d’utilisateur exact : Wica n’a pas d’annuaire.',
  exampleUsername: '@sam',
  ask: 'Demander',
  wasAsked: '{{name}} a reçu ta demande.',
  contactsYours: 'Tes contacts',
  nobodyYet: 'Personne pour l’instant.',
  nobodyYetFind: 'Personne pour l’instant. Les autres te trouvent en écrivant @{{username}}.',
  requestsSent: 'Tes demandes envoyées',
  noAnswer: 'pas encore de réponse',
  blocked: 'Personnes bloquées',

  pageLoading: 'Cette page arrive',
  nobodyToShow: 'Personne à montrer',
  toContacts: 'Voir tes contacts',
  handleYou: '{{handle}}, toi',
  handleHere: '{{handle}}, est là',
  actionsFor: 'Que faire avec {{name}}',
  contactRemove: 'Retirer de mes contacts',
  contactRemoved: '{{name}} n’est plus dans tes contacts. Ce que vous partagez reste partagé.',
  blockNamed: 'Bloquer {{name}}',
  yourPage:
    'C’est ta page. On te trouve en écrivant @{{username}}, et les autres ne voient ici que ce que tu partages avec eux.',
  changeUsername: 'Changer mon nom d’utilisateur',
  youBlocked:
    'Tu as bloqué {{name}}. Vous ne pouvez plus ouvrir les Wicamarades et les salons l’un de l’autre, et ses messages sont cachés dans vos salons en commun. Si tu débloques cette personne, il faudra partager de nouveau ce qui l’était. Seul ce qu’a toute une organisation, ou tout le monde ici, revient de lui-même.',
  requestSent: 'Ta demande est partie. {{name}} peut l’accepter ou non.',
  shareWicamarade: 'Partager un Wicamarade',
  notContact:
    '{{name}} n’est pas dans tes contacts. Quand cette personne aura accepté, partager prendra un clic.',
  askToBeContacts: 'Demander en contact',
  sharesWithYou: '{{name}} partage avec toi',
  youShareWith: 'Tu partages avec {{name}}',
  nothingNow: 'Rien pour l’instant.',
  channelsBoth: 'Vos salons en commun',
  noneNow: 'Aucun pour l’instant.',
  shareWith: 'Partager avec {{name}}',
  noWicamarade: 'Tu n’as pas encore de Wicamarade.',
  hasEvery: '{{name}} a déjà tous tes Wicamarades.',
  yourWicamarades: 'Tes Wicamarades',
  share: 'Partager',
  shareNamed: 'Partager {{name}}',
  blockExplained:
    '{{name}} ne pourra plus t’écrire, te demander en contact ni ouvrir ce qui est à toi, peu importe qui le lui a donné, et tu perds ce qui est à cette personne. Les liens qu’elle a créés vers ce qui est à toi sont supprimés, et ceux à qui elle l’a donné n’y ont plus accès. Personne n’en est informé. Tu peux la débloquer quand tu veux : il faudra alors partager de nouveau ce qui l’était. Seul ce qu’a toute une organisation, ou tout le monde ici, revient de lui-même.',
  canRead: 'Tu peux le lire',
  canManage: 'Tu peux le gérer',
  canTalk: 'Tu peux lui parler',
  openNamed: 'Ouvrir {{name}}',
  canNoLonger: '{{name}} ne peut plus ouvrir {{room}}.',
  whatCanWith: 'Ce que {{name}} peut faire avec {{room}}',

  givenAgentSee: 'Tu peux lire ses conversations.',
  givenAgentUse: 'Tu peux lui parler, et lire ses conversations.',
  givenAgentManage: 'Tu peux lui parler, le modifier et le partager.',
  givenChannelSee: 'Tu peux lire ce qui s’y dit.',
  givenChannelUse: 'Tu peux le lire et y écrire.',
  givenChannelManage: 'Tu peux y écrire, changer qui en fait partie et le partager.',

  levelSee: 'Voir',
  levelUse: 'Utiliser',
  levelManage: 'Gérer',
  seeAgent: 'Peut tout lire.',
  seeChannel: 'Peut tout lire.',
  useAgent: 'Peut le lire et lui parler.',
  useChannel: 'Peut le lire et y écrire.',
  manageAgent: 'Peut aussi le modifier et le partager.',
  manageChannel: 'Peut aussi le modifier et le partager.',
  nobodyCalled:
    'Tu ne peux joindre personne sous le nom @{{username}}. Vérifie comment il s’écrit.',
  manyNames: 'Ça fait beaucoup de noms en peu de temps. Réessaie plus tard.',
  whatYouAllow: 'Ce que tu permets',
  whatPays: 'Ce qui paie quand on lui parle',
  paysChannel: 'Chaque Wicamarade est payé par la personne qui l’a amené ici.',
  paysOrganization: 'L’accès de l’organisation, {{provider}}.',
  paysInstance: 'L’accès de ce Wica, {{provider}}.',
  paysShared: 'L’accès partagé avec toi, {{provider}}.',
  paysSubscription: 'Mon abonnement, {{provider}}.',
  paysKey: 'Ma clé, {{provider}}.',
  shareAlone:
    'Ce Wica ne tourne que pour toi, sur cet ordinateur : personne d’autre ne peut y entrer. Pour partager un Wicamarade, il faut un Wica que plusieurs personnes peuvent ouvrir.',
  accessLoading: 'La liste des personnes arrive',
  withWhom: 'Avec qui',
  aPerson: 'Une personne',
  aLink: 'Un lien',
  allSharedAgent:
    'Tout est partagé, avec ce qu’il sait déjà. Pour partager moins, crée un autre Wicamarade.',
  allSharedChannel: 'Tout est partagé, avec tout ce qui s’est dit avant.',
  thisPerson: 'Cette personne',
  askedOpens: '{{name}} a reçu ta demande. {{room}} s’ouvrira quand elle sera acceptée.',
  nowIn: '{{name}} est maintenant dans {{room}}.',
  peopleYouKnow: 'Les personnes que tu connais',
  theirUsername: 'Son nom d’utilisateur',
  orTheirUsername: 'Ou son nom d’utilisateur',
  alreadyIn: '{{name}} est déjà dans {{room}}.',
  notYourContact:
    '{{name}} n’est pas dans tes contacts : une demande part d’abord, et rien n’est partagé tant qu’elle n’est pas acceptée.',
  sendRequest: 'Envoyer la demande',
  anotherLink: 'Créer un autre lien',
  linkExplained: 'On peut l’ouvrir sans compte, et on y est tout de suite.',
  linkIsNotCopy:
    'C’est avec le tien qu’on parle. Pour en donner un à soi, choisis « En donner une copie », dans le menu de sa pièce.',
  linkLimits: 'Ce Wica limite le nombre de messages que chacun envoie par jour.',
  anyone: 'Toute personne qui a le lien',
  makeLink: 'Créer le lien',
  nobodyCame: 'Personne n’est encore passé par ce lien.',
  came_one: '{{count}} personne est passée par ce lien.',
  came_other: '{{count}} personnes sont passées par ce lien.',
  linkReadOpen: 'Un lien pour le lire est ouvert',
  linkOpen: 'Le lien est ouvert',
  closingEnds:
    'Si tu le fermes, ces personnes perdent leur accès tout de suite, sauf celles avec qui tu as aussi partagé autrement.',
  copied: 'Copié',
  copyLink: 'Copier le lien',
  closeLink: 'Fermer le lien',
  bankGonePaid:
    'La banque qui payait pour ces personnes n’existe plus : elles n’ont pas de réponse.',
  bankPays: 'La banque {{bank}} paie ce qu’elles demandent.',
  everyoneHere: 'Tout le monde ici',
  theOrganization: 'L’organisation',
  alreadyInIt: 'Déjà dedans',
  paidBy: 'la banque {{bank}} paie',
  paidByGone: 'la banque qui payait n’existe plus',
  whatCan: 'Ce que {{name}} peut faire',
  noReturn:
    'Une personne que tu retires ne peut pas revenir par un lien ouvert en ce moment, sauf avec un autre navigateur. Le seul moyen sûr de l’empêcher de revenir est de fermer le lien.',
  cameByLink: 'Par un lien',
  cameOn: 'arrivée le {{date}}',
  cameOnNamed: '{{handle}}, arrivée le {{date}}',

  letsRead: '{{who}} te laisse le lire',
  ofManaged: 'À {{who}}, et tu le gères aussi',
  ofOwner: 'À {{who}}',
  guestTalks:
    'Tout le monde dans cette conversation, et toute personne qui a le lien, peut lire ce que tu écris. {{name}} paie pour toi.',
  guestReads: '{{name}} te laisse lire cette conversation.',
  invite: 'Inviter',
  offList: '{{room}} n’est plus dans ta liste. {{name}} peut le partager de nouveau.',
  pageOf: 'Voir la page « {{name}} »',
  takeOffList: 'Retirer de ma liste',
  readsNotTalk:
    '{{who}} te laisse lire {{name}}, mais pas lui parler. Pour pouvoir le faire, demande à {{who}}.',
  readsNotWrite:
    '{{who}} te laisse lire {{name}}, mais pas y écrire. Pour pouvoir le faire, demande à {{who}}.',

  whoIsIn: 'Qui est dans {{name}}',
  removeNamed: 'Retirer {{name}}',
  whoLoading: 'La liste des membres arrive',
  addPerson: 'Ajouter une personne',
  addPersonReads:
    'La personne que tu ajoutes peut lire tout ce qui s’est dit ici, même avant son arrivée.',
  byNameOrLink: 'Par nom d’utilisateur ou lien',
  bring: 'Amener un Wicamarade',
  canBring: 'Les Wicamarades que tu peux amener',
  bringNamed: 'Amener {{name}}',
  hasToAccept: '{{who}} doit d’abord accepter {{name}}. Tu pourras l’amener ensuite.',
  itsOwner: 'La personne à qui il est',
  bringAlone: 'Il lit ce qui s’est dit avant son arrivée.',
  bringToHost:
    'Le salon est à {{name}}. Ce que tu y amènes est donc partagé aussi avec {{name}}, qui peut lui parler et lire toutes ses conversations. Ton Wicamarade répond aux personnes avec qui il est partagé, c’est toi qui paies, et ses demandes t’arrivent.',
  bringToYours:
    'Tout le monde ici peut parler à un Wicamarade à toi, avec tout ce qu’il sait et tous ses outils. C’est toi qui paies, et ses demandes t’arrivent. Le Wicamarade de quelqu’un d’autre répond aux personnes avec qui il est partagé.',
  wicamaradesIn: 'Les Wicamarades du salon',
  noLongerIn: 'Il n’est plus dans {{name}}.',

  loading: 'Ça arrive',
  paidNobody:
    'Plus personne ne paie pour tes Wicamarades. Avec un compte, tu les gardes, et ta propre clé peut payer.',
  paidEmpty: '{{who}} paie pour toi, et il ne reste rien.',
  paidEmptyAsked:
    '{{who}} paie pour toi, et il ne reste rien. Une demande est partie pour en avoir plus.',
  paidLeft:
    '{{who}} paie pour toi : il reste {{amount}}. Avec un compte, tu gardes ce que tu fais ici.',
  thisConversation: 'Cette conversation',
  aConversation: 'Une conversation',
  opening: 'La conversation arrive',
  signIn: 'Se connecter',
  yourConversations: 'Tes conversations',
  whereTo: 'Où veux-tu aller ?',
  keepWith: 'Garder cette conversation',
  keepCreate: 'Crée un compte pour garder cette conversation',
  keepAsk: 'Demande un compte pour garder cette conversation',
  comeIn: 'Entrer',
  crowded: 'Beaucoup de monde arrive',
  crowdedExplained:
    'Wica ne laisse entrer qu’un certain nombre de personnes à la fois par un lien. Réessaie dans un quart d’heure, ou connecte-toi si tu as un compte.',
  toWica: 'Aller sur Wica',
  noLongerShared: 'Ce n’est plus partagé avec toi',
  endedExplained:
    'Tu pouvais ouvrir cette conversation par un lien, et ce n’est plus le cas. Demande un nouveau lien à la personne qui te l’a envoyé, ou connecte-toi si elle a partagé avec ton compte.',
  linkClosed: 'Ce lien est fermé',

  // Giving a copy of a Wicamarade by a link.
  copyNamed: 'Donner une copie de {{name}}',
  copyAlone:
    'Ce Wica ne tourne que pour toi, sur cet ordinateur : personne d’autre ne peut ouvrir un lien vers lui. Pour donner une copie d’un Wicamarade, il faut un Wica que plusieurs personnes peuvent ouvrir.',
  copyLoading: 'Le texte qui partirait arrive',
  copyExplained:
    'Ce n’est pas un partage. La personne qui ouvre le lien fait un Wicamarade à elle, qui vit ensuite à part du tien. Elle ne parle jamais avec le tien, et ne reçoit ni ses notes, ni ses conversations, ni ses accès. Pour parler ensemble avec le tien, partage-le plutôt.',
  copyName: 'Le nom avec lequel il part',
  copyAbout: 'À quoi il sert',
  copyAboutHint:
    'Une phrase, que la personne qui ouvre le lien lit en premier. Tu peux la laisser vide.',
  copyText: 'Le texte exact qui part',
  copyTextHint:
    'Ce sont les consignes qu’il suit aujourd’hui. Elles peuvent contenir des choses privées sur toi : enlève-les ici. Le tien ne change pas.',
  copyNeeds: 'Il marche mieux avec',
  copyNeedsHint: 'Seuls ces noms partent. Rien de ce qui est à toi n’est connecté à la copie.',
  copySkills:
    'Ses compétences ne partent avec lui que pour les personnes qui peuvent déjà s’en servir. Une compétence que tu as écrite et partagée avec elles attend qu’elles la donnent à leur copie.',
  copyLook:
    'La tenue de son crabe, son mur et les objets de sa pièce partent avec lui. L’image que tu y as accrochée ne part pas.',
  copyLeaves:
    'Toute personne qui a le lien lit ce texte et peut faire une copie. Ce que tu changes plus tard dans le tien ne part pas.',
  makeCopyLink: 'Créer le lien',
  copyLinkOf: 'Un lien donne une copie de {{name}}',
  copyLinkSince:
    'Créé le {{date}}. Une fois le lien coupé, les copies déjà faites restent aux personnes qui les ont faites.',
  seeCopyText: 'Voir le texte',
  hideCopyText: 'Cacher le texte',
  cutCopyLink: 'Couper le lien',
  copyLinksExplained:
    'Ces liens donnent une copie d’un de tes Wicamarades aux personnes qui les ouvrent. Un lien coupé ne donne plus rien.',

  // The page of such a link.
  offerTitle: 'Faire de {{name}} ton Wicamarade',
  offerWho: '{{name}} (@{{username}})',
  offerMine:
    'C’est ton propre lien, tel que le lit la personne qui l’ouvre. Si tu fais une copie ici, tu auras un deuxième Wicamarade.',
  offerFrom:
    '{{who}} te donne un Wicamarade tout prêt. Tu en fais un à toi : tu ne parles pas avec le sien, et cette personne ne voit rien du tien.',
  offerAbout: 'À quoi il sert',
  offerText: 'Ce qu’il va suivre',
  offerTextHint:
    '{{name}} a écrit ce texte, et ton Wicamarade va le suivre. Lis-le en entier avant d’accepter. Tu pourras le changer plus tard.',
  offerNoText: 'Aucune consigne : c’est toi qui lui diras quoi faire.',
  offerNeeds: 'Il marche mieux avec',
  offerSkills: 'Il vient avec ces compétences, dont tu peux déjà te servir',
  offerYours:
    'Rien n’est connecté ni permis quand tu acceptes : tu le choisis plus tard. Il répond avec ton modèle, à tes frais.',
  takeCopy: 'Faire le mien',
  signToTakeCopy: 'Me connecter d’abord',
  offerUnread: 'Ce Wicamarade n’a pas pu être lu',
  offerCrowded: 'Trop de liens ont été essayés d’ici. Réessaie dans quelques minutes.',
  offerClosed:
    'La personne qui l’a envoyé l’a fermé, ou il manque un bout de l’adresse. Demande-lui un nouveau lien. Une copie que tu as déjà faite reste à toi.',

  // A link that opened a conversation.
  linkClosedExplained:
    'La personne qui l’a envoyé l’a fermé, ou il manque un bout de l’adresse. Demande-lui un nouveau lien, ou connecte-toi si elle a partagé avec ton compte.',
}
