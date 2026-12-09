// A Wicamarade's reply drawn from its Markdown by Streamdown: the page elements each piece of
// Markdown becomes, the rules Wica keeps (prices stay text, links open only web pages and email,
// raw HTML never runs, nothing widens the reply), a reply still streaming, its code and its math.

import { plugin } from 'bun'
import { describe, expect, mock, test } from 'bun:test'
import katex from 'katex'
import { renderToStaticMarkup } from 'react-dom/server'
import { codeInInks, highlight, toHighlightResult } from '../src/markdown/highlight.ts'
import { safeHref } from '../src/markdown/links.ts'
import { fittingScale, mathMarkup } from '../src/markdown/math.ts'

// React Native for Web stands in for React Native, as Expo's web export does.
plugin({
  name: 'react-native for the web',
  setup(build) {
    const web = Bun.resolveSync('react-native-web', import.meta.dir)
    build.onLoad({ filter: /\/node_modules\/react-native\/index\.js$/u }, () => ({
      contents: `export * from ${JSON.stringify(web)}`,
      loader: 'js',
    }))
  },
})

const { Markdown } = await import('../src/markdown/Markdown.tsx')

/**
 * The page a reply becomes, without the classes and inline styles of Streamdown and React Native
 * for Web.
 */
const page = (text: string, streaming = false): string =>
  renderToStaticMarkup(<Markdown text={text} streaming={streaming} />)
    .replaceAll(/ (?:class|style)="[^"]*"/gu, '')
    .replaceAll(/ dir="auto"/gu, '')
    .replace(/^<div>/u, '')
    .replace(/<\/div>$/u, '')

