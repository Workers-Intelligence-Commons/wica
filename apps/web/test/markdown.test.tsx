// A Wicamarade's reply drawn from its Markdown: the blocks it is cut into while it streams, the
// page elements each piece of Markdown becomes, the links it may open, its code and its math.

import { describe, expect, mock, test } from 'bun:test'
import katex from 'katex'
import { splitBlocks } from '../src/markdown/blocks.ts'
import { highlight } from '../src/markdown/highlight.ts'
import { safeHref } from '../src/markdown/links.ts'
import { fittingScale, mathMarkup } from '../src/markdown/math.ts'
import { BlockCache, type OpenCode, parseMarkdown, type Root } from '../src/markdown/parse.ts'

// React Native for Web draws the interface on the web, and on Bun.
mock.module('react-native', () => require('react-native-web'))

/** The page the reply becomes, as React Native for Web writes it, without its style classes. */
async function page(text: string, streaming = false): Promise<string> {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { Markdown } = await import('../src/markdown/Markdown.tsx')
  return renderToStaticMarkup(<Markdown text={text} streaming={streaming} />)
    .replaceAll(/ class="[^"]*"/gu, '')
    .replaceAll(/ dir="auto"/gu, '')
}

/** The tree of a text without the positions of its nodes. */
const shape = (root: Root): unknown =>
  JSON.parse(JSON.stringify(root.children, (k, v: unknown) => (k === 'position' ? undefined : v)))

describe('the blocks of a reply', () => {
  test('are cut at blank lines, and put back together give the text', () => {
    const text = '# Title\n\nA paragraph\non two lines.\n\n> A quote.\n\nThe end.'
    const blocks = splitBlocks(text)
    expect(blocks).toEqual([
      '# Title\n\n',
      'A paragraph\non two lines.\n\n',
      '> A quote.\n\n',
      'The end.',
    ])
    expect(blocks!.join('')).toBe(text)
  })

  test('each read alone as inside the whole text', () => {
    const text =
      '# Title\n\nSome **bold** and $$x^2$$.\n\n$$\na\n\nb\n$$\n\n$$x$$ inline\n\n1. one\n\n2. two\n\n   still two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nconst a = 1\n\n\nconst b = 2\n```\n\n> quoted\n\nEnd.'
    const blocks = splitBlocks(text)!
    expect(blocks.length).toBeGreaterThan(4)
    expect(blocks.flatMap((b) => shape(parseMarkdown(b)) as unknown[])).toEqual(
      shape(parseMarkdown(text)) as unknown[],
    )
  })

  test('keep a list whose items are apart, and the blank lines of a code block or a formula', () => {
    expect(splitBlocks('- one\n\n- two\n\n  more of two')).toEqual([
      '- one\n\n- two\n\n  more of two',
    ])
    expect(splitBlocks('```\na\n\nb\n```\n\nafter')).toEqual(['```\na\n\nb\n```\n\n', 'after'])
    expect(splitBlocks('~~~~\na\n~~~\n\nb\n~~~~\n\nafter')).toEqual([
      '~~~~\na\n~~~\n\nb\n~~~~\n\n',
      'after',
    ])
    expect(splitBlocks('Before\n\n$$\nx\n\ny\n$$\n\nafter')).toEqual([
      'Before\n\n',
      '$$\nx\n\ny\n$$\n\n',
      'after',
    ])
  })

  test('are one block when the text ties blocks together', () => {
    expect(splitBlocks('See this[^1].\n\n[^1]: The note.')).toBeNull()
    expect(splitBlocks('See [the site][s].\n\n[s]: https://example.org')).toBeNull()
    expect(splitBlocks('<div>\n\nraw\n\n</div>')).toBeNull()
    expect(splitBlocks('A heading\n---\n\nText')).toBeNull()
    expect(splitBlocks('a\r\n\r\nb')).toBeNull()
  })

  test('ignore what looks like such syntax inside a code block', () => {
    expect(splitBlocks('```html\n<div>\n$$\n```\n\nafter')).toEqual([
      '```html\n<div>\n$$\n```\n\n',
      'after',
    ])
  })
})

