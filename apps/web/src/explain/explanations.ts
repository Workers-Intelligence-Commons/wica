// What each part of the screen is, as the house crab holds it up when the person asks (the
// wica-interface skill, "The house crab"). A part names its explanation with `data-explain`; a click
// on it while the person asks finds the nearest one around what they clicked, so a whole region,
// such as the rail, explains whatever inside it has no text of its own.

/** The most a card holds: five short lines on the crab's card. */
export const EXPLANATION_MAX = 100

export const EXPLANATIONS = {
  asking: 'Click any part of the screen to learn what it is. Press Escape when you are done.',
  rail: 'Everything that is not one room: Home, your organizations, search, costs and Settings.',
  home: 'Home, the hall: what waits for you, and a door to each of your Wicamarades.',
  organizations: 'Your organizations. Pick one to see its Wicamarades. Me is you alone.',
  search: 'Find a room: a Wicamarade by its name, a quick question by its title.',
  cost: 'What Wica cost this month. Click it to see each day.',
  settings: 'Settings: your models, the services you connect, your machines, how Wica looks.',
  person: 'You: your profile, the trash, and signing out.',
  rooms: 'The rooms of this organization: its Wicamarades, then your quick questions.',
  wicamarade: 'A Wicamarade works for you. Go into its room to talk to it.',
  'new-wicamarade': 'Make a new Wicamarade: someone who works for you, with its own name and room.',
  'quick-question': 'A quick question: ask anything, without a Wicamarade.',
  hall: 'Home, the hall: what waits for you first, then the doors of your Wicamarades.',
  wall: 'The wall of this room: its name, the way back Home, and what you can do with it.',
  'back-room': 'The back room: what was done here, what was written, and the conversation as text.',
  conversation: 'The conversation. The newest message is at the bottom.',
  composer: 'Write here, then send. The icon beside it picks the model that answers.',
  'settings-room': 'Settings, grouped by who they act for: you, your organizations, this Wica.',
  'trash-room': 'The trash: what you deleted, kept 30 days so that you can restore it.',
  'give-tool': 'Give a tool to a Wicamarade: click a tool, or drag it onto its door.',
  find: 'Find a word in this conversation.',
} as const

export type ExplanationKey = keyof typeof EXPLANATIONS

/** The explanation of a key read from the page, `null` for a key Wica does not know. */
export const explanationOf = (key: string | null | undefined): string | null =>
  key !== null && key !== undefined && Object.hasOwn(EXPLANATIONS, key)
    ? EXPLANATIONS[key as ExplanationKey]
    : null

/** The attribute that names a part's explanation, as React Native for Web writes `dataSet`. */
export const explains = (key: ExplanationKey) => ({ dataSet: { explain: key } })
