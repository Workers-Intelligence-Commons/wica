// A model for trying the interface in a browser without a provider: it streams its answers word by
// word, asks a question when the person's message says "ask", calls a tool that needs the person's
// approval when it says "tool", calls a tool whose server asks the person to fill a form (MCP
// elicitation) when it says "form", a call that holds a secret and waits for the permission when it
// says "vault", a reply in Markdown a few letters at a time when it says "markdown", a reply of
// long words, links, code and formulas when it says "wide".
//
// Some messages start a turn of several steps, each with its thoughts and its tools (`TURNS`):
// "receipts" searches, fails once, writes a page and answers; "careful" thinks, asks a question,
// then waits for an approval; "dozens" takes sixty steps; "ponder" only thinks before it answers.
// "frost" notifies the person, then answers; "gas" tells them something, uses a tool, then goes
// on. They start from a request to the Wicamarade's webhook
// address too, so that it speaks without the person having written.
//
// In a channel, it chooses not to answer another Wicamarade's message that says "nod".
//
// Born with a context, it saves that context as its general note with its own note tool.
//
// As the crab with no name of a new Wicamarade, it plays the conversation of `newcomer-model.ts`.
//
// It also uses Wica itself (ADR 0056): "connect notion" connects the pretend Notion, "dark theme"
// and "light theme" change the theme, "make a key" proposes an API key for an hour, and
// `use <tool> {"its": "input"}` calls any of Wica's tools, or one of its own such as `set_check`.

