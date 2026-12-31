/** Whether every word of `search` is in `title`, whatever their case. */
export function matchesTitle(title: string, search: string): boolean {
  const words = search.toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  const text = title.toLocaleLowerCase()
  return words.length > 0 && words.every((word) => text.includes(word))
}
