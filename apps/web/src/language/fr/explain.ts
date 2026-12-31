import type { explain as english } from '../en/explain.ts'
import type { Translated } from '../texts.ts'

export const explain: Translated<typeof english> = {
  asking:
    'Clique sur n’importe quelle partie de l’écran pour savoir ce que c’est. Terminé pour arrêter.',
  rail: 'Tout ce qui dépasse une seule pièce : accueil, organisations, recherche, dépenses, réglages.',
  home: 'L’accueil : ce qui t’attend, et une porte vers chacun de tes Wicamarades.',
  organizations: 'Tes organisations. Choisis-en une pour voir ses Wicamarades. Moi : rien que toi.',
  search:
    'Cherche un message par ses mots, ou une pièce par son nom. Il s’ouvre là où il a été dit.',
  cost: 'L’argent vraiment dépensé ce mois-ci. Clique pour voir chaque clé et chaque jour.',
  spending:
    'Ce qui a été dépensé, par jour puis par clé. Appuie sur une clé pour voir à quoi ça a servi.',
  'spending-chart':
    'Chaque barre est un jour, ou une semaine. Appuie dessus, ou prends les flèches, pour la lire.',
  bank: 'Une banque : ce que d’autres peuvent encore dépenser sur ta clé, et qui a dépensé quoi.',
  contacts:
    'Tes contacts : les gens avec qui tu partages, et ceux qui demandent à en faire partie.',
  settings: 'Les réglages : tes modèles, les services reliés, tes machines, l’apparence de Wica.',
  person: 'Toi : ton profil, la corbeille et la déconnexion.',
  rooms: 'Les pièces de cette organisation : ses Wicamarades, puis tes questions rapides.',
  wicamarade: 'Un Wicamarade travaille pour toi. Entre dans sa pièce pour lui parler.',
  'new-wicamarade':
    'Crée un Wicamarade : dis ce que tu voudrais qu’il fasse, et il a un nom et une pièce.',
  'new-things': 'Crée quelque chose : un Wicamarade, un salon, un Wiconseil ou un dossier.',
  'quick-question': 'Une question rapide : demande ce que tu veux, sans Wicamarade.',
  hall: 'L’accueil : d’abord ce qui t’attend, puis les portes de tes Wicamarades.',
  pile: 'Ce qui t’attend. Ouvre, ou clique sur un crabe pour son histoire. Les crabes se lancent.',
  wall: 'Le mur de cette pièce : son nom, le retour à l’accueil et ce que tu peux y faire.',
  planned:
    'Le prochain réveil de ce Wicamarade. Clique pour voir ce qu’il a prévu et ce qu’il surveille.',
  errand:
    'Une longue démarche, étape par étape. Clique pour cocher, ajouter ou corriger une étape.',
  'back-room':
    'L’arrière-boutique : étagère, messages de Wica, notes, machines, conversation entière.',
  shelf: 'L’étagère : textes, pages et fichiers gardés ici. Ouvres-en un, ou dis quoi changer.',
  conversation:
    'La conversation, le plus récent en bas. Clique sur une ligne pour voir comment c’est fait.',
  composer:
    'Écris ici, puis envoie. Le trombone ajoute un fichier, le nom à côté choisit le modèle.',
  'settings-room':
    'Les réglages, rangés selon qui ils concernent : toi, tes organisations, ce Wica.',
  'trash-room':
    'La corbeille : ce que tu as supprimé, gardé 30 jours pour que tu puisses le reprendre.',
  'give-tool': 'Donne un outil à un Wicamarade : clique sur l’outil, ou glisse-le sur sa porte.',
  find: 'Cherche un mot dans cette conversation.',
  'room-menu':
    'Ce que tu fais moins souvent ici, comme renommer cette pièce ou la mettre à la corbeille.',
  'back-room-button':
    'L’étagère, les messages de Wica, les notes, les machines et la conversation entière.',
  back: 'Le retour à l’accueil, avec toutes tes pièces. Le nombre dit ce qui t’attend ailleurs.',
  'model-said':
    'Le modèle qui répond ici et son temps de réflexion. Seul qui gère la pièce peut les changer.',
  model:
    'Le modèle qui répond et son temps de réflexion. Chez un Wicamarade, ton choix reste le sien.',
  request: 'On attend ta réponse ici : le travail continue dès que tu la donnes.',
  stopped: 'Le travail s’est arrêté ici. Fais ce que dit cette feuille, puis appuie sur Reprendre.',
  'answer-here': 'Réponds à cette demande depuis l’accueil, sans entrer dans la pièce.',
  'settings-list':
    'Les parties des réglages, rangées selon qui elles concernent. Choisis-en une pour l’ouvrir.',
}
