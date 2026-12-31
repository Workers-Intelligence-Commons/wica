// One layout per width (the wica-interface skill): a phone shows one place at a time under a top
// bar; a tablet shows the rail, the sidebar and the room, with the dock's views over the room; a
// desktop shows the dock beside the room.

/** From this width, the rail and the sidebar stand beside the room. */
export const TABLET = 768
/** From this width, the list of rooms has its names beside its crabs. */
export const UNFOLDED = 1024
/** From this width, the dock's views stand beside the room instead of over it. */
export const DESKTOP = 1280

export type Layout = 'phone' | 'tablet' | 'desktop'

export const layoutOf = (width: number): Layout =>
  width >= DESKTOP ? 'desktop' : width >= TABLET ? 'tablet' : 'phone'
