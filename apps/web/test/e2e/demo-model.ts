// A model for trying the interface in a browser without a provider: it streams its answers word by
// word, asks a question when the person's message says "ask", calls a tool that needs the person's
// approval when it says "tool", calls a tool whose server asks the person to fill a form (MCP
// elicitation) when it says "form", writes a reply in Markdown a few letters at a time when it says
// "markdown", and a reply of long words, links, code and formulas when it says "wide".

import {
  type AssistantPart,
  type ModelPort,
  type ModelRequest,
  modelFromPromise,
  type ToolSpec,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'

/** A tool no rule allows, so each call waits for the person's approval. */
export const writeNoteTool: ToolSpec = {
  name: 'write_note',
  description: 'Writes a note in the person’s notebook.',
  inputSchema: {
    type: 'object',
    properties: { text: { type: 'string' } },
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

export const demoTools: ToolsPort = toolsFromPromise({
  list: () => [writeNoteTool, bookRoomTool],
  run: async (request) => {
    if (request.tool !== bookRoomTool.name)
      return {
        type: 'done',
        output: [
          { type: 'text', text: `Noted: ${(request.input as { text?: string }).text ?? ''}` },
        ],
      }
    if (request.answered === undefined) return { type: 'question', question: roomQuestion }
    const answers = request.answered.answer as Record<string, { action: string; content?: unknown }>
    const details = answers['details']
    const text =
      details?.action === 'accept'
        ? `Booked: ${JSON.stringify(details.content ?? {})}`
        : `Not booked (${details?.action ?? 'cancel'}).`
    return { type: 'done', output: [{ type: 'text', text }] }
  },
})

/** A reply with every piece of Markdown the interface draws. */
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

function respond(request: ModelRequest): AssistantPart[] {
  const last = request.view.at(-1)
  const trigger = request.view.findLast((e) => 'id' in e)
  const callId = `demo-${trigger && 'id' in trigger ? String(trigger.id) : 'start'}`
  if (last?.kind === 'tool_result' || last?.kind === 'tool_outcome') {
    const said = last.output.map((p) => (p.type === 'text' ? p.text : '')).join('')
    return [{ type: 'text', text: `Done. The tool answered: ${said}` }]
  }
  const words =
    last && 'parts' in last ? last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('') : ''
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
  if (/\bmarkdown\b/iu.test(words)) return [{ type: 'text', text: MARKDOWN_REPLY }]
  if (/\bwide\b/iu.test(words)) return [{ type: 'text', text: WIDE_REPLY }]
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

export function demoModel(delayMs = 60): ModelPort {
  return modelFromPromise({
    contextSize: 100_000,
    reasoningLevels: ['off'],
    async *stream(request, signal) {
      const parts = respond(request)
      for (const part of parts) {
        if (part.type !== 'text') continue
        // A reply in Markdown arrives a few letters at a time, as a model's tokens do.
        const pieces =
          part.text === MARKDOWN_REPLY
            ? (part.text.match(/[\s\S]{1,3}/gu) ?? [])
            : part.text.split(/(?<=\s)/u)
        for (const word of pieces) {
          await sleep(delayMs, signal)
          yield { type: 'text_delta', text: word }
        }
      }
      for (const part of parts) yield { type: 'part', part }
      yield { type: 'usage', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
    },
  })
}