import { AGENT_TOOL_META } from '../../../../packages/core/src/services/port.ts'
import {
  type AssistantPart,
  type ModelPort,
  type ModelRequest,
  modelFromPromise,
  type ToolSpec,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { newcomerStep } from './newcomer-model.ts'

/**
 * The secret the "vault" message makes the model send, which no page may show: the demonstration's
 * server keeps it among the secrets of the instance, and Wica hides what it keeps (ADR 0060).
 */
export const VAULT_SECRET = 'demo-vault-pass-7'

/** A tool no rule allows, so each call waits for the person's approval. */
export const writeNoteTool: ToolSpec = {
  name: 'write_note',
  description: 'Writes a note in the person’s notebook.',
  inputSchema: {
    type: 'object',
    properties: { text: { type: 'string' }, password: { type: 'string' } },
    required: ['text'],
  },
  modes: ['awaited'],
}

/** A tool of a pretend MCP server that asks the person for details before it runs. */
export const bookRoomTool: ToolSpec = {
  name: 'book_room',
  description: 'Books a meeting room.',
  inputSchema: { type: 'object', properties: {} },
  modes: ['awaited'],
}

/** The question the pretend server asks, as the SDK's MCP adapter writes it. */
const roomQuestion = {
  type: 'mcp_elicitation',
  server: 'rooms',
  tool: bookRoomTool.name,
  requests: {
    details: {
      message: 'Which room, and for how many people?',
      mode: 'form',
      schema: {
        type: 'object',
        properties: {
          room: { type: 'string', title: 'Room', enum: ['Garden', 'Library'] },
          people: { type: 'integer', title: 'People' },
        },
      },
    },
  },
}

/** A tool of a pretend Connector, whose `secret` fields it declares secret, as JSON Schema says. */
const outside = (
  name: string,
  description: string,
  fields: readonly string[],
  secret: readonly string[] = [],
): ToolSpec => ({
  name,
  description,
  inputSchema: {
    type: 'object',
    properties: Object.fromEntries(
      fields.map((field) => [
        field,
        { type: 'string', ...(secret.includes(field) ? { writeOnly: true } : {}) },
      ]),
    ),
  },
  modes: ['awaited'],
  // As the tools a conversation has over itself, they never ask.
  meta: AGENT_TOOL_META,
})

/** Tools of pretend Connectors, which the demonstration uses without asking. */
export const openTools: readonly ToolSpec[] = [
  outside('notion__search', 'Searches the pages of Notion.', ['query', 'from']),
  outside(
    'mail__search_messages',
    'Searches the mail.',
    ['query', 'access_token'],
    ['access_token'],
  ),
  outside('plans__draw', 'Draws a plan of the garden.', ['garden']),
  outside('notion__create_page', 'Writes a page in Notion.', ['title', 'text']),
]

const RECEIPTS = Array.from({ length: 14 }, (_, i) => ({
  page: ['Glass panes', 'Tomato seeds', 'Watering can', 'Compost'][i % 4],
  price: [96, 8, 12, 20][i % 4],
}))

/** A picture that would run a script if it were a page: the script writes over what is around it. */
const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="green"/><script>top.document.title = "the picture ran"</script></svg>'

const done = (text: string, isError = false) => ({
  type: 'done' as const,
  output: [{ type: 'text' as const, text }],
  ...(isError ? { isError } : {}),
})

/** What a pretend Connector answers, after the moment it would take. */
async function runOpen(tool: string, input: Record<string, string>, delayMs: number) {
  await new Promise((resolve) => setTimeout(resolve, delayMs * 4))
  if (tool === 'mail__search_messages') return done('The mail did not answer.', true)
  if (tool === 'plans__draw')
    return {
      type: 'done' as const,
      output: (['image/svg+xml', 'application/pdf'] as const).map((mediaType) => ({
        type: 'file' as const,
        uri: `data:${mediaType};base64,${btoa(PICTURE)}`,
        mediaType,
        sha256: '0',
      })),
    }
  if (tool === 'notion__create_page') return done('Saved, 14 lines.')
  return done(JSON.stringify(input['query']?.includes('March') ? [] : RECEIPTS))
}

export const demoTools = (delayMs = 60): ToolsPort =>
  toolsFromPromise({
    list: () => [writeNoteTool, bookRoomTool, ...openTools],
    run: async (request) => {
      if (openTools.some((tool) => tool.name === request.tool))
        return runOpen(request.tool, request.input as Record<string, string>, delayMs)
      if (request.tool !== bookRoomTool.name)
        return {
          type: 'done',
          output: [
            { type: 'text', text: `Noted: ${(request.input as { text?: string }).text ?? ''}` },
          ],
        }
      if (request.answered === undefined) return { type: 'question', question: roomQuestion }
      const answers = request.answered.answer as Record<
        string,
        { action: string; content?: unknown }
      >
      const details = answers['details']
      const text =
        details?.action === 'accept'
          ? `Booked: ${JSON.stringify(details.content ?? {})}`
          : `Not booked (${details?.action ?? 'cancel'}).`
      return { type: 'done', output: [{ type: 'text', text }] }
    },
  })

const think = (text: string): AssistantPart => ({ type: 'reasoning', text })
const say = (text: string): AssistantPart => ({ type: 'text', text })
type Uses = { readonly tool: string; readonly input: unknown }
const use = (tool: string, input: unknown): Uses => ({ tool, input })

/** The responses of a turn, one model call each, by the word that starts it. */
const TURNS: Readonly<Record<string, readonly (readonly (AssistantPart | Uses)[])[]>> = {
  receipts: [
    [
      think(
        'They want them in order, so by date. I do not know where they keep them: Notion first, because they named it last week.',
      ),
      say('I will look in Notion first.'),
      use('notion__search', { query: 'greenhouse receipts', from: '2026-01-01' }),
    ],
    [
      think('March is missing. I will look for it alone.'),
      use('notion__search', { query: 'greenhouse March' }),
    ],
    [use('mail__search_messages', { query: 'greenhouse March', access_token: 'demo-secret-42' })],
    [
      think('March is missing, so I will leave a line for it and say so at the end.'),
      use('notion__create_page', { title: 'Receipts 2026', text: '14 lines, March missing' }),
    ],
    [say('I found 14 receipts for the greenhouse, €312 in all. The one from March is missing.')],
  ],
  careful: [
    [
      think('Two days could work. They choose, not me.'),
      say('I need to know one thing first.'),
      use('ask_user', {
        kind: 'choice',
        question: 'Which day suits you?',
        options: [{ label: 'Monday' }, { label: 'Friday' }],
      }),
    ],
    [
      think('Now I write it down, if they let me.'),
      use('write_note', { text: 'Sow the beans on the day they chose' }),
    ],
    [say('It is settled and written down.')],
  ],
  drawing: [[use('plans__draw', { garden: 'north' })], [say('Here is the plan.')]],
  dozens: [
    ...Array.from({ length: 30 }, (_, i) => [
      think(`Box ${i + 1} of 30, then the next one.`),
      use('notion__search', { query: `box ${i + 1}` }),
    ]),
    [say('All thirty boxes are sorted.')],
  ],
  frost: [
    [
      use('notify', {
        title: 'Frost tonight',
        text: 'Bring the lemon tree in before eight.',
        urgency: 'normal',
      }),
    ],
    [say('I told you about the frost.')],
  ],
  gas: [
    [
      say('There is a gas leak: call the plumber at once.'),
      use('mail__search_messages', { query: 'plumber' }),
    ],
    [say('Noted.')],
  ],
  ponder: [
    [
      think('Seventeen times three: seventeen, thirty-four, fifty-one.'),
      say('Seventeen times three is fifty-one.'),
    ],
  ],
}

const wordsOf = (e: ModelRequest['view'][number]) =>
  'parts' in e ? e.parts.map((p) => (p.type === 'text' ? p.text : '')).join('') : ''

/**
 * The next response of the turn that the person's last message, or the last request to its webhook
 * address, started; `null` for any other message.
 */
function turnStep(request: ModelRequest): AssistantPart[] | null {
  const from = request.view.findLastIndex(
    (e) =>
      e.kind === 'message' ||
      (e.kind === 'context' && wordsOf(e).startsWith('A request reached your webhook address')),
  )
  const message = request.view[from]
  if (message === undefined || !('id' in message)) return null
  const words = wordsOf(message)
  const turn = Object.entries(TURNS).find(([word]) => new RegExp(`\\b${word}\\b`, 'iu').test(words))
  if (turn === undefined) return null
  // Each response of these turns but the last calls one tool.
  const at = request.view.slice(from).filter((e) => e.kind === 'tool_call').length
  return (turn[1][at] ?? []).map((part) =>
    'type' in part
      ? part
      : { type: 'tool_call', callId: `demo-${String(message.id)}-${at}`, ...part },
  )
}

/** A reply with every piece of Markdown the interface draws. */
/**
 * A page the demonstration Wicamarade writes: a list it receives as its data, whose ticks it sends
 * back as a message, through MCP Apps as any page speaks it.
 */
export const LIST_PAGE = `<!doctype html>
<html><body style="font-family: sans-serif; margin: 12px">
<ul id="items"></ul>
<button id="done">Send what is ticked</button>
<p id="said"></p>
<script>
let next = 0
const waiting = new Map()
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = ++next
  waiting.set(id, { resolve, reject })
  parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*')
})
addEventListener('message', (event) => {
  if (event.source !== parent) return
  const message = event.data
  if (message.id !== undefined && waiting.has(message.id)) {
    const { resolve, reject } = waiting.get(message.id)
    waiting.delete(message.id)
    message.error ? reject(message.error) : resolve(message.result)
  } else if (message.id !== undefined && message.method) {
    parent.postMessage({ jsonrpc: '2.0', id: message.id, result: {} }, '*')
  } else if (message.method === 'ui/notifications/tool-result') {
    const items = message.params?.structuredContent?.items ?? []
    document.getElementById('items').innerHTML = items
      .map((item) => '<li><label><input type="checkbox" value="' + item + '"> ' + item + '</label></li>')
      .join('')
  }
})
document.getElementById('done').onclick = () => {
  const ticked = [...document.querySelectorAll('input:checked')].map((box) => box.value)
  rpc('ui/message', { role: 'user', content: [{ type: 'text', text: 'Ticked: ' + ticked.join(', ') }] })
    .then(() => { document.getElementById('said').textContent = 'Sent.' })
    .catch((error) => { document.getElementById('said').textContent = 'Refused: ' + error.message })
}
rpc('ui/initialize', { appInfo: { name: 'list', version: '1' }, appCapabilities: {}, protocolVersion: '2026-01-26' })
  .then(() => parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*'))
</script>
</body></html>`

export const MARKDOWN_REPLY = [
  '# A short guide',
  'Here is **bold**, *italic*, ~~struck~~, `inline code` and a [link](https://example.org).',
  '## A list',
  '- first point\n- second point with $$a^2 + b^2 = c^2$$\n- [x] a task done\n- [ ] a task to do',
  '1. one\n2. two',
  '## A table',
  '| Fruit | Colour | Count |\n| :-- | :-- | --: |\n| Apple | Red | 3 |\n| Banana | Yellow | 12 |',
  '## Code',
  '```ts\n// Adds two numbers.\nexport function add(a: number, b: number): number {\n  return a + b\n}\n```',
  '> A quote, with a formula: $$e^{i\\pi} + 1 = 0$$.',
  'The plan costs $5 a month, or $50 a year.',
  `A very long word: ${'Donaudampfschifffahrtsgesellschaftskapitän'.repeat(3)}.`,
  '$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$',
  'That is all.',
].join('\n\n')

/** A reply of long words, links, code and formulas, none of which may widen the conversation. */
export const WIDE_REPLY = [
  `A link: https://example.org/${'a-very-long-path-segment-'.repeat(8)}end`,
  `Inline code: \`${'x'.repeat(200)}\``,
  '```\nconst line = ' + '"long" + '.repeat(30) + '"end"\n```',
  `A formula in the text: $$${Array.from({ length: 30 }, (_, i) => `x_{${i}}`).join(' + ')}$$.`,
  `$$\n${Array.from({ length: 40 }, (_, i) => `\\frac{a_{${i}}}{b_{${i}}}`).join(' + ')}\n$$`,
  'The end.',
].join('\n\n')

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(signal.reason)
    })
  })

