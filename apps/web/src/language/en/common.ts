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
} as const
