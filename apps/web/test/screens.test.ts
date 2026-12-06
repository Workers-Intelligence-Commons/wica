// The interface is written in React Native components and the design system's (ADR 0018), so that
// the same screens can build for iOS and Android: no source of the interface names an element of
// the page, such as `div` or `a`, in its JSX.

import { expect, test } from 'bun:test'
import { Glob } from 'bun'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const src = fileURLToPath(new URL('../src', import.meta.url))

/** The page elements a source names in its JSX, with their line. */
function pageElements(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = node.tagName.getText(file)
      // React names an element of the page in lowercase, and a component with a capital.
      if (/^[a-z]/u.test(name) && !name.includes('.')) {
        const { line } = file.getLineAndCharacterOfPosition(node.getStart(file))
        found.push(`${path}:${line + 1} <${name}>`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

test('the check finds an element of the page, and lets components through', () => {
  const source = 'const a = <View><div /><Text>hi</Text><a href="/">x</a><ui.Box /></View>'
  expect(pageElements('sample.tsx', source)).toEqual(['sample.tsx:1 <div>', 'sample.tsx:1 <a>'])
})

test('no source of the interface names an element of the page', async () => {
  const found: string[] = []
  for await (const path of new Glob('**/*.tsx').scan(src))
    found.push(...pageElements(path, await Bun.file(`${src}/${path}`).text()))
  expect(found).toEqual([])
})
