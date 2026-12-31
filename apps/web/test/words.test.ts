// The words of the interface (the wica-interface skill, "Words"): outside Settings, the person
// reads Wicamarade, never the words of how Wica works, such as agent, token or MCP.
// The check reads every sentence the sources write: their texts between tags and their strings
// that hold a space, which code names such as the page `agent` never do.

import { expect, test } from 'bun:test'
import { Glob } from 'bun'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const src = fileURLToPath(new URL('../src', import.meta.url))

/** The words that never reach the person outside Settings. */
const FORBIDDEN =
  /\b(agents?|sub-agents?|harness|journals?|sessions?|tokens?|environments?|MCP|tool calls?|connectors?)\b/iu

/** A Connector keeps its name only in Settings: a sentence that sends the person there names it. */
const SENDS_TO_SETTINGS = /\bSettings\b/u
const allowed = (text: string) =>
  SENDS_TO_SETTINGS.test(text) ? text.replace(/\bConnectors?\b/gu, '') : text

/** Settings name the technical things the person deals with there, under their own names. */
const SETTINGS = [
  /^settings\//u,
  /^screens\/Settings\.tsx$/u,
  // Their texts, in each language (ADR 0098).
  /^language\/[a-z]+\/(settings|instance|connectors|models|machines)\.ts$/u,
]

/** The page of spending counts what was used in tokens, as the person asks (ADR 0088). */
const COUNTS_TOKENS = /^(spending\/|language\/[a-z]+\/spending\.ts$)/u

/** The sentences of a source that use a forbidden word, with their line. */
export function forbiddenWords(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const check = (node: ts.Node, text: string) => {
    if (!/\s/u.test(text) && !ts.isJsxText(node)) return
    // The name of a value in a text, such as `{{agent}}`, is code.
    const words = text.replace(/\{\{\w+\}\}/gu, '')
    const counted = COUNTS_TOKENS.test(path) ? words.replace(/\btokens?\b/giu, '') : words
    if (!FORBIDDEN.test(allowed(counted))) return
    const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))
    found.push(`${path}:${line + 1} ${text.trim()}`)
  }
  const visit = (node: ts.Node) => {
    // A module's name is no sentence.
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) check(node, node.text)
    else if (ts.isTemplateExpression(node))
      check(node, [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(''))
    else if (ts.isJsxText(node)) check(node, node.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

test('the check finds a forbidden word in a sentence, and lets code names through', () => {
  const source =
    "const a = { page: 'agent' }; const b = 'Make an agent'; const c = <P>Your tokens</P>; const d = `Ask ${x} its token`; const e = 'Connectors it uses'; const f = 'Add one in Settings, under Connectors'"
  expect(forbiddenWords('sample.tsx', source)).toEqual([
    'sample.tsx:1 Make an agent',
    'sample.tsx:1 Your tokens',
    'sample.tsx:1 Ask  its token',
    'sample.tsx:1 Connectors it uses',
  ])
  expect(forbiddenWords('spending/sample.tsx', source)).toEqual([
    'spending/sample.tsx:1 Make an agent',
    'spending/sample.tsx:1 Connectors it uses',
  ])
})

test('no sentence outside Settings says agent, token, MCP or another word of how Wica works', async () => {
  const found: string[] = []
  for await (const path of new Glob('**/*.{ts,tsx}').scan(src)) {
    if (SETTINGS.some((pattern) => pattern.test(path))) continue
    found.push(...forbiddenWords(path, await Bun.file(`${src}/${path}`).text()))
  }
  expect(found).toEqual([])
})
