// Refuses a text written straight into a screen (ADR 0098): what a person reads lives in
// `src/language`, once per language. It also reads the French texts, for what makes French French
// and for the values each one must hold. A screen that waits to be translated is named in
// `untranslated.json`, and a screen named there with nothing left to translate is refused too, so
// that the list only gets shorter. `--list` prints what is left in the screens it names.
//
// A string that looks like words and is none, such as a name, has a comment that says
// `no translation:` and why, on its line or on the one before.

import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { en } from '../src/language/en/index.ts'
import { fr } from '../src/language/fr/index.ts'

const web = fileURLToPath(new URL('..', import.meta.url))

/** The attributes whose string a person reads or hears, whatever it looks like. */
const READ = new Set(['label', 'title', 'hint', 'placeholder', 'alt', 'word', 'description'])
/** Those that never hold words. */
const TECHNICAL = new Set(['className', 'style', 'd', 'viewBox', 'transform', 'key', 'look'])
/** The calls whose strings no person reads. */
const UNREAD = /^(?:t|say|classes|console\.\w+|Error|TypeError|RegExp|URL|require|import)$/u

const hasWord = (text: string) => /\p{L}{2,}/u.test(text)
/** The names no language changes. */
const NAMES = new Set(['Wica', 'Wicamarade'])
/** Two words apart, or one that opens as a sentence does. */
const looksRead = (text: string) =>
  // The classes of the stylesheets hold spaces too.
  !/^ ?wica?-/u.test(text) &&
  !NAMES.has(text) &&
  (/\p{Ll} \p{L}/u.test(text.trim()) || /^[“"]?\p{Lu}\p{Ll}+(?:[ .,:;?!…’”]|$)/u.test(text.trim()))

type Found = { readonly line: number; readonly text: string }

function isUnread(node: ts.Node): boolean {
  for (let at: ts.Node = node; at.parent !== undefined; at = at.parent) {
    const { parent } = at
    if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return true
    if (ts.isTypeNode(parent) || ts.isCaseClause(parent))
      return ts.isTypeNode(parent) || parent.expression === at
    if (ts.isPropertyAssignment(parent) && parent.name === at) return true
    if (ts.isElementAccessExpression(parent) && parent.argumentExpression === at) return true
    if (ts.isJsxAttribute(parent)) {
      const name = parent.name.getText()
      if (TECHNICAL.has(name) || name.startsWith('data-')) return true
    }
    if (
      ts.isBinaryExpression(parent) &&
      /^[!=]==$|^in$/u.test(parent.operatorToken.getText()) &&
      at === node
    )
      return true
    if (
      (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
      parent.expression !== at &&
      UNREAD.test(parent.expression.getText())
    )
      return true
    if (ts.isStatement(parent) || ts.isFunctionLike(parent)) return false
  }
  return false
}

function textsIn(path: string, source: string): Found[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  const lines = source.split('\n')
  const found: Found[] = []
  const add = (node: ts.Node, text: string) => {
    const { line } = file.getLineAndCharacterOfPosition(node.getStart())
    const excused = [lines[line], lines[line - 1]].some((it) => it?.includes('no translation:'))
    if (!excused) found.push({ line: line + 1, text: text.replaceAll(/\s+/gu, ' ').trim() })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      if (hasWord(node.text)) add(node, node.text)
    } else if (ts.isStringLiteralLike(node)) {
      const attribute = ts.isJsxAttribute(node.parent) ? node.parent.name.getText() : ''
      const read = READ.has(attribute) || attribute.startsWith('aria-label')
      if (
        read ? hasWord(node.text) && !NAMES.has(node.text) : looksRead(node.text) && !isUnread(node)
      )
        add(node, node.text)
    } else if (ts.isTemplateExpression(node)) {
      const text = [node.head.text, ...node.templateSpans.map((it) => it.literal.text)].join('…')
      if (looksRead(text) && !isUnread(node)) add(node, text)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

const waiting = new Set((await Bun.file(`${web}scripts/untranslated.json`).json()) as string[])
const listing = process.argv.includes('--list')
const problems: string[] = []
const paths = [...new Bun.Glob('src/**/*.{ts,tsx}').scanSync(web)].toSorted()
for (const path of paths) {
  if (path.startsWith('src/language/')) continue
  const found = textsIn(path, await Bun.file(web + path).text())
  if (waiting.has(path)) {
    waiting.delete(path)
    if (found.length === 0) problems.push(`${path} is translated: take it off untranslated.json.`)
    if (listing) for (const { line, text } of found) console.log(`${path}:${line} ${text}`)
  } else
    for (const { line, text } of found)
      problems.push(`${path}:${line} “${text}” is written into the screen (ADR 0098).`)
}
for (const path of waiting) problems.push(`untranslated.json names ${path}, which is not there.`)

const valuesIn = (text: string) =>
  [...new Set([...text.matchAll(/\{\{(\w+)(?:, \w+)?\}\}/gu)].map(([, name]) => name))]
    .toSorted()
    .join()
const tagsIn = (text: string) =>
  [...new Set([...text.matchAll(/<\/?(\w+)>/gu)].map(([, name]) => name))].toSorted().join()
for (const [area, texts] of Object.entries(fr))
  for (const [key, french] of Object.entries(texts)) {
    const english = (en as Record<string, Record<string, string>>)[area]?.[key] ?? ''
    const where = `${area}:${key}`
    if (valuesIn(french) !== valuesIn(english) && !key.endsWith('_one'))
      problems.push(`${where} does not hold the values of the English text.`)
    if (tagsIn(french) !== tagsIn(english))
      problems.push(`${where} does not hold the tags of the English text.`)
    if (/—/u.test(french)) problems.push(`${where} holds an em dash.`)
    if (/\p{L}'\p{L}/u.test(french)) problems.push(`${where} holds a straight apostrophe.`)
    if (/(?:[^\u00a0\s]|^| )[;?!»]|[^\u00a0]:(?=\s|$)|«[^\u00a0]/u.test(french))
      problems.push(`${where} lacks a no-break space beside a sign.`)
  }

for (const problem of problems) console.error(problem)
if (problems.length > 0) process.exit(1)
