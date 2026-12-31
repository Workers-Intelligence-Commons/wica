// Why Wica refuses something, in French, under the English sentence its code says (ADR 0098).

export const reasons = {
  // The account, the administration and who comes in
  'Sign in again, then delete your account within {{minutes}} minutes.':
    'Reconnecte-toi, puis supprime ton compte dans les {{minutes}} minutes.',
  'You are the only owner of an organization: give it another owner first.':
    'Une de tes organisations n’a que toi comme propriétaire : donne-lui d’abord un autre propriétaire.',
  'You are the only administrator of this Wica: name another administrator first.':
    'Ce Wica n’a que toi comme administrateur : nomme d’abord un autre administrateur.',
  'Nobody asks for an account here now.': 'Personne ne demande de compte ici en ce moment.',
  'Nobody waits for an account with this address any more.':
    'Plus personne n’attend de compte avec cette adresse.',
  'Nobody asks for an account here.': 'On ne demande pas de compte ici.',
  'Your request was not accepted. Ask again later.':
    'Ta demande n’a pas été acceptée. Redemande plus tard.',
  'Too many requests were sent. Try again in a few hours.':
    'Trop de demandes ont été envoyées. Réessaie dans quelques heures.',
  'Give an email address, such as ada@example.com.':
    'Donne une adresse e-mail, comme ada@example.com.',
  'Make someone else an owner first.': 'Donne d’abord un autre propriétaire à l’organisation.',
  'Make someone else an administrator first.': 'Nomme d’abord un autre administrateur.',
  'A guest has no account yet.': 'Un invité n’a pas encore de compte.',
  'Give the email address of the person.': 'Donne l’adresse e-mail de la personne.',
  'An organization needs an id of lowercase letters, digits and dashes, other than a word the addresses of Wica use, such as settings.':
    'L’identifiant d’une organisation s’écrit en minuscules, chiffres et tirets, et ne peut pas être un mot des adresses de Wica, comme settings.',
  'This code is not valid, or it was used already.': 'Ce code n’est pas bon, ou il a déjà servi.',
  'The mode is one of {{modes}}.': 'Le mode est l’un de ceux-ci : {{modes}}.',
  'A role is one of {{roles}}.': 'Le rôle est l’un de ceux-ci : {{roles}}.',
  'This account is the only owner of an organization.':
    'Ce compte est le seul propriétaire d’une organisation.',
  'This account is the only administrator.': 'Ce compte est le seul administrateur.',
  'Nobody needs a link here.': 'Personne n’a besoin de lien ici.',
  '{{name}} comes in through the SSO already.': '{{name}} entre déjà par le SSO.',
  'The SSO decides who has access here.': 'Le SSO décide qui a accès à ce Wica.',
  'This account has no access to this Wica any more.': 'Ce compte n’a plus accès à ce Wica.',
  'New accounts need an invitation from an administrator.':
    'Pour créer un compte, il faut l’invitation d’un administrateur.',
  'This link was used already, or it is too old.': 'Ce lien a déjà servi, ou il est trop vieux.',
  'Too many people give a password at this moment. Try again in a few seconds.':
    'Trop de personnes donnent un mot de passe en ce moment. Réessaie dans quelques secondes.',
  'Too many wrong passwords were tried. Try again in {{time}}, or come in another way.':
    'Trop de mauvais mots de passe ont été essayés. Réessaie dans {{time}}, ou entre d’une autre façon.',
  'a minute': 'une minute',
  'Give your email address.': 'Donne ton adresse e-mail.',
  'This Wica cannot send emails now. Try again later, or tell its administrator.':
    'Ce Wica ne peut pas envoyer d’e-mails pour l’instant. Réessaie plus tard, ou préviens son administrateur.',
  'Give an email address.': 'Donne une adresse e-mail.',
  'This Wica cannot send emails now. Try again later.':
    'Ce Wica ne peut pas envoyer d’e-mails pour l’instant. Réessaie plus tard.',
  'Give your email address and your password.': 'Donne ton adresse e-mail et ton mot de passe.',
  'This email address and this password do not go together.':
    'Cette adresse e-mail et ce mot de passe ne vont pas ensemble.',
  'Give the email address you will type with it.': 'Donne l’adresse e-mail que tu taperas avec.',
  'No account here has this passkey any more. Come in another way.':
    'Plus aucun compte n’a cette clé d’accès ici. Entre d’une autre façon.',
  'This passkey did not work. Try again, or come in another way.':
    'Cette clé d’accès n’a pas marché. Réessaie, ou entre d’une autre façon.',
  'This device did not make a passkey. Try again.':
    'Cet appareil n’a pas créé de clé d’accès. Réessaie.',
  'Choose a password of at least 15 characters. A few words in a row are easy to remember.':
    'Choisis un mot de passe d’au moins 15 caractères. Quelques mots à la suite sont faciles à retenir.',
  'Choose a password of at most 128 characters.':
    'Choisis un mot de passe de 128 caractères au plus.',
  'This password is among the first that someone would try. Choose a few words that have nothing to do with each other.':
    'Ce mot de passe est l’un des premiers que quelqu’un essaierait. Choisis quelques mots sans rapport entre eux.',
  'Nothing else lets you in. Add another way first.':
    'Tu n’as pas d’autre moyen d’entrer. Ajoutes-en un d’abord.',
  'No device of theirs has this endpoint.': 'Aucun de tes appareils n’a cette adresse.',
  'The text changed: read it again.': 'Le texte a changé : relis-le.',

  'Create your account first.': 'Crée d’abord ton compte.',

  // Sharing, contacts and links
  'Only an administrator of this Wica shares with everyone on it.':
    'Seul un administrateur de ce Wica partage avec tous ceux qui y sont.',
  'Only an admin or an owner of the organization shares with it.':
    'Seul un administrateur ou un propriétaire de l’organisation partage avec elle.',
  'You do not manage what this owner holds.': 'Tu ne gères pas ce que ce propriétaire possède.',
  'You manage it for its owner, and only its owner removes it for good.':
    'Tu le gères pour son propriétaire, et lui seul peut le supprimer pour de bon.',
  'You blocked them. Unblock them first.': 'Tu as bloqué cette personne. Débloque-la d’abord.',
  'Someone without an account comes only by a link.':
    'Quelqu’un qui n’a pas de compte ne peut venir que par un lien.',
  'They are not a contact of yours yet. Ask them first, then share it once they accept.':
    'Cette personne n’est pas encore dans tes contacts. Fais-lui d’abord une demande, puis partage quand elle aura accepté.',
  'It is theirs already.': 'C’est déjà à cette personne.',
  'Nobody gives themself an access.': 'On ne se donne pas un accès à soi-même.',
  'Someone without an account only reads a Wicamarade or a channel, or talks there.':
    'Quelqu’un qui n’a pas de compte peut seulement lire un Wicamarade ou un salon, ou y parler.',
  'A bank pays for a Wicamarade or a channel.': 'Une banque paie pour un Wicamarade ou un salon.',
  'Only a Wicamarade or a channel of the person, that no organization pays for, can be paid by a bank of theirs.':
    'Ta banque ne peut payer que pour un Wicamarade ou un salon à toi, qu’aucune organisation ne paie.',
  'The person has no such bank.': 'Tu n’as pas cette banque.',
  'Your place in the organization this is shared with ends by itself, so you cannot share it further.':
    'Ta place dans l’organisation avec qui c’est partagé a une fin prévue, donc tu ne peux pas le partager à ton tour.',
  'Nobody here has this username. Check it with them: it must be exact.':
    'Personne n’a ce nom d’utilisateur ici. Vérifie-le avec la personne : il doit être exact.',
  'A bank is shared with people one by one or by a link, to `use`.':
    'Une banque se partage avec une personne à la fois ou par un lien, et seulement pour s’en servir.',
  "You can't share this with them. Ask its owner.":
    'Tu ne peux pas partager ceci avec cette personne. Demande à son propriétaire.',
  'This is you.': 'C’est toi.',
  'Make an account first, to have a username and contacts.':
    'Crée d’abord un compte, pour avoir un nom d’utilisateur et des contacts.',
  'Use 2 to 30 small letters, digits and hyphens.':
    'Utilise de 2 à 30 lettres minuscules, chiffres et tirets.',
  '@{{username}} is taken, or looks too much like one that is.':
    '@{{username}} est déjà pris, ou ressemble trop à un nom déjà pris.',
  'You did this too many times. Wait a little, then try again.':
    'Tu l’as fait trop de fois. Attends un peu, puis réessaie.',
  'A link opens a Wicamarade, a channel or a bank.':
    'Un lien ouvre un Wicamarade, un salon ou une banque.',
  'By a link, people read, or read and talk.': 'Avec un lien, on peut lire, ou lire et parler.',
  'A bank is shared at the level `use`.': 'Une banque se partage seulement pour s’en servir.',
  'It has too many links. Close one first.': 'Il y a déjà trop de liens. Fermes-en un d’abord.',
  'Take the copy without `action`.': 'Prends la copie sans `action`.',
  'This link is closed. Ask whoever sent it for a new one.':
    'Ce lien est fermé. Demandes-en un nouveau à la personne qui te l’a envoyé.',
  'What it is for has at most {{most}} characters.':
    'Ce à quoi il sert tient en {{most}} caractères au plus.',
  'Give the text that leaves, or an empty one.': 'Donne le texte qui part, ou un texte vide.',
  'The instructions have at most {{most}} characters.':
    'Les consignes font {{most}} caractères au plus.',
  'Name only services this Wicamarade uses.':
    'Ne nomme que des services que ce Wicamarade utilise.',
  'Only its owner gives a copy of a Wicamarade.':
    'Seule la personne à qui est un Wicamarade en donne une copie.',
  'Come back tomorrow, or sign in.': 'Reviens demain, ou connecte-toi.',
  'Sign in to keep things in this room.': 'Connecte-toi pour garder des choses dans cette pièce.',

  // Banks and spending
  'Give an amount in dollars, from {{least}} to $10,000.':
    'Donne un montant en dollars, entre {{least}} et $10,000.',
  'A name has from 1 to {{most}} characters.': 'Un nom a de 1 à {{most}} caractères.',
  'A bank needs an API key of yours: a subscription cannot be shared, by the terms of its provider.':
    'Une banque a besoin d’une clé API à toi : les conditions du fournisseur interdisent de partager un abonnement.',
  'You have too many banks. Remove one first.': 'Tu as trop de banques. Supprimes-en une d’abord.',
  'They do not wait for credit any more.': 'Cette personne n’attend plus de crédit.',
  'Only a Wicamarade or a question of yours is paid so.':
    'Ce paiement ne marche que pour un Wicamarade ou une question rapide à toi.',
  'The organization it works for pays for it.':
    'L’organisation pour laquelle il travaille paie pour lui.',
  'A price is a number of dollars, 0 or more.': 'Un prix est un nombre de dollars, 0 ou plus.',
  'Name the model as <provider>/<model>.': 'Écris le modèle sous la forme <fournisseur>/<modèle>.',
  '`zone` is the name of a time zone, such as Europe/Paris.':
    'Le fuseau horaire s’écrit comme Europe/Paris.',
  'A day is written as 2026-12-29.': 'Un jour s’écrit comme 2026-12-29.',
  '`from` comes after `to`.': 'Le premier jour vient après le dernier.',
  'Ask for {{most}} days at most.': 'Demande {{most}} jours au plus.',
  'Wica could not read what may still be spent.':
    'Wica n’a pas pu lire ce qui peut encore être dépensé.',
  'Nobody told Wica what {{model}} costs, so it cannot be held to a limit. {{pricedBy}}':
    'Personne n’a dit à Wica ce que coûte {{model}}, donc il ne peut pas le tenir à une limite. {{pricedBy}}',
  'Whoever it belongs to can give its price on the page of spending.':
    'La personne à qui il appartient peut donner son prix sur la page des dépenses.',
  'Whoever runs the organization can give its price on the page of spending.':
    'Qui gère l’organisation peut donner son prix sur la page des dépenses.',
  'An administrator of this Wica can give its price.':
    'Un administrateur de ce Wica peut donner son prix.',

  // Wicamarades, channels and requests
  'Only whoever wrote a message changes it or has it answered again, or someone who manages this.':
    'Seule la personne qui a écrit un message peut le changer ou redemander une réponse, ou quelqu’un qui gère cette conversation.',
  'What you make works where you work: name no organization.':
    'Ce que tu crées travaille là où tu travailles : ne choisis pas d’organisation.',
  'You already have an agent named "{{name}}".':
    'Tu as déjà un Wicamarade qui s’appelle « {{name}} ».',
  'No access you have reaches this model: pick another one.':
    'Aucun de tes accès ne donne ce modèle : choisis-en un autre.',
  'Only those who manage it choose its model and how much it thinks: send this without them.':
    'Seuls ceux qui le gèrent choisissent son modèle et combien il réfléchit : envoie ton message sans les changer.',
  'Say what the agent may use.': 'Dis ce que le Wicamarade peut utiliser.',
  'The person may not use this, so they cannot give it: see list_what_to_give.':
    'Tu n’as pas le droit d’utiliser ceci, donc tu ne peux pas le donner.',
  'This agent does not have it.': 'Ce Wicamarade ne l’a pas.',
  'This conversation is no channel.': 'Cette conversation n’est pas un salon.',
  'A Wiconseil asks one question to those chosen at its start: start another one, or write to one of them in its own room.':
    'Un Wiconseil pose une seule question à ceux choisis au début : lances-en un autre, ou écris à l’un d’eux dans sa pièce.',
  'Nobody has answered yet: wait for one answer.':
    'Personne n’a encore répondu : attends une réponse.',
  'Whoever answered is no longer here, and none of the others has answered: nobody can write the card.':
    'Ceux qui ont répondu ne sont plus là, et aucun des autres n’a répondu : personne ne peut écrire la fiche.',
  'Give the question.': 'Écris la question.',
  'Choose at least two agents.': 'Choisis au moins deux Wicamarades.',
  '"after" and "limit" must be whole numbers.':
    'Le point de départ et la limite sont des nombres entiers.',
  'Give the message.': 'Écris le message.',
  'Only the person lets the agents go on.':
    'Seule la personne à qui ils répondent peut les laisser continuer.',
  'Nobody asks for this any more, so nothing was done.':
    'Plus personne ne demande ceci, donc rien n’a été fait.',
  'What this sheet shows has changed. Read it again.':
    'Ce que montre cette feuille a changé. Relis-la.',
  'An organization pays for this agent, so only those who manage the organization limit what it spends.':
    'Une organisation paie pour ce Wicamarade, donc seuls ceux qui la gèrent limitent ses dépenses.',
  'This Wica pays for the model this agent answers with, so only its administrators limit what it spends. A limit of yours holds once a key of yours pays.':
    'Ce Wica paie le modèle avec lequel ce Wicamarade répond, donc seuls ses administrateurs limitent ses dépenses. Ta limite comptera quand une clé à toi paiera.',
  'Someone else pays for the model this agent answers with, so a limit of yours would hold for nothing. It holds once a key of yours pays.':
    'Quelqu’un d’autre paie le modèle avec lequel ce Wicamarade répond, donc ta limite ne servirait à rien. Elle comptera quand une clé à toi paiera.',
  'Give the request the button sends.': 'Écris la demande que le bouton envoie.',
  'A request has at most {{most}} characters.': 'Une demande a {{most}} caractères au plus.',
  'A name has at most {{most}} characters.': 'Un nom a {{most}} caractères au plus.',
  'A person has at most {{most}} buttons: remove one first.':
    'Tu peux avoir {{most}} boutons au plus : supprimes-en un d’abord.',
  'Only its owner answers this one.': 'Seul son propriétaire répond à cette demande.',
  'There is no field {{name}} here.': 'Il n’y a pas de champ {{name}} ici.',
  '`until` must be an ISO 8601 date.': 'La date de fin n’est pas une date que Wica comprend.',
  '`until` is already past.': 'La date de fin est déjà passée.',
  '"query" must hold at least one word.': 'Écris au moins un mot à chercher.',
  '"limit" must be a whole number from 1.': 'La limite est un nombre entier, à partir de 1.',

  // What is planned, and notifications
  'a repeating timer repeats at most once a minute':
    'un minuteur se répète au plus une fois par minute',
  'give either a date or a delay, not both': 'donne une date ou un délai, pas les deux',
  '"{{date}}" is not an ISO 8601 date': '« {{date}} » n’est pas une date que Wica comprend',
  'the delay cannot be negative': 'le délai ne peut pas être négatif',
  'give a date, a delay or a period': 'donne une date, un délai ou une période',
  'this timer already fired or was cancelled': 'ce minuteur a déjà sonné, ou il a été arrêté',
  'this moment is already past': 'ce moment est déjà passé',
  'this timer no longer waits for {{from}}: it fires next at {{next}}':
    'ce minuteur n’attend plus {{from}} : il sonne maintenant à {{next}}',
  'only this time moves, and the one after it comes at {{next}}: give a moment no later than that':
    'seule cette fois est déplacée, et la suivante arrive à {{next}} : choisis un moment qui ne vient pas après',
  'this timer can no longer be put back': 'ce minuteur ne peut plus être remis',
  'this check can no longer be put back': 'cette surveillance ne peut plus être remise',
  'this agent has {{most}} other checks: cancel one, then put this one back':
    'ce Wicamarade surveille déjà {{most}} autres choses : arrêtes-en une, puis remets celle-ci',
  'This server sends no notification to this device.':
    'Ce serveur n’envoie pas de notifications à cet appareil.',
  'This server sends no notification by {{channel}}.':
    'Ce serveur n’envoie pas de notifications par {{channel}}.',
  'Wica sends at most {{most}} confirmation emails a day.':
    'Wica envoie au plus {{most}} e-mails de confirmation par jour.',
  'Wica could not send the confirmation to {{address}}.':
    'Wica n’a pas pu envoyer la confirmation à {{address}}.',
  'Wica could not make its key for notifications.':
    'Wica n’a pas pu créer sa clé pour les notifications.',
  'Notifications arrive in at most {{most}} places: remove one first.':
    'Les notifications arrivent à {{most}} endroits au plus : supprimes-en un d’abord.',

  // Tools, and the pages they show
  'Only the owner of this Wicamarade agrees to this, or someone who manages it.':
    'Seul le propriétaire de ce Wicamarade peut donner son accord, ou quelqu’un qui le gère.',
  'Whoever owns what this uses does not allow it: do without it, and tell the person.':
    'Le propriétaire de ce que cette page veut utiliser ne l’autorise pas.',
  'Wica does not allow this: do without it, or propose the change of permission to the person if they asked for something that needs it.':
    'Wica ne l’autorise pas.',
  'This Wica does not allow this: do without it, or propose the change of permission to the person if they asked for something that needs it.':
    'Les permissions de ce Wica ne l’autorisent pas.',
  'The organization does not allow this: do without it, or propose the change of permission to the person if they asked for something that needs it.':
    'Les permissions de l’organisation ne l’autorisent pas.',
  'The person does not allow this: do without it, or propose the change of permission to the person if they asked for something that needs it.':
    'Tes permissions ne l’autorisent pas.',
  'No page of a Connector came with that call.':
    'Aucune page d’un outil n’est venue avec cette étape.',
  'The Wicamarade may no longer use what brought this page.':
    'Le Wicamarade n’a plus le droit d’utiliser l’outil qui a apporté cette page.',
  'A page cannot ask that.': 'Une page ne peut pas demander cela.',
  'A page says at most {{most}} characters.': 'Une page dit {{most}} caractères au plus.',
  'No page came with that call.': 'Aucune page n’est venue avec cette étape.',
  'You have no machine {{machine}} that you may use.':
    'Tu n’as pas de machine {{machine}} que tu peux utiliser.',
  'It was removed.': 'Il a été supprimé.',
  'This service takes no key: sign in instead.':
    'Ce service ne prend pas de clé : connecte-toi plutôt.',
  'This server does not connect this address.': 'Ce serveur ne se connecte pas à cette adresse.',
  'A known service keeps its own address.': 'Un service que Wica connaît garde son adresse.',
  'This service does not offer this sign-in to Wica.':
    'Ce service ne propose pas cette connexion à Wica.',
  'Wica names its own tools with this name.': 'Wica donne ce nom à ses propres outils.',
  'Wica cannot connect this service yet.': 'Wica ne peut pas encore connecter ce service.',
  'Another account has this label.': 'Un autre compte porte ce nom.',
  'A skill of the same owner already has this name.':
    'Une compétence du même propriétaire porte déjà ce nom.',
  'The instructions are empty.': 'Les instructions sont vides.',
  'The instructions are longer than {{most}} characters.':
    'Les instructions dépassent {{most}} caractères.',

  // Files and the voice
  'Send the size of the file in Content-Length.': 'La taille du fichier manque dans l’envoi.',
  'This Wica keeps files of {{most}} MB at most.':
    'Ce Wica garde des fichiers de {{most}} Mo au plus.',
  'This file of {{size}} MB does not fit: your files take {{used}} MB, and this Wica keeps {{most}} MB for each person. Erase for good conversations or files on your shelves that you no longer need, or have an administrator raise the limit.':
    'Ce fichier de {{size}} Mo ne rentre pas : tes fichiers prennent {{used}} Mo, et ce Wica garde {{most}} Mo pour chaque personne. Efface pour de bon des conversations ou des fichiers de tes étagères dont tu n’as plus besoin, ou demande à un administrateur d’augmenter la limite.',
  'This file does not fit: the person this conversation belongs to has no room left for it. They can make some, or an administrator can raise the limit.':
    'Ce fichier ne rentre pas : la personne à qui appartient cette conversation n’a plus de place pour lui. Elle peut en faire, ou un administrateur peut augmenter la limite.',
  'This server of Wica does not reach the folder where the files are kept, so it would lose this one. Nothing was sent. Tell who runs this Wica.':
    'Ce serveur de Wica n’a pas accès au dossier où sont gardés les fichiers, donc il perdrait celui-ci. Rien n’a été envoyé. Préviens la personne qui s’occupe de ce Wica.',
  'The file did not arrive whole.': 'Le fichier n’est pas arrivé en entier.',
  'A tool returned this file, which goes with its conversation.':
    'Ce fichier vient d’un outil, et part avec sa conversation.',
  'This picture is for the wall of the room: take it down there.':
    'Cette image est pour le mur de la pièce : décroche-la de là.',
  'Only an image in PNG, JPEG, GIF, WebP, AVIF or BMP hangs on a wall.':
    'Seule une image en PNG, JPEG, GIF, WebP, AVIF ou BMP s’accroche au mur.',
  'There is no change to undo.': 'Il n’y a aucun changement à annuler.',
  'This file is on the shelf: erase it from there.':
    'Ce fichier est sur l’étagère : efface-le de là.',
  'Say it in ten minutes at most.': 'Dis-le en dix minutes au plus.',
  'Wica cannot read this recording.': 'Wica ne peut pas lire cet enregistrement.',
  'This message has no more words.': 'Il n’y a plus rien à lire dans ce message.',
  'The voice did not answer. Try again.': 'La voix n’a pas répondu. Réessaie.',
  'The provider of the voice refused the key. Whoever connected it can connect it again.':
    'Le fournisseur de la voix a refusé la clé. La personne qui l’a connectée peut la connecter à nouveau.',
  'The provider of the voice has too much to do now. Try again in a moment.':
    'Le fournisseur de la voix a trop à faire en ce moment. Réessaie dans un instant.',
  'The provider of the voice refused this. Try again, or write instead.':
    'Le fournisseur de la voix a refusé. Réessaie, ou écris plutôt.',

  // Machines
  'The name must be a short text.': 'Le nom est un texte court.',
  'The suite, the public key and the proof must be texts.':
    'La machine n’a pas envoyé ce qu’il faut pour se connecter.',
  'The description of the machine is malformed.': 'La description de la machine est mal écrite.',
  'The pairing secret is missing.': 'Il manque le secret qui relie la machine.',
  'Local servers run on every machine of the person, and you were not given every one.':
    'Les outils locaux tournent sur toutes les machines de la personne, et tu n’as pas accès à toutes.',
  'The code must be a text.': 'Le code est un texte.',
  'This server registers no endpoint.': 'Ce serveur n’ajoute pas de machine par son adresse.',
  'The address must be an http or https address.': 'L’adresse commence par http ou https.',
  'This server does not reach that address.': 'Ce serveur ne peut pas joindre cette adresse.',
  'The command must be a text and its arguments a list of texts.':
    'La commande est un texte, et ses arguments une liste de textes.',
  'This computer is not connected to Wica as a machine now.':
    'Cet ordinateur n’est pas connecté à Wica pour l’instant.',
  'No folder is there. The one with almost this name is {{near}}. If it is likely the one meant, propose that one at once: the person reads its path and accepts or refuses.':
    'Il n’y a pas de dossier à cet endroit. Celui qui a presque ce nom est {{near}}.',
  'No folder of this computer has this full path. Ask the person for its exact name and where it is.':
    'Aucun dossier de cet ordinateur n’est à cet endroit. Vérifie son nom exact et où il se trouve.',
  'This path goes through a link. The folder itself is {{path}}.':
    'Ce chemin passe par un raccourci. Le vrai dossier est {{path}}.',
  'The settings of this computer never open this folder.':
    'Les réglages de cet ordinateur n’ouvrent jamais ce dossier.',
  'The system does not say which account Wica runs under.':
    'Le système ne dit pas sous quel compte Wica tourne.',
  'The settings of this computer could not be changed.':
    'Les réglages de cet ordinateur n’ont pas pu être changés.',
  'Wica does not send this key or sign-in through the machine {{machine}}, because the person whose machine it is does not manage it.':
    'Wica n’envoie pas cette clé ou cette connexion par la machine {{machine}}, parce que la personne à qui est la machine ne la gère pas.',

  // Models and their providers
  '{{name}} did not answer in time.': '{{name}} n’a pas répondu à temps.',
  '{{name}} answered with the error {{status}}.': '{{name}} a répondu par l’erreur {{status}}.',
  '{{name}} could not be reached, or did not answer with its models.':
    'Wica n’a pas pu joindre {{name}}, ou n’a pas reçu ses modèles.',
  '{{name}} refused this key, with the error {{status}}.':
    '{{name}} a refusé cette clé, avec l’erreur {{status}}.',
  '{{name}} refused this key.': '{{name}} a refusé cette clé.',
  'This is not an address.': 'Ce n’est pas une adresse.',
  'The address starts with http:// or https://.': 'L’adresse commence par http:// ou https://.',
  'Give the key in its own field, not in the address.':
    'Donne la clé dans son champ, pas dans l’adresse.',
  'The address ends before any ? or #.': 'L’adresse s’arrête avant tout ? ou #.',
  'This provider takes no setting {{name}} of this form.':
    'Ce fournisseur n’accepte pas le réglage {{name}} sous cette forme.',
  'This server keeps no secrets.': 'Ce serveur ne garde pas de clés.',
  'No access reaches this model: pick another one.':
    'Aucun accès ne donne ce modèle : choisis-en un autre.',
  'This provider has no sign-in: use connect_model_key.':
    'On ne se connecte pas à ce fournisseur avec un compte : donne-lui une clé.',
  'Connect a provider of your own first: Wica lends no model to set things up.':
    'Connecte d’abord un fournisseur à toi : Wica ne prête pas de modèle pour tout préparer.',
  'No model can answer here yet. Connect a provider of models first.':
    'Aucun modèle ne peut encore répondre ici. Connecte d’abord un fournisseur de modèles.',
  'Wica could not read its storage.': 'Wica n’a pas pu lire ses données.',
  'This server is behind a machine you may not use.':
    'Ce serveur est derrière une machine que tu ne peux pas utiliser.',
  'This Wica reaches no machine.': 'Ce Wica ne peut joindre aucune machine.',
  'The sign-in to {{name}} expired: sign in again.':
    'La connexion à {{name}} a expiré : reconnecte-toi.',
  'Wica could not read the access to {{name}} for now.':
    'Wica ne peut pas lire l’accès à {{name}} pour l’instant.',
  'Wica could not use the access to {{name}}: connect it again.':
    'Wica n’a pas pu utiliser l’accès à {{name}} : connecte-le à nouveau.',
  'The access to {{name}} does not work on this Wica: connect it again.':
    'L’accès à {{name}} ne marche pas sur ce Wica : connecte-le à nouveau.',
  'Nobody connected {{name}}: connect a key or sign in, or choose another model.':
    'Personne n’a connecté {{name}} : connecte une clé ou un compte, ou choisis un autre modèle.',
  'The {{provider}} key behind the bank {{name}} is gone.':
    'La clé {{provider}} de la banque {{name}} n’existe plus.',
  'The bank {{name}} pays only for models of {{provider}}. Choose one of them.':
    'La banque {{name}} paie seulement les modèles de {{provider}}. Choisis l’un d’eux.',
  'Wica knows no model named {{name}}.': 'Wica ne connaît pas de modèle nommé {{name}}.',
  'This Wica offers no model named {{name}}. Choose another one for this Wicamarade.':
    'Ce Wica ne propose pas de modèle nommé {{name}}. Choisis-en un autre pour ce Wicamarade.',
  'This server keeps no secrets, so it cannot call {{name}}.':
    'Ce serveur ne garde pas de clés, donc il ne peut pas appeler {{name}}.',
  'the rights to this model could not be checked':
    'Wica n’a pas pu vérifier les droits sur ce modèle',
  'this agent may no longer use the access that pays for its model':
    'ce Wicamarade n’a plus le droit d’utiliser l’accès qui paie son modèle',
  'this agent may no longer use its model': 'ce Wicamarade n’a plus le droit d’utiliser son modèle',

  // Notes
  'No note is at this path.': 'Il n’y a pas de note à cet endroit.',
  'Give the path of a note.': 'Donne le chemin d’une note.',
  'A path never goes up with `..`.': 'Un chemin ne remonte jamais avec « .. ».',
  'You may not change these notes.': 'Tu ne peux pas changer ces notes.',
  'A path starts with own/, agent/<id>/, person/, organization/<id>/ or instance/.':
    'Un chemin commence par own/, agent/<id>/, person/, organization/<id>/ ou instance/.',
  'Your instructions hold at most {{most}} characters, since every conversation reads them. Keep the rest in other notes.':
    'Les instructions tiennent en {{most}} caractères au plus, car elles sont relues à chaque conversation. Garde le reste dans d’autres notes.',
  'This note changed since you read it. Read it again before you change it.':
    'Cette note a changé depuis que tu l’as lue. Relis-la avant de la changer.',
  'This note changed meanwhile. Read it again.': 'Cette note a changé entre-temps. Relis-la.',
  'This note changed meanwhile.': 'Cette note a changé entre-temps.',
  'This regular expression does not read.': 'Wica ne comprend pas cette expression régulière.',
  'Name the note, outside the trash.': 'Donne un nom à la note, en dehors de la corbeille.',
  'This passage is not in the note.': 'Ce passage n’est pas dans la note.',
  'This passage is in the note {{count}} times. Give a longer passage, or ask to replace every occurrence.':
    'Ce passage est {{count}} fois dans la note. Donne un passage plus long, ou demande de remplacer partout.',
  'A note moves only within its root.':
    'Une note se déplace seulement parmi celles du même propriétaire.',
  'A note is already at this path.': 'Il y a déjà une note à cet endroit.',

  // Permissions
  'The level {{level}} takes no id.': 'Le niveau {{level}} ne prend pas d’identifiant.',
  'Unknown level.': 'Wica ne connaît pas ce niveau.',
  'The person has no such program.': 'Tu n’as pas ce programme.',
  'The answer is no, ask, yolo or above.':
    'La réponse est « Non », « Demander », « YOLO », ou celle du niveau au-dessus.',
  'Name a service or a machine, not both.': 'Choisis un outil ou une machine, pas les deux.',
  'It is not among what may be named there: read_permissions.':
    'Ce n’est pas dans la liste de ce que tu peux choisir ici.',
  'Name a tool, or leave it out.': 'Choisis une action, ou laisse le choix vide.',
  'Only its owner lets this Wicamarade do more.':
    'Seul son propriétaire peut laisser ce Wicamarade en faire plus.',
  'alone goes with yolo for everything.':
    'Pour enlever les réponses plus strictes, choisis « YOLO » pour tout.',

  // The settings of this Wica
  'Someone else changed this at the same moment. Look at it, then save again.':
    'Quelqu’un d’autre a changé ce réglage au même moment. Regarde-le, puis enregistre à nouveau.',
  'This Wica has no key to keep a secret with.': 'Ce Wica n’a pas de clé pour garder un secret.',
  'This Wica has no such setting.': 'Ce Wica n’a pas ce réglage.',
  'Give the name of the model.': 'Donne le nom du modèle.',
  'The name of the model is too long.': 'Le nom du modèle est trop long.',
  'Give the client ID.': 'Donne l’identifiant client.',
  'The client ID is too long.': 'L’identifiant client est trop long.',
  'Give the federation rule.': 'Donne la règle de fédération.',
  'The federation rule is too long.': 'La règle de fédération est trop longue.',
  'Give the organization.': 'Donne l’organisation.',
  'The organization is too long.': 'L’organisation est trop longue.',
  'Give the service account.': 'Donne le compte de service.',
  'The service account is too long.': 'Le compte de service est trop long.',
  'Give the address emails come from.': 'Donne l’adresse d’où partent les e-mails.',
  'The address emails come from is too long.':
    'L’adresse d’où partent les e-mails est trop longue.',
  'Give the email server.': 'Donne le serveur d’e-mail.',
  'The email server is too long.': 'Le serveur d’e-mail est trop long.',
  'Give the address that receives the email.': 'Donne l’adresse qui reçoit l’e-mail.',
  'The address that receives the email is too long.':
    'L’adresse qui reçoit l’e-mail est trop longue.',
  'Give the name of the bucket.': 'Donne le nom du bucket.',
  'The name of the bucket is too long.': 'Le nom du bucket est trop long.',
  'Give the region.': 'Donne la région.',
  'The region is too long.': 'La région est trop longue.',
  'Give the access key ID.': 'Donne l’identifiant de la clé du bucket.',
  'The access key ID is too long.': 'L’identifiant de la clé du bucket est trop long.',
  'The address starts with http:// or https://, such as {{example}}.':
    'L’adresse commence par http:// ou https://, comme {{example}}.',
  'The address holds a name or a password. Put them in their own fields.':
    'L’adresse contient un nom ou un mot de passe. Mets-les dans leurs propres champs.',
  'Each price is a number of dollars, 0 or more.':
    'Chaque prix est un nombre de dollars, 0 ou plus.',
  'The price is a number of dollars, 0 or more.': 'Le prix est un nombre de dollars, 0 ou plus.',
  'Give the name of the header, such as X-Forwarded-For.':
    'Donne le nom de l’en-tête, comme X-Forwarded-For.',
  'Wica writes this header itself. Give another one.':
    'Wica écrit lui-même cet en-tête. Donnes-en un autre.',
  'The number of proxies goes from 1 to {{most}}.': 'Le nombre de proxys va de 1 à {{most}}.',
  'A range that ends in /0 is every address, so anyone could write who they are. Give the addresses of the proxy alone.':
    'Une plage qui finit par /0 contient toutes les adresses, donc n’importe qui pourrait se faire passer pour quelqu’un d’autre. Donne seulement les adresses du proxy.',
  'Give at most 100 addresses.': 'Donne 100 adresses au plus.',
  '“{{address}}” is no address, such as 203.0.113.4 or 203.0.113.0/24.':
    '« {{address}} » n’est pas une adresse, comme 203.0.113.4 ou 203.0.113.0/24.',
  "You reached this Wica from {{address}}, which is on the internet and is not an address you gave for the proxy. If it is the proxy's, add it. If it is yours, you came without the proxy: open this Wica as everyone does.":
    'Ta demande est arrivée de {{address}}, qui est sur internet et ne fait pas partie des adresses que tu as données pour le proxy. Si c’est celle du proxy, ajoute-la. Si c’est la tienne, tu ne passes pas par le proxy : ouvre ce Wica comme tout le monde.',
  'Your own request had no address in the header {{header}}. Look at the name of the header in the settings of the proxy, and open this Wica through it.':
    'Ta propre demande n’avait pas d’adresse dans l’en-tête {{header}}. Vérifie le nom de l’en-tête dans les réglages du proxy, et ouvre ce Wica en passant par lui.',
  'Your own request had fewer than {{count}} addresses in the header {{header}}. Try a smaller number of proxies.':
    'Ta propre demande avait moins de {{count}} adresses dans l’en-tête {{header}}. Essaie un plus petit nombre de proxys.',
  'Give the name of each group.': 'Donne le nom de chaque groupe.',
  'The group {{group}} is there twice.': 'Le groupe {{group}} est là deux fois.',
  'An organization has an id of lowercase letters, digits and dashes, such as sales.':
    'L’identifiant d’une organisation s’écrit en minuscules, chiffres et tirets, comme ventes.',
  'No Connector needs a client of this vendor.':
    'Aucun outil n’a besoin d’un client de ce fournisseur.',
  'Give the client secret.': 'Donne le secret du client.',
  'The sender is an address such as Wica <wica@example.org>.':
    'L’expéditeur est une adresse comme Wica <wica@example.org>.',
  'The server is a name such as smtp.example.org, with no http:// before it.':
    'Le serveur est un nom comme smtp.example.org, sans http:// devant.',
  'A port is a whole number from 1 to 65535.': 'Un port est un nombre entier de 1 à 65535.',
  'Give the password of the email account.': 'Donne le mot de passe du compte e-mail.',
  'Set how this Wica sends emails first.': 'Règle d’abord comment ce Wica envoie ses e-mails.',
  'This Wica sends no email yet.': 'Ce Wica n’envoie pas encore d’e-mails.',
  'Give one email address, such as ada@example.org.':
    'Donne une seule adresse e-mail, comme ada@example.org.',
  'This Wica has no visitor without an account.': 'Ce Wica n’a pas de visiteurs sans compte.',
  'A number a day is a whole number from 0 to {{most}}.':
    'Un nombre par jour est un nombre entier de 0 à {{most}}.',
  'The largest file is a whole number of megabytes from 1 to {{most}}.':
    'Le plus grand fichier est un nombre entier de mégaoctets, de 1 à {{most}}.',
  'Make a token for the directory first.': 'Crée d’abord un jeton pour l’annuaire.',
  'Give the name of one claim, such as oid.': 'Donne le nom d’un seul champ du SSO, comme oid.',
  'People may change what {{claim}} says, or two of them may share it. Give a claim that names one person for good.':
    'On peut changer ce que dit {{claim}}, ou deux personnes peuvent avoir le même. Donne un champ qui désigne une seule personne, pour toujours.',

  // Where the files are kept
  'Wica already keeps the files in this place, so nothing changed.':
    'Wica garde déjà les fichiers à cet endroit, donc rien n’a changé.',
  'The files are already changing place. Wait until they have, or stop it, then change it again.':
    'Les fichiers sont déjà en train de changer de place. Attends que ce soit fini, ou arrête-le, puis recommence.',
  'The number of missing files changed. Look at it again.':
    'Le nombre de fichiers manquants a changé. Regarde à nouveau.',
  'The files changed place a moment ago. Wait a minute.':
    'Les fichiers viennent de changer de place. Attends une minute.',
  'Files that are only there: {{count}}. Nothing was forgotten. Look at it again.':
    'Fichiers qui ne sont que là-bas : {{count}}. Rien n’a été oublié. Regarde à nouveau.',
  'Files that are only there: {{count}}. Nothing changed. Look at it again.':
    'Fichiers qui ne sont que là-bas : {{count}}. Rien n’a changé. Regarde à nouveau.',
  'The files changed place. Look at it again.':
    'Les fichiers ont changé de place. Regarde à nouveau.',
  '{{reason}} The files were going there. Stop that change first.':
    '{{reason}} Les fichiers étaient en route vers cet endroit. Arrête d’abord ce changement.',
  '{{reason}} The files are there now, so Wica cannot tell whether this is the same place, nor copy them. Make it work first, or leave it if it is gone for good.':
    '{{reason}} Les fichiers y sont en ce moment, donc Wica ne peut ni savoir si c’est le même endroit, ni les copier. Remets-le d’abord en marche, ou quitte-le s’il a disparu pour de bon.',
  'The name of a bucket has letters, digits, dashes and dots only.':
    'Le nom d’un bucket contient seulement des lettres, des chiffres, des tirets et des points.',
  'Give the secret access key.': 'Donne la clé secrète du bucket.',
  'The files are not in an S3 service.': 'Les fichiers ne sont pas dans un service S3.',
  'This service works, so nothing changed. Keep the files here instead: Wica copies them first, and none is lost.':
    'Ce service marche, donc rien n’a changé. Choisis plutôt de garder les fichiers ici : Wica les copie d’abord, et aucun n’est perdu.',
  'This Wica runs on several servers, and one of them does not see the files that another one keeps where it runs. The files stayed where they were. Give these servers one folder in common, or leave the files in an S3 service.':
    'Ce Wica tourne sur plusieurs serveurs, et l’un d’eux ne voit pas les fichiers qu’un autre garde chez lui. Les fichiers sont restés où ils étaient. Donne à ces serveurs un dossier commun, ou laisse les fichiers dans un service S3.',
  'This Wica runs on several servers, and one of them does not find in this bucket what another one put there. The files stayed where they were. Give an address that leads every server to the same bucket.':
    'Ce Wica tourne sur plusieurs serveurs, et l’un d’eux ne trouve pas dans ce bucket ce qu’un autre y a mis. Les fichiers sont restés où ils étaient. Donne une adresse qui mène tous les serveurs au même bucket.',
  'The server {{server}} does not reach the files. {{problem}}':
    'Le serveur {{server}} n’a pas accès aux fichiers. {{problem}}',
  'The server {{server}} does not see the files, which are kept in a folder. Give it the folder that holds them, at the same path as on the other servers, then start it again. Or use an S3 service, which every server reaches.':
    'Le serveur {{server}} ne voit pas les fichiers, qui sont gardés dans un dossier. Donne-lui ce dossier, au même chemin que sur les autres serveurs, puis redémarre-le. Ou utilise un service S3, que tous les serveurs peuvent joindre.',
  'The server {{server}} does not see the files in the bucket {{bucket}}. Check that the address of the service leads this server to the same bucket as the others.':
    'Le serveur {{server}} ne voit pas les fichiers du bucket {{bucket}}. Vérifie que l’adresse du service mène ce serveur au même bucket que les autres.',
  '{{what}} does not work. It said: {{said}}. The same goes for {{names}}.':
    '{{what}} ne marche pas. Voici sa réponse : {{said}}. C’est pareil pour {{names}}.',
  '{{problem}} The same goes for {{names}}.': '{{problem}} C’est pareil pour {{names}}.',

  // A service that does not work: its name, then what is wrong with it. Every name here is masculine
  // in French, so that what follows agrees with each of them.
  'The folder where this Wica runs': 'Le dossier où tourne ce Wica',
  'The folder of the files': 'Le dossier des fichiers',
  'The place for the files': 'L’endroit prévu pour les fichiers',
  'The bucket {{bucket}}': 'Le bucket {{bucket}}',
  'The email server': 'Le serveur d’e-mail',
  'The email server {{host}}': 'Le serveur d’e-mail {{host}}',
  'The email service': 'Le service d’e-mail',
  'The service at {{address}}': 'Le service {{address}}',
  'The model server at {{address}}': 'Le serveur de modèles {{address}}',
  '{{what}} cannot be found. Check its address.': '{{what}} est introuvable. Vérifie son adresse.',
  '{{what}} does not answer. Check its address and its port, and that it is running.':
    '{{what}} ne répond pas. Vérifie son adresse et son port, et qu’il est bien en marche.',
  '{{what}} has a certificate that Wica does not trust.':
    '{{what}} a un certificat auquel Wica ne fait pas confiance.',
  '{{what}} does not encrypt the connection this way. Choose another security.':
    '{{what}} ne chiffre pas la connexion de cette façon. Choisis une autre sécurité.',
  '{{what}} did not answer in time. Check its address and its port.':
    '{{what}} n’a pas répondu à temps. Vérifie son adresse et son port.',
  '{{what}} refuses the account, the password or the key.':
    '{{what}} refuse le compte, le mot de passe ou la clé.',
  '{{what}} needs its secret access key again, because Wica can no longer read the saved one. Give it once more.':
    '{{what}} a de nouveau besoin de sa clé secrète, car Wica ne peut plus lire celle qui est enregistrée. Redonne-la.',
  '{{what}} does not know this access key ID.': '{{what}} ne connaît pas cet identifiant de clé.',
  '{{what}} refuses this secret access key.': '{{what}} refuse cette clé secrète.',
  '{{what}} does not exist at this address.': '{{what}} n’existe pas à cette adresse.',
  '{{what}} does not let this key write, read and remove files.':
    '{{what}} ne laisse pas cette clé écrire, lire et supprimer des fichiers.',
  '{{what}} cannot be written to.':
    '{{what}} ne se laisse pas modifier : Wica ne peut rien y écrire.',
  '{{what}} is full.': '{{what}} est plein.',
  '{{what}} does not work.': '{{what}} ne marche pas.',
  '{{what}} does not work. It said: {{said}}.':
    '{{what}} ne marche pas. Voici sa réponse : {{said}}.',
  '{{what}} refuses this API key.': '{{what}} refuse cette clé API.',
  '{{what}} asks for an API key. Give one, then save again.':
    '{{what}} demande une clé API. Donnes-en une, puis enregistre à nouveau.',
  '{{what}} answers with the error {{status}}. Try again once it works.':
    '{{what}} répond par l’erreur {{status}}. Réessaie quand il marchera.',
  '{{what}} has no model named {{model}}. It has {{some}} and others.':
    '{{what}} n’a pas de modèle nommé {{model}}. Il a {{some}} et d’autres.',
  '{{what}} has no model named {{model}}. It has {{some}}.':
    '{{what}} n’a pas de modèle nommé {{model}}. Il a {{some}}.',
  'Wica can no longer read the saved API key of this model, because its master key is another one. Give it again.':
    'Wica ne peut plus lire la clé API enregistrée pour ce modèle, car sa clé principale a changé. Redonne-la.',
  'Wica can no longer read the saved API key of this service, because its master key is another one. Give it again.':
    'Wica ne peut plus lire la clé API enregistrée pour ce service, car sa clé principale a changé. Redonne-la.',
  'Wica can no longer read the saved password of the email account, because its master key is another one. Give it again.':
    'Wica ne peut plus lire le mot de passe enregistré du compte e-mail, car sa clé principale a changé. Redonne-le.',
  'Wica can no longer read the saved secret access key of the bucket {{bucket}}, because its master key is another one. Give it again.':
    'Wica ne peut plus lire la clé secrète enregistrée du bucket {{bucket}}, car sa clé principale a changé. Redonne-la.',
  'The SSO refuses this Wica itself, so nobody can come in through it ({{why}}). The client identifier or its secret is not the one the SSO has. Whoever runs the server copies both from the page of this client at the SSO into WICA_SSO_CLIENT_ID and WICA_SSO_CLIENT_SECRET, then starts Wica again.':
    'Le SSO refuse ce Wica lui-même, donc personne ne peut entrer par lui ({{why}}). L’identifiant client ou son secret n’est pas celui que connaît le SSO. La personne qui s’occupe du serveur copie les deux depuis la page de ce client sur le SSO dans WICA_SSO_CLIENT_ID et WICA_SSO_CLIENT_SECRET, puis redémarre Wica.',
  'This Wica cannot reach the SSO at {{issuer}}, so nobody can come in through it ({{why}}). Look whether it runs, and whether WICA_SSO_URL is the address it gives itself.':
    'Ce Wica ne peut pas joindre le SSO à {{issuer}}, donc personne ne peut entrer par lui ({{why}}). Regarde s’il est en marche, et si WICA_SSO_URL est bien l’adresse qu’il se donne.',
  'The SSO sent someone back, and this Wica could not believe its answer ({{why}}). Look at the settings of the client at the SSO: it uses the authorization code flow, and its return address is {{address}}.':
    'Le SSO a renvoyé quelqu’un ici, mais ce Wica n’a pas pu se fier à sa réponse ({{why}}). Regarde les réglages du client sur le SSO : il utilise le flux « authorization code », et son adresse de retour est {{address}}.',
  'The SSO lets people in without saying that it confirmed their address (email_verified), so this Wica cannot find the account they had by it. Have the SSO send that claim as true for the addresses it confirmed, or give people a link under Accounts, which ties their account to the SSO.':
    'Le SSO laisse entrer des gens sans dire qu’il a confirmé leur adresse (email_verified), donc ce Wica ne peut pas retrouver grâce à elle le compte qu’ils avaient. Règle le SSO pour qu’il envoie ce champ à true pour les adresses confirmées, ou donne à chacun un lien sous Comptes, qui rattache son compte au SSO.',

  // The shelf and the errands
  'No step of this sheet has this id.': 'Cette étape n’est plus dans la démarche.',
  'No sheet is on this wall.': 'Il n’y a pas de démarche au mur de cette pièce.',
  'Give each step a name.': 'Donne un nom à chaque étape.',
  'A name has at most {{most}} characters. Put the rest in the description.':
    'Un nom a {{most}} caractères au plus. Mets le reste dans la description.',
  'A description has at most {{most}} characters. Write the rest in a text of the shelf, and name it in things.':
    'Une description a {{most}} caractères au plus. Écris le reste dans un texte de l’étagère, et attache-le à l’étape.',
  'A step shows at most {{most}} things.': 'Une étape montre {{most}} choses au plus.',
  'Nothing on the shelf of this conversation has the id {{id}}.':
    'Il n’y a rien sur l’étagère de cette conversation avec l’identifiant {{id}}.',
  'A sheet hangs in the room of a Wicamarade.':
    'Une démarche s’accroche dans la pièce d’un Wicamarade.',
  'Give the title of the errand.': 'Donne le titre de la démarche.',
  'A title has at most {{most}} characters.': 'Un titre a {{most}} caractères au plus.',
  'A sheet holds at most {{most}} steps. Remove some that are done first.':
    'Une démarche a {{most}} étapes au plus. Enlève d’abord des étapes déjà faites.',
  'Nothing on this shelf has this id.': 'Ceci n’est plus sur cette étagère.',
  'This is not a folder.': 'Ce n’est pas un dossier.',
  'This works on a text.': 'Ceci marche seulement sur un texte.',
  'This works on a page.': 'Ceci marche seulement sur une page.',
  'This works on a file.': 'Ceci marche seulement sur un fichier.',
  'A text holds at most {{most}} characters.': 'Un texte a {{most}} caractères au plus.',
  'This shelf holds {{most}} things, the most it can. Erase some first.':
    'Cette étagère est pleine : elle garde déjà {{most}} choses. Efface-en d’abord.',
  'This version is no longer kept. Read the text again, then change it.':
    'Cette version n’est plus gardée. Relis le texte, puis change-le.',
  'This passage is not in the text as it is now. Read the text again, then give the passage as it is written there.':
    'Ce passage n’est plus dans le texte. Relis le texte, puis reprends le passage tel qu’il est écrit.',
  'This passage is in the text {{count}} times. Give a longer one, or ask to replace every one.':
    'Ce passage est {{count}} fois dans le texte. Donnes-en un plus long, ou demande de remplacer partout.',
  'Give the text a name.': 'Donne un nom au texte.',
  'Read this text first, then give the version you read.': 'Lis d’abord ce texte, puis change-le.',
  'Give it a name.': 'Donne-lui un nom.',
  'No page you wrote was shown by that call. A page a service brought cannot be kept.':
    'Cette étape n’a pas montré de page écrite par le Wicamarade. Une page apportée par un outil ne peut pas être gardée.',
  'A page holds at most {{most}} characters.': 'Une page contient {{most}} caractères au plus.',
  'No file of this conversation is there.': 'Ce fichier n’est pas dans cette conversation.',
  'This is not a page.': 'Ce n’est pas une page.',
  'The Wicamarade that made this page is no longer here.':
    'Le Wicamarade qui a fait cette page n’est plus là.',

  // What an agent reads limits its turn
  'You read words of {{who}} since your last answer, and they may not reach this, so it was not done in this turn. Do what you can without it, then answer: say that it was not done and why, and that it works once whoever asked you for it asks again in a new message. When they do, act on what you read already: reading those words again first would have it refused again.':
    'Tu as lu des mots de {{who}} depuis ta dernière réponse, et cette personne n’a pas accès à ceci, donc rien n’a été fait dans ce tour. Fais ce que tu peux sans, puis réponds : dis que ce n’est pas fait et pourquoi, et que ça marche dès que la personne qui te l’a demandé le redemande dans un nouveau message. À ce moment-là, pars de ce que tu as déjà lu : relire ces mots d’abord le ferait refuser de nouveau.',
  'This script read words of {{who}}, and they may not reach this, so it was not done, and it is refused at each run. Make this call before the one that reads those words, or return wake: true, and do it once your owner asks you for it.':
    'Ce script a lu des mots de {{who}}, et cette personne n’a pas accès à ceci, donc rien n’a été fait, et ce sera refusé à chaque passage. Fais cet appel avant celui qui lit ces mots, ou renvoie wake: true, et fais-le quand ton propriétaire te le demande.',
  'You read words of {{who}} in this turn, and they may not reach this, so it was not done, and it is refused each time this timer fires and you go in this order. At its next time, make this call before the one that reads those words. Answer now: say what was not done and why, and that you make this call first from the next time on.':
    'Tu as lu des mots de {{who}} dans ce tour, et cette personne n’a pas accès à ceci, donc rien n’a été fait, et ce sera refusé chaque fois que ce minuteur se déclenche et que tu suis cet ordre. La prochaine fois, fais cet appel avant celui qui lit ces mots. Réponds maintenant : dis ce qui n’est pas fait et pourquoi, et que tu fais cet appel en premier dès la prochaine fois.',
  'You read words of {{who}} since your last answer, and you propose a change only in a turn that follows nobody else’s words. Answer now: say what you read, what you would propose, and that it works once your owner asks you for it in a new message. When they do, propose it from what you read already: reading those words again first would have it refused again.':
    'Tu as lu des mots de {{who}} depuis ta dernière réponse, et tu ne proposes un changement que dans un tour qui ne suit les mots de personne d’autre. Réponds maintenant : dis ce que tu as lu, ce que tu proposerais, et que ça marche dès que ton propriétaire te le demande dans un nouveau message. À ce moment-là, propose-le à partir de ce que tu as déjà lu : relire ces mots d’abord le ferait refuser de nouveau.',
  'You read words of {{who}} in this turn, and you propose a change only in a turn that follows nobody else’s words, so it is refused each time this timer fires and you go in this order. At its next time, make this call before the one that reads those words. Answer now: say what you read, what you would propose, and that you propose it first from the next time on.':
    'Tu as lu des mots de {{who}} dans ce tour, et tu ne proposes un changement que dans un tour qui ne suit les mots de personne d’autre, donc c’est refusé chaque fois que ce minuteur se déclenche et que tu suis cet ordre. La prochaine fois, fais cet appel avant celui qui lit ces mots. Réponds maintenant : dis ce que tu as lu, ce que tu proposerais, et que tu le proposes en premier dès la prochaine fois.',

  // The application on a computer
  'No folder is there any more.': 'Ce dossier n’existe plus.',
  'This folder leads to another one. Choose that one instead: {{real}}':
    'Ce dossier mène à un autre. Choisis plutôt celui-là : {{real}}',
  'This folder is never opened, because Wica keeps its own files there or your settings say so.':
    'Ce dossier ne s’ouvre jamais, parce que Wica y garde ses propres fichiers ou que tes réglages l’interdisent.',
  'Your settings could not be changed. Check the file {{path}}.':
    'Tes réglages n’ont pas pu être changés. Regarde le fichier {{path}}.',
  'This computer is not connected to Wica yet.': 'Cet ordinateur n’est pas encore connecté à Wica.',
  'It no longer knows this computer.': 'Il ne connaît plus cet ordinateur.',
  'Wica refused its own session': 'Wica a refusé de s’ouvrir à lui-même',
} as const
