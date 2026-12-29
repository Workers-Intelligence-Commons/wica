import type { Translated } from '@workers-intelligence-commons/wica-client/texts'
import type { emails as english } from '../en/emails.ts'

export const emails: Translated<typeof english> = {
  unasked: 'Si tu n’as rien demandé, ignore cet e-mail : il ne se passera rien.',
  notYou: 'Si ce n’était pas toi, ignore cet e-mail : il ne se passera rien.',
  minutes_one: '{{count}} minute',
  minutes_other: '{{count}} minutes',
  hours_one: '{{count}} heure',
  hours_other: '{{count}} heures',

  enterSubject: 'Ton lien pour entrer sur {{host}}',
  enterOpen: 'Ouvre ce lien pour entrer sur {{host}} :',
  enterOnce:
    'Il marche une seule fois, pendant {{lasting}}. Ne le donne à personne : quiconque l’ouvre entre à ta place.',

  noAccountSubject: 'Aucun compte sur {{host}} avec cette adresse',
  noAccountAsked:
    'Quelqu’un a demandé à entrer sur {{host}} avec cette adresse. Aucun compte ne l’a confirmée là-bas, et il faut une invitation pour créer un compte.',
  noAccountYou:
    'Si c’était toi, demande à un administrateur de {{host}} d’inviter cette adresse, ou essaie celle que tu utilisais avant.',

  unconfirmedSubject: 'Cette adresse n’est pas confirmée sur {{host}}',
  unconfirmedAsked:
    'Quelqu’un a demandé à entrer sur {{host}} avec cette adresse. Un compte l’utilise là-bas, mais personne n’a encore confirmé qu’elle lui appartient. Cet e-mail n’ouvre donc pas ce compte.',
  unconfirmedYours:
    'Si ce compte est à toi, entre avec ton mot de passe, puis confirme cette adresse dans tes réglages, sous Profil. Si tu as oublié le mot de passe, demande à un administrateur de {{host}}.',
  unconfirmedNew: 'Pour créer plutôt un nouveau compte avec cette adresse, ouvre ce lien :',

  confirmSubject: 'Confirme cette adresse pour {{host}}',
  confirmOpen:
    'Pour utiliser cette adresse sur {{host}}, ouvre ce lien dans le navigateur où ta session est ouverte :',
  confirmOnce: 'Il marche une seule fois, pendant {{lasting}}.',

  takenSubject: 'Cette adresse a déjà un compte sur {{host}}',
  takenAsked:
    'Quelqu’un qui a un compte sur {{host}} a voulu y mettre cette adresse, mais un autre compte l’a déjà. Rien n’a donc changé.',
  takenBoth:
    'Si les deux comptes sont à toi, entre d’abord dans l’autre avec cette adresse et donne-lui en une autre.',

  changedSubject: 'Ton compte sur {{host}} a changé',
  changedPassword: 'Le mot de passe de ton compte a changé.',
  changedPasskey: 'Une clé d’accès a été ajoutée à ton compte.',
  changedEmail: 'L’adresse e-mail de ton compte a changé, et celle-ci ne l’ouvre plus.',
  changedYou:
    'Si c’était toi, tu n’as rien à faire. Sinon, entre sur {{host}}, regarde ce qui te laisse entrer sous Profil dans tes réglages, et préviens un administrateur.',

  noticesSubject: 'Confirme ton adresse pour les notifications',
  noticesText:
    'Quelqu’un a demandé à recevoir les notifications de ses Wicamarades à cette adresse. Si c’était toi, ouvre ce lien pour la confirmer :\n\n{{link}}\n\nSi ce n’était pas toi, ignore cet e-mail : rien d’autre n’arrivera ici.',

  trialSubject: 'Un e-mail d’essai de Wica',
  trialText:
    'Cet e-mail est parti des réglages de Wica pour voir s’il arrive. Il est arrivé, tu n’as rien à faire.',
}