describe('a reply as it streams', () => {
  test('parses a finished block once, and only the last block again', () => {
    const parsed: string[] = []
    const cache = new BlockCache((text) => {
      parsed.push(text)
      return parseMarkdown(text)
    })
    const first = cache.blocks('# Title\n\nSome', true)
    const second = cache.blocks('# Title\n\nSome words', true)
    const third = cache.blocks('# Title\n\nSome words.\n\nMore', true)
    expect(second[0]!.root).toBe(first[0]!.root)
    expect(third[0]!.root).toBe(first[0]!.root)
    expect(parsed.filter((t) => t.startsWith('# Title'))).toEqual(['# Title\n\n'])
    // The second block is parsed once more when it is finished, without completion.
    expect(parsed).toEqual(['# Title\n\n', 'Some', 'Some words', 'Some words.\n\n', 'More'])
  })

  test('falls back to parsing the whole text when blocks are tied together', () => {
    const cache = new BlockCache()
    const blocks = cache.blocks('See this[^1].\n\n[^1]: The note.', true)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]!.root.children.map((n) => n.type)).toEqual(['paragraph', 'footnoteDefinition'])
  })

  test('does not show the marker of a bold or a code span still open', async () => {
    expect(await page('Some **bold and `co', true)).toBe(
      '<div><p role="paragraph">Some <strong role="strong">bold and <code role="code">co</code></strong></p></div>',
    )
  })

  test('shows a link whose address is still arriving as its text', async () => {
    expect(await page('See [the site](https://exa', true)).toBe(
      '<div><p role="paragraph">See the site</p></div>',
    )
  })

  test('marks a code block whose fence is still open', () => {
    const open = parseMarkdown('```js\nconst a').children[0] as OpenCode
    const closed = parseMarkdown('```js\nconst a\n```').children[0] as OpenCode
    expect(open.data?.open).toBe(true)
    expect(closed.data?.open).toBeUndefined()
  })
})

describe('the page a reply becomes', () => {
  test('headings sit under the page title', async () => {
    expect(await page('# One\n\n## Two\n\n### Three')).toBe(
      '<div><h2 aria-level="2" role="heading">One</h2><h3 aria-level="3" role="heading">Two</h3><h4 aria-level="4" role="heading">Three</h4></div>',
    )
  })

  test('emphasis, strikethrough and code', async () => {
    expect(await page('*it* **bold** ~~gone~~ `code`')).toBe(
      '<div><p role="paragraph"><em role="emphasis">it</em> <strong role="strong">bold</strong> <del role="deletion">gone</del> <code role="code">code</code></p></div>',
    )
  })

  test('lists, ordered or not, and tasks', async () => {
    const html = await page('- a\n- b\n\n3. c\n\n- [x] done\n- [ ] to do')
    expect(html).toContain('<ul role="list"><li role="listitem"><div aria-hidden="true">•</div>')
    expect(html).toContain('>3.</div>')
    expect(html).toContain('<div aria-label="Done" role="img">■</div>')
    expect(html).toContain('<div aria-label="Not done" role="img">□</div>')
    expect(html).toContain('<p role="paragraph">done</p>')
  })

  test('a quote, a rule and a line break', async () => {
    const html = await page('> said\n\n---\n\nline  \nnext')
    expect(html).toContain(
      '<blockquote role="blockquote"><p role="paragraph">said</p></blockquote>',
    )
    expect(html).toContain('role="separator"')
    expect(html).toContain('<p role="paragraph">line\nnext</p>')
  })

  test('a table as a grid of rows and cells', async () => {
    const html = await page('| Name | Count |\n| :- | -: |\n| apples | 3 |')
    expect(html).toContain('role="table"')
    expect(html.match(/role="row"/gu)).toHaveLength(2)
    expect(html.match(/role="columnheader"/gu)).toHaveLength(2)
    expect(html.match(/role="cell"/gu)).toHaveLength(2)
    expect(html).toContain('>apples<')
  })

  test('a table too narrow for its columns shows each row as a card', async () => {
    const { tableStacks } = await import('../src/markdown/Markdown.tsx')
    expect(tableStacks(null, 3)).toBe(false)
    expect(tableStacks(600, 3)).toBe(false)
    expect(tableStacks(300, 3)).toBe(true)
  })

  test('a code block, in the ledger face', async () => {
    expect(await page('```\nline one\nline two\n```')).toBe(
      '<div><div><code role="code">line one\nline two</code></div></div>',
    )
  })

  test('math shows its source until KaTeX has set it', async () => {
    const html = await page('Inline $$x^2$$.\n\n$$\n\\frac{1}{2}\n$$')
    expect(html).toContain('<code role="code">x^2</code>')
    expect(html).toContain('<code role="code">\\frac{1}{2}</code>')
  })

  test('prices in dollars stay text, and inline math takes two dollar signs', async () => {
    expect(await page('The plan costs $5 a month, or $50 a year.')).toBe(
      '<div><p role="paragraph">The plan costs $5 a month, or $50 a year.</p></div>',
    )
    expect(await page('Inline $$x^2$$ here.')).toBe(
      '<div><p role="paragraph">Inline <code role="code">x^2</code> here.</p></div>',
    )
  })

  test('links open in a new tab, and an address it may not open stays text', async () => {
    expect(await page('[site](https://example.org/a) and https://example.com')).toBe(
      '<div><p role="paragraph"><a href="https://example.org/a" rel="noreferrer noopener" target="_blank" role="link">site</a> and <a href="https://example.com/" rel="noreferrer noopener" target="_blank" role="link">https://example.com</a></p></div>',
    )
    expect(await page('[run](javascript:alert(1))')).toBe('<div><p role="paragraph">run</p></div>')
  })

  test('an image is a link to it, never loaded', async () => {
    const html = await page('![a cat](https://example.org/cat.png)')
    expect(html).not.toContain('<img')
    expect(html).toContain('href="https://example.org/cat.png"')
    expect(html).toContain('Image: a cat')
  })

  test('raw HTML stays text', async () => {
    expect(await page('a <b onclick="x">b</b>')).toBe(
      '<div><p role="paragraph">a &lt;b onclick=&quot;x&quot;&gt;b&lt;/b&gt;</p></div>',
    )
  })
})

