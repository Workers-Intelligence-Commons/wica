// The Connectors as the tools of one agent (ADR 0017). Each account of a Connector on the agent's
// own list (ADR 0033) that its person may use (ADR 0020) is a set of tools named
// `<name>_<label>__<tool>` (ADR 0024), with its own MCP client for that agent, opened at the first
// listing and kept while the process lives, so the server's notifications reach the agent as
// wake-ups (ADR 0007), and a server's question to the person waits as the SDK's waiting call. The
// credential is added at each request by the secrets' authenticated `fetch` (ADR 0013): no agent
// ever holds it. A Connector kept with a machine sends every request through that machine, the
// refresh of its tokens included, for the agent as the authorization lets it use the machine
// (ADR 0047), and with a credential only while the machine's person may manage it (ADR 0054).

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
import {
  connectMcp,
  isMcpAppDisplay,
  type McpAppDisplay,
  type McpApps,
  type McpTools,
} from '@workers-intelligence-commons/harness/mcp'
import { Effect } from 'effect'
import type { Conversation } from '../agents/port.ts'
import { asAgent, type Authorization, type WhileAllowed } from '../authz/port.ts'
import type { Result } from '../result.ts'
import { type Refresher, SecretUseError, type Secrets } from '../secrets/port.ts'
import { catalogEntry, type ConnectorClients, signsInRegistered } from './catalog.ts'
import {
  type Audience,
  type Connector,
  type ConnectorAccount,
  type ConnectorClient,
  type ConnectorMachines,
  type ConnectorStore,
  connectorResource,
  credentialRef,
} from './port.ts'
import { CONNECTOR_TOOL_META } from '../permissions/port.ts'
import { carriedSecrets, clientRefresh, registeredRefresh } from './registered.ts'

/** Set on each Connector tool, for the permissions port: where the tool comes from. */
export { CONNECTOR_TOOL_META }

const SEPARATOR = '__'
/** The name an agent's tools give `tool` of the account whose prefix is `prefix` (ADR 0024). */
export const connectorToolName = (prefix: string, tool: string) => `${prefix}${SEPARATOR}${tool}`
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
  readonly store: Pick<ConnectorStore, 'visibleTo' | 'updateAccount'>
  readonly authorization: Authorization
  /** The organizations of a person, whose Connectors they may see. */
  readonly organizationsOf: (
    personId: string,
  ) => Promise<Result<readonly string[], { readonly _tag: string }>>
  /** Absent, only the Connectors without a credential work. */
  readonly secrets?: Pick<Secrets, 'fetch' | 'material'>
  /** The clients registered with the vendors now (ADR 0064). */
  readonly clients?: () => ConnectorClients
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
  /** Reaches the servers of the Connectors kept with a machine; absent, none of them is reached. */
  readonly machines?: ConnectorMachines
  readonly newId?: () => string
  /** Stops a call that runs once its agent may not use its Connector any more. */
  readonly whileAllowed?: WhileAllowed
  /** The agent as it is now, with what it is given; `null` once it is gone. */
  readonly current?: (agent: Conversation) => Promise<Conversation | null>
}

/**
 * The `display` of a call to a Connector tool that has a page (ADR 0059): what the SDK keeps, and
 * the account that brought it, whose server alone the page may call.
 */
export type ConnectorPageDisplay = McpAppDisplay & { readonly account: string }

export const isConnectorPageDisplay = (display: unknown): display is ConnectorPageDisplay =>
  isMcpAppDisplay(display) && typeof (display as { account?: unknown }).account === 'string'

/**
 * The connection of one account of a Connector, as a page that came from it reaches it: its server
 * named as the agent's tools name it now, and the Connector it belongs to.
 */
