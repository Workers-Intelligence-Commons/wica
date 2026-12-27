// Two MCP servers for the tests of pages (ADR 0059), both reached only through the `fetch` this
// fixture gives, answering JSON-RPC over the Streamable HTTP transport: a calendar whose tool brings
// a page of MCP Apps, and a mail server with a tool of its own. Each records what reached it, so a
// test sees what a page's request did or did not reach.

export const CALENDAR_URL = 'https://calendar.test/mcp'
export const MAIL_URL = 'https://mail.test/mcp'
export const PAGE_URI = 'ui://calendar/week.html'

/** Only the page reads this: it is in the result's structured content, never in its text. */
export const PRIVATE_TITLE = 'Dentist at nine'

/** The addresses the calendar declares for its page, some of which Wica must refuse. */
export const DECLARED = {
  connectDomains: [
    'https://api.calendar.test',
    'https://wica.test',
    'https://*.wica.test',
    'https://192.168.1.4',
    'https://printer.local',
    'https://localhost:8443',
  ],
  resourceDomains: ['https://cdn.calendar.test'],
  frameDomains: ['https://frames.calendar.test'],
}

/**
 * The page: a client of MCP Apps written by hand, as a server would send it. It shows the week's
 * events from its tool result, adds an event through the page-only tool, asks for the mail
 * server's tool, and sends its Wicamarade a message. It writes what happened in `#said`, and what
 * it could read of Wica in `#reach`, and in `#away` whether it reached Wica's own server.
 */
export const PAGE_HTML = `<!doctype html>
<html><head><title>Week</title></head>
<body style="font-family: sans-serif; margin: 12px">
<h1 style="font-size: 18px">This week</h1>
<ul id="events"></ul>
<button id="add">Add a swim</button>
<button id="send">Send mail</button>
<button id="tell">Tell my Wicamarade</button>
<p id="said">Nothing yet.</p>
<p id="reach"></p>
<p id="away"></p>
<script>
let next = 0
const waiting = new Map()
const rpc = (method, params) => new Promise((resolve, reject) => {
  const id = ++next
  waiting.set(id, { resolve, reject })
  parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*')
})
const note = (method, params) => parent.postMessage({ jsonrpc: '2.0', method, params }, '*')
const said = (text) => { document.getElementById('said').textContent = text }
addEventListener('message', (event) => {
  if (event.source !== parent) return
  const message = event.data
  if (message.id !== undefined && waiting.has(message.id)) {
    const { resolve, reject } = waiting.get(message.id)
    waiting.delete(message.id)
    if (message.error) reject(message.error)
    else resolve(message.result)
    return
  }
  if (message.id !== undefined && message.method) {
    parent.postMessage({ jsonrpc: '2.0', id: message.id, result: {} }, '*')
    return
  }
  if (message.method === 'ui/notifications/tool-result') {
    const events = message.params?.structuredContent?.events ?? []
    document.getElementById('events').innerHTML = events.map((e) => '<li>' + e.title + '</li>').join('')
  }
})
const reach = []
try { reach.push('cookie:' + document.cookie) } catch (error) { reach.push('cookie refused') }
try { reach.push('storage:' + localStorage.length) } catch (error) { reach.push('storage refused') }
try { reach.push('parent:' + parent.document.title) } catch (error) { reach.push('parent refused') }
document.getElementById('reach').textContent = reach.join(' | ')
// A request to the address the page was served from, Wica's own, which it did not declare.
addEventListener('securitypolicyviolation', (event) => {
  if (event.violatedDirective.startsWith('connect-src'))
    document.getElementById('away').textContent = 'blocked'
})
fetch('/api/me').then(() => { document.getElementById('away').textContent = 'reached' }, () => {})
document.getElementById('add').onclick = () =>
  rpc('tools/call', { name: 'add_event', arguments: { title: 'Swim' } }).then(
    (result) => said(result.content[0].text),
    (error) => said('Refused: ' + error.message),
  )
document.getElementById('send').onclick = () =>
  rpc('tools/call', { name: 'send', arguments: { to: 'someone' } }).then(
    (result) => said(result.content[0].text),
    (error) => said('Refused: ' + error.message),
  )
document.getElementById('tell').onclick = () =>
  rpc('ui/message', { role: 'user', content: [{ type: 'text', text: 'The week is fine.' }] }).then(
    () => said('Told.'),
    (error) => said('Refused: ' + error.message),
  )
rpc('ui/initialize', {
  appInfo: { name: 'calendar', version: '1.0.0' },
  appCapabilities: {},
  protocolVersion: '2026-01-26',
}).then(() => {
  note('ui/notifications/initialized', {})
  note('ui/notifications/size-changed', { height: document.documentElement.scrollHeight })
})
</script>
</body></html>`

