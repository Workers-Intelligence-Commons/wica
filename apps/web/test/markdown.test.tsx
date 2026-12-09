// A Wicamarade's reply drawn from its Markdown by Streamdown: the page elements each piece of
// Markdown becomes, the rules Wica keeps (prices stay text, links open only web pages and email,
// raw HTML never runs, nothing widens the reply), a reply still streaming, its code and its math.

import { plugin } from 'bun'
import { describe, expect, mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { codeInInks } from '../src/markdown/highlight.ts'
import { safeHref } from '../src/markdown/links.ts'
import { fittingScale } from '../src/markdown/math.ts'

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
    .replaceAll(/ (?:dir="auto"|data-reply="[^"]*")/gu, '')
    .replace(/^<div>/u, '')
    .replace(/<\/div>$/u, '')

describe('the page a reply becomes', () => {
  test('has the class the stylesheet sets its type and inks under', () => {
    expect(renderToStaticMarkup(<Markdown text="a" />)).toMatch(
      /^<div [^>]*class="[^"]*\bwica-markdown\b/u,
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

  test('math is set as MathML, inside the text or on its own line', () => {
    const html = page('Inline $$x^2$$.\n\n$$\n\\frac{1}{2}\n$$\n\n```math\ny\n```')
    expect(html).toMatch(/^<p>Inline <span><math [^>]*><semantics><mrow><msup><mi>x<\/mi>/u)
    expect(html.match(/<span><math [^>]*display="block"/gu)).toHaveLength(2)
    expect(html).toContain('<mfrac><mn>1</mn><mn>2</mn></mfrac>')
    expect(html).not.toContain('data-streamdown="code-block"')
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

/** The tokens the code plugin gives for `code` in `language`, once its grammar has loaded. */
async function codeTokens(code: string, language: string) {
  const options = { code, language, themes: codeInInks.getThemes() } as never
  const known = codeInInks.highlight(options)
  if (known !== null) return known.tokens
  const result = await new Promise<{ tokens: unknown[][] }>((resolve) => {
    if (codeInInks.highlight(options, resolve as never) !== null) throw new Error('known at once')
  })
  return result.tokens as {
    content: string
    htmlStyle?: Record<string, string>
  }[][]
}

describe('code', () => {
  test('is coloured in the design system’s inks', async () => {
    const [line] = await codeTokens('const a = "x" // note', 'ts')
    const style = (content: string) =>
      line!.find((t) => t.content.trim().endsWith(content))?.htmlStyle
    expect(style('const')).toMatchObject({ color: 'var(--red-ink)' })
    expect(style('a =')).toMatchObject({ color: 'var(--ink)' })
    expect(style('x')).toMatchObject({ color: 'var(--ink-muted)' })
    expect(style('// note')).toMatchObject({
      color: 'var(--ink-muted)',
      '--shiki-light-font-style': 'italic',
    })
    // The inks change with the page's theme, so the dark theme names the same inks.
    expect(style('const')).toMatchObject({ '--shiki-dark': 'var(--red-ink)' })
  })

  test('takes its italics from the stylesheet, which reads them from the plugin', async () => {
    const css = await Bun.file(new URL('../src/styles.css', import.meta.url)).text()
    expect(css).toMatch(
      /code > span > span \{[^}]*color: var\(--sdm-c, inherit\);[^}]*font-style: var\(--shiki-light-font-style, normal\)/u,
    )
  })

  test('in a language Shiki does not know stays plain', async () => {
    const [line] = await codeTokens('anything at all', 'no-such-language')
    expect(line).toEqual([expect.objectContaining({ content: 'anything at all', htmlStyle: {} })])
  })

  test('stays plain while its fence is open, then is coloured and remembered', async () => {
    const options = { code: 'let b = 2', language: 'ts', themes: codeInInks.getThemes() } as never
    const open = mock()
    expect(
      codeInInks.highlight({ ...(options as object), isIncomplete: true } as never, open),
    ).toBeNull()
    const [line] = await codeTokens('let b = 2', 'ts')
    expect(line!.find((t) => t.content === 'let')?.htmlStyle?.color).toBe('var(--red-ink)')
    expect(open).not.toHaveBeenCalled()
    expect(codeInInks.highlight(options)?.tokens[0]).toEqual(line)
  })

  test('that names no language stays plain', () => {
    const callback = mock()
    const options = { code: 'plain', language: '', themes: codeInInks.getThemes() } as never
    expect(codeInInks.highlight(options, callback)).toBeNull()
    expect(callback).not.toHaveBeenCalled()
  })
})

/** The page a reply becomes, with its inline styles. */
const styled = (text: string, streaming = false) =>
  renderToStaticMarkup(<Markdown text={text} streaming={streaming} />)

describe('math', () => {
  test('is MathML alone, with no HTML of KaTeX, which only its stylesheet would hide', () => {
    const html = styled('Inline $$x^2$$ and\n\n$$\ny\n$$')
    expect(html).toContain('<math')
    expect(html).not.toContain('katex-html')
    expect(html).not.toContain('aria-hidden')
  })

  test('KaTeX cannot read shows in red ink, or in muted ink while the reply streams', () => {
    expect(styled('$$a^$$')).toContain('color:var(--red-ink)')
    expect(styled('$$a^$$', true)).toContain('color:var(--ink-muted)')
  })

  test('reaches nothing outside the formula', () => {
    const html = styled('$$\\href{javascript:alert(1)}{x}$$ $$\\htmlClass{wic-button}{y}$$')
    expect(html).not.toContain('href=')
    expect(html).not.toContain('<a ')
    expect(html).not.toContain('wic-button"')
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
    expect(css).toMatch(/\.wica-markdown \*:not\(\.katex \*\)\s*\{[^}]*overflow-wrap: anywhere/u)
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