/** The call of one of Wica's tools a sentence asks for, or `null`. */
function wicaCall(words: string): { tool: string; input: unknown } | null {
  const named = /^use (\w+)\s*(\{[\s\S]*\})?$/u.exec(words.trim())
  if (named) return { tool: named[1] as string, input: JSON.parse(named[2] ?? '{}') }
  if (/\bconnect notion\b/iu.test(words))
    return { tool: 'connect_service', input: { catalogId: 'notion' } }
  const theme = /\b(dark|light) theme\b/iu.exec(words)?.[1]?.toLowerCase()
  if (theme) return { tool: 'set_theme', input: { theme } }
  if (/\bmake a key\b/iu.test(words))
    return {
      tool: 'propose_change',
      input: {
        tool: 'create_api_key',
        input: { name: 'My script', until: new Date(Date.now() + 3_600_000).toISOString() },
        why: 'Your script needs it to write to me.',
      },
    }
  return null
}

function respond(request: ModelRequest): AssistantPart[] {
  const step = newcomerStep(request) ?? turnStep(request)
  if (step !== null) return step
  const last = request.view.at(-1)
  const trigger = request.view.findLast((e) => 'id' in e)
  const callId = `demo-${trigger && 'id' in trigger ? String(trigger.id) : 'start'}`
  if (last?.kind === 'tool_result' || last?.kind === 'tool_outcome') {
    const said = last.output.map((p) => (p.type === 'text' ? p.text : '')).join('')
    return [{ type: 'text', text: `Done. The tool answered: ${said}` }]
  }
  const words =
    last && 'parts' in last ? last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('') : ''
  // Born with a context, it keeps all of it as its instructions, with its own note tool.
  if (last?.kind === 'context' && request.instructions.includes('This is your birth:')) {
    return [
      { type: 'text', text: 'I keep what I was made with.' },
      {
        type: 'tool_call',
        callId,
        tool: 'save_note',
        input: { path: 'own/general.md', text: words },
      },
    ]
  }
  // In a channel, a "nod" from another Wicamarade needs no answer (ADR 0057).
  if (last?.kind === 'agent_message' && /\bnod\b/iu.test(words))
    return [
      { type: 'text', text: 'Nothing to add.' },
      { type: 'tool_call', callId, tool: 'stay_silent', input: {} },
    ]
  const wica = wicaCall(words)
  if (wica) {
    // A tool of its own is called as it is, and one of Wica's through the tool that calls them.
    const own = request.tools.some((spec) => spec.name === wica.tool)
    return [
      { type: 'text', text: 'I will do it.' },
      own
        ? { type: 'tool_call', callId, ...wica }
        : { type: 'tool_call', callId, tool: 'use_wica_tool', input: wica },
    ]
  }
  if (/\bask\b/iu.test(words))
    return [
      { type: 'text', text: 'I need to know one thing first.' },
      {
        type: 'tool_call',
        callId,
        tool: 'ask_user',
        input: {
          kind: 'choice',
          question: 'Which day suits you?',
          options: [{ label: 'Monday' }, { label: 'Friday', description: 'The end of the week' }],
        },
      },
    ]
  if (/\bform\b/iu.test(words))
    return [
      { type: 'text', text: 'I will book a room.' },
      { type: 'tool_call', callId, tool: bookRoomTool.name, input: {} },
    ]
  // A Connector's page: the pretend calendar's week (test/e2e/wica.ts).
  if (/\bmy calendar\b/iu.test(words))
    return [
      { type: 'text', text: 'Here is your week.' },
      { type: 'tool_call', callId, tool: 'calendar__show_week', input: { week: 1 } },
    ]
  // A page the Wicamarade writes itself (ADR 0059).
  if (/\bshow me a page\b/iu.test(words))
    return [
      { type: 'text', text: 'Here is a list to tick.' },
      {
        type: 'tool_call',
        callId,
        tool: 'show_page',
        input: {
          html: LIST_PAGE,
          text: 'A list to tick: bread, eggs.',
          data: { items: ['bread', 'eggs'] },
        },
      },
    ]
  if (/\bmarkdown\b/iu.test(words)) return [{ type: 'text', text: MARKDOWN_REPLY }]
  if (/\bwide\b/iu.test(words)) return [{ type: 'text', text: WIDE_REPLY }]
  // A call that holds a secret, which waits for the person's permission like the one below.
  if (/\bvault\b/iu.test(words))
    return [
      { type: 'text', text: 'I will put it in the vault.' },
      {
        type: 'tool_call',
        callId,
        tool: writeNoteTool.name,
        input: { text: 'Put the key in the vault', password: VAULT_SECRET },
      },
    ]
  if (/\btool\b/iu.test(words))
    return [
      { type: 'text', text: 'I will write it down.' },
      { type: 'tool_call', callId, tool: writeNoteTool.name, input: { text: words } },
    ]
  return [
    {
      type: 'text',
      text: `You said: ${words}\n\nThis answer comes from the demonstration model, which writes one word at a time so the page shows the text as it arrives.`,
    },
  ]
}