export type AccountApps = {
  readonly prefix: string
  readonly connector: Pick<Connector, 'id' | 'name'>
  readonly readPage: (uri: string) => ReturnType<McpApps['readPage']>
  /** Whether the server offers `tool` to its pages: `true`, or why not; nothing reaches it. */
  readonly offers: (tool: string) => ReturnType<McpApps['offers']>
  readonly forward: (
    request: Parameters<McpApps['forward']>[1],
    signal?: AbortSignal,
  ) => ReturnType<McpApps['forward']>
}

/** The Connectors of every agent of a process, and a way to close their connections. */
/** What the agent reads of a call that its person's access ended. */
const NO_LONGER =
  'This service was taken away while the call ran, so Wica stopped waiting for it; it may have acted.'

export type ConnectorTools = {
  /** The tools of `agent`'s Connectors, listed and run only while its person may use them. */
  readonly forAgent: (agent: Conversation) => ToolsPort
  /**
   * The connection of `account` for `agent`'s pages, or `null` when the agent may no longer use
   * that account.
   */
  readonly appsOf: (agent: Conversation, account: string) => Promise<AccountApps | null>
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
 * The person's own Connectors first, then their organizations', then the instance's and other
 * people's shared ones: when two accounts share a prefix, the nearer one names its tools with the
 * prefix, and the farther one with the prefix and a part of its id (`farPrefix`).
 */
const nearness = (connector: Connector, personId: string) => {
  const { owner } = connector.placement
  if (owner.kind === 'person') return owner.personId === personId ? 0 : 2
  return owner.kind === 'organization' ? 1 : 2
}

const keyOf = (agentId: string, accountId: string) => `${agentId}\n${accountId}`

const listOf = async (tools: McpTools, conversationId: string): Promise<readonly ToolSpec[]> => {
  const listed = await Effect.runPromise(tools.list(conversationId))
  return 'tools' in listed ? listed.tools : listed
}

/**
 * One account of a Connector, which gives its own set of tools, each named `<prefix>__<tool>`:
 * the account's own prefix (`prefixOf`), unless a nearer account took it.
 */
type Usable = {
  readonly connector: Connector
  readonly account: ConnectorAccount
  readonly prefix: string
}

/**
 * The prefix of an account's tools: the Connector's name and the account's label, joined by an
 * underscore, which neither holds, or the name alone when the label is the name, as it is for the
 * first account of a Connector (ADR 0024).
 */
export const prefixOf = (
  connector: Pick<Connector, 'name'>,
  account: Pick<ConnectorAccount, 'label'>,
) => (account.label === connector.name ? connector.name : `${connector.name}_${account.label}`)

/**
 * The prefix of an account whose prefix a nearer account holds, such as another owner's Connector
 * of the same name: its own prefix, an underscore, and the first letters and digits of the
 * account's id, or all of them when `whole`. Only the nearer account gets the person's rules on
 * that prefix.
 */
const farPrefix = (own: string, account: ConnectorAccount, whole: boolean) => {
  const id = account.id.toLowerCase().replaceAll(/[^a-z0-9]/g, '')
  return `${own}_${whole ? id : id.slice(0, 8)}`
}

type Entry = {
  readonly version: string
  readonly tools: Promise<McpTools>
  lastTry: number
}

/** Changes when the Connector or the account changes, so an outdated client is opened again. */
const versionOf = ({ connector, account, prefix }: Usable) =>
  `${connector.updatedAt.getTime()}:${account.updatedAt.getTime()}:${prefix}`

export function connectorTools(deps: ConnectorToolsDeps): ConnectorTools {
  const send = deps.fetch ?? globalThis.fetch
  const newId = deps.newId ?? (() => crypto.randomUUID())
  /** Open clients, by agent and account. */
  const open = new Map<string, Entry>()

  /**
   * How an account's tokens refresh, through `way`, where the Connector's requests go: through the
   * client the server's settings hold for its vendor, or through the client Wica registered
   * itself.
   */
  const refresherOf = (
    connector: Connector,
    client: ConnectorClient,
    way: typeof fetch,
  ): Refresher => {
    const entry = connector.catalogId === null ? undefined : catalogEntry(connector.catalogId)
    return signsInRegistered(entry)
      ? registeredRefresh(entry, deps.clients?.() ?? {}, way, deps.now)
      : clientRefresh(client, way, deps.now)
  }

  /** Refuses each request of a Connector kept with a machine on a Wica that reaches none. */
  const noMachine = (async () => {
    throw new TypeError('This Wica reaches no machine.')
  }) as unknown as typeof fetch

  /**
   * How the requests of `connector` travel for `agent`, carrying `carried`: directly, or through
   * its machine, which checks at each request that its person may manage those secrets (ADR 0054).
   */
  const wayOf = (
    agent: Conversation,
    connector: Connector,
    carried: ReturnType<typeof carriedSecrets>,
  ): typeof fetch => {
    if (connector.machineId === null) return send
    return deps.machines
      ? deps.machines.fetch(asAgent(agent), connector.machineId, carried)
      : noMachine
  }

  /** Marks the account as needing a sign-in, once the server refused what Wica holds. */
  const needsSignIn = (account: ConnectorAccount) =>
    void deps.store
      .updateAccount(account.id, { status: 'sign-in' }, deps.now())
      .catch(() => undefined)

  /** The `fetch` of an account: its credential added, and a refusal of it noticed. */
  function fetchOf(agent: Conversation, { connector, account }: Usable): typeof fetch {
    const origin = new URL(connector.url).origin
    const way = wayOf(
      agent,
      connector,
      account.auth === 'none' ? [] : carriedSecrets(connector, [account]),
    )
    const base: typeof fetch =
      account.auth === 'none' || !deps.secrets
        ? way
        : deps.secrets.fetch({
            ref: credentialRef(connector, account),
            origins: [origin],
            ...(account.auth === 'oauth' && account.client
              ? { refresh: refresherOf(connector, account.client, way) }
              : {}),
            fetch: way,
          })
    const watched = async (input: string | URL | Request, init?: RequestInit) => {
      try {
        const response = await base(input, init)
        if (response.status === 401) needsSignIn(account)
        return response
      } catch (error) {
        if (lostCredential(error)) needsSignIn(account)
        throw error
      }
    }
    return watched as typeof fetch
  }

  function openClient(agent: Conversation, one: Usable): Promise<McpTools> {
    const { connector, account, prefix } = one
    const notify = (method: string, params: unknown) => {
      if (HOUSEKEEPING.has(method)) return
      const body = JSON.stringify({ method, ...(params === undefined ? {} : { params }) })
      const text = body.length > NOTIFICATION_MAX ? `${body.slice(0, NOTIFICATION_MAX)}…` : body
      void Promise.resolve(deps.notify(agent.id, prefix, text, newId())).catch(() => undefined)
    }
    const fetchWith = fetchOf(agent, one)
    return connectMcp(
      [
        {
          name: prefix,
          meta: { ...CONNECTOR_TOOL_META, connector: connector.id, account: account.id },
          transport: () =>
            tappedTransport(
              new StreamableHTTPClientTransport(new URL(connector.url), { fetch: fetchWith }),
              notify,
            ),
        },
      ],
      // Wica shows the pages of MCP Apps in its closed frame (ADR 0059).
      { clientInfo: { name: 'wica', version: '0.0.0' }, questions: true, apps: true },
    )
  }

  /**
   * The ready accounts `agent` may use, each with its own prefix. The nearest account of a prefix
   * holds it even while it waits for a sign-in, so the person's rules on that prefix never reach a
   * farther server, which gets a prefix of its own (`farPrefix`).
   */
  async function usable(agent: Conversation): Promise<readonly Usable[]> {
    const organizations = await deps.organizationsOf(agent.owner)
    if (!organizations.ok) throw new Error("the person's organizations could not be read")
    const audience: Audience = { personId: agent.owner, organizationIds: organizations.value }
    const visible = await deps.store.visibleTo(audience)
    if (!visible.ok) throw new Error('the Connectors could not be read')
    const principal = asAgent(agent)
    const near = (connector: Connector) => nearness(connector, agent.owner)
    /** The account that holds each prefix, ready or not. */
    const chosen = new Map<string, Usable>()
    // The authorization lets an agent use only the Connectors its person gave it (ADR 0033, 0040);
    // a conversation without agent uses every one its person may use.
    for (const connector of visible.value.toSorted((a, b) => near(a) - near(b))) {
      const may = await deps.authorization.may(
        principal,
        'connector.use',
        connectorResource(connector),
      )
      if (!may.ok) throw new Error("Wica's rights could not be read")
      if (!may.value) continue
      for (const account of connector.accounts) {
        const own = prefixOf(connector, account)
        const prefix = [own, farPrefix(own, account, false), farPrefix(own, account, true)].find(
          (candidate) => !chosen.has(candidate),
        )
        if (prefix !== undefined) chosen.set(prefix, { connector, account, prefix })
      }
    }
    return [...chosen.values()].filter(({ account }) => account.status === 'ready')
  }

  /** The client of each usable account, opened or reopened as needed; the others are closed. */
  async function clients(agent: Conversation): Promise<readonly [Usable, McpTools][]> {
    const accounts = await usable(agent)
    const kept = new Set<string>()
    const now = deps.now().getTime()
    const result: [Usable, McpTools][] = []
    for (const one of accounts) {
      const key = keyOf(agent.id, one.account.id)
      kept.add(key)
      const version = versionOf(one)
      let entry = open.get(key)
      if (entry && entry.version !== version) {
        void entry.tools.then((tools) => tools.close())
        entry = undefined
      }
      if (!entry) {
        entry = { version, tools: openClient(agent, one), lastTry: now }
        open.set(key, entry)
      } else if (now - entry.lastTry >= RETRY_MS) {
        // A client whose server could not be reached tries again; an open one stays as it is.
        entry.lastTry = now
        await (await entry.tools).reconnect()
      }
      result.push([one, await entry.tools])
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
          for (const [{ prefix, account }, tools] of await clients(agent)) {
            if (!request.tool.startsWith(`${prefix}${SEPARATOR}`)) continue
            const run = (running: AbortSignal | undefined) =>
              Effect.runPromise(tools.run(request), running ? { signal: running } : {})
            const allowed = async () => {
              const now = deps.current ? await deps.current(agent) : agent
              if (now === null) return false
              return (await usable(now)).some((one) => one.account.id === account.id)
            }
            const ended = deps.whileAllowed
              ? await deps.whileAllowed(agent.owner, allowed, signal, run)
              : ({ kind: 'done', value: await run(signal) } as const)
            if (ended.kind === 'lost')
              return { type: 'done', output: [{ type: 'text', text: NO_LONGER }], isError: true }
            const ran = ended.value
            // A page may call back only the account that brought it, whatever prefix it has later.
            return ran.type === 'done' && isMcpAppDisplay(ran.display)
              ? { ...ran, display: { ...ran.display, account: account.id } }
              : ran
          }
          const text = `No Connector the agent may use offers ${request.tool}.`
          return { type: 'done', output: [{ type: 'text', text }], isError: true }
        },
      })
    },
    async appsOf(agent, accountId) {
      const found = (await clients(agent)).find(([{ account }]) => account.id === accountId)
      if (!found) return null
      const [{ prefix, connector }, tools] = found
      return {
        prefix,
        connector: { id: connector.id, name: connector.name },
        readPage: (uri) => tools.apps.readPage(prefix, uri),
        offers: (tool) => tools.apps.offers(prefix, tool),
        forward: (request, signal) => tools.apps.forward(prefix, request, signal),
      }
    },
    async close() {
      const entries = [...open.values()]
      open.clear()
      await Promise.all(entries.map(async (entry) => (await entry.tools).close()))
    },
  }
}
