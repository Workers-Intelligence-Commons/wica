// How long the longest word of a name is, for a stylesheet that sets the name as large as its place
// takes it without breaking a word in its middle.

/** The characters of the longest word of `text`. */
export const longestWord = (text: string): number =>
  Math.max(1, ...text.split(/[\s-]+/u).map((word) => [...word].length))

/** The ref of the box a name is in: gives its stylesheet `--letters`. */
export const lettersOf = (text: string) => (box: unknown) => {
  ;(box as HTMLElement | null)?.style.setProperty('--letters', String(longestWord(text)))
}