describe('the page a reply becomes', () => {
  test('has the class the stylesheet sets its type and inks under', () => {
    expect(renderToStaticMarkup(<Markdown text="a" />)).toMatch(
      /^<div class="[^"]*\bwica-markdown\b/u,
    )
  })

  test('headings sit under the page title', () => {
    expect(page('# One\n\n## Two\n\n###### Six')).toBe(
      '<h2 aria-level="2" role="heading">One</h2><h3 aria-level="3" role="heading">Two</h3><h6 aria-level="6" role="heading">Six</h6>',
    )
  })

  test('emphasis, strikethrough and code', () => {
    expect(page('*it* **bold** ~~gone~~ `code`')).toBe(
      '<p><em>it</em> <span data-streamdown="strong">bold</span> <del>gone</del> <code role="code">code</code></p>',
    )
  })

  test('lists, ordered or not, and tasks', () => {
    const html = page('- a\n- b\n\n3. c\n\n- [x] done\n- [ ] to do')
    expect(html).toContain('<ul data-streamdown="unordered-list">')
    expect(html).toContain('<li data-streamdown="list-item">a</li>')
    expect(html).toContain('<ol data-streamdown="ordered-list" start="3">')
    expect(html).toContain('<input type="checkbox" disabled="" checked=""/> done')
    expect(html).toContain('<input type="checkbox" disabled=""/> to do')
  })

  test('a quote, a rule and a line break', () => {
    const html = page('> said\n\n---\n\nline  \nnext')
    expect(html).toContain('<blockquote data-streamdown="blockquote">\n<p>said</p>\n</blockquote>')
    expect(html).toContain('<hr data-streamdown="horizontal-rule"/>')
    expect(html).toContain('<p>line<br/>\nnext</p>')
  })

  test('a table, carrying its columns and their names for the card each row may become', () => {
    const html = page('| Name | Count |\n| :- | -: |\n| apples | 3 |')
    expect(html).toContain('<table data-streamdown="table" data-columns="2">')
    expect(html.match(/data-streamdown="table-header-cell"/gu)).toHaveLength(2)
    expect(html).toContain('data-label="Name">apples</td>')
    expect(html).toContain('data-label="Count">3</td>')
  })

  test('a table of many columns counts as nine, the most the stylesheet tells apart', () => {
    const [head, rule, cells] = ['h', '-', '1'].map((cell) => `|${` ${cell} |`.repeat(12)}`)
    const html = page(`${head}\n${rule}\n${cells}`)
    expect(html).toContain('data-columns="9"')
  })

  test('a code block names its language and keeps its lines', () => {
    const html = page('```ts\nconst a = 1\nconst b = 2\n```')
    expect(html).toContain('data-language="ts" data-streamdown="code-block"')
    expect(html).toContain('data-streamdown="code-block-header"><span>ts</span>')
    expect(html).toContain('>const a = 1</span></span><span><span>const b = 2</span>')
  })

  test('shows no button and no line number of Streamdown', () => {
    const html = page('```ts\nconst a = 1\n```\n\n| a |\n| - |\n| 1 |')
    expect(html).not.toContain('<button')
    expect(html).not.toContain('code-block-actions')
    expect(html).not.toContain('counter')
  })

  test('math shows its source until KaTeX has set it', () => {
    const html = page('Inline $$x^2$$.\n\n$$\n\\frac{1}{2}\n$$\n\n```math\ny\n```')
    expect(html).toContain('Inline <code role="code">x^2</code>.')
    expect(html).toContain('<div><code role="code">\\frac{1}{2}</code></div>')
    expect(html).toContain('<div><code role="code">y</code></div>')
  })

  test('prices in dollars stay text, and inline math takes two dollar signs', () => {
    expect(page('The plan costs $5 a month, or $50 a year.')).toBe(
      '<p>The plan costs $5 a month, or $50 a year.</p>',
    )
    expect(page('Pay $5 now, $10 later', true)).toBe('<p>Pay $5 now, $10 later</p>')
  })

  test('links open in a new tab, and an address it may not open stays text', () => {
    expect(page('[site](https://example.org/a) and https://example.com')).toBe(
      '<p><a href="https://example.org/a" rel="noreferrer noopener" target="_blank">site</a> and <a href="https://example.com/" rel="noreferrer noopener" target="_blank">https://example.com</a></p>',
    )
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///etc/passwd',
      '/settings',
    ])
      expect(page(`[run](${url})`)).toBe('<p>run</p>')
    expect(page('[write](mailto:a@example.org)')).toContain('href="mailto:a@example.org"')
  })

  test('an image is a link to it, never loaded', () => {
    const html = page('![a cat](https://example.org/cat.png)')
    expect(html).not.toContain('<img')
    expect(html).toContain('href="https://example.org/cat.png"')
    expect(html).toContain('>Image: a cat</a>')
  })

  test('raw HTML stays text', () => {
    expect(page('a <b onclick="x">b</b> <script>alert(1)</script>')).toBe(
      '<p>a &lt;b onclick=&quot;x&quot;&gt;b&lt;/b&gt; &lt;script&gt;alert(1)&lt;/script&gt;</p>',
    )
    expect(page('<div>\n<img src=x onerror=alert(1)>\n</div>')).not.toContain('<img')
  })
})

