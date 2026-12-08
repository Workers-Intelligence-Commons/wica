// The Connectors as the tools of one agent (ADR 0017). Each Connector the agent's person may use
// (ADR 0020) gets its own MCP client for that agent, opened at the first listing and kept while the
// process lives, so the server's notifications reach the agent as wake-ups (ADR 0007), and a
// server's question to the person waits as the SDK's waiting call. The credential is added at each
// request by the secrets' authenticated `fetch` (ADR 0013): no agent ever holds it.

import {
  type JSONRPCMessage,
  StreamableHTTPClientTransport,
  type Transport,
} from '@modelcontextprotocol/client'
import {
  type ToolRun,
  type ToolSpec,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { connectMcp, type McpTools } from '@workers-intelligence-commons/harness/mcp'
import { Effect } from 'effect'
import type { Conversation } from '../agents/port.ts'
import { asAgent, type Authorization } from '../authz/port.ts'
import type { Result } from '../result.ts'
import { SecretUseError, type Secrets } from '../secrets/port.ts'
import {
  type Audience,
  type Connector,
  type ConnectorStore,
  connectorResource,
  credentialRef,
} from './port.ts'

/** Set on each Connector tool, for the permissions port: where the tool comes from. */
export const CONNECTOR_TOOL_META = { source: 'wica-connector' } as const

const SEPARATOR = '__'
/** How long a Connector that could not be reached waits before the next listing tries again. */
export const RETRY_MS = 60_000
/** Characters of a notification the agent reads at most. */
const NOTIFICATION_MAX = 4_000

/**
 * Notifications that only keep the protocol going, which wake no agent: the client follows the
 * lists and the progress itself, and logs are not news.
 */
const HOUSEKEEPING = new Set([
  'notifications/cancelled',
  'notifications/progress',
  'notifications/message',
  'notifications/tools/list_changed',
  'notifications/prompts/list_changed',
  'notifications/resources/list_changed',
  'notifications/elicitation/complete',
])

export type ConnectorToolsDeps = {
  readonly store: Pick<ConnectorStore, 'visibleTo' | 'update'>
  readonly authorization: Authorization
  /** The organizations of a person, whose Connectors they may see. */
  readonly organizationsOf: (
    personId: string,
  ) => Promise<Result<readonly string[], { readonly _tag: string }>>
  /** Absent, only the Connectors without a credential work. */
  readonly secrets?: Pick<Secrets, 'fetch'>
  /** Wakes the agent with a server's notification. */
  readonly notify: (
    agentId: string,
    server: string,
    body: string,
    notificationId: string,
  ) => Promise<unknown>
  readonly now: () => Date
  /** Reaches the servers, such as a `fetch` that refuses private addresses. */
  readonly fetch?: typeof fetch
  readonly newId?: () => string
}

/** The Connectors of every agent of a process, and a way to close their connections. */
export type ConnectorTools = {
  /** The tools of `agent`'s Connectors, listed and run only while its person may use them. */
  readonly forAgent: (agent: Conversation) => ToolsPort
  readonly close: () => Promise<void>
}

/** A transport that shows each notification of the server to `seen` before the client reads it. */
export function tappedTransport(
  inner: Transport,
  seen: (method: string, params: unknown) => void,
): Transport {
  let handler: Transport['onmessage']
  const tap = (message: JSONRPCMessage, extra?: unknown) => {
    if ('method' in message && !('id' in message)) seen(message.method, message.params)
    handler?.(message, extra as never)
  }
  return {
    start: () => inner.start(),
    send: (message, options) => inner.send(message, options),
    close: () => inner.close(),
    get sessionId() {
      return inner.sessionId
    },
    get onclose() {
      return inner.onclose
    },
    set onclose(value) {
      // The MCP transport has handlers, not listeners.
      // oxlint-disable-next-line unicorn/prefer-add-event-listener
      inner.onclose = value
    },
    get onerror() {
      return inner.onerror
    },
    set onerror(value) {
      // The MCP transport has handlers, not listeners.
      // oxlint-disable-next-line unicorn/prefer-add-event-listener
      inner.onerror = value
    },
    get onmessage() {
      return handler
    },
    set onmessage(value) {
      handler = value
      // oxlint-disable-next-line unicorn/prefer-add-event-listener
      inner.onmessage = value === undefined ? undefined : tap
    },
    setProtocolVersion: (version) => inner.setProtocolVersion?.(version),
    setSupportedProtocolVersions: (versions) => inner.setSupportedProtocolVersions?.(versions),
  }
}

/** Whether the failure means the stored credential no longer works, so someone must sign in. */
const lostCredential = (error: unknown) =>
  error instanceof SecretUseError &&
  ['SecretNotFound', 'RefreshUnavailable', 'RefreshFailed', 'SecretUnreadable'].includes(
    error.failure._tag,
  )

/**
 * The person's own Connectors first, then their organizations', then the instance's: when two
 * share a name, the nearer one gives the tools.
 */
const nearness = (connector: Connector) => {
  const { owner } = connector.placement
  return owner.kind === 'person' ? 0 : owner.kind === 'organization' ? 1 : 2
}

const keyOf = (agentId: string, connectorId: string) => `${agentId}\n${connectorId}`

const listOf = async (tools: McpTools, conversationId: string): Promise<readonly ToolSpec[]> => {
  const listed = await Effect.runPromise(tools.list(conversationId))
  return 'tools' in listed ? listed.tools : listed
}

type Entry = {
  readonly version: number
  readonly tools: Promise<McpTools>
  lastTry: number
}

export function connectorTools(deps: ConnectorToolsDeps): ConnectorTools {
  const send = deps.fetch ?? globalThis.fetch
  const newId = deps.newId ?? (() => crypto.randomUUID())
  /** Open clients, by agent and Connector. */
  const open = new Map<string, Entry>()

  /** Marks the Connector as needing a sign-in, once the server refused what Wica holds. */
  const needsSignIn = (connector: Connector) =>
    void deps.store.update(connector.id, { status: 'sign-in' }, deps.now()).catch(() => undefined)

  /** The `fetch` of a Connector: its credential added, and a refusal of it noticed. */
  function fetchOf(connector: Connector): typeof fetch {
    const origin = new URL(connector.url).origin
    const base: typeof fetch =
      connector.auth === 'none' || !deps.secrets
        ? send
        : deps.secrets.fetch({
            ref: credentialRef(connector),
            origins: [origin],
            ...(connector.auth === 'oauth' && connector.client
              ? { refresh: connector.client }
              : {}),
            fetch: send,
          })
    const watched = async (input: string | URL | Request, init?: RequestInit) => {
      try {
        const response = await base(input, init)
        if (response.status === 401) needsSignIn(connector)
        return response
      } catch (error) {
        if (lostCredential(error)) needsSignIn(connector)
        throw error
      }
    }
    return watched as typeof fetch
  }

  function openClient(agent: Conversation, connector: Connector): Promise<McpTools> {
    const notify = (method: string, params: unknown) => {
      if (HOUSEKEEPING.has(method)) return
      const body = JSON.stringify({ method, ...(params === undefined ? {} : { params }) })
      const text = body.length > NOTIFICATION_MAX ? `${body.slice(0, NOTIFICATION_MAX)}…` : body
      void Promise.resolve(deps.notify(agent.id, connector.name, text, newId())).catch(
        () => undefined,
      )
    }
    const fetchWith = fetchOf(connector)
    return connectMcp(
      [
        {
          name: connector.name,
          meta: { ...CONNECTOR_TOOL_META, connector: connector.id },
          transport: () =>
            tappedTransport(
              new StreamableHTTPClientTransport(new URL(connector.url), { fetch: fetchWith }),
              notify,
            ),
        },
      ],
      { clientInfo: { name: 'wica', version: '0.0.0' }, questions: true },
    )
  }

  /** The Connectors `agent` may use, one per name. */
  async function usable(agent: Conversation): Promise<readonly Connector[]> {
    const organizations = await deps.organizationsOf(agent.owner)
    if (!organizations.ok) throw new Error("the person's organizations could not be read")
    const audience: Audience = { personId: agent.owner, organizationIds: organizations.value }
    const visible = await deps.store.visibleTo(audience)
    if (!visible.ok) throw new Error('the Connectors could not be read')
    const principal = asAgent(agent)
    const chosen = new Map<string, Connector>()
    for (const connector of visible.value.toSorted((a, b) => nearness(a) - nearness(b))) {
      if (connector.status !== 'ready' || chosen.has(connector.name)) continue
      const may = await deps.authorization.may(
        principal,
        'connector.use',
        connectorResource(connector),
      )
      if (!may.ok) throw new Error("Wica's rights could not be read")
      if (may.value) chosen.set(connector.name, connector)
    }
    return [...chosen.values()]
  }

  /** The client of each usable Connector, opened or reopened as needed; the others are closed. */
  async function clients(agent: Conversation): Promise<readonly [Connector, McpTools][]> {
    const connectors = await usable(agent)
    const kept = new Set<string>()
    const now = deps.now().getTime()
    const result: [Connector, McpTools][] = []
    for (const connector of connectors) {
      const key = keyOf(agent.id, connector.id)
      kept.add(key)
      const version = connector.updatedAt.getTime()
      let entry = open.get(key)
      if (entry && entry.version !== version) {
        void entry.tools.then((tools) => tools.close())
        entry = undefined
      }
      if (!entry) {
        entry = { version, tools: openClient(agent, connector), lastTry: now }
        open.set(key, entry)
      } else if (now - entry.lastTry >= RETRY_MS) {
        // A client whose server could not be reached tries again; an open one stays as it is.
        entry.lastTry = now
        await (await entry.tools).reconnect()
      }
      result.push([connector, await entry.tools])
    }
    const prefix = `${agent.id}\n`
    for (const [key, entry] of open) {
      if (key.startsWith(prefix) && !kept.has(key)) {
        open.delete(key)
        void entry.tools.then((tools) => tools.close())
      }
    }
    return result
  }

  return {
    forAgent(agent) {
      return toolsFromPromise({
        async list(conversationId) {
          const all: ToolSpec[] = []
          for (const [, tools] of await clients(agent))
            all.push(...(await listOf(tools, conversationId)))
          return all
        },
        async run(request, signal): Promise<ToolRun> {
          for (const [connector, tools] of await clients(agent)) {
            if (!request.tool.startsWith(`${connector.name}${SEPARATOR}`)) continue
            return Effect.runPromise(tools.run(request), { signal })
          }
          const text = `No Connector the agent may use offers ${request.tool}.`
          return { type: 'done', output: [{ type: 'text', text }], isError: true }
        },
      })
    },
    async close() {
      const entries = [...open.values()]
      open.clear()
      await Promise.all(entries.map(async (entry) => (await entry.tools).close()))
    },
  }
}