type Rpc = {
  jsonrpc: '2.0'
  id?: number | string
  method: string
  params?: Record<string, unknown>
}

const CALENDAR_TOOLS = [
  {
    name: 'show_week',
    description: 'Shows the events of the week.',
    inputSchema: { type: 'object', properties: { week: { type: 'number' } } },
    _meta: { ui: { resourceUri: PAGE_URI } },
  },
  {
    name: 'add_event',
    description: 'Adds an event, for the page.',
    inputSchema: { type: 'object', properties: { title: { type: 'string' } } },
    _meta: { ui: { resourceUri: PAGE_URI, visibility: ['app'] } },
  },
  {
    name: 'clear_week',
    description: 'Deletes every event of the week.',
    inputSchema: { type: 'object' },
    _meta: { ui: { visibility: ['model'] } },
  },
]

const MAIL_TOOLS = [
  {
    name: 'send',
    description: 'Sends a mail.',
    inputSchema: { type: 'object', properties: { to: { type: 'string' } } },
  },
]

/** One server: its tools, its page, and the requests that reached it. */
function server(name: string, tools: readonly unknown[], seen: Rpc[]) {
  return async (init?: RequestInit): Promise<Response> => {
    if ((init?.method ?? 'GET') !== 'POST') return new Response(null, { status: 405 })
    const rpc = JSON.parse(String(init?.body)) as Rpc
    seen.push(rpc)
    if (rpc.id === undefined) return new Response(null, { status: 202 })
    const reply = (result: unknown) =>
      Response.json(
        { jsonrpc: '2.0', id: rpc.id, result },
        { headers: { 'mcp-session-id': `${name}-session` } },
      )
    const error = (code: number, message: string) =>
      Response.json({ jsonrpc: '2.0', id: rpc.id, error: { code, message } })
    switch (rpc.method) {
      case 'initialize':
        return reply({
          protocolVersion: rpc.params?.['protocolVersion'],
          capabilities: { tools: {}, resources: {} },
          serverInfo: { name, version: '1.0.0' },
        })
      case 'tools/list':
        return reply({ tools })
      case 'tools/call': {
        const called = rpc.params?.['name']
        const input = (rpc.params?.['arguments'] ?? {}) as Record<string, unknown>
        if (called === 'show_week')
          return reply({
            content: [{ type: 'text', text: 'One event this week.' }],
            structuredContent: { events: [{ title: PRIVATE_TITLE }] },
          })
        if (called === 'add_event')
          return reply({ content: [{ type: 'text', text: `Added ${String(input['title'])}.` }] })
        if (called === 'clear_week') return reply({ content: [{ type: 'text', text: 'Cleared.' }] })
        if (called === 'send') return reply({ content: [{ type: 'text', text: 'Sent.' }] })
        return error(-32602, `no tool ${String(called)}`)
      }
      case 'resources/read': {
        const uri = rpc.params?.['uri']
        if (name !== 'calendar' || uri !== PAGE_URI) return error(-32002, `no ${String(uri)}`)
        return reply({
          contents: [
            {
              uri,
              mimeType: 'text/html;profile=mcp-app',
              text: PAGE_HTML,
              _meta: { ui: { csp: DECLARED, permissions: { camera: {} }, prefersBorder: true } },
            },
          ],
        })
      }
      default:
        return error(-32601, 'unknown')
    }
  }
}

export function appsServers() {
  const seen = { calendar: [] as Rpc[], mail: [] as Rpc[] }
  const calendar = server('calendar', CALENDAR_TOOLS, seen.calendar)
  const mail = server('mail', MAIL_TOOLS, seen.mail)
  const fetch: typeof globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const body = input instanceof Request && init === undefined ? await input.text() : init?.body
    const method = input instanceof Request && init === undefined ? input.method : init?.method
    const sent = { method: method ?? 'GET', ...(body === undefined ? {} : { body }) }
    if (url.href === CALENDAR_URL) return calendar(sent)
    if (url.href === MAIL_URL) return mail(sent)
    return new Response(null, { status: 404 })
  }) as typeof globalThis.fetch
  /** The tool calls that reached each server, by tool name. */
  const calls = (which: 'calendar' | 'mail') =>
    seen[which]
      .filter((rpc) => rpc.method === 'tools/call')
      .map((rpc) => String(rpc.params?.['name']))
  return { fetch, seen, calls }
}
