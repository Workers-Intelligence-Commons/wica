// What many places say: the shared pieces of a screen, the tab, the notices and the states of a page.

export const common = {
  cancel: 'Cancel',
  close: 'Close',
  tryAgain: 'Try again',
  chooseOne: 'Choose one',
  undo: 'Undo',
  untitled: 'Untitled',
  /** A name set in a sentence. */
  quoted: '“{{name}}”',
  /** The first few names of many, then how many are left. */
  andMore_one: '{{names}} and {{count}} more',
  andMore_other: '{{names}} and {{count}} more',

  goHome: 'Go to Home',
  backHome: 'Back to Home',
  settings: 'Settings',
  trash: 'Trash',
  contacts: 'Contacts',
  name: 'Name',
  save: 'Save',
  rename: 'Rename',
  done: 'Done',
  gotIt: 'Got it',
  you: 'You',
  loading: 'Loading',
  houseCrab: 'The house crab',
  unread_one: '{{count}} unread',
  unread_other: '{{count}} unread',
  more: '{{number}} more',

  broke: 'This page broke',
  loadAgain: 'Load it again',
  brokeSafe: 'Your conversations are safe. If it breaks again, go to Home.',
  noAnswer: 'Wica does not answer',
  noAnswerWhy: 'Check your connection. This page opens by itself as soon as Wica answers.',
  noPage: 'No such page',
  noPageWhy: 'This address leads to no page of Wica. It may have changed, or been mistyped.',

  ticked: 'Done',
  toDo: 'To do',
  image: 'Image: {{what}}',
  noDescription: 'no description',
} as const
