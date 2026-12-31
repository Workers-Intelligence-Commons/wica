// A page a Wicamarade made, and the pages that ask the person to let a machine or an application in.

export const pages = {
  madeBy: 'Page made by {{name}}',
  from: 'Page from {{name}}',
  opening: 'Opening the page…',
  unread: 'The page could not be read from where it comes from.',
  closed: 'You closed the page from {{name}}.',
  showAgain: 'Show it again',
  close: 'Close the page',
  asks: 'The page from {{name}} asks',
  openAddress: 'Open this address? {{url}}',
  open: 'Open it',
  stay: 'Stay here',
  noScripts:
    'This page is shown without its scripts: this browser cannot stop them from sending out what the page shows.',
  letRun: 'Let it run',

  pair: 'Pair a machine',
  pairAsked:
    'A computer asks to work for your Wicamarades. Approve it only if you started this, and it shows this same code.',
  pairWrite: 'Write the code the computer shows, and it works for your Wicamarades.',
  pairCode: 'Code shown by the computer',
  pairNoCode: 'Write the code the computer shows.',
  pairUnknown: 'No machine waits with this code. Check it, or start the pairing again.',
  pairEnded: 'This pairing ended. Start it again on the machine.',
  approve: 'Approve this machine',
  notApprove: 'Do not approve',
  paired: '{{name}} is paired',
  pairedWhy: 'Your Wicamarades can use it while it is on. You can change who may in Settings.',
  seeMachines: 'See your machines',

  everyRight:
    'It could do everything you can do here: read your conversations, write to your Wicamarades, and change your settings.',
  someRights: 'It could do this for you, and nothing else: {{rights}}.',
  loadingRequest: 'Loading the request',
  requestEnded: 'This request has ended',
  requestFailed: 'This request did not open',
  requestEndedWhy:
    'It was answered already, or it waited too long. To go on, start the sign-in again from the application.',
  anApplication: 'An application',
  asksToAct: '{{name}} asks to act for you',
  allowOnlyIf:
    'Allow it only if you just started this yourself. Your answer goes back to <a>{{address}}</a>.',
  fromEditor:
    'From the editor you connect with it, you can also allow or refuse what a Wicamarade asks to do.',
  allow: 'Allow',
  refuse: 'Refuse',

  refused: 'You refused',
  refusedWhy: 'The application is not signed in. You can close this page.',
  notFinished: 'The sign-in did not finish',
  notFinishedWhy: 'There is no code to paste. Start the sign-in again from the application.',
  goToWica: 'Go to Wica',
  pasteCode: 'Paste this code where you started the sign-in',
  pasteCodeWhy:
    'The application waits for it, for example the terminal where you ran wica login. It works once, within a few minutes.',
  copied: 'Copied',
  copyCode: 'Copy the code',
} as const
