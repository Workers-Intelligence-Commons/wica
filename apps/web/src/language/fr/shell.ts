import type { shell as english } from '../en/shell.ts'
import type { Translated } from '../texts.ts'

export const shell: Translated<typeof english> = {
  welcome: 'Bienvenue @{{username}}. {{name}} est dans ta liste.',
  changeUsername: 'Changer mon nom d’utilisateur',
  guest: 'Invité',
  toField: 'Aller au champ du message',
  toConversation: 'Aller à la conversation',
  toWall: 'Aller en haut de la pièce',
  toWaiting: 'Aller à ce qui t’attend',

  justMe: 'Juste moi',
  me: 'Moi',
  everywhere: 'Partout',
  home: 'Accueil',
  homeWaiting_one: 'Accueil : une chose t’attend',
  homeWaiting_other: 'Accueil : {{count}} choses t’attendent',
  organizations: 'Organisations',
  changeOrganization: '{{name}} : changer d’organisation',
  organizationsByName: 'Organisations par nom',
  stopAsking: 'Ne plus demander ce que c’est',
  ask: 'C’est quoi ? Clique sur n’importe quoi',
  menuAlone: '{{name}} : profil et corbeille',
  menu: '{{name}} : profil, corbeille et déconnexion',
  profile: 'Profil',
  signOut: 'Se déconnecter',

  asksIn: 'Te demande quelque chose dans {{name}}',
  new: 'Nouveau…',
  newWicamarade: 'Nouveau Wicamarade',
  newChannel: 'Nouveau salon',
  newFolder: 'Nouveau dossier',
  quickQuestion: 'Question rapide',
  quickQuestions: 'Questions rapides',
  roomsOf: 'Pièces : {{name}}',
  yourWicamarades: 'Tes Wicamarades',
  wicamaradesOf: 'Wicamarades de {{name}}',
  wicamarades: 'Wicamarades',
  loadingWicamarades: 'Tes Wicamarades arrivent',
  favorites: 'Favoris',
  changeFolder: 'Modifier le dossier {{name}}',
  hideFolder: 'Masquer le dossier {{name}}',
  others: 'Autres',
  hidden: 'Masqués',
  hiddenCount_one: '{{count}} masqué',
  hiddenCount_other: '{{count}} masqués',
  hiddenWaiting_one: '{{hidden}}, {{count}} t’attend',
  hiddenWaiting_other: '{{hidden}}, {{count}} t’attendent',

  folderNew: 'Ce que tu coches sera rangé ensemble dans ta liste, et marche comme avant.',
  folderKept:
    'Ce que tu coches est rangé ensemble dans ta liste. Si tu supprimes le dossier, ce qu’il contient reste.',
  nowIn: '{{name}} (maintenant dans {{folder}})',
  makeFolder: 'Créer le dossier',
  removeFolder: 'Supprimer le dossier',

  find: 'Chercher un message ou une pièce',
  findLabel: 'Des mots, un nom ou un titre',
  findHint:
    'Des mots d’un message, avec ou sans accents, ou le nom d’une pièce. Entrée ouvre le premier résultat.',
  roomsFound: 'Pièces trouvées',
  messages: 'Messages',
  messagesFound: 'Messages trouvés',
  moreMessages: 'Voir plus de messages',
  looking: 'Recherche dans tes conversations…',
  nothingFound: 'Aucun message et aucune pièce ne contient ces mots.',
  notLooked: 'Wica n’a pas pu chercher dans tes messages.',
  partlyLooked: 'Wica n’a pas pu chercher dans tous tes messages.',
  anotherWicamarade: 'Un autre Wicamarade',

  outOfReach:
    'Wica est injoignable. Ce que tu lis et écris ici est gardé, et cette page se remettra à jour toute seule.',
  outOfReachOut: 'Wica est injoignable. Cette page se remettra à jour toute seule.',
  nothingLive:
    'Rien de nouveau ne peut s’afficher ici : Wica refuse la connexion en direct de cette page. Ouvre Wica à son adresse habituelle. Si ça continue, dis à la personne qui s’en occupe qu’il refuse les WebSockets depuis ici.',
  tryNow: 'Réessayer',
  turnedAway:
    'Beaucoup de gens ont demandé à entrer le {{date}}, et certains nouveaux n’ont pas reçu d’e-mail. Ceux qui ont un compte reçoivent toujours le leur.',
  whatToDo: 'Voir quoi faire',

  movedTry:
    'On entre maintenant dans ce Wica par {{name}}. Essaie en premier : personne ne perd son accès tant que personne parmi les administrateurs n’est entré par là. Ton compte sera retrouvé si {{name}} te connaît sous {{email}}.',
  movedBefore:
    'Connecte-toi une fois par {{name}} avant le {{day}}. Ton compte sera retrouvé si {{name}} te connaît sous {{email}} ; sinon, demande un lien à un administrateur. Sans ça, ce Wica s’arrête pour toi ce jour-là, jusqu’à ce que tu le fasses. Tu ne perds rien.',
  movedBeforeAdmin:
    'Connecte-toi une fois par {{name}} avant le {{day}}. Ton compte sera retrouvé si {{name}} te connaît sous {{email}} ; sinon, crée-toi un lien dans Comptes. Sans ça, ce Wica s’arrête pour toi ce jour-là, jusqu’à ce que tu le fasses. Tu ne perds rien.',
  movedLink:
    '{{name}} ne peut pas retrouver ton compte par une adresse. Crée-toi un lien dans Comptes, qui le rattache à {{name}}. Personne ne perd son accès tant que personne parmi les administrateurs n’est entré par là.',
  movedLinkBefore:
    '{{name}} ne peut pas retrouver ton compte par une adresse. Crée-toi un lien dans Comptes, qui le rattache à {{name}}. Fais-le avant le {{day}}, sinon ce Wica s’arrête pour toi jusqu’à ce que tu le fasses. Tu ne perds rien.',
  movedAsk:
    'À partir du {{day}}, on n’entrera plus que par {{name}}, qui ne peut pas retrouver ton compte par une adresse. Demande un lien à un administrateur avant ce jour-là. Tu ne perds rien.',
  movedAskNow:
    'On n’entre plus que par {{name}}, qui ne peut pas retrouver ton compte par une adresse. Demande un lien à un administrateur. Tu ne perds rien.',
  signInThere: 'Se connecter par là',
  openAccounts: 'Ouvrir Comptes',

  tabHall: 'Accueil',
  tabNewQuestion: 'Nouvelle question rapide',
  tabSignIn: 'Connexion',
  tabModelSignIn: 'Connexion à un modèle',
  tabComeIn: 'Entrer',
  tabCopy: 'Un Wicamarade à faire tien',
  tabSpending: 'Dépenses',
  tabBank: 'Une banque',
  tabPair: 'Relier une machine',
  tabConsent: 'Autoriser une application',
}
