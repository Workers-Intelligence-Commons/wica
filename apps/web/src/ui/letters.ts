// How the size of the text reaches every letter: each size of letters and of lines, in the styles of
// the design system, of Wica and of its components, is multiplied by one number of the page
// (`shell/display.ts`). The build does it to the stylesheets, in `postcss.config.mjs`.

/** The number of the page that the sizes are multiplied by. */
export const TEXT_SIZE = '--text-size'

/** Up to this size a text is read; over it, a title is seen, and grows by no more than a text. */
const READ = 24

/** A size of letters or of lines, in pixels, that follows the size of the text. */
export const scaled = (px: number): string =>
  px <= READ
    ? `calc(${px}px * var(${TEXT_SIZE}, 1))`
    : `calc(${px - READ}px + ${READ}px * var(${TEXT_SIZE}, 1))`

/** The same as a style of React Native, whose type takes numbers only. */
export const letters = (fontSize: number, lineHeight?: number) =>
  ({
    fontSize: scaled(fontSize),
    ...(lineHeight === undefined ? {} : { lineHeight: scaled(lineHeight) }),
  }) as unknown as { fontSize: number; lineHeight: number }
