import type { signing as english } from '../en/signing.ts'
import type { Translated } from '../texts.ts'

export const signing: Translated<typeof english> = {
  yourName: 'Ton nom',
  yourEmail: 'Ton adresse email',
  password: 'Mot de passe',
  giveEmail: 'Écris ton adresse email.',
  emailNotWhole: 'Cette adresse n’est pas complète. Il en faut une comme ada@example.org.',
  giveName: 'Écris le nom qu’on te donne.',
  passwordHint: 'Au moins {{min}} caractères. Quelques mots à la suite sont faciles à retenir.',
  choosePassword: 'Choisis un mot de passe.',
  passwordShort: 'Il faut au moins {{min}} caractères. Quelques mots à la suite suffisent.',
  givePassword: 'Écris ton mot de passe.',

  openWica: 'Ouvrir Wica',
  createAnAccount: 'Créer un compte',
  newHere: 'C’est ta première fois ici ?',
  signIn: 'Se connecter',
  signInAgain: 'connecte-toi à nouveau',
  signInFailed: 'la connexion a échoué',
  loadingWay: 'La page de connexion arrive',
  onePerson: 'ce Wica est pour une seule personne',
  onePersonHow:
    'Il n’y a pas de connexion : il s’ouvre directement sur l’ordinateur où il tourne. Sur cet ordinateur, lance <c>wica</c> et cette page s’ouvre pour toi.',
  usualAccount: 'Tu te connectes avec ton compte habituel, sur {{sso}}. Tu reviens ensuite ici.',
  continueTo: 'Continuer vers {{sso}}',
  signInAnyway: 'Me connecter quand même',
  backToConversation: 'Revenir à la conversation',
  noAccountFound:
    '{{sso}} t’a laissé entrer, mais ce Wica n’a trouvé aucun compte à toi. Si tu as déjà utilisé ce Wica, ton compte est toujours là : demande à la personne qui administre ce Wica le lien qui le rattache à {{sso}}. Un nouveau compte serait vide.',
  iAmNew: 'C’est ma première fois',
  seeWrong: 'Voir ce qui ne va pas',
  backToWica: 'Revenir à Wica',

  errorAccessDenied:
    'La connexion a été refusée là-bas. Réessaie, ou demande à la personne qui gère tes comptes.',
  errorFlowExpired:
    'La connexion a pris trop de temps, ou a commencé dans un autre navigateur. Recommence.',
  errorProofRefused: 'Wica n’a pas pu vérifier ce qui est revenu de là-bas. Recommence.',
  errorSsoUnreachable:
    'Le serveur qui connecte les gens ne répond pas. Réessaie dans un moment, ou préviens la personne qui administre ce Wica.',
  errorStorageUnavailable: 'Wica n’a pas pu le faire pour l’instant. Réessaie dans un moment.',
  errorPersonDeactivated:
    'Ce compte n’a plus accès à ce Wica. Demande à la personne qui administre ce Wica.',
  accountStillThere:
    'Si tu as déjà utilisé ce Wica, ton compte est toujours là : demande le lien qui le rattache à toi.',
  errorNotInDirectory:
    'Ton entreprise n’a pas dit à ce Wica qui tu es, alors il ne peut pas te laisser entrer. Demande à la personne qui administre ce Wica.',
  errorLinkEnded:
    'Le lien qui rattache ton compte a déjà servi, ou il est trop vieux. Demandes-en un nouveau à la personne qui administre ce Wica.',
  errorOtherAccount:
    'Tu as déjà un autre compte sur ce Wica, alors le lien n’a pas pu te donner celui-ci. Si tu n’as pas besoin de l’autre, connecte-toi, supprime-le dans les réglages, dans « Tes données », puis ouvre le lien à nouveau.',
  errorSessionEnded: 'Ta connexion a pris fin. Connecte-toi à nouveau pour continuer.',
  errorUnfinished: 'La connexion n’est pas allée au bout. Recommence.',

  conversationStays:
    'La conversation reste à toi : tu la retrouves dans ton compte, avec tout ce qui s’y est dit.',
  conversationComes: 'La conversation vient avec toi : tu la retrouves dans ton compte.',
  madeEitherWay:
    'Un nouveau compte garde tout ce que tu as ici. Dans un compte que tu as déjà, tu retrouves les conversations partagées avec toi, mais pas les Wicamarades que tu as créés ici.',
  madeNew: 'Un nouveau compte garde tout ce que tu as ici, tes Wicamarades compris.',
  madeKnown:
    'Les conversations partagées avec toi viennent avec toi. Pas les Wicamarades que tu as créés ici : seul un nouveau compte les garde.',

  useYourPasskey: 'Utiliser ta clé d’accès',
  otherWay: 'Ou entre autrement :',
  passkeyAsk:
    'Tu as enregistré une clé d’accès, sur cet appareil ou sur ton téléphone ? Elle te fait entrer tout de suite.',
  useAPasskey: 'Utiliser une clé d’accès',
  passkeyUnknown: 'Aucun compte ici n’a plus cette clé d’accès. Entre autrement.',
  passkeyUnused: 'Aucune clé d’accès n’a servi. Réessaie, ou entre autrement.',
  lookAtEmails: 'Regarde tes emails',
  linkOnItsWay: 'Si {{email}} peut entrer ici, un lien est en route vers cette adresse.',
  openLinkHere:
    'Ouvre-le dans ce navigateur, pour que la conversation vienne avec toi : il te fait entrer, une seule fois.',
  openLinkAnywhere:
    'Ouvre-le sur l’appareil que tu veux utiliser : il te fait entrer, une seule fois.',
  linkTime: 'L’email dit combien de temps il marche.',
  nothingCame:
    'Rien après une minute ? Regarde dans les indésirables, vérifie l’adresse, ou utilise le lien du dernier email que ce Wica t’a envoyé. La personne qui administre ce Wica peut aussi t’aider.',
  crowded:
    'Beaucoup de gens demandent un lien en ce moment, alors il se peut qu’un email ne parte pas. Si rien n’arrive, redemande dans un quart d’heure.',
  sendAgain: 'Renvoyer le lien',
  changeAddress: 'Changer l’adresse',
  linkHint:
    'Wica t’envoie par email un lien qui te fait entrer, même si c’est ta première fois ici.',
  emailLink: 'M’envoyer un lien',
  usePassword: 'Utiliser un mot de passe',
  forgottenLink: 'Oublié, ou pas encore choisi ? Fais-toi plutôt envoyer un lien.',
  forgottenAsk:
    'Oublié ? La personne qui administre ce Wica peut te donner un lien qui te fait entrer.',
  invitationOnly:
    'Certains Wicas ne créent de comptes que sur invitation. Si c’est le cas du tien, utilise l’adresse qui a été invitée, ou demande une invitation à la personne qui l’administre.',
  createTheAccount: 'Créer le compte',
  haveAccount: 'J’ai déjà un compte',

  readingLink: 'Wica lit le lien',
  comeIn: 'Entrer',
  linkEnded: 'Ce lien ne marche plus',
  linkEndedWhy: 'Il a déjà servi, il est trop vieux, ou un changement plus récent l’a remplacé.',
  askAdministratorLink: 'Demandes-en un nouveau à la personne qui administre ce Wica.',
  askSignInLink: 'Demandes-en un nouveau sur la page de connexion.',
  goToSignIn: 'Aller à la connexion',
  welcomeToWica: 'Bienvenue sur Wica',
  welcomeBack: 'Te revoilà, {{name}}',
  addressConfirmed: 'Ton adresse {{email}} est confirmée. Comment Wica doit-il t’appeler ?',
  linkBringsIn: 'Ce lien te fait entrer dans ton compte, dans ce navigateur.',
  createMyAccount: 'Créer mon compte',
  nowThrough:
    'On entre maintenant sur ce Wica en passant par {{sso}}. Connecte-toi là-bas avec ton propre compte : il ouvrira désormais ton compte ici, avec tout ce que tu avais.',
  confirmed: 'Ton adresse est confirmée',
  confirmedNext:
    'À partir de maintenant, Wica t’envoie un lien à {{email}} chaque fois qu’il t’en faut un pour entrer.',
  goOn: 'Continuer',
  otherAccountOpen: 'Un autre compte est ouvert ici',
  signInFirst: 'Connecte-toi d’abord',
  otherAccountHow:
    'Ce lien confirme l’adresse d’un autre compte que celui qui est ouvert ici. Déconnecte-toi, connecte-toi avec le compte qui a demandé ce lien, puis ouvre le lien à nouveau.',
  signInFirstHow:
    'Connecte-toi avec le compte qui a demandé ce lien, dans ce navigateur, puis ouvre le lien à nouveau.',
  goHome: 'Aller à l’accueil',
  yourAddressAsk: 'C’est bien ton adresse ?',
  addressUse:
    'Wica utilisera {{email}} pour ton compte, pour t’envoyer un lien quand il t’en faut un.',
  yesUseIt: 'Oui, l’utiliser',

  loading: 'Wica arrive',
  giveCode: 'Colle le code du serveur.',
  codeWrong:
    'Ce n’est pas le bon code, ou il a été remplacé : le serveur en écrit un nouveau à chaque démarrage. Prends le dernier.',
  firstAdministrator: 'Première administration',
  welcome: 'Bienvenue, {{name}}',
  nobodyAdministers:
    'Personne ne s’occupe encore de ce Wica. Si c’est toi qui l’as installé, colle le code que son serveur a écrit en démarrant : c’est alors toi qui administres ce Wica, et tu choisis ensuite ses réglages.',
  code: 'Code du serveur',
  becomeAdministrator: 'Administrer ce Wica',
  notMe: 'Ce n’est pas moi',
  whereCode: 'Où est le code ?',
  codeIsThere:
    'Dans ce que le serveur a écrit, sur une ligne qui dit que personne n’administre encore ce Wica. Avec Docker, <c>docker compose logs wica</c> l’affiche. Sur Cloudflare, il est dans les journaux du Worker.',
  passkeyNotSaved:
    'Aucune clé d’accès n’a été enregistrée. Réessaie, ou fais-le plus tard dans les réglages, dans « Connexion ».',
  nextTime: 'La prochaine fois',
  onePress: 'Entre en un seul geste la prochaine fois',
  passkeyAbout:
    'Enregistre une clé d’accès : cet appareil te reconnaît ensuite à ton doigt, à ton visage ou au code qui le déverrouille. Il n’y a rien à retenir, et personne ne peut la voler à Wica.',
  savePasskey: 'Enregistrer une clé d’accès',
  notNow: 'Pas maintenant',

  loadingTexts: 'Les textes à accepter arrivent',
  textOf: 'Texte {{place}} sur {{total}}',
  accept: 'J’accepte',
  decline: 'Refuser et me déconnecter',

  haveApplication: 'Tu as Wica sur cet ordinateur ?',
  openInWica: 'Ouvrir cette page dans Wica',

  closeTab: 'Fermer cet onglet',
  tabStays: 'Ton navigateur garde cet onglet ouvert. Ferme-le toi-même.',
  readingEnd: 'Wica regarde comment la connexion s’est terminée',
  noAnswer: 'Wica ne répond pas',
  goToWica: 'Aller sur Wica',
}