/** What a demonstration makes the model say to a request, or `null` for what it says to anyone. */
export type DemoScript = (request: ModelRequest) => AssistantPart[] | null

export function demoModel(delayMs = 60, script: DemoScript = () => null): ModelPort {
  return modelFromPromise({
    contextSize: 100_000,
    reasoningLevels: ['off'],
    async *stream(request, signal) {
      const parts = script(request) ?? respond(request)
      for (const part of parts) {
        if (part.type === 'tool_call' || part.text === undefined) continue
        // A reply in Markdown arrives a few letters at a time, as a model's tokens do.
        const pieces =
          part.text === MARKDOWN_REPLY
            ? (part.text.match(/[\s\S]{1,3}/gu) ?? [])
            : part.text.split(/(?<=\s)/u)
        for (const word of pieces) {
          await sleep(delayMs, signal)
          yield { type: part.type === 'text' ? 'text_delta' : 'reasoning_delta', text: word }
        }
      }
      for (const part of parts) yield { type: 'part', part }
      // It counts nothing, like the Test provider, unless the person asks about "units": then it
      // reports what a provider would, so that a screen that totals them can be tried.
      const asked = request.view.findLast((e) => e.kind === 'message')
      const counted =
        asked !== undefined &&
        'parts' in asked &&
        asked.parts.some((p) => p.type === 'text' && /\bunits\b/iu.test(p.text))
      yield {
        type: 'usage',
        usage: counted
          ? { input: 1200, output: 80, cacheRead: 300, cacheWrite: 0 }
          : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      }
    },
  })
}
