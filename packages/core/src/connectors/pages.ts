// The pages of Connectors (ADR 0059), as services the person's interface alone reaches: reading the
// page a call brought, and passing on what the page asks of its server. The account comes from the
// call's stored display, never from the page, and a tool the page asks for follows the rules of the
// page's agent, like a call the agent makes itself (ADR 0056).

import type {
  Item,
  PermissionAnswer,
  PermissionRequest,
} from '@workers-intelligence-commons/harness'
import {
  annotations,
  isMcpAppFailure,
  type PageRequest,
} from '@workers-intelligence-commons/harness/mcp'
import type { PageAnswer } from '@workers-intelligence-commons/wica-client/api'
import { type Conversation, currentJournal } from '../agents/port.ts'
import { type Action, askersFor } from '../authz/port.ts'
import {
  flag,
  idOf,
  type Input,
  isRecord,
  object,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import { languageAsked, reasonIn } from '../texts/port.ts'
import { keptAddresses } from './page-addresses.ts'
import {
  CONNECTOR_TOOL_META,
  type ConnectorPageDisplay,
  type ConnectorTools,
  connectorToolName,
  isConnectorPageDisplay,
} from './tools.ts'

export type PageServicesOptions = {
  /** The conversation a call names, once its caller may do `action` on it. */
  readonly conversationOf: (
    call: ServiceCall,
    id: unknown,
    action: Action,
  ) => Promise<Conversation | Refusal>
  /** The items of a conversation's journal; `null` when the storage did not answer. */
  readonly itemsOf: (journal: string) => Promise<readonly Item[] | null>
  readonly connectors: Pick<ConnectorTools, 'appsOf'>
  /** The rules of an agent on a call of its own; `null` when they could not be read. */
  readonly decide: (
    agent: Conversation,
    request: PermissionRequest,
  ) => Promise<PermissionAnswer | null>
  /** Wica's own addresses besides the one a request came to, such as the interface's. */
  readonly own: readonly string[]
  /** Whether a network address written as such is public. */
  readonly isPublic: (address: string) => boolean
  /** Wakes the agent with what the page it showed with `callId` sends; `false` when it failed. */
  readonly message: (
    agent: Conversation,
    callId: string,
    text: string,
    key: string,
    /** Who acted in it, when it was not the conversation's owner. */
    by: readonly string[],
  ) => Promise<boolean>
  readonly now: () => Date
}

/** Characters of a page's message the agent reads at most. */
export const PAGE_MESSAGE_MAX = 4_000

/** The kinds of display a page is shown with: one of a Connector, or one an agent wrote. */
const PAGE_DISPLAYS: ReadonlySet<unknown> = new Set(['mcp_app', 'wica_page'])

/** The `display` of the call `callId` among `items`, when it ended. */
const displayIn = (items: readonly Item[], callId: string): unknown =>
  items.find(
    (item): item is Extract<Item, { kind: 'tool_result' | 'tool_outcome' }> =>
      (item.kind === 'tool_result' || item.kind === 'tool_outcome') && item.callId === callId,
  )?.display

const METHODS: ReadonlySet<string> = new Set([
  'tools/call',
  'resources/read',
  'resources/list',
  'resources/templates/list',
  'prompts/list',
])

/** The request as the page sent it, or `null` when it is none of those a page may send. */
function pageRequestOf(value: unknown): PageRequest | null {
  if (!isRecord(value) || typeof value.method !== 'string' || !METHODS.has(value.method))
    return null
  const params = value.params === undefined ? undefined : value.params
  if (params !== undefined && !isRecord(params)) return null
  switch (value.method) {
    case 'tools/call': {
      if (typeof params?.name !== 'string') return null
      const input = params.arguments
      if (input !== undefined && !isRecord(input)) return null
      return {
        method: 'tools/call',
        params: { name: params.name, ...(input ? { arguments: input } : {}) },
      }
    }
    case 'resources/read':
      return typeof params?.uri === 'string'
        ? { method: 'resources/read', params: { uri: params.uri } }
        : null
    default: {
      const cursor = params?.cursor
      if (cursor !== undefined && typeof cursor !== 'string') return null
      return {
        method: value.method as 'resources/list',
        ...(cursor === undefined ? {} : { params: { cursor } }),
      }
    }
  }
}

/** What the page is told when nobody in front of it may agree to its request. */
const ONLY_ITS_OWNER =
  'Only the owner of this Wicamarade agrees to this, or someone who manages it.'

const CONVERSATION = text('The id of the conversation the page is shown in.')
const CALL = text('The id of the call that brought the page.')

/** Wica's addresses: the one the request came to, and the others it knows. */
const ownOf = (call: ServiceCall, own: readonly string[]) =>
  call.address === undefined ? own : [call.address, ...own]

export function pageServices(options: PageServicesOptions): readonly Service[] {
  const { conversationOf, connectors } = options

  /** The conversation, its page's display and the connection of the account that brought it. */
  async function pageOf(call: ServiceCall, input: Input, action: Action) {
    const conversation = await conversationOf(call, input.conversation, action)
    if (conversation instanceof Refusal) return conversation
    const items = await options.itemsOf(currentJournal(conversation))
    if (items === null) return new Refusal('StorageUnavailable')
    const callId = idOf(input.call)
    const display = displayIn(items, callId)
    if (!isConnectorPageDisplay(display))
      return new Refusal('InvalidRequest', 'No page of a Connector came with that call.')
    const apps = await connectors.appsOf(conversation, display.account)
    if (apps === null)
      return new Refusal(
        'UnknownAccount',
        'The Wicamarade may no longer use what brought this page.',
      )
    return { conversation, display: display as ConnectorPageDisplay, apps, callId }
  }

  return [
    {
      name: 'read_page',
      kind: 'answer',
      right: async (call, input) => {
        const found = await conversationOf(call, input.conversation, 'conversation.see')
        return found instanceof Refusal ? found : null
      },
      description:
        'Read the page a call of a Connector brought, with the addresses it may reach, to show it.',
      input: object({ conversation: CONVERSATION, call: CALL }, ['conversation', 'call']),
      async run(call, input) {
        const found = await pageOf(call, input, 'conversation.see')
        if (found instanceof Refusal) return found
        const page = await found.apps.readPage(found.display.resourceUri)
        if (isMcpAppFailure(page)) return { failure: page }
        const kept = keptAddresses(page, ownOf(call, options.own), options.isPublic)
        return {
          page: {
            html: page.html,
            csp: kept.csp,
            refused: kept.refused,
            by: found.apps.connector.name,
            ...(page.prefersBorder === undefined ? {} : { prefersBorder: page.prefersBorder }),
          },
        }
      },
    },
    {
      name: 'pass_page_request',
      kind: 'answer',
      right: async (call, input) => {
        const found = await conversationOf(call, input.conversation, 'conversation.talk')
        return found instanceof Refusal ? found : null
      },
      description:
        "Pass on to its server what a page of a Connector asks, as the rules of the page's Wicamarade allow, or as the person agreed.",
      input: object(
        {
          conversation: CONVERSATION,
          call: CALL,
          request: {
            type: 'object',
            description: 'What the page asks: a method of MCP Apps and its parameters.',
          },
          agreed: flag('Whether the person agreed to it outside the page.'),
        },
        ['conversation', 'call', 'request'],
      ),
      async run(call, input): Promise<PageAnswer | Refusal> {
        const request = pageRequestOf(input.request)
        if (request === null) return new Refusal('InvalidRequest', 'A page cannot ask that.')
        const found = await pageOf(call, input, 'conversation.talk')
        if (found instanceof Refusal) return found
        const { conversation, display, apps } = found
        const language = languageAsked(call.request?.headers.get('accept-language'))
        if (request.method === 'tools/call') {
          // A tool the server does not offer to its pages is refused before the rules, so the
          // person is never asked about a call that could not run.
          const offered = await apps.offers(request.params.name)
          if (offered !== true) return { failure: offered }
          const asked = request.params.arguments ?? {}
          const tool = connectorToolName(apps.prefix, request.params.name)
          const answer = await options.decide(conversation, {
            conversationId: conversation.id,
            callId: `${found.callId}/page`,
            tool,
            input: asked,
            mode: 'awaited',
            // The page's own tools are not listed to the model, so Wica reads none of their hints.
            annotations: annotations(),
            meta: {
              ...CONNECTOR_TOOL_META,
              connector: apps.connector.id,
              account: display.account,
            },
            // Wica did not write the page, so nothing it asks counts as the person's own words.
            trust: 'untrusted',
            at: options.now().toISOString(),
          })
          if (answer === null) return new Refusal('StorageUnavailable')
          if (answer.answer === 'deny') return { refused: reasonIn(language, answer.reason) }
          if (answer.answer !== 'allow') {
            // Whoever agrees outside the page is one who may agree to what the agent asks (ADR 0082).
            const agrees = await conversationOf(call, input.conversation, 'conversation.approve')
            if (agrees instanceof Refusal)
              return agrees.error === 'Forbidden'
                ? { refused: reasonIn(language, ONLY_ITS_OWNER) }
                : agrees
            if (input.agreed !== true) return { ask: { tool, input: asked } }
          }
        }
        const result = await apps.forward(request, call.request?.signal)
        return isMcpAppFailure(result) ? { failure: result } : { result }
      },
    },
    {
      name: 'send_from_page',
      kind: 'answer',
      modelAnswers: true,
      right: async (call, input) => {
        const found = await conversationOf(call, input.conversation, 'conversation.talk')
        return found instanceof Refusal ? found : null
      },
      description:
        'Send the Wicamarade what a page it showed says, once for each time the person acted in the page.',
      input: object(
        {
          conversation: CONVERSATION,
          call: CALL,
          text: text('What the page says.'),
          id: text('The id of this message, the same when it is sent again.'),
        },
        ['conversation', 'call', 'text', 'id'],
      ),
      async run(call, input) {
        const body = idOf(input.text)
        const key = idOf(input.id)
        if (body === '' || key === '') return new Refusal('InvalidRequest')
        if (body.length > PAGE_MESSAGE_MAX)
          return new Refusal(
            'InvalidRequest',
            `A page says at most ${PAGE_MESSAGE_MAX} characters.`,
          )
        const conversation = await conversationOf(call, input.conversation, 'conversation.talk')
        if (conversation instanceof Refusal) return conversation
        const items = await options.itemsOf(currentJournal(conversation))
        if (items === null) return new Refusal('StorageUnavailable')
        const callId = idOf(input.call)
        const display = displayIn(items, callId) as { type?: unknown } | undefined
        if (!PAGE_DISPLAYS.has(display?.type))
          return new Refusal('InvalidRequest', 'No page came with that call.')
        const sent = await options.message(
          conversation,
          callId,
          body,
          key,
          askersFor(call.principal, conversation.owner),
        )
        return sent ? null : new Refusal('StorageUnavailable')
      },
    },
  ]
}