describe('a reply as it streams', () => {
  test('does not show the marker of a bold or a code span still open', () => {
    expect(page('Some **bol', true)).toBe('<p>Some <span data-streamdown="strong">bol</span></p>')
    expect(page('Run `npm i', true)).toBe('<p>Run <code role="code">npm i</code></p>')
  })

  test('shows a link whose address is still arriving as its text', () => {
    expect(page('See [the docs](https://exa', true)).toBe('<p>See the docs</p>')
  })

  test('marks a code block whose fence is still open', () => {
    expect(page('```js\nconst a', true)).toContain('data-incomplete="true"')
    expect(page('```js\nconst a\n```', true)).not.toContain('data-incomplete')
  })

  test('is read as written once finished', () => {
    expect(page('Some **bol')).toBe('<p>Some **bol</p>')
  })

  test('draws every piece of a reply as it arrives, token by token', () => {
    const reply =
      '# Plan\n\nThe **first** step costs $5, the second $10.\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```ts\nconst a = 1\n```\n\nInline $$x^2$$ and\n\n$$\n\\frac{1}{2}\n$$\n\nDone.'
    const tokens = reply.match(/\s+|[^\s]{1,3}/gu)!
    let text = ''
    for (const token of tokens) {
      text += token
      const html = page(text, true)
      // A bold still open never shows its stars.
      expect(html).not.toContain('**')
    }
    expect(page(reply, true)).toBe(page(reply))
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

describe('footnotes', () => {
  test('lead from the number to the note and back', () => {
    const out = page('Note[^1].\n\n[^1]: The note.')
    expect(out).toMatch(
      /<sup[^>]*><a[^>]*href="#user-content-fn-1"[^>]*id="user-content-fnref-1"|<sup[^>]*><a[^>]*id="user-content-fnref-1"[^>]*href="#user-content-fn-1"/u,
    )
    expect(out).toContain('id="user-content-fn-1"')
    expect(out).toMatch(/<a[^>]*href="#user-content-fnref-1"[^>]*>↩<\/a>/u)
  })

  test('take no other fragment of the page', () => {
    expect(page('[x](#settings)')).not.toContain('href=')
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

  test('reaches Streamdown as tokens in the inks’ own colours', () => {
    expect(
      toHighlightResult([
        [
          { content: 'if', ink: 'red-ink', italic: false },
          { content: '// x', ink: 'ink-muted', italic: true },
        ],
      ]),
    ).toEqual({
      tokens: [
        [
          { content: 'if', color: 'var(--red-ink)' },
          { content: '// x', color: 'var(--ink-muted)', htmlStyle: { fontStyle: 'italic' } },
        ],
      ],
    })
  })

  test('stays plain while its fence is open, then is coloured and remembered', async () => {
    const options = { code: 'let b = 2', language: 'ts', themes: codeInInks.getThemes() } as const
    expect(codeInInks.highlight({ ...options, isIncomplete: true }, () => {})).toBeNull()
    const callback = mock()
    expect(codeInInks.highlight(options, callback)).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 0))
    while (callback.mock.calls.length === 0) await new Promise((resolve) => setTimeout(resolve, 10))
    const result = callback.mock.calls[0]![0] as { tokens: { content: string; color: string }[][] }
    expect(result.tokens[0]!.find((t) => t.content === 'let')?.color).toBe('var(--red-ink)')
    expect(codeInInks.highlight(options)).toEqual(result)
  })
})

describe('math', () => {
  test('is set as MathML', () => {
    expect(mathMarkup(katex, 'x^2', false)).toContain('<math')
    expect(mathMarkup(katex, 'x^2', true)).toContain('display="block"')
  })

  test('KaTeX cannot read shows in red ink, or in muted ink while the reply streams', () => {
    expect(mathMarkup(katex, 'a^', false)).toContain('color:var(--red-ink)')
    expect(mathMarkup(katex, 'a^', false, true)).toContain('color:var(--ink-muted)')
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
  test('a long word, link, line of code or table wraps instead of widening the reply', async () => {
    const css = await Bun.file(new URL('../src/styles.css', import.meta.url)).text()
    expect(css).toMatch(/\.wica-markdown \*\s*\{[^}]*overflow-wrap: anywhere/u)
    expect(css).toMatch(/\.wica-markdown \{[^}]*min-width: 0/u)
    expect(css).toMatch(/\[data-streamdown='code-block-body'\] pre \{[^}]*white-space: pre-wrap/u)
    expect(css).toMatch(/\[data-streamdown='table'\] \{[^}]*table-layout: fixed/u)
    // Three columns become cards below 360 pixels, 120 per column, and so on up to nine.
    expect(css).toMatch(
      /@container \(width < 360px\) \{\s*\.wica-markdown \[data-columns='3'\] thead/u,
    )
    expect(css).toContain(
      "@container (width < 1080px) {\n  .wica-markdown [data-columns='9'] thead",
    )
  })
})

describe('a reply on iOS and Android', () => {
  test('shows its Markdown as written', async () => {
    const { Markdown: Native } = await import('../src/markdown/Markdown.native.tsx')
    const html = renderToStaticMarkup(<Native text="**bold** $5" />)
    expect(html).toContain('>**bold** $5</div>')
  })
})
