// A Wiconseil (ADR 0107): several Wicamarades answer one question, then one card gathers them.

export const wiconseil = {
  // The window that starts one
  start: 'New Wiconseil',
  what: 'Each Wicamarade you choose answers alone, without seeing what the others say. Then one card shows where they agree and where they disagree.',
  question: 'Your question',
  questionHint: 'Say what they need to know to answer: they read only this.',
  whoTakesPart: 'Who takes part',
  tooFew: 'You need at least two Wicamarades here.',
  chooseTwo: 'Choose at least two.',
  willWrite:
    '{{name}}, the first you chose, also writes the card. Each one uses its own model, and what it costs counts as usual.',
  ask: 'Ask them',

  // Its room
  nameOfIt: 'Name of the Wiconseil',
  theCard: 'The card',
  answered_one: '{{count}} of {{all}} has answered.',
  answered_other: '{{count}} of {{all}} have answered.',
  writesOnceAll: '{{name}} writes the card once they have all answered.',
  isWriting: '{{name}} is writing the card.',
  wroteNone: '{{name}} did not write the card.',
  notReachable: '{{name}} was asked for the card, and cannot be reached for now.',
  anotherLater:
    'It may still be writing it. If it stays out of reach, you can have another one write the card an hour after that request.',
  writeNow: 'Make the card now',
  fromThose: '{{name}} writes it from the answers given so far. The card says who is missing.',
  withoutWaiting:
    'Or do not wait: {{name}} writes it now, from the answers given so far, and the card says who is missing.',
  fromAll: '{{name}} writes it from all the answers.',
  writtenBy: 'Written by {{name}}.',
  without_one: 'Without {{names}}, who had not answered.',
  without_other: 'Without {{names}}, who had not answered.',
  noOneYet: 'The card can be made as soon as one of them has answered.',

  // Each one who takes part
  each: 'Each answer',
  hasAnswered: 'Has answered',
  answeredAfter: 'Answered after the card',
  works: 'Is answering',
  waitsForYou: 'Waits for you',
  waitsFor: 'Waits for {{who}}',
  onBreak: 'On a break: it answers once you resume it',
  stopped: 'Stopped before it answered',
  failed: 'Could not answer',
  notReached: 'Could not answer: the question did not reach it',
  notYet: 'Has not answered',
  readAnswer: 'Read the answer of {{name}}',
  closeAnswer: 'Close the answer of {{name}}',

  howTheyWorked: 'See how they worked',
  backToCard: 'Back to the card',
  oneQuestion:
    'A Wiconseil asks one question. To go on with one of them, write to it in its own room.',
}
