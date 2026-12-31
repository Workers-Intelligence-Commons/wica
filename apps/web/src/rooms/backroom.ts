// What the dock of a room says in words (the wica-interface skill, "The right dock"): the times it
// shows, and the name of the file the conversation downloads as. Pure.

import { clock } from '../language/format.ts'

/** A time of day as a room shows it, such as "10:02". */
export const timeOf = (at: string) => clock(new Date(at))

/** A file name for the conversation's Markdown, from its title. */
export const markdownFileName = (title: string) =>
  `${
    title
      .toLocaleLowerCase()
      .replaceAll(/[^\p{L}\p{N}]+/gu, '-')
      .replaceAll(/^-|-$/gu, '') || 'conversation'
  }.md`
