// A message as it is said aloud: its words without the marks of Markdown, in parts short enough for
// one call. Pure.

/** `markdown` as someone would read it out: code and pictures are named, not spelled. */
export function spokenOf(markdown: string): string {
  return markdown
    .replaceAll(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|$(?![\s\S]))/gmu, 'A piece of code.')
    .replaceAll(/<!--[\s\S]*?-->/gu, '')
    .replaceAll(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replaceAll(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replaceAll(/<?https?:\/\/([^\s/>)]+)[^\s>)]*>?/gu, '$1')
    .replaceAll(/^\s*\|?[\s:|-]*-{3,}[\s:|-]*$/gmu, '')
    .replaceAll(
      /^[ \t]*\|(.*)\|[ \t]*$/gmu,
      (_, cells: string) =>
        `${cells
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean)
          .join(', ')}.`,
    )
    .replaceAll(/^\s{0,3}(?:#{1,6}\s+|>\s?)+/gmu, '')
    .replaceAll(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/gmu, '')
    .replaceAll(/(\*\*|__|~~|`)(?=\S)([\s\S]*?\S)\1/gu, '$2')
    .replaceAll(/(?<![\p{L}\p{N}])([*_])(?=\S)([^*_\n]*\S)\1(?![\p{L}\p{N}])/gu, '$2')
    .replaceAll(/\p{Extended_Pictographic}\uFE0F?/gu, '')
    .replaceAll(/[ \t]+/gu, ' ')
    .replaceAll(/\s*\n\s*(?:\n\s*)*/gu, '\n')
    .trim()
}

/** `text` cut in parts of `longest` characters at most, at the end of a sentence where one is. */
export function partsOf(text: string, longest: number): readonly string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > longest) {
    const head = rest.slice(0, longest)
    const end = Math.max(...['\n', '. ', '! ', '? ', '。'].map((it) => head.lastIndexOf(it) + 1))
    const space = head.lastIndexOf(' ')
    const at = end > longest / 3 ? end : space > 0 ? space : longest
    parts.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest !== '') parts.push(rest)
  return parts.filter((part) => part !== '')
}
