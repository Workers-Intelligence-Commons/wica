import type { models as english } from '../en/models.ts'
import type { Translated } from '../texts.ts'

export const models: Translated<typeof english> = {
  yoursAlone: 'Connecte les fournisseurs dont les modèles écrivent tes réponses.',
  yours:
    'Connecte les fournisseurs dont les modèles écrivent tes réponses. Les tiens passent en premier, puis ceux que ce Wica donne à tout le monde.',
  ofOrganization:
    'Les modèles que paie {{name}}. Les Wicamarades qui travaillent pour {{name}} s’en servent, et ses membres aussi quand ils commencent une conversation pour {{name}}.',
  ofWica:
    'Les modèles dont tout le monde sur ce Wica peut se servir, après ceux de la personne et ceux de son organisation.',
  testReplies: 'Des réponses écrites d’avance, pour essayer Wica gratuitement.',
  ready: 'Déjà prêt sur ce Wica, sans rien à connecter.',
  alwaysOn: 'Toujours actif.',
  keySince: 'Connecté avec une clé d’API le {{date}}.',
  planSince: 'Ton abonnement, connecté le {{date}}.',
  signedInSince: 'Connecté le {{date}}.',
  withdrawn: 'Plus proposés ici',
  withdrawnWhy:
    'Ce Wica ne propose plus ces fournisseurs, donc aucun de leurs modèles ne répond. Il garde encore la clé ou la connexion que tu as donnée, jusqu’à ce que tu la déconnectes.',
  keptSince: 'Gardé depuis le {{date}}.',
  servers: 'Tes propres serveurs de modèles',
  serversWhat:
    'Un serveur de modèles fait tourner des modèles sur un ordinateur à toi, par exemple llama.cpp ou vLLM. Wica le joint à son adresse, ou par une de tes machines quand elle seule peut le joindre.',
  addServer: 'Ajouter un serveur',
  removeServer: 'Retirer le serveur',
  removeServerAsk:
    'Retirer {{name}} ? Tes conversations et tes Wicamarades ne se servent plus de ses modèles. Le serveur, lui, continue de tourner.',
  disconnectAsk:
    'Déconnecter {{name}} ? Tes conversations et tes Wicamarades ne s’en servent plus, sauf si ce Wica ou une organisation y donne accès.',
  loading: 'Tes modèles arrivent',
  loadingOf: 'Les modèles de {{name}} arrivent',
  loadingHere: 'Les modèles de ce Wica arrivent',
  replaceKey: 'Remplacer la clé',
  addKey: 'Ajouter une clé d’API',
  pasteFirst: 'Colle une clé avant de connecter.',
  keyWarning:
    '{{name}} a accepté la clé, mais le modèle que Wica a essayé n’a pas pu répondre : {{warning}} Active les modèles que tu veux chez {{name}}.',
  addKeyFor: 'Ajouter une clé d’API pour {{name}}',
  createKey: 'Créer une clé chez {{name}}',
  key: 'Clé d’API',
  keyHint: 'Crée une clé chez {{name}}, puis colle-la ici. Wica ne la montre plus jamais.',
  keyPaste: 'Colle-la ici. Wica ne la montre plus jamais.',
  connect: 'Connecter',
  keyRefused:
    '{{provider}} a refusé cette clé. Vérifie que tu l’as copiée en entier, ou crées-en une nouvelle.',
  keyUnchecked:
    'Wica n’a pas pu joindre {{provider}} pour vérifier cette clé. Réessaie dans un moment.',
  signInTo: 'Te connecter chez {{name}}',
  signInOn: 'Connecte-toi sur la page de {{name}}. Wica termine la connexion quand tu reviens ici.',
  openPage: 'Ouvrir {{name}}',
  typeCode: 'Ouvre la page de {{name}} et écris ce code :',
  copyCode: 'Copier le code',
  codeWorks_one: 'Ce code marche pendant {{count}} minute.',
  codeWorks_other: 'Ce code marche pendant {{count}} minutes.',
  send: 'Envoyer',
  waiting: 'En attente de {{name}}',
  connected: '{{name}} est connecté.',
  aboutSubscriptions: 'sur les abonnements',
  understood: 'J’ai compris',
  done: 'Terminé',
  startAgain: 'Recommencer',
  serverDirect: '{{address}}, joint directement.',
  serverDirectKey: '{{address}}, joint directement, avec une clé.',
  serverThrough: '{{address}}, joint par {{machine}}.',
  serverThroughKey: '{{address}}, joint par {{machine}}, avec une clé.',
  serverMissing: 'Donne un nom au serveur, et son adresse.',
  serverNameHint: 'Pour reconnaître ses modèles, par exemple Llama à la maison.',
  address: 'Adresse',
  addressHint: 'L’adresse de son API, par exemple http://192.168.1.20:8080/v1.',
  speaks: 'Il parle',
  speaksHint: 'llama.cpp, vLLM et Ollama parlent Chat Completions.',
  reaches: 'Wica le joint',
  reachesHint: 'Par une machine si le serveur est sur un réseau qu’elle seule peut joindre.',
  directly: 'Directement',
  through: 'Par {{name}}',
  serverKey: 'Clé',
  serverKeyHint: 'Seulement si le serveur en demande une. Wica ne la montre plus jamais.',
  serverRefused: 'Le serveur a refusé cette clé.',
  serverUnreached:
    'Wica n’a pas trouvé de serveur de modèles à cette adresse. Vérifie l’adresse, et que le serveur tourne.',
  serverUnreachedBy:
    '{{machine}} n’a pas trouvé de serveur de modèles à cette adresse. Vérifie l’adresse, que le serveur tourne, et que {{machine}} est en ligne.',
  serverAddressWrong:
    'Cette adresse ne peut pas être celle d’un serveur de modèles. Elle doit commencer par http:// ou https:// et ne contenir aucune clé.',

  defaultYours:
    'Tes Wicamarades qui n’ont pas leur propre modèle répondent avec celui-ci. Choisir un modèle dans la pièce d’un Wicamarade lui donne le sien.',
  defaultOf:
    'Les Wicamarades de {{name}} qui n’ont pas leur propre modèle répondent avec celui-ci.',
  defaultHere:
    'Les Wicamarades sans modèle à eux, dont la personne ou l’organisation n’en a choisi aucun, répondent avec celui-ci.',
  untilWica: 'Tant que tu n’en choisis pas, c’est ce Wica qui choisit.',
  untilFirst:
    'Tant que tu n’en choisis pas, le premier modèle que ce Wica donne à tout le monde répond.',
  nobodyChose:
    'Personne n’en a choisi, donc le premier modèle accessible à {{name}} ou à ce Wica répond.',
  nobodyChoseYours:
    'Personne n’en a choisi, donc le premier modèle accessible à toi ou à ce Wica répond.',
  noModel:
    'Aucun modèle n’est encore accessible, donc le fournisseur Test répond avec des réponses écrites d’avance.',
  defaultTitle: 'Modèle par défaut',
  defaultLoading: 'Le modèle par défaut arrive',
  letWica: 'Laisser Wica choisir',
  signInWith: 'Se connecter avec {{name}}',
}
