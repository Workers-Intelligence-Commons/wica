// The emails Wica sends, in plain words for someone who may not have asked for them.

export const emails = {
  unasked: 'If you did not ask for this, ignore this email: nothing happens.',
  notYou: 'If it was not you, ignore this email: nothing happens.',
  minutes_one: '{{count}} minute',
  minutes_other: '{{count}} minutes',
  hours_one: '{{count}} hour',
  hours_other: '{{count}} hours',

  enterSubject: 'Your link to enter {{host}}',
  enterOpen: 'Open this link to enter {{host}}:',
  enterOnce: 'It works once, during {{lasting}}. Give it to nobody: it lets anyone in as you.',

  noAccountSubject: 'No account at {{host}} for this address',
  noAccountAsked:
    'Someone asked to enter {{host}} with this address. No account there has confirmed it, and new accounts need an invitation.',
  noAccountYou:
    'If it was you, ask an administrator of {{host}} to invite this address, or try the address you used there before.',

  unconfirmedSubject: 'This address is not confirmed at {{host}}',
  unconfirmedAsked:
    'Someone asked to enter {{host}} with this address. An account there uses it, but nobody confirmed yet that the address is theirs, so this email does not open that account.',
  unconfirmedYours:
    'If the account is yours, enter with your password, then confirm this address in your settings, under Profile. If you forgot the password, ask an administrator of {{host}}.',
  unconfirmedNew: 'To make a new account with this address instead, open this link:',

  confirmSubject: 'Confirm this address for {{host}}',
  confirmOpen:
    'Open this link, in the browser where you are signed in, to use this address at {{host}}:',
  confirmOnce: 'It works once, during {{lasting}}.',

  takenSubject: 'This address already has an account at {{host}}',
  takenAsked:
    'Someone signed in at {{host}} asked to use this address for their account, but another account there already has it, so nothing changed.',
  takenBoth:
    'If both accounts are yours, enter the other one with this address and give it another address first.',

  changedSubject: 'Your account at {{host}} changed',
  changedPassword: 'The password of your account was changed.',
  changedPasskey: 'A passkey was added to your account.',
  changedEmail: 'The email address of your account was changed, and this one no longer opens it.',
  changedYou:
    'If it was you, there is nothing to do. If it was not, enter {{host}}, look at what lets you in under Profile in your settings, and tell an administrator.',

  noticesSubject: 'Confirm your address for notifications',
  noticesText:
    'Someone asked to receive the notifications of their agents at this address. If it was you, open this link to confirm it:\n\n{{link}}\n\nIf it was not you, ignore this email: nothing more will be sent here.',

  trialSubject: 'A trial email from Wica',
  trialText:
    'This email was sent from the settings of Wica to see that it arrives. It did, so there is nothing to do.',
} as const
