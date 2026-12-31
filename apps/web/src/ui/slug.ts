// A name Wica takes only in lowercase letters, digits and dashes, such as a skill's. Pure.

/** `text` as such a name, at most `max` long: "Opening hours" is "opening-hours". */
export const slugOf = (text: string, max: number): string =>
  text
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll('ß', 'ss')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .slice(0, max)
    .replaceAll(/^-+|-+$/gu, '')
