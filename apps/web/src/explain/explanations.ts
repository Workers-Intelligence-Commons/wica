// What each part of the screen is, as the house crab holds it up when the person asks (the
// wica-interface skill, "The house crab"). A part names its explanation with `data-explain`; a click
// on it while the person asks finds the nearest one around what they clicked, so a whole region,
// such as the rail, explains whatever inside it has no text of its own.

/** The most a card holds: five short lines on the crab's card. */
export const EXPLANATION_MAX = 100

export const EXPLANATIONS = {
  asking: 'Click any part of the screen to learn what it is. Press Done to stop.',
  rail: 'Everything that is not one room: Home, your organizations, search, costs and Settings.',
  home: 'Home, the hall: what waits for you, and a door to each of your Wicamarades.',
  organizations: 'Your organizations. Pick one to see its Wicamarades. Me is you alone.',
  search: 'Find a message by the words in it, or a room by its name. It opens where it was said.',
  cost: 'The money really spent this month. Click it to see each key and each day.',
  spending: 'What was spent: by day, then by key. Press a key to see what it was for.',
  'spending-chart': 'Each bar is a day, or a week. Press one, or use the arrows, to read it.',
  bank: 'A bank: what others may still spend on your key, who they are, and who spent what.',
  contacts: 'Your contacts: the people you share with, and who asks to be one of them.',
  settings: 'Settings: your models, the services you connect, your machines, how Wica looks.',
  person: 'You: your profile, the trash, and signing out.',
  rooms: 'The rooms of this organization: its Wicamarades, then your quick questions.',
  wicamarade: 'A Wicamarade works for you. Go into its room to talk to it.',
  'new-wicamarade':
    'Make a new Wicamarade: tell it what you would like it to do, and it gets a name and a room.',
  'quick-question': 'A quick question: ask anything, without a Wicamarade.',
  hall: 'Home, the hall: what waits for you first, then the doors of your Wicamarades.',
  pile: 'What waits for you. Open it, or click a crab to begin with its story. Crabs can be thrown.',
  wall: 'The wall of this room: its name, the way back Home, and what you can do with it.',
  planned: 'When this Wicamarade wakes next. Click it to see all it planned and watches for.',
  errand: 'A long errand, step by step. Click it to tick a step, add one or correct one.',
  'back-room':
    'The back room: the shelf, what Wica told you, the notes, the machines, and the transcript.',
  shelf:
    'The shelf: texts, pages and files you keep in this room. Open one, or say what to change.',
  conversation: 'The conversation, newest at the bottom. Click a line to see how it was done.',
  composer:
    'Write here, then send. The paperclip adds a photo or a file, and the name beside it picks the model that answers.',
  'settings-room': 'Settings, grouped by who they act for: you, your organizations, this Wica.',
  'trash-room': 'The trash: what you deleted, kept 30 days so that you can restore it.',
  'give-tool': 'Give a tool to a Wicamarade: click a tool, or drag it onto its door.',
  find: 'Find a word in this conversation.',
  'room-menu':
    'What you do less often here, such as renaming this room or putting it in the trash.',
  'back-room-button': 'The shelf, what Wica told you, the notes, the machines, and the transcript.',
  back: 'The way back to Home, with all your rooms. Its number is what waits for you elsewhere.',
  'model-said':
    'The model that answers here and how long it thinks. Only those who manage it change them.',
  model:
    'The model that answers and how long it thinks. In a Wicamarade’s room, what you pick stays its own.',
  request: 'Your answer is needed here: the work goes on once you give it.',
  stopped: 'The work stopped here. Do what this sheet says, then press Resume to go on.',
  'answer-here': 'Answer this request from Home, without going into the room.',
  'settings-list': 'The sections of Settings, grouped by who they act for. Pick one to open it.',
} as const

export type ExplanationKey = keyof typeof EXPLANATIONS

/** The explanation of a key read from the page, `null` for a key Wica does not know. */
export const explanationOf = (key: string | null | undefined): string | null =>
  key !== null && key !== undefined && Object.hasOwn(EXPLANATIONS, key)
    ? EXPLANATIONS[key as ExplanationKey]
    : null

/**
 * The parts that are whole regions: what they say is true of the region, not of a button inside
 * it. A button there with no explanation of its own is explained by its own words instead.
 */
const REGIONS: ReadonlySet<string> = new Set<ExplanationKey>([
  'rail',
  'rooms',
  'hall',
  'pile',
  'wall',
  'back-room',
  'shelf',
  'conversation',
  'settings-room',
  'trash-room',
])

export const isRegion = (key: string | null | undefined): boolean =>
  key !== null && key !== undefined && REGIONS.has(key)

/** The words of a button as the card holds them: a sentence, cut to what the card takes. */
export function wordsOf(label: string): string | null {
  const words = label.replaceAll(/\s+/gu, ' ').trim()
  if (words === '') return null
  if (words.length >= EXPLANATION_MAX) return `${words.slice(0, EXPLANATION_MAX - 1).trimEnd()}…`
  return /[.?!…]$/u.test(words) ? words : `${words}.`
}

/** The attribute that names a part's explanation, as React Native for Web writes `dataSet`. */
export const explains = (key: ExplanationKey) => ({ dataSet: { explain: key } })