describe('the links of a reply', () => {
  test('open only web pages and email', () => {
    expect(safeHref('https://example.org')).toBe('https://example.org/')
    expect(safeHref('http://example.org/a?b')).toBe('http://example.org/a?b')
    expect(safeHref('mailto:someone@example.org')).toBe('mailto:someone@example.org')
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref(' JavaScript:alert(1)')).toBeNull()
    expect(safeHref('data:text/html,<script>')).toBeNull()
    expect(safeHref('file:///etc/passwd')).toBeNull()
    expect(safeHref('/settings')).toBeNull()
    expect(safeHref('streamdown:incomplete-link')).toBeNull()
  })
})

describe('code', () => {
  test('is coloured in the design system’s inks', async () => {
    const lines = await highlight('const a = "x" // note', 'ts')
    const ink = (content: string) => lines![0]!.find((t) => t.content === content)
    expect(ink('const')).toEqual({ content: 'const', ink: 'red-ink', italic: false })
    expect(lines![0]!.find((t) => t.content.includes('='))?.ink).toBe('ink')
    expect(ink('x')?.ink).toBe('ink-muted')
    expect(ink('// note')).toEqual({ content: '// note', ink: 'ink-muted', italic: true })
  })

  test('in a language Shiki does not know stays plain', async () => {
    expect(await highlight('anything', 'no-such-language')).toBeNull()
  })
})

describe('math', () => {
  test('is set as MathML', () => {
    expect(mathMarkup(katex, 'x^2', false)).toContain('<math')
    expect(mathMarkup(katex, 'x^2', true)).toContain('display="block"')
  })

  test('reaches nothing outside the formula', () => {
    const markup = mathMarkup(katex, '\\href{javascript:alert(1)}{x}', false)
    expect(markup).not.toContain('href=')
    expect(markup).not.toContain('<a ')
  })

  test('too wide for its column is set smaller, and keeps its size when it fits', () => {
    expect(fittingScale(300, 328)).toBe(1)
    expect(fittingScale(328, 328)).toBe(1)
    expect(fittingScale(1308, 328)).toBe(0.25)
    expect(fittingScale(1000, 328)).toBe(0.328)
  })
})

describe('the width of a reply', () => {
  test('a long word, link or line of code wraps instead of widening the reply', async () => {
    const css = await Bun.file(new URL('../src/styles.css', import.meta.url)).text()
    expect(css).toMatch(/\.wica-markdown \*\s*\{[^}]*overflow-wrap: anywhere/u)
    expect(css).toMatch(/\.wica-markdown \{[^}]*min-width: 0/u)
  })
})
