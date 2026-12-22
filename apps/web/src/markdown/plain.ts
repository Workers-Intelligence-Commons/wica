// A reply in Markdown as one line of plain words, for the places that show only its beginning,
// such as a row of the list of rooms, the sheet of a reply not read yet or the search. Pure.

/** The words of `markdown`, without its marks, on one line. */
export function plainText(markdown: string): string {
  const codes: string[] = []
  // What is code keeps its own signs, which are not Markdown's: it is put back at the end.
  const keep = (code: string) => `\uE000${codes.push(code) - 1}\uE000`
  return markdown
    .replaceAll('\uE000', '')
    .replaceAll(
      /^ *(`{3,}|~{3,})[^\n]*\n([\s\S]*?)(?:^ *\1[^\n]*$|$(?![\s\S]))/gmu,
      (_, _f, code) => keep(String(code)),
    )
    .replaceAll(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/gu, (_, _f, code) => keep(String(code).trim()))
    .replaceAll(/\$\$([\s\S]+?)\$\$/gu, (_, formula) => keep(String(formula).trim()))
    .replaceAll(/<!--[\s\S]*?-->/gu, '')
    .replaceAll(/!?\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/gu, '$1')
    .replaceAll(/<(https?:[^>\s]+)>/gu, '$1')
    .replaceAll(/^ *\|?(?: *:?-+:? *\|)+(?: *:?-+:? *)?$/gmu, '')
    .replaceAll(/^ *(?:[-*_] *){3,}$/gmu, '')
    .replaceAll(/^ *\|(.*)\| *$/gmu, (_, cells) =>
      String(cells)
        .split('|')
        .map((cell) => cell.trim())
        .filter((cell) => cell !== '')
        .join(', '),
    )
    .replaceAll(/^(?: *>)+ ?/gmu, '')
    .replaceAll(/^ *#{1,6} +(.*?)(?: +#+)?$/gmu, '$1')
    .replaceAll(/^ *(?:[-*+]|\d+[.)]) +(?:\[[ xX]\] +)?/gmu, '')
    .replaceAll(/(\*\*|__|~~)(?=\S)([\s\S]*?\S)\1/gu, '$2')
    .replaceAll(/(?<![\p{L}\p{N}*_])([*_])(?=\S)([^*_\n]*?\S)\1(?![\p{L}\p{N}*_])/gu, '$2')
    .replaceAll(/\\([\\`*_{}[\]()#+\-.!~|>$])/gu, '$1')
    .replaceAll(/\uE000(\d+)\uE000/gu, (_, at) => codes[Number(at)] ?? '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
}
