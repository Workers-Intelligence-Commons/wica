// What a Wicamarade's crab wears and what its room holds (ADR 0108), as Wica, its client and its
// interface name it. The drawings are elsewhere: these are only the names one may choose.

/** The papers of a crab: its shell, then its claws. */
export const CRAB_COLOURS = [
  'red_and_ink',
  'ochre_and_red',
  'red_and_ochre',
  'ochre_and_ink',
] as const
export const CRAB_HATS = ['beret', 'cap', 'hardhat', 'antennae', 'propeller', 'tophat'] as const
export const CRAB_INKS = ['ink', 'red', 'ochre'] as const
export const CRAB_DECORATIONS = [
  'none',
  'bowtie',
  'scarf',
  'stripes',
  'spots',
  'flower',
  'note',
  'spark',
] as const

/** What a wall is painted with: the bare paper, or one of the three inks of the design system. */
export const WALLS = ['paper', 'ochre', 'red', 'ink'] as const
/** The objects cut in paper. */
export const ROOM_OBJECTS = [
  'plant',
  'lamp',
  'books',
  'teapot',
  'record_player',
  'poster',
  'window',
  'clock',
] as const
/** How many places a room has along its wall, numbered from 1, the nearest to the name. */
export const ROOM_PLACES = 5

/** What someone chose for a crab; what is left out stays as its identifier draws it. */
export type CrabWears = {
  readonly colours?: (typeof CRAB_COLOURS)[number]
  readonly hat?: (typeof CRAB_HATS)[number]
  /** It never is the ink of the shell, on which the hat would vanish: another one is then drawn. */
  readonly hatInk?: (typeof CRAB_INKS)[number]
  readonly decoration?: (typeof CRAB_DECORATIONS)[number]
}

export type Wall = (typeof WALLS)[number]
export type RoomObject = (typeof ROOM_OBJECTS)[number]

/** An image of the person's own, hung on the wall. */
export type RoomPicture = {
  /** The file that holds it, which whoever sees the room may read (ADR 0072). */
  readonly file: string
  /** What it shows, for who does not see it; the name of its file when nobody said it. */
  readonly words: string
}

export type RoomDecor = {
  readonly wall: Wall
  /** What stands or hangs in each place; an empty place is not here. */
  readonly objects: readonly { readonly place: number; readonly object: RoomObject }[]
  readonly picture: RoomPicture | null
}

/** Who changed the look; `name`: what a person was called then. */
export type LookAuthor = {
  readonly kind: 'agent' | 'person'
  readonly id: string
  readonly name?: string
}

export type LookView = {
  readonly wears: CrabWears
  readonly room: RoomDecor
  /** The last change that still holds; `null` when everything is as at the start. */
  readonly changed: { readonly by: LookAuthor; readonly at: string } | null
  /** Whether there is a change to undo. */
  readonly undoes: boolean
}

/** A room nobody decorated. */
export const BARE_ROOM: RoomDecor = { wall: 'paper', objects: [], picture: null }

/** The look of a Wicamarade nobody dressed. */
export const FIRST_LOOK: LookView = { wears: {}, room: BARE_ROOM, changed: null, undoes: false }

export type RoomDecorBody = {
  readonly wall?: Wall
  /** What goes in each place named, `null` to empty it; the others stay as they are. */
  readonly objects?: readonly { readonly place: number; readonly object: RoomObject | null }[]
}
