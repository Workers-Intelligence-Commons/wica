import type { Translated } from '@workers-intelligence-commons/wica-client/texts'
import type { help as english } from '../en/help.ts'

const SETTINGS_FILE = `Ici, Wica n’accède qu’à ce que permet ~/.config/wica/settings.json (ou
$XDG_CONFIG_HOME/wica/settings.json), un fichier que wica folders change pour toi.
Quand le fichier n’autorise ni ne refuse une demande, wica machine te la pose dans
son terminal, et tes réponses « toujours » s’ajoutent au fichier. Sans terminal où
la poser, par exemple s’il a démarré avec l’ordinateur, il refuse.
En plus des dossiers de "folders", le fichier contient ceux qui ne s’ouvrent
jamais, "deniedFolders", les programmes qu’il lance, "localServers", et ceux qu’il
ne lance jamais, "deniedLocalServers", les programmes dont il transmet les outils
à Wica, "programs", comme l’éditeur de wica acp sous le nom qu’il se donne, et
ceux dont il ne les transmet jamais, "deniedPrograms", les adresses où il envoie
des requêtes HTTP pour Wica, "destinations", et les actions qu’il te demande de
confirmer, "confirm". Aucun Wicamarade ne lit ni n’écrit les fichiers de Wica
lui-même, quels que soient les dossiers que tu ouvres.
Les commandes et les programmes de "localServers" ne se lancent que si "shell"
donne le nom du compte sous lequel wica tourne. Sinon ils sont refusés, sans te
demander. Ils ont alors tous les droits de ce compte, y compris sur les fichiers
de Wica.
Par exemple :
  {"folders": ["~/projets"], "shell": "ada",
   "destinations": {"allow": ["api.example.com"]}, "confirm": ["write"]}`

export const help: Translated<typeof english> = {
  all: `Utilisation : wica [commande] [options]

Connecte cet ordinateur à un Wica, pour que tes Wicamarades y travaillent.

  wica                    ouvre les écrans qui font tout ça, étape par étape
  wica pair <adresse>     fait de cet ordinateur une des machines d’un Wica
  wica machine            le connecte, jusqu’à ce que tu appuies sur Ctrl-C
  wica startup on|off     le connecte à chaque démarrage de l’ordinateur, ou non
  wica folders            liste ou change les dossiers ouverts aux Wicamarades
  wica status             dit où en est la connexion
  wica login <adresse>    connecte la ligne de commande à un Wica, pour un éditeur
  wica acp                sert un éditeur par l’Agent Client Protocol
  wica help [<commande>]  affiche cette aide, ou celle d’une commande
  wica --version          affiche la version

Chaque commande accepte -h ou --help, qui affiche son aide et ne lance rien.

${SETTINGS_FILE}`,
  pair: `Utilisation : wica pair <adresse> [--name <nom>] [--folder <chemin>]...
                 [--write-folder <chemin>]... [--startup] [--no-browser]

Fait de cet ordinateur une des machines du Wica à <adresse>, pour que ses
Wicamarades y travaillent. Tu acceptes dans ce Wica le code affiché ici, en
10 minutes au plus. Lance ensuite wica machine pour le connecter, sauf si tu as
donné --startup.

  --name <nom>              son nom dans Wica ; sinon, celui de l’ordinateur
  --folder <chemin>         un dossier que les Wicamarades peuvent lire ; répète
                            l’option pour en donner d’autres
  --write-folder <chemin>   un dossier qu’ils peuvent aussi modifier
  --startup                 le connecte maintenant, et à chaque démarrage de
                            l’ordinateur
  --no-browser              affiche le code et l’adresse au lieu d’ouvrir le
                            navigateur

${SETTINGS_FILE}`,
  machine: `Utilisation : wica machine

Connecte cet ordinateur au Wica dont il est une machine, et le garde connecté
jusqu’à ce que tu appuies sur Ctrl-C. Une seule connexion tourne à la fois.
wica startup on le garde connecté sans terminal.

${SETTINGS_FILE}`,
  status: `Utilisation : wica status [--json]

Dit à quel Wica cet ordinateur est connecté, où en est la connexion, si elle
démarre avec l’ordinateur et quels dossiers sont ouverts. Le code de sortie est 0
quand l’ordinateur est connecté, et 1 sinon.

  --json   l’affiche en JSON`,
  folders: `Utilisation : wica folders [add <chemin> [--write] | remove <chemin>]

Liste les dossiers que les Wicamarades peuvent ouvrir sur cet ordinateur, ou les
change. Une connexion en cours en tient compte tout de suite.

  --write   les laisse aussi modifier le dossier, pas seulement le lire`,
  startup: `Utilisation : wica startup [on | off]

Connecte cet ordinateur maintenant et à chaque démarrage, ou arrête de le faire.
Sans on ni off, dit lequel des deux est en place.`,
  login: `Utilisation : wica login <adresse> [--no-browser]

Connecte la ligne de commande au Wica à <adresse>, pour que wica acp y ait accès.
Wica s’ouvre dans le navigateur, où tu autorises la ligne de commande.

  --no-browser   pour un ordinateur sans navigateur, ou par SSH : ouvre l’adresse
                 affichée dans n’importe quel navigateur, autorise la ligne de
                 commande, et colle ici le code que la page affiche

Sans réponse au bout de 10 minutes, la connexion est abandonnée.`,
  acp: `Utilisation : wica acp [--server <adresse>]

Sert l’Agent Client Protocol à l’éditeur qui le lance, sur l’entrée et la sortie
standard. Il utilise le Wica à <adresse>, ou sans --server celui dont cet
ordinateur est une machine. Connecte-toi d’abord avec wica login.

  --server <adresse>   l’adresse d’un Wica, comme https://wica.example`,
}
