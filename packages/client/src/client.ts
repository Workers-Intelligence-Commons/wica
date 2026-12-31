// The client of Wica (ADR 0008): every action of the public API as a function, and every
// stream the person reads as a TanStack DB collection kept current from Wica.

import { type Language, type LanguageChoice } from './api/language.ts'
import type { CrabWears, LookView, RoomDecorBody } from './api/look.ts'
import { type Collection, createCollection } from '@tanstack/db'
import {
  type PricesView,
  type AccountView,
  type SetupConversationView,
  type AdminAccountView,
  type CheckedSetting,
  type EmailBody,
  type FilesServiceBody,
  type InstanceModelBody,
  type InstanceSettingsView,
  type LinkAskedView,
  type SearchBody,
  type SettingCheckView,
  type SignUpView,
  type AccountRequestsView,
  type OwnAccountRequestView,
  type AgentGrantsBody,
  type GrantKind,
  type InstanceAdminsView,
  type MembersView,
  type AgentPatchBody,
  type PageAnswer,
  type PageRead,
  type PageRequestBody,
  type RequestAnswered,
  type ApiKeyView,
  type ProgramView,
  type ConsentAnswerView,
  type NewApiKeyBody,
  type AgentView,
  type AnswerBody,
  API_ERROR_STATUS,
  type ApiErrorTag,
  apiPaths,
  type Cap,
  type CandidateView,
  type CatalogEntryView,
  type CatalogSuiteView,
  type ConnectorAccountPatchBody,
  type ConnectorKeyBody,
  type ConnectorPatchBody,
  type ConnectorView,
  type ConsentBody,
  type ConsentTextView,
  type ConversationEntry,
  type ArrangementBody,
  type ChannelPatchBody,
  type ConversationPatchBody,
  type NewChannelBody,
  type NewWiconseilBody,
  type ConversationView,
  type DecisionBody,
  type LedConversationView,
  type MessagesFoundView,
  type TextSize,
  type ButtonsView,
  type FileSpaceView,
  type ButtonView,
  type NewAgentConversationBody,
  type WaitingCallView,
  type EditBody,
  type RestoreBody,
  INDEX_AGENT_PREFIX,
  INDEX_CHANNEL_PREFIX,
  INDEX_CONVERSATION_PREFIX,
  INDEX_SEAT_PREFIX,
  INDEX_SEEN_PREFIX,
  type SeenMark,
  INDEX_CHECK_PREFIX,
  type VoiceView,
  type DictatedView,
  INDEX_SHEET_PREFIX,
  type IndexSheet,
  type SheetResult,
  type StepWords,
  INDEX_TIMER_PREFIX,
  type AccessView,
  type AgentResourcesView,
  type SharedKindView,
  type SharedWithView,
  type IndexAgent,
  type IndexChannel,
  type InstanceLimitsView,
  type IndexConversation,
  type IndexSeat,
  type IndexCheck,
  type IndexTimer,
  type LinkView,
  type LocalServerView,
  type MachineEndpointView,
  type MachineView,
  type ThisComputerView,
  type MemberView,
  type ModelAccessOwner,
  type ModelAccessView,
  type DefaultModelBody,
  type DefaultModelView,
  type ModelConnectedView,
  type ModelKeyBody,
  type ModelServerBody,
  type ModelServerView,
  type ModelSignInBack,
  type MyWaysInView,
  type OtherAccessView,
  type PasskeyView,
  type WayInView,
  type ModelSignInEvent,
  type ModelsView,
  type NewAgentBody,
  type NewConnectorAccountBody,
  type NewConnectorBody,
  type NewMemberBody,
  type NewOrganizationBody,
  type OrganizationLimitsView,
  type NotificationSettings,
  type OAuthRequestView,
  type OrganizationView,
  type RoleName,
  type SendBody,
  type NewSkillBody,
  type ScimGroupView,
  type ProxyBody,
  type ProxyTrialView,
  type ScimTokenView,
  type TieView,
  type SignInLinkView,
  type SkillPatchBody,
  type SkillView,
  type StreamRead,
  type LastingView,
  type ListedAgentView,
  type PermissionBody,
  type PermissionLevelAt,
  type PermissionsView,
  type PostponeTimerBody,
  type TimerBody,
  type CheckView,
  type RestoredMoment,
  type TimerMoment,
  type TimerView,
  type RequestAnswerBody,
  type RequestView,
  type ToolAnswerBody,
  type FileView,
  type SavedTextView,
  type TextVersionView,
  type ThingContentView,
  type ThingView,
  type EditNoteBody,
  type GatheredNotesView,
  type NoteHeadView,
  type NoteView,
  type NotesView,
  type SpendingAsked,
} from './api/protocol.ts'
import type {
  BankPageView,
  BanksView,
  KeyCreditView,
  NewBankBody,
  OwnSpendingView,
  PayerView,
} from './api/spending.ts'
import type {
  AroundView,
  ChannelNowView,
  ContactsView,
  LinkLevel,
  LinkedKind,
  LinkOpenedView,
  CopyLinkBody,
  CopyLinksView,
  CopyLinkView,
  CopyOfferView,
  RoomLinkView,
  PersonPageView,
  SharedAccessView,
} from './api/people.ts'
import { fail, ok, type Result } from './result.ts'
import { streamCollectionOptions } from './sync/collection.ts'
import { defaultTimers } from './sync/clock.ts'
import { pollingConnect } from './sync/polling.ts'
import { type Connection, connectionTo } from './sync/connection.ts'
import type { Connect, FollowerOptions, ReplicaStore, Timers } from './sync/follower.ts'
import { conversationStream, indexStream, shelfStream } from './sync/protocol.ts'
import { type SharedStream, sharedStream } from './sync/shared.ts'
import { memoryReplicaStore } from './sync/stores.ts'
import { webSocketConnect } from './sync/websocket.ts'

/**
 * Why an action failed: a refusal of Wica, with its tag; a request that never got an answer;
 * or an answer this client does not understand, as from a server of another version.
 */
export type ClientFailure =
  | { readonly _tag: ApiErrorTag; readonly reason?: string }
  | { readonly _tag: 'NetworkFailed'; readonly cause: unknown }
  | { readonly _tag: 'UnexpectedResponse'; readonly status: number }

/**
 * Whether Wica did not say what became of a request, which may have arrived: the network failed, or
 * something on the way or behind Wica did (ADR 0105). The same request may do when sent again.
 */
export const isPassing = (failure: ClientFailure) =>
  failure._tag === 'NetworkFailed' ||
  failure._tag === 'StorageUnavailable' ||
  (failure._tag === 'UnexpectedResponse' && failure.status >= 500)

export type ClientResult<A> = Promise<Result<A, ClientFailure>>

/** The last answers of Wica that say who the person is, by name. */
export type KeptAnswers = {
  readonly read: (name: 'session' | 'account') => unknown
  /** `null` forgets it. */
  readonly write: (name: 'session' | 'account', answer: unknown) => void
}

export type WicaClientOptions = {
  /** Wica's origin, such as `https://wica.example.org`. */
  readonly url: string
  /**
   * Sends the API's requests. A client that signs in with a token adds it here; in a browser on
   * Wica's own origin, the platform's `fetch` sends the session cookie.
   */
  readonly fetch?: (request: Request) => Promise<Response>
  /** Opens a stream's WebSocket, for a platform that adds credentials to it. */
  readonly webSocket?: (url: string) => WebSocket
  /** Who the person is, kept between two runs for one that begins without a network (ADR 0105). */
  readonly kept?: KeptAnswers
  /** Where replicas are kept between two runs; without it, for the life of the client. */
  readonly store?: ReplicaStore
  readonly timers?: Timers
  readonly random?: () => number
  readonly follower?: Partial<FollowerOptions>
  /**
   * Follows the streams by reading them over HTTP every this many milliseconds instead of a
   * socket, for a client whose credential a socket cannot carry, such as a key sent in a
   * header. Replies then arrive whole, without the text the model writes as it writes it.
   */
  readonly pollMs?: number
}

/** A row of the agents collection: an agent of the person's index. */
export type AgentRow = IndexAgent

/** A row of the conversations collection: a conversation without agent of the person's index. */
export type ConversationRow = IndexConversation

/** A row of the channels collection: a channel of the person's index (ADR 0057). */
export type ChannelRow = IndexChannel

/** A row of the seats collection: where an agent's journal of a channel is now. */
export type SeatRow = IndexSeat

/** A row of what the person has seen, one for each journal they saw something of (ADR 0075). */
export type SeenRow = SeenMark
/** A row of the planned collection: a timer that waits. */
export type TimerRow = IndexTimer
export type CheckRow = IndexCheck
/** A row of the sheets collection: the sheet on the wall of a room. */
export type SheetRow = IndexSheet

/** A row of a conversation's collection: an item, keyed by its id, and its place. */
export type ItemRow = ConversationEntry & { readonly id: string }

/** Who the client acts as, as Wica's authentication says. */
export type Session =
  | {
      readonly kind: 'person'
      readonly personId: string
      readonly name: string
      /** When this browser signed in; absent for a program, which has no session. */
      readonly signedInAt?: string
    }
  | { readonly kind: 'guest'; readonly personId: string }

const none = async () => undefined
/** How long a message may be, in characters, for the browser to send it after its page is left. */
const KEPT_ALIVE = 15_000

/** What an answered request gives the person alone, when it gives anything. */
const answered = async (response: Response): Promise<RequestAnswered> =>
  response.status === 204 ? {} : ((await response.json()) as RequestAnswered)

/** The failure a refusal of Wica stands for, by the tag of its body. */
async function refusalOf(response: Response): Promise<ClientFailure> {
  const refusal = (await response.json().catch(() => null)) as {
    error?: unknown
    reason?: unknown
  } | null
  const tag = refusal?.error
  if (typeof tag === 'string' && tag in API_ERROR_STATUS)
    return {
      _tag: tag as ApiErrorTag,
      ...(typeof refusal?.reason === 'string' ? { reason: refusal.reason } : {}),
    }
  return { _tag: 'UnexpectedResponse', status: response.status }
}

/** The events of a server-sent stream whose `data` lines each hold one JSON value. */
async function* serverSentEvents<A>(response: Response): AsyncIterable<A> {
  const body = response.body
  if (body === null) return
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let buffered = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffered += value
      let end = buffered.indexOf('\n\n')
      while (end >= 0) {
        const block = buffered.slice(0, end)
        buffered = buffered.slice(end + 2)
        const data = block
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        if (data !== '') yield JSON.parse(data) as A
        end = buffered.indexOf('\n\n')
      }
    }
  } finally {
    reader.releaseLock()
  }
}

/**
 * The identifier of a message the person sends: a hash of its agent, its content and a nonce, so
 * two sends of the same text stay two messages, and a send repeated keeps its identifier.
 */
async function actionId(
  agentId: string,
  body: Pick<SendBody, 'reasoning'> & { readonly parts?: SendBody['parts'] },
  random: () => number,
): Promise<string> {
  const nonce = Array.from({ length: 4 }, () => Math.floor(random() * 2 ** 32).toString(36))
  const content = JSON.stringify([agentId, body.parts ?? null, body.reasoning ?? null, nonce])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
  return [...new Uint8Array(digest).slice(0, 16)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

export type WicaClient = ReturnType<typeof createWicaClient>

/** How many sockets in a row a stream is refused before it stops asking. */
const REFUSED_AFTER = 4
/** How long after a change what was forbidden is asked for again. */
const LOOK_AFTER_MS = 2000

export function createWicaClient(options: WicaClientOptions) {
  const base = options.url.replace(/\/$/, '')
  const send = options.fetch ?? ((request: Request) => fetch(request))
  const store = options.store ?? memoryReplicaStore()
  const timers = options.timers ?? defaultTimers
  const random = options.random ?? Math.random
  const socketUrl = (name: string) => `${base.replace(/^http/, 'ws')}${apiPaths.socket(name)}`
  const streams = new Map<string, SharedStream>()
  const connection = connectionTo({
    ask: () =>
      send(new Request(`${base}${apiPaths.session()}`)).then(
        () => true,
        () => false,
      ),
    timers,
    // Every stream that waits to connect again does it at once.
    onReturn: () => {
      for (const shared of streams.values()) shared.wake()
    },
  })
  const open =
    options.pollMs === undefined
      ? webSocketConnect(socketUrl, options.webSocket)
      : pollingConnect(
          (name, after) =>
            call<StreamRead>(
              'GET',
              `${apiPaths.stream(name)}${after === null ? '' : `?after=${after}`}`,
            ),
          timers,
          options.pollMs,
        )
  /** How many times in a row each stream asked for a socket that never opened. */
  const unopened = new Map<string, number>()
  /**
   * Why a socket never opened, which a browser does not say: the same address read as a request
   * does. `undefined` when asking again may work.
   */
  async function refusedSocket(name: string): Promise<'forbidden' | 'refused' | undefined> {
    const response = await send(new Request(`${base}${apiPaths.socket(name)}`)).catch(() => null)
    if (response === null) return void connection.failed()
    if (response.status === 403) return 'forbidden'
    if (response.status === 401 || response.status >= 500) return undefined
    const times = (unopened.get(name) ?? 0) + 1
    unopened.set(name, times)
    // Once one stream is refused for good, the others stop at their next refusal.
    if (times < REFUSED_AFTER && connection.status() !== 'refused') return undefined
    connection.refused()
    return 'refused'
  }
  /**
   * Asks again for what the person could not read, once something changed for them: a Wicamarade
   * called for the first time in a channel then has a seat there, and someone may have shared again.
   */
  let looking = false
  const lookAgain = () => {
    if (looking) return
    looking = true
    timers.setTimeout(() => {
      looking = false
      for (const shared of streams.values()) shared.look()
    }, LOOK_AFTER_MS)
  }
  /** A socket that closes may be the first sign that Wica is out of reach. */
  const connect: Connect = (name, handlers) => {
    let opened = false
    return open(name, {
      ...handlers,
      open() {
        opened = true
        unopened.clear()
        handlers.open()
      },
      message(text) {
        if (text.startsWith('{"t":"changes"')) lookAgain()
        handlers.message(text)
      },
      close() {
        if (opened || options.pollMs !== undefined) {
          if (connection.status() === 'ok') connection.check()
          handlers.close()
        } else void refusedSocket(name).then((why) => handlers.close(why))
      },
    })
  }

  async function call<A>(
    method: string,
    path: string,
    body?: unknown,
    read: (response: Response) => Promise<A> = async (r) => (await r.json()) as A,
    init: Pick<RequestInit, 'keepalive'> = {},
  ): ClientResult<A> {
    let response: Response
    try {
      response = await send(
        new Request(`${base}${path}`, {
          method,
          ...init,
          ...(body === undefined
            ? {}
            : body instanceof Blob
              ? { headers: { 'content-type': body.type || 'application/octet-stream' }, body }
              : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        }),
      )
    } catch (cause) {
      connection.failed()
      return fail({ _tag: 'NetworkFailed', cause })
    }
    connection.answered()
    if (response.ok) {
      try {
        return ok(await read(response))
      } catch {
        return fail({ _tag: 'UnexpectedResponse', status: response.status })
      }
    }
    return fail(await refusalOf(response))
  }

  /** The stream, followed once for the whole client. */
  function stream(name: string): SharedStream {
    let shared = streams.get(name)
    if (shared === undefined) {
      shared = sharedStream({
        stream: name,
        connect,
        timers,
        random,
        store,
        ...(options.follower ? { options: options.follower } : {}),
      })
      streams.set(name, shared)
    }
    return shared
  }

  const collections = new Map<string, Collection<object, string>>()
  /**
   * The collection of the entries of stream `name` whose key starts with `prefix`, one per stream
   * and prefix. Rows are keyed by their entry's key without the prefix, which `getKey` gives.
   */
  function collectionOf<T extends object>(
    name: string,
    prefix: string,
    toRow: (key: string, value: unknown) => T,
    getKey: (row: T) => string,
  ): Collection<T, string> {
    const id = `${prefix}|${name}`
    const found = collections.get(id)
    if (found) return found as unknown as Collection<T, string>
    const shared = stream(name)
    const owns = (key: string) => key.startsWith(prefix)
    const bare = (key: string) => key.slice(prefix.length)
    const created = createCollection(
      streamCollectionOptions<T>({
        id,
        follow: (onEvent) =>
          shared.listen((event) => {
            // Entries of another kind, which another collection shows, are left out of the rows.
            if (event.type === 'reset') {
              const kept = [...event.entries].filter(([key]) => owns(key))
              onEvent({
                type: 'reset',
                entries: new Map(kept.map(([key, value]) => [bare(key), value])),
              })
            } else if (event.type === 'changes') {
              const kept = event.changes
                .filter((c) => owns(c.key))
                .map((c) => ({ ...c, key: bare(c.key) }))
              if (kept.length > 0) onEvent({ type: 'changes', changes: kept })
            } else onEvent(event)
          }),
        toRow: (key, value) => toRow(key, value),
        getKey,
      }),
    )
    collections.set(id, created as unknown as Collection<object, string>)
    return created
  }

  /** Rewrites a conversation, sent again once if the network failed: Wica rewrites it once. */
  async function rewrite(conversationId: string, body: EditBody): ClientResult<ConversationView> {
    const id = body.id ?? (await actionId(conversationId, body, random))
    const named = { ...body, id }
    const sent = await call<ConversationView>('POST', apiPaths.rewrite(conversationId), named)
    if (!sent.ok && sent.failure._tag === 'NetworkFailed')
      return call<ConversationView>('POST', apiPaths.rewrite(conversationId), named)
    return sent
  }

  return {
    url: base,
    kept: options.kept ?? null,
    /** Whether Wica answers, asked again by itself while it does not and someone listens. */
    connection: {
      status: connection.status,
      subscribe: connection.subscribe,
      check: connection.check,
    } satisfies Connection,

    /** Who the client acts as; `Unauthenticated` without a credential. */
    async session(): ClientResult<Session> {
      const answer = await call<{
        principal: { kind: string; personId?: string; signedInAt?: string }
        person?: { name: string }
      }>('GET', apiPaths.session())
      if (!answer.ok) return answer
      const { principal, person } = answer.value
      if (principal.kind === 'guest' && principal.personId)
        return ok({ kind: 'guest', personId: principal.personId })
      if (principal.personId)
        return ok({
          kind: 'person',
          personId: principal.personId,
          name: person?.name ?? '',
          ...(principal.signedInAt === undefined ? {} : { signedInAt: principal.signedInAt }),
        })
      return fail({ _tag: 'UnexpectedResponse', status: 200 })
    },

    /** How people come in to this server. */
    wayIn: () => call<WayInView>('GET', apiPaths.wayIn()),
    /** The address where a browser goes to come in through the SSO. */
    ssoAddress: () => `${base}${apiPaths.ssoSignIn()}`,
    /** Where someone new goes, once they were told that an account from before may be theirs. */
    ssoNewAddress: () => `${base}${apiPaths.ssoSignIn()}?new=1`,
    /** Whose account a link ties to the SSO; reading leaves it as it is. */
    readTie: (token: string) => call<LinkView>('POST', apiPaths.ssoLink('read'), { token }),
    /** Where the browser goes to come in through the SSO with a link, which then opens the account. */
    followTie: (token: string) => call<TieView>('POST', apiPaths.ssoLink(), { token }),
    /**
     * Emails a link that lets in whoever opens it. The answer is the same whether the address has an
     * account or not; `EmailUnavailable` when no email leaves this Wica now.
     */
    sendLink: (email: string) =>
      call<LinkAskedView>('POST', apiPaths.wicaSignIn('link'), { email }),
    /** What a link opens, which reading leaves as it is; `LinkEnded` once it opens nothing. */
    readLink: (token: string) =>
      call<LinkView>('POST', apiPaths.wicaSignIn('link/read'), { token }),
    /** Comes in with a link, once; `name` is for the account it creates. */
    enterByLink: (token: string, name?: string) =>
      call('POST', apiPaths.wicaSignIn('link/enter'), { token, name }, none),
    /** Comes in with a password; `WrongPassword`, or `TooManyTries` with how long to wait. */
    enterByPassword: (email: string, password: string) =>
      call('POST', apiPaths.wicaSignIn('password/enter'), { email, password }, none),
    /** Creates an account with a password, on a Wica that sends no email. */
    createAccount: (name: string, email: string, password: string) =>
      call('POST', apiPaths.wicaSignIn('password/create'), { name, email, password }, none),
    /** What a browser needs to use one of the passkeys it has here. */
    passkeyOptions: () =>
      call<Record<string, unknown>>('POST', apiPaths.wicaSignIn('passkey/options'), {}),
    /** Comes in with what a passkey signed; `NotFound` when nobody has this passkey any more. */
    enterByPasskey: (response: unknown) =>
      call('POST', apiPaths.wicaSignIn('passkey/enter'), { response }, none),
    /**
     * What a browser needs to make a passkey of the person. Changing what lets someone in takes a
     * sign-in of the last minutes or the `current` password; `SignInAgain` otherwise.
     */
    newPasskey: (current?: string) =>
      call<Record<string, unknown>>('POST', apiPaths.wicaSignIn('passkey/new'), { current }),
    addPasskey: (response: unknown, name: string) =>
      call<PasskeyView>('POST', apiPaths.wicaSignIn('passkey/add'), { response, name }),
    /**
     * Sets the password of the person, whose other browsers are signed out. `email` is what they
     * will type with it, for a person who has no address yet.
     */
    setPassword: (body: {
      readonly password: string
      readonly current?: string
      readonly email?: string
    }) => call('POST', apiPaths.wicaSignIn('password/set'), body, none),
    /** Emails a link that makes `email` the address of the person, once they open it here. */
    sendConfirmation: (email: string, current?: string) =>
      call('POST', apiPaths.wicaSignIn('email'), { email, current }, none),
    confirmEmail: (token: string) =>
      call('POST', apiPaths.wicaSignIn('link/confirm'), { token }, none),
    /** What lets the person in. */
    myWaysIn: () => call<MyWaysInView>('GET', apiPaths.myWaysIn()),
    /** Removes a passkey; the last way in stays (`LastWayIn`). */
    removePasskey: (passkeyId: string) =>
      call('DELETE', apiPaths.myPasskey(passkeyId), undefined, none),
    /** What else has access to the account, and what ends all of it but this browser. */
    otherAccess: () => call<OtherAccessView>('GET', apiPaths.otherAccess()),
    /** `endpoint` is where this browser receives its notifications, which then stay. */
    disconnectOthers: (endpoint: string | null) =>
      call('DELETE', apiPaths.otherAccess(), endpoint === null ? undefined : { endpoint }, none),
    removePassword: () => call('DELETE', apiPaths.myPassword(), undefined, none),
    /** Ends the browser's session. */
    signOut: () => call('DELETE', apiPaths.session(), undefined, none),

    /** What an application asks before it may act for the person (ADR 0016). */
    oauthRequest: (requestId: string) =>
      call<OAuthRequestView>('GET', apiPaths.oauthRequest(requestId)),
    /** Answers it, and gives the address to send the browser back to the application. */
    decideOAuthRequest: (requestId: string, approve: boolean) =>
      call<{ redirect: string }>('POST', apiPaths.oauthRequest(requestId), { approve }),

    // Machines
    machines: () =>
      call<{
        machines: MachineView[]
        /** Only on a Wica that runs on this computer; `null` while its machine does not run. */
        thisComputer?: ThisComputerView | null
      }>('GET', apiPaths.machines()),
    /** Opens a folder of this computer to the person's agents, on a Wica that runs on it. */
    openFolder: (path: string, write: boolean) =>
      call('POST', apiPaths.thisComputer('folders/open'), { path, write }, none),
    closeFolder: (path: string) =>
      call('POST', apiPaths.thisComputer('folders/close'), { path }, none),
    /** Lets the person's agents run commands on this computer, or stops them. */
    setTerminal: (opened: boolean) =>
      call('POST', apiPaths.thisComputer(opened ? 'terminal/open' : 'terminal/close'), {}, none),
    removeMachine: (machineId: string) =>
      call('DELETE', apiPaths.machine(machineId), undefined, none),
    /** Who a thing is shared with, for whoever manages it. */
    access: (kind: SharedKindView, id: string) =>
      call<SharedAccessView>('GET', apiPaths.access(kind, id)),
    giveAccess: (
      kind: SharedKindView,
      id: string,
      body: {
        readonly with: SharedWithView
        readonly level: AccessView['level']
        /** What pays for what they ask there: a bank, or `null` for the key of the person. */
        readonly bank?: string | null
      },
    ) =>
      call('PUT', apiPaths.access(kind, id), body, async (response) =>
        response.status === 204 ? undefined : ((await response.json()) as { readonly asked: true }),
      ),
    /** Takes it back from them, whoever gave it, or only what `by` gave. */
    takeAccess: (
      kind: SharedKindView,
      id: string,
      body: { readonly with: SharedWithView; readonly by?: string },
    ) => call('DELETE', apiPaths.access(kind, id), body, none),
    makeLink: (kind: LinkedKind, id: string, level: LinkLevel, bank?: string | null) =>
      call<RoomLinkView>('POST', apiPaths.accessLinks(kind, id), {
        level,
        ...(bank === undefined ? {} : { bank }),
      }),
    /** Closes it, which ends the access of everyone who came by it. */
    closeLink: (kind: LinkedKind, id: string, link: string) =>
      call('DELETE', apiPaths.accessLinks(kind, id, link), undefined, none),
    /** Comes in by a link, as a guest when the browser has nobody signed in. */
    openLink: (token: string) => call<LinkOpenedView>('POST', apiPaths.openLink(), { token }),
    /** The links by which the person gives a copy of a Wicamarade (ADR 0109). */
    copyLinks: () => call<CopyLinksView>('GET', apiPaths.copyLinks()),
    makeCopyLink: (agentId: string, body: CopyLinkBody) =>
      call<CopyLinkView>('POST', apiPaths.copyLinksOf(agentId), body),
    /** Cuts it: nobody makes a copy by it any more, and those already made stay. */
    cutCopyLink: (id: string) => call('DELETE', apiPaths.copyLink(id), undefined, none),
    /** What a link that gives a copy holds, signed in or not. */
    copyOffer: (token: string) => call<CopyOfferView>('POST', apiPaths.copyOffer(), { token }),
    /** Makes the person's own Wicamarade from it. */
    /** Makes a copy of one's own by its link. One taken again under the same `action` is one copy. */
    takeCopy: (token: string, action?: string) =>
      call<AgentView>('POST', apiPaths.copyTaken(), {
        token,
        ...(action === undefined ? {} : { action }),
      }),
    /** Everyone and everything of others around the person. */
    around: () => call<AroundView>('GET', apiPaths.around()),
    channelNow: (id: string) => call<ChannelNowView>('GET', apiPaths.channelNow(id)),
    /** Someone, by their exact username. */
    someone: (username: string) => call<PersonPageView>('GET', apiPaths.someone(username)),
    contacts: () => call<ContactsView>('GET', apiPaths.contacts()),
    askContact: (username: string) => call('PUT', apiPaths.contact(username), {}, none),
    acceptContact: (username: string) =>
      call('POST', apiPaths.contact(username, 'accept'), {}, none),
    refuseContact: (username: string) =>
      call('POST', apiPaths.contact(username, 'refuse'), {}, none),
    withdrawContact: (username: string) =>
      call('DELETE', apiPaths.contact(username, 'request'), undefined, none),
    removeContact: (username: string) =>
      call('DELETE', apiPaths.contact(username), undefined, none),
    block: (username: string) => call('PUT', apiPaths.block(username), {}, none),
    unblock: (username: string) => call('DELETE', apiPaths.block(username), undefined, none),
    /** The machines Wica reaches at their address. */
    machineEndpoints: () =>
      call<{ endpoints: MachineEndpointView[] }>('GET', apiPaths.machineEndpoints()),
    addMachineEndpoint: (body: { readonly name: string; readonly url: string }) =>
      call<{ id: string }>('POST', apiPaths.machineEndpoints(), body),
    removeMachineEndpoint: (endpointId: string) =>
      call('DELETE', apiPaths.machineEndpoint(endpointId), undefined, none),
    /** The programs the person's machines start, which Wica sends to every machine of theirs. */
    localServers: () => call<{ localServers: LocalServerView[] }>('GET', apiPaths.localServers()),
    setLocalServer: (server: LocalServerView) =>
      call(
        'PUT',
        apiPaths.localServer(server.name),
        { command: server.command, args: server.args },
        none,
      ),
    removeLocalServer: (name: string) =>
      call('DELETE', apiPaths.localServer(name), undefined, none),
    /** Approves the pairing a machine showed with `code`. */
    approvePairing: (code: string) =>
      call<{ machine: { id: string; name: string }; redirect: string | null }>(
        'POST',
        apiPaths.approvePairing(),
        { code },
      ),

    // Agents
    listAgents: () => call<{ agents: ListedAgentView[] }>('GET', apiPaths.agents()),
    createAgent: (body: NewAgentBody) => call<AgentView>('POST', apiPaths.agents(), body),
    agent: (agentId: string) => call<AgentView>('GET', apiPaths.agent(agentId)),
    updateAgent: (agentId: string, body: AgentPatchBody) =>
      call<AgentView>('PATCH', apiPaths.agent(agentId), body),
    /** Replaces the lists of what an agent may use; those left out stay (ADR 0040). */
    setAgentGrants: (agentId: string, body: AgentGrantsBody) =>
      call<AgentView>('PUT', apiPaths.agentGrants(agentId), body),
    /**
     * Gives the agent one thing for good, or takes it away for good, whatever ended by itself. A
     * skill someone else wrote takes the `version` that was shown, and fails with `Changed` when
     * its author wrote another text since (ADR 0082).
     */
    giveToAgent: (agentId: string, kind: GrantKind, id: string, version?: string) =>
      call<AgentView>(
        'PUT',
        apiPaths.agentGrant(agentId, kind, id),
        version === undefined ? undefined : { version },
      ),
    takeFromAgent: (agentId: string, kind: GrantKind, id: string) =>
      call<AgentView>('DELETE', apiPaths.agentGrant(agentId, kind, id)),
    // What its crab wears and what its room holds (ADR 0108)
    look: (agentId: string) => call<LookView>('GET', apiPaths.look(agentId)),
    dressCrab: (agentId: string, wears: CrabWears) =>
      call<LookView>('PATCH', apiPaths.lookCrab(agentId), wears),
    decorateRoom: (agentId: string, body: RoomDecorBody) =>
      call<LookView>('PATCH', apiPaths.lookRoom(agentId), body),
    /** Hangs an image the room already holds, in place of the one that hung there. */
    hangPicture: (agentId: string, body: { readonly file: string; readonly words?: string }) =>
      call<LookView>('PUT', apiPaths.lookPicture(agentId), body),
    takeDownPicture: (agentId: string) => call<LookView>('DELETE', apiPaths.lookPicture(agentId)),
    /** Goes back to what was there before the last change. */
    undoLook: (agentId: string, change?: string) =>
      call<LookView>('POST', apiPaths.lookUndo(agentId), change === undefined ? {} : { change }),
    /** Puts everything back as it was at the start. */
    resetLook: (agentId: string) => call<LookView>('DELETE', apiPaths.look(agentId)),

    // Channels (ADR 0057)
    /** A channel of the person with agents of theirs; the first answers what names nobody. */
    createChannel: (body: NewChannelBody) =>
      call<ConversationView>('POST', apiPaths.channels(), body),
    /** Renames a channel, adds agents or takes them out. */
    changeChannel: (channelId: string, body: ChannelPatchBody) =>
      call<ConversationView>('PATCH', apiPaths.channel(channelId), body),
    /** Lets the agents of a channel answer each other again, past the limit of their replies. */
    letGoOn: (channelId: string) => call<ConversationView>('POST', apiPaths.goOn(channelId)),
    // Wiconseils (ADR 0107)
    /**
     * Asks several agents one question, which each answers without the answers of the others. The same
     * `action` again gives the Wiconseil it started.
     */
    startWiconseil: (body: NewWiconseilBody) =>
      call<ConversationView>('POST', apiPaths.wiconseils(), body),
    /** Has the card written from the answers given so far. */
    writeWiconseilCard: (channelId: string) =>
      call<ConversationView>('POST', apiPaths.wiconseilCard(channelId)),
    // The sheet of a long errand on the wall of a room (ADR 0102)
    /** Adds steps, at the end or before another; `title` hangs a new sheet or renames it. */
    addSteps: (
      conversationId: string,
      body: {
        readonly title?: string
        readonly steps: readonly (StepWords & { readonly name: string })[]
        readonly before?: string
      },
    ) => call<SheetResult>('POST', apiPaths.sheetSteps(conversationId), body),
    changeStep: (conversationId: string, step: string, words: StepWords) =>
      call<SheetResult>('PATCH', apiPaths.sheetStep(conversationId, step), words),
    removeStep: (conversationId: string, step: string) =>
      call<SheetResult>('DELETE', apiPaths.sheetStep(conversationId, step)),
    /** Takes the sheet off the wall; it can be put back until another is hung. */
    takeDownSheet: (conversationId: string) =>
      call<SheetResult>('PUT', apiPaths.sheetOff(conversationId), {}),
    putBackSheet: (conversationId: string) =>
      call<SheetResult>('DELETE', apiPaths.sheetOff(conversationId)),
    // The voice (ADR 0103)
    /** What it can do in a conversation, or in a question not begun yet when `conversationId` is `null`. */
    voice: (conversationId: string | null, organizationId: string | null = null) =>
      call<VoiceView>('GET', apiPaths.voice(conversationId, organizationId)),
    /** The words of `recording`, a WAV of one voice at 16 000 samples a second. */
    dictate: (conversationId: string | null, organizationId: string | null, recording: Blob) =>
      call<DictatedView>('POST', apiPaths.dictation(conversationId, organizationId), recording),
    /** One part of an answer said aloud, and how many parts it has. */
    readAloud: (
      conversationId: string,
      body: { readonly item: string; readonly part: number; readonly language: string },
    ) =>
      call('POST', apiPaths.reading(conversationId), body, async (response) => ({
        sound: await response.blob(),
        parts: Number(response.headers.get('x-wica-parts') ?? 1),
      })),
    /** Puts a conversation in a folder, among the favorites, or hides it (ADR 0057). */
    arrange: (conversationId: string, body: ArrangementBody) =>
      call<ConversationView>('PUT', apiPaths.arrangement(conversationId), body),

    /** Adds `marks` to what the person has seen (ADR 0075), which their other devices follow. */
    markSeen: (marks: readonly SeenMark[]) => call('POST', apiPaths.seen(), { marks }, none),

    // Conversations, with an agent or none (ADR 0023)
    /**
     * Starts a conversation without agent; the first message follows through `send`. Without a
     * title, the conversation takes one from its first message.
     */
    startConversation: (title?: string, organizationId?: string | null) =>
      call<ConversationView>('POST', apiPaths.conversations(), {
        ...(title === undefined ? {} : { title }),
        ...(organizationId == null ? {} : { organizationId }),
      }),
    /** The person's conversations without agent whose title holds every word of `query`. */
    searchConversations: (query: string) =>
      call<{ conversations: ConversationView[] }>(
        'GET',
        `${apiPaths.conversations()}?q=${encodeURIComponent(query)}`,
      ),
    /** The messages that hold every word of `query`: the person's own, or those of one room. */
    findMessages: (query: string, conversationId?: string) =>
      call<MessagesFoundView>('GET', apiPaths.foundMessages(query, conversationId)),
    conversationInfo: (conversationId: string) =>
      call<ConversationView>('GET', apiPaths.conversation(conversationId)),
    updateConversation: (conversationId: string, body: ConversationPatchBody) =>
      call<ConversationView>('PATCH', apiPaths.conversation(conversationId), body),
    /**
     * Shows another version of the conversation from a message on (ADR 0061): the branch
     * `journal`, as `journalId` names it, which the agent then continues.
     */
    showBranch: (conversationId: string, journal: string) =>
      call<ConversationView>('PUT', apiPaths.branch(conversationId), { journal }),
    /**
     * Gives a conversation without agent an agent: Wica creates the agent, whose conversation opens
     * with the instructions and tools Wica gives it (ADR 0035), then holds this conversation's. This
     * conversation stays.
     */
    giveAgent: (conversationId: string, body: NewAgentBody) =>
      call<AgentView>('PUT', apiPaths.conversationAgent(conversationId), body),
    /**
     * Edits an earlier message of the person (ADR 0033): the conversation, with its agent and
     * title, goes on from that message, which holds the edit, and what came after it is no longer
     * shown. Without parts, the message stays as it was and is answered again. The edit is sent
     * under an identifier computed from it, unless the body names one, and sent again once if the
     * network failed: Wica rewrites once either way. The answer's `journal` names the journal the
     * conversation now shows.
     */
    edit: rewrite,
    /**
     * Makes a reply again (ADR 0033): the conversation goes on from the message the reply
     * answers, which is answered again. `itemId` names any item of the reply, or the message
     * itself.
     */
    regenerate: (
      conversationId: string,
      body: Omit<EditBody, 'parts'>,
    ): ClientResult<ConversationView> => rewrite(conversationId, body),
    /**
     * Sends a message under an identifier computed from it, unless the body names one, and sends
     * it again once if the network failed: Wica delivers it once either way. `seen` goes with the
     * second try, which may come long after the person wrote (ADR 0105).
     */
    async send(
      agentId: string,
      body: SendBody,
      seen = body.seen,
    ): ClientResult<{ readonly id: string }> {
      const id = body.id ?? (await actionId(agentId, body, random))
      const named = { ...body, id }
      // One sent as the page is left still arrives; a browser keeps no more than this for it.
      const keepalive = JSON.stringify(named).length < KEPT_ALIVE
      let sent = await call('POST', apiPaths.messages(agentId), named, none, { keepalive })
      if (!sent.ok && sent.failure._tag === 'NetworkFailed')
        sent = await call(
          'POST',
          apiPaths.messages(agentId),
          { ...named, again: true, ...(seen === undefined ? {} : { seen }) },
          none,
        )
      return sent.ok ? ok({ id }) : sent
    },
    /** The identifier `send` gives a message that names none, for one that is kept before it leaves. */
    messageId: (agentId: string, body: SendBody) => actionId(agentId, body, random),
    /**
     * What a call that waits for the person's permission would send, with the secrets Wica hides
     * everywhere else (`HIDDEN`), for the person who asks to see them before they answer.
     */
    waitingCall: (conversationId: string, callId: string) =>
      call<WaitingCallView>('GET', apiPaths.waitingCall(conversationId, callId)),
    /** The rule “Always allow” would add for a waiting call, decided by Wica; `null` for none. */
    lastingPermission: (conversationId: string, callId: string) =>
      call<LastingView>('GET', apiPaths.lastingPermission(conversationId, callId)),
    /** Gives back what only the person reads, such as a new address, when the call made one. */
    decide: (agentId: string, body: DecisionBody) =>
      call<RequestAnswered>('POST', apiPaths.decisions(agentId), body, answered),
    answer: (agentId: string, body: AnswerBody) =>
      call('POST', apiPaths.answers(agentId), body, none),
    /** The calls of the person's agents and programs that wait for them (ADR 0056). */
    requests: () => call<{ requests: RequestView[] }>('GET', apiPaths.requests()),
    /**
     * What one of them would send, with the secrets the list hides (`HIDDEN`), for the person who
     * asks to see them before they answer. A program's call has no conversation to read it in.
     */
    waitingRequest: (caller: string, callId: string) =>
      call<WaitingCallView>('GET', apiPaths.waitingRequest(caller, callId)),
    /** Answers one of them: what the agent or the program asked then goes on, or ends. */
    answerRequest: (body: RequestAnswerBody) =>
      call<RequestAnswered>('POST', apiPaths.requests(), body, answered),
    /** Answers the question an MCP server asked while one of its tools ran. */
    answerTool: (agentId: string, body: ToolAnswerBody) =>
      call('POST', apiPaths.toolAnswers(agentId), body, none),
    interrupt: (agentId: string) => call('POST', apiPaths.interrupt(agentId), {}, none),
    resume: (agentId: string) => call('POST', apiPaths.resume(agentId), {}, none),
    /** The page a call of a Connector brought, for the closed frame (ADR 0059). */
    readPage: (conversationId: string, callId: string) =>
      call<PageRead>('GET', apiPaths.page(conversationId, callId)),
    /** Passes on what that page asks of its server. */
    passPageRequest: (conversationId: string, callId: string, body: PageRequestBody) =>
      call<PageAnswer>('POST', apiPaths.pageRequests(conversationId, callId), body),
    /** Sends the Wicamarade what its page says, under `id`, which a repeat keeps. */
    sendFromPage: (conversationId: string, callId: string, body: { text: string; id: string }) =>
      call('POST', apiPaths.pageMessages(conversationId, callId), body, none),

    // The trash (ADR 0027)
    /**
     * Puts a conversation, with an agent or none, in the trash: it stops and takes no input, and
     * Wica erases it after 30 days unless it is restored.
     */
    trash: (conversationId: string) =>
      call<ConversationView>('DELETE', apiPaths.conversation(conversationId)),
    /** The person's trash, last deleted first. */
    trashed: () => call<{ conversations: ConversationView[] }>('GET', apiPaths.trash()),
    /**
     * Takes a conversation out of the trash, as it was, or renamed to `name`. Fails with
     * `NameTaken` when another agent of the person has its name (ADR 0034).
     */
    restore: (conversationId: string, body: RestoreBody = {}) =>
      call<ConversationView>('POST', apiPaths.restore(conversationId), body),
    /** Erases a conversation of the trash at once, with its timers and webhook. */
    erase: (conversationId: string) =>
      call('DELETE', apiPaths.trashed(conversationId), undefined, none),

    // Timers, webhook and limits
    timers: (agentId: string) =>
      call<{ timers: TimerView[]; checks: CheckView[] }>('GET', apiPaths.timers(agentId)),
    setTimer: (agentId: string, body: TimerBody) =>
      call<TimerView>('POST', apiPaths.timers(agentId), body),
    cancelTimer: (agentId: string, timerId: string) =>
      call<{ cancelled: boolean }>('DELETE', apiPaths.timer(agentId, timerId)),
    /**
     * Puts back a timer or a check cancelled less than a day ago; `InvalidTimer` when there is none,
     * `TooManyChecks` while the agent has as many checks as it may.
     */
    restoreTimer: (agentId: string, timerId: string) =>
      call<RestoredMoment>('POST', apiPaths.restoreTimer(agentId, timerId), {}),
    /**
     * Moves the next time of a timer; `TimerMoved` when that is no longer the one the body names,
     * `InvalidTimer` past the one after it, or when the timer no longer waits.
     */
    postponeTimer: (agentId: string, timerId: string, body: PostponeTimerBody) =>
      call<TimerMoment>('PATCH', apiPaths.timer(agentId, timerId), body),
    /** The notes and folders of a folder of notes (ADR 0058); the roots without one. */
    notes: (folder = '') =>
      call<NotesView>('GET', `${apiPaths.notes()}?folder=${encodeURIComponent(folder)}`),
    /** A note, whole, by its path, its root first, such as `agent/<id>/general.md`. */
    note: (path: string) =>
      call<NoteView>('GET', `${apiPaths.note()}?path=${encodeURIComponent(path)}`),
    /** Writes a whole note, replacing the version read, or creating it without one. */
    writeNote: (path: string, text: string, version?: number) =>
      call<NoteHeadView>('PUT', apiPaths.note(), {
        path,
        text,
        ...(version === undefined ? {} : { version }),
      }),
    /** The notes of all the person's agents that they may change, without their text (ADR 0111). */
    gatheredNotes: () => call<GatheredNotesView>('GET', apiPaths.gatheredNotes()),
    /** Changes one passage of a note; `NoteChanged` when it is at another version. */
    editNote: (path: string, body: EditNoteBody) =>
      call<NoteHeadView>('PATCH', apiPaths.note(), { path, ...body }),
    newWebhook: (agentId: string) =>
      call<{ token: string; url: string }>('POST', apiPaths.webhook(agentId), {}),
    setBudget: (agentId: string, cap: Cap | null) =>
      call('PUT', apiPaths.budget(agentId), { cap }, none),
    setWakeLimit: (agentId: string, daily: number | null) =>
      call('PUT', apiPaths.wakeLimit(agentId), { daily }, none),

    // Settings
    notificationSettings: () => call<NotificationSettings>('GET', apiPaths.notifications()),
    /** The channels Wica sends notifications on; a target on another one is refused. */
    notificationChannels: () =>
      call<{ channels: NotificationSettings['targets'][number]['channel'][] }>(
        'GET',
        apiPaths.notificationChannels(),
      ),
    setNotificationSettings: (settings: NotificationSettings) =>
      call('PUT', apiPaths.notifications(), settings, none),
    /** The key a browser subscribes to the notifications with (ADR 0077). */
    notificationKey: () => call<{ key: string }>('GET', apiPaths.notificationKey()),
    /** Turns the notifications of this device on, in place of the address the browser had before. */
    addNotificationDevice: (
      device:
        | {
            readonly endpoint: string
            readonly keys: { readonly p256dh: string; readonly auth: string }
            readonly name: string
            readonly replaces?: string
          }
        /** `computer`: the identifier of the machine. */
        | { readonly computer: string; readonly name: string },
    ) => call('POST', apiPaths.notificationDevices(), device, none),
    turnNotificationDevice: (endpoint: string, on: boolean) =>
      call('PUT', apiPaths.notificationDevices(), { endpoint, on }, none),
    removeNotificationDevice: (endpoint: string) =>
      call('DELETE', apiPaths.notificationDevices(), { endpoint }, none),
    /** Sends a notification everywhere the person receives them, and says which places took it. */
    testNotifications: () =>
      call<{
        tested: {
          readonly channel: NotificationSettings['targets'][number]['channel']
          readonly place: string
          readonly taken: boolean
        }[]
      }>('POST', apiPaths.notificationsTest(), {}),
    /** The notifications sent to the person that still wait for them, by their identifiers. */
    waitingNotifications: () => call<{ waiting: string[] }>('GET', apiPaths.notificationsWaiting()),
    /** What may go ahead without asking, as set at one level and above it (ADR 0084). */
    permissions: (at: PermissionLevelAt) =>
      call<PermissionsView>('GET', apiPaths.permissionsAt(at)),
    /** Sets one answer of the level, or leaves it to the one above. */
    setPermission: (at: PermissionLevelAt, body: PermissionBody) =>
      call<PermissionsView>('PUT', apiPaths.permissionsAt(at), body),
    /** What the agent's person may give it of each kind (ADR 0040). */
    agentResources: (agentId: string) =>
      call<AgentResourcesView>('GET', apiPaths.agentResources(agentId)),

    // Models (ADR 0022)
    /**
     * The models the person's access reaches, then the instance's, then the Test provider's, with
     * what the model picker shows of each; with `organizationId`, the access of an organization
     * the person spends for.
     */
    /** `room`: a Wicamarade or a question, whose bank says which models answer when one pays. */
    models: (organizationId?: string, room?: string) =>
      call<ModelsView>('GET', apiPaths.models(organizationId, room)),
    /** The models the instance offers everyone, for its administrators. */
    everyonesModels: () => call<ModelsView>('GET', apiPaths.everyonesModels()),
    /**
     * Every provider of models, with how the person, an organization or the instance reaches it,
     * and the notice to show wherever someone connects one.
     */
    modelAccess: (owner?: ModelAccessOwner) =>
      call<ModelAccessView>('GET', apiPaths.modelAccess(owner)),
    /**
     * The model a level uses by default (ADR 0065): its own, the instance's, and what its
     * Wicamarades without a model of their own use.
     */
    defaultModel: (owner?: ModelAccessOwner) =>
      call<DefaultModelView>('GET', apiPaths.defaultModel(owner)),
    /** Sets the model a level uses by default, or none without `model`. */
    setDefaultModel: (body: DefaultModelBody, owner?: ModelAccessOwner) =>
      call<DefaultModelView>('PUT', apiPaths.defaultModel(owner), body),
    /** Connects a provider with an API key, which Wica keeps encrypted and never sends back. */
    connectModelKey: (provider: string, body: ModelKeyBody, owner?: ModelAccessOwner) =>
      call<ModelConnectedView>('PUT', apiPaths.modelKey(provider, owner), body),
    /** Forgets the key or the sign-in of a provider. */
    disconnectModel: (provider: string, owner?: ModelAccessOwner) =>
      call('DELETE', apiPaths.modelConnection(provider, owner), undefined, none),
    /**
     * Adds a model server (ADR 0049) once Wica listed its models, directly or through the machine
     * the body names; a server that does not answer is not added.
     */
    addModelServer: (body: ModelServerBody, owner?: ModelAccessOwner) =>
      call<ModelServerView>('POST', apiPaths.modelServers(owner), body),
    /** Forgets a model server and its key. */
    removeModelServer: (serverId: string, owner?: ModelAccessOwner) =>
      call('DELETE', apiPaths.modelServer(serverId, owner), undefined, none),
    /**
     * Signs in to a provider, such as a subscription: the events tell the person where to sign in
     * and what to paste back, which `answerModelSignIn` sends. Aborting `signal` ends the sign-in.
     */
    async signInModel(
      provider: string,
      owner?: ModelAccessOwner,
      signal?: AbortSignal,
    ): ClientResult<AsyncIterable<ModelSignInEvent>> {
      let response: Response
      try {
        response = await send(
          new Request(`${base}${apiPaths.modelSignIn(provider, owner)}`, {
            method: 'POST',
            headers: { accept: 'text/event-stream' },
            ...(signal ? { signal } : {}),
          }),
        )
      } catch (cause) {
        return fail({ _tag: 'NetworkFailed', cause })
      }
      if (response.ok) return ok(serverSentEvents<ModelSignInEvent>(response))
      return fail(await refusalOf(response))
    },
    /** Answers what a sign-in asked: the text, or the `id` of the chosen option. */
    answerModelSignIn: (signInId: string, answer: string) =>
      call('POST', apiPaths.modelSignInAnswer(signInId), { answer }, none),
    /**
     * How the sign-in whose state is `state` ended, for the page the provider sent the browser
     * back to; it needs no session. `UnknownSignIn` when no sign-in has this state any more.
     */
    modelSignInBack: (state: string) =>
      call<ModelSignInBack>('GET', apiPaths.modelSignInBack(state)),

    // Connectors
    /** The Connectors the person may use or manage. */
    connectors: () => call<{ connectors: ConnectorView[] }>('GET', apiPaths.connectors()),
    addConnector: (body: NewConnectorBody) =>
      call<ConnectorView>('POST', apiPaths.connectors(), body),
    updateConnector: (connectorId: string, body: ConnectorPatchBody) =>
      call<ConnectorView>('PATCH', apiPaths.connector(connectorId), body),
    removeConnector: (connectorId: string) =>
      call('DELETE', apiPaths.connector(connectorId), undefined, none),
    /**
     * The known servers a person connects with a sign-in and no address, and the suites of them
     * that connect with one sign-in. Only what works on this Wica is listed (ADR 0064).
     */
    connectorCatalog: () =>
      call<{ entries: CatalogEntryView[]; suites: CatalogSuiteView[] }>(
        'GET',
        apiPaths.connectorCatalog(),
      ),
    /** Adds an account to a Connector; answers the Connector with its accounts. */
    addConnectorAccount: (connectorId: string, body: NewConnectorAccountBody) =>
      call<ConnectorView>('POST', apiPaths.connectorAccounts(connectorId), body),
    updateConnectorAccount: (
      connectorId: string,
      accountId: string,
      body: ConnectorAccountPatchBody,
    ) => call<ConnectorView>('PATCH', apiPaths.connectorAccount(connectorId, accountId), body),
    /** Removes an account and forgets its credential; a Connector keeps one account at least. */
    removeConnectorAccount: (connectorId: string, accountId: string) =>
      call<ConnectorView>('DELETE', apiPaths.connectorAccount(connectorId, accountId)),
    /**
     * Starts the OAuth sign-in of an account: the person opens `url`, signs in there, and comes
     * back to Wica's settings.
     */
    signInConnector: (connectorId: string, accountId: string, suite?: true) =>
      call<{ url: string }>(
        'POST',
        apiPaths.connectorSignIn(connectorId, accountId),
        suite ? { suite } : {},
      ),
    setConnectorKey: (connectorId: string, accountId: string, body: ConnectorKeyBody) =>
      call<ConnectorView>('PUT', apiPaths.connectorKey(connectorId, accountId), body),
    /** Forgets the credential Wica holds for an account. */
    signOutConnector: (connectorId: string, accountId: string) =>
      call<ConnectorView>('DELETE', apiPaths.connectorCredential(connectorId, accountId)),

    // The account
    /** The person's account: their name, whether they administer the instance, their roles. */
    me: () => call<AccountView>('GET', apiPaths.me()),
    /**
     * Records that the person finished or skipped setup, so it does not show again; the date of
     * the first end stays.
     */
    endSetup: () => call<AccountView>('POST', apiPaths.setup(), {}),
    /**
     * Opens the conversation with the house crab. `organizationId`: the organization the person is
     * in, asked first for a model when they have none of their own.
     */
    openSetup: (organizationId?: string | null) =>
      call<SetupConversationView>(
        'POST',
        apiPaths.setupConversation(),
        organizationId ? { organizationId } : {},
      ),
    /** Opens the conversation in which the person makes a new agent by talking with it. */
    openNewAgent: (body: NewAgentConversationBody) =>
      call<LedConversationView>('POST', apiPaths.newAgentConversation(), body),
    /** What the person's files take, when this Wica limits it. */
    fileSpace: () => call<FileSpaceView>('GET', apiPaths.myFiles()),
    /** Keeps the theme the person chose, for every device. */
    setTheme: (theme: 'light' | 'dark' | 'system') =>
      call('PUT', apiPaths.theme(), { theme }, none),
    /** The person's choice of language, the language of this device, or both (ADR 0098). */
    setLanguage: (body: { readonly language?: LanguageChoice; readonly system?: Language }) =>
      call('PUT', apiPaths.language(), body, none),
    /** Keeps the size of the text the person chose, for every device. */
    setTextSize: (size: TextSize) => call('PUT', apiPaths.textSize(), { size }, none),
    /** The person's buttons, each of which sends a request of theirs. */
    buttons: () => call<ButtonsView>('GET', apiPaths.buttons()),
    /** Makes one that writes `text` in a conversation. */
    makeButton: (conversationId: string, body: { readonly text: string; readonly name?: string }) =>
      call<ButtonView>('POST', apiPaths.buttonsIn(conversationId), body),
    changeButton: (id: string, to: { readonly name?: string; readonly text?: string }) =>
      call<ButtonView>('PATCH', apiPaths.button(id), to),
    removeButton: (id: string) => call('DELETE', apiPaths.button(id), undefined, none),
    /** Renames the person; only from a browser session. */
    rename: (name: string) => call('PATCH', apiPaths.person(), { name }, none),
    /** The person's answers to the association's texts, on the official instance. */
    consentAnswers: () => call<{ answers: ConsentAnswerView[] }>('GET', apiPaths.myConsents()),
    /** Takes another username; the ones they had still lead to them. */
    changeUsername: (username: string) =>
      call<{ username: string }>('PUT', apiPaths.username(), { username }),
    /**
     * Deletes the account: erases everything the person owns, at once. Only within 5 minutes of a
     * sign-in; otherwise it fails with `SignInAgain`.
     */
    deleteAccount: () => call('DELETE', apiPaths.me(), undefined, none),
    /** Everything the account holds, as a ZIP file: `wica.json`, and the files it names. */
    exportData: () => call('GET', apiPaths.myExport(), undefined, (r) => r.blob()),
    /** The address of the same file, for a browser to download. */
    exportAddress: () => `${base}${apiPaths.myExport()}`,
    /** The person's API keys; only from a browser session. */
    apiKeys: () => call<{ keys: ApiKeyView[] }>('GET', apiPaths.apiKeys()),
    /** Creates an API key; its token is in this answer only, and Wica keeps only its hash. */
    createApiKey: (body: NewApiKeyBody) =>
      call<{ key: ApiKeyView; token: string }>('POST', apiPaths.apiKeys(), body),
    renameApiKey: (keyId: string, name: string) =>
      call('PATCH', apiPaths.apiKey(keyId), { name }, none),
    revokeApiKey: (keyId: string) => call('DELETE', apiPaths.apiKey(keyId), undefined, none),
    /** The programs connected to Wica that act for the person, signed in or with a key. */
    programs: () => call<{ programs: ProgramView[] }>('GET', apiPaths.programs()),
    /** Disconnects a program: it stops acting for the person at once. */
    disconnectProgram: (program: string) =>
      call('DELETE', apiPaths.program(program), undefined, none),

    // The shelf of a room (ADR 0073)

    /** Puts a new text on the shelf; the same `action` again gives the text it made. */
    newText: (
      room: string,
      text: {
        readonly name: string
        readonly text: string
        readonly folder?: string
        readonly action?: string
      },
    ) => call<SavedTextView>('POST', apiPaths.shelf(room), text),
    newFolder: (
      room: string,
      folder: { readonly name: string; readonly things?: readonly string[] },
    ) => call<ThingView>('POST', apiPaths.shelfFolders(room), folder),
    /** Puts things in a folder of their shelf, or out of any with `null`. */
    moveThings: (room: string, things: readonly string[], folder: string | null) =>
      call(
        'PUT',
        apiPaths.shelfFolders(room),
        { things, ...(folder === null ? {} : { folder }) },
        none,
      ),
    /** Keeps the page the call showed in the conversation. */
    keepPage: (conversationId: string, callId: string) =>
      call<ThingView>('POST', apiPaths.shelfPages(conversationId), { call: callId }),
    /** Keeps a file of the conversation. */
    keepFile: (conversationId: string, file: string) =>
      call<{ things: ThingView[] }>('POST', apiPaths.shelfFiles(conversationId), { file }),
    /** Says what the person has open of the shelf, so that a Wicamarade knows it. */
    openOnShelf: (room: string, thing: string | null) =>
      call('PUT', apiPaths.shelfOpen(room), thing === null ? {} : { thing }, none),
    /** The things of the shelf whose name or whole text holds these words. */
    findOnShelf: (room: string, words: string) =>
      call<{ things: ThingView[] }>(
        'GET',
        `${apiPaths.shelf(room)}?search=${encodeURIComponent(words)}`,
      ),
    thing: (id: string) => call<ThingContentView>('GET', apiPaths.thing(id)),
    renameThing: (id: string, name: string) => call('PATCH', apiPaths.thing(id), { name }, none),
    /** Erases it for good, a folder with what it holds. */
    eraseThing: (id: string) => call('DELETE', apiPaths.thing(id), undefined, none),
    /**
     * Saves a text the person wrote from `was`, with what others wrote meanwhile. `action` names
     * the save, so that one sent twice counts once.
     */
    saveText: (
      id: string,
      save: { readonly was: string; readonly text: string; readonly action: string },
    ) => call<SavedTextView>('PUT', apiPaths.thingText(id), save),
    textVersions: (id: string) =>
      call<{ versions: TextVersionView[] }>('GET', apiPaths.thingVersions(id)),
    textVersion: (id: string, version: number) =>
      call<ThingContentView>('GET', apiPaths.thingVersion(id, version)),
    bringBackText: (id: string, version: number) =>
      call<SavedTextView>('POST', apiPaths.thingVersion(id, version), {}),
    takeOffShelf: (id: string) => call('PUT', apiPaths.thingOff(id), {}, none),
    putBackOnShelf: (id: string) => call('DELETE', apiPaths.thingOff(id), undefined, none),
    /** Sends the Wicamarade what a page kept on the shelf says. */
    sendFromKeptPage: (id: string, message: { readonly text: string; readonly id: string }) =>
      call('POST', apiPaths.thingMessages(id), message, none),
    /** What is on the shelf of a room, kept current, what was taken off included. */
    shelf: (room: string): Collection<ThingView, string> =>
      collectionOf<ThingView>(
        shelfStream(room),
        '',
        (_key, value) => value as ThingView,
        (row) => row.id,
      ),

    // The files kept with conversations

    files: (conversationId: string) =>
      call<{ files: FileView[] }>('GET', apiPaths.files(conversationId)),
    /** The bytes of a file, whose type is the one Wica lets a browser read it as. */
    file: (fileId: string) => call('GET', apiPaths.file(fileId), undefined, (r) => r.blob()),
    /** The address of a file, for a browser to download it. */
    fileAddress: (fileId: string) => `${base}${apiPaths.file(fileId)}`,
    /** Keeps a file with the conversation. One sent again under the same `upload` is kept once. */
    addFile: (conversationId: string, name: string, file: Blob, upload?: string) =>
      call<FileView>(
        'POST',
        `${apiPaths.files(conversationId)}?name=${encodeURIComponent(name)}${upload === undefined ? '' : `&upload=${encodeURIComponent(upload)}`}`,
        file,
      ),
    removeFile: (fileId: string) => call('DELETE', apiPaths.file(fileId), undefined, none),

    // Skills
    /** The skills the person may use or manage: theirs, their organizations' and the instance's. */
    skills: () => call<{ skills: SkillView[] }>('GET', apiPaths.skills()),
    addSkill: (body: NewSkillBody) => call<SkillView>('POST', apiPaths.skills(), body),
    updateSkill: (skillId: string, body: SkillPatchBody) =>
      call<SkillView>('PATCH', apiPaths.skill(skillId), body),
    removeSkill: (skillId: string) => call('DELETE', apiPaths.skill(skillId), undefined, none),

    /** The association's texts to accept before going on, on the official instance only. */
    pendingConsents: () => call<{ texts: ConsentTextView[] }>('GET', apiPaths.consents()),
    acceptConsent: (consentId: string, body: ConsentBody) =>
      call('PUT', apiPaths.consent(consentId), body, none),

    /**
     * The administration (ADR 0020). The instance's admins list and create organizations and name
     * other admins; an organization's admins manage its members, and only its owners touch an
     * owner. Anyone else gets `Forbidden`.
     */
    organizations: () =>
      call<{ organizations: OrganizationView[] }>('GET', apiPaths.organizations()),
    createOrganization: (body: NewOrganizationBody) =>
      call<OrganizationView>('POST', apiPaths.organizations(), body),
    organization: (organizationId: string) =>
      call<OrganizationView & MembersView>('GET', apiPaths.organization(organizationId)),
    setMember: (organizationId: string, personId: string, role: RoleName) =>
      call('PUT', apiPaths.member(organizationId, personId), { role }, none),
    removeMember: (organizationId: string, personId: string) =>
      call('DELETE', apiPaths.member(organizationId, personId), undefined, none),
    /**
     * Adds the person whose confirmed email address it is; `UnknownPerson` when it is nobody's.
     */
    addMember: (organizationId: string, body: NewMemberBody) =>
      call<MemberView>('POST', apiPaths.members(organizationId), body),
    /** The accounts an organization's admins may add, by name. */
    organizationCandidates: (organizationId: string) =>
      call<{ candidates: CandidateView[] }>('GET', apiPaths.candidates(organizationId)),
    /** Leaves an organization; its last owner cannot. */
    leaveOrganization: (organizationId: string) =>
      call('DELETE', apiPaths.membership(organizationId), undefined, none),

    // Usage limits (ADR 0005, 0028): amounts in US dollars per month, or shares of the level above.
    /** The limits of an organization and its members, and what they spent this month. */
    organizationLimits: (organizationId: string) =>
      call<OrganizationLimitsView>('GET', apiPaths.organizationLimits(organizationId)),
    setOrganizationCap: (organizationId: string, cap: Cap | null) =>
      call('PUT', apiPaths.organizationCap(organizationId), { cap }, none),
    setMemberCap: (organizationId: string, personId: string, cap: Cap | null) =>
      call('PUT', apiPaths.memberCap(organizationId, personId), { cap }, none),
    /** What the keys of the person spent, or those of an organization or of this Wica. */
    spending: (asked: SpendingAsked = {}) => call<OwnSpendingView>('GET', apiPaths.spending(asked)),
    /** The credit left behind a key, where its provider tells it. */
    keyCredit: (provider: string, asked: Pick<SpendingAsked, 'organization' | 'instance'> = {}) =>
      call<KeyCreditView>('GET', apiPaths.keyCredit(provider, asked)),
    /** Says what a model costs on a key, or nothing any more with `null`. */
    setModelPrice: (
      model: string,
      prices: PricesView | null,
      asked: Pick<SpendingAsked, 'organization' | 'instance'> = {},
    ) =>
      call(
        'PUT',
        apiPaths.modelPrices(),
        {
          model,
          prices,
          ...(asked.organization === undefined ? {} : { organization: asked.organization }),
          ...(asked.instance ? { owner: 'instance' } : {}),
        },
        none,
      ),
    banks: () => call<BanksView>('GET', apiPaths.banks()),
    bank: (id: string) => call<BankPageView>('GET', apiPaths.bank(id)),
    makeBank: (bank: NewBankBody) => call<BankPageView>('POST', apiPaths.banks(), bank),
    changeBank: (
      id: string,
      change: { readonly name?: string; readonly perPerson?: number | null },
    ) => call<BankPageView>('PATCH', apiPaths.bank(id), change),
    creditBank: (id: string, amount: number) =>
      call<BankPageView>('POST', apiPaths.bankCredit(id), { amount }),
    /** Answers someone who waits for credit; with neither amount, they are told no. */
    answerCreditAsk: (
      id: string,
      personId: string,
      given: { readonly credit?: number; readonly more?: number },
    ) => call<BankPageView>('POST', apiPaths.creditAsk(id, personId), given),
    removeBank: (id: string) => call('DELETE', apiPaths.bank(id), undefined, none),
    payer: (roomId: string) => call<PayerView>('GET', apiPaths.payer(roomId)),
    choosePayer: (roomId: string, bank: string | null) =>
      call('PUT', apiPaths.payer(roomId), { bank }, none),
    /** The limits of this Wica and every account, and what they spent this month. */
    instanceLimits: () => call<InstanceLimitsView>('GET', apiPaths.instanceLimits()),
    setInstanceCap: (cap: Cap | null) => call('PUT', apiPaths.instanceCap(), { cap }, none),
    setPersonCap: (personId: string, cap: Cap | null) =>
      call('PUT', apiPaths.personCap(personId), { cap }, none),
    instanceAdmins: () => call<InstanceAdminsView>('GET', apiPaths.instanceAdmins()),
    /**
     * Makes the signed-in person an administrator of the instance with its setup token, which
     * works once (ADR 0040); `InvalidSetupToken` otherwise.
     */
    useSetupToken: (token: string) => call('POST', apiPaths.instanceSetup(), { token }, none),
    /** Deletes an account and everything it holds, as an administrator (ADR 0027, 0040). */
    deleteAccountOf: (personId: string) =>
      call('DELETE', apiPaths.account(personId), undefined, none),
    setInstanceAdmin: (personId: string, admin: boolean) =>
      call(admin ? 'PUT' : 'DELETE', apiPaths.instanceAdmin(personId), undefined, none),

    /** The accounts of the instance, for its admins. */
    accounts: () => call<{ accounts: AdminAccountView[] }>('GET', apiPaths.accounts()),
    /** Makes a link that lets a person in once, on an instance that sends no email. */
    /** Gives back the access an SSO this Wica no longer uses took from someone. */
    giveAccessBack: (personId: string) =>
      call('PUT', apiPaths.accountAccess(personId), undefined, none),
    makeSignInLink: (personId: string) =>
      call<SignInLinkView>('POST', apiPaths.accountLink(personId), {}),
    /** The settings of the instance, for its administrators (ADR 0080). Each change answers them. */
    instanceSettings: () => call<InstanceSettingsView>('GET', apiPaths.instanceSettings()),
    setInstanceModel: (body: InstanceModelBody) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('model'), body),
    removeInstanceModel: () =>
      call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('model')),
    offerProvider: (provider: string, offered: boolean) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('providers', provider), {
        offered,
      }),
    setProviderWay: (way: string, on: boolean) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('ways', way), { on }),
    setLinkedBilling: (body: NonNullable<InstanceSettingsView['linkedBilling']>) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('linked-billing'), body),
    removeLinkedBilling: () =>
      call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('linked-billing')),
    /** The client registered with a vendor of Connectors (ADR 0064). */
    setConnectorClient: (
      vendor: string,
      body: { readonly clientId: string; readonly clientSecret?: string },
    ) => call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('clients', vendor), body),
    removeConnectorClient: (vendor: string) =>
      call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('clients', vendor)),
    setEmail: (body: EmailBody) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('email'), body),
    removeEmail: () => call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('email')),
    sendTrialEmail: (to: string) =>
      call('POST', apiPaths.instanceSettings('email', 'trial'), { to }, none),
    /** Makes the token of the SSO's directory (SCIM), shown once; a former one stops working. */
    makeScimToken: () =>
      call<ScimTokenView>('POST', apiPaths.instanceSettings('scim', 'token'), {}),
    setScimGroups: (groups: readonly ScimGroupView[]) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('scim', 'groups'), { groups }),
    setScimClaim: (claim: string) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('scim', 'claim'), { claim }),
    removeScim: () => call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('scim')),
    setHistorySearch: (body: SearchBody) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('search'), body),
    removeHistorySearch: () =>
      call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('search')),
    setProxy: (body: ProxyBody) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('proxy'), body),
    /** The address Wica would see for this browser with another setting; nothing changes. */
    tryProxy: (body: ProxyBody) =>
      call<ProxyTrialView>('POST', apiPaths.instanceSettings('proxy', 'trial'), body),
    removeProxy: () => call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('proxy')),
    setServerLimits: (body: Partial<InstanceSettingsView['limits']>) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('limits'), body),
    /** Copies the files to an S3 service, then keeps them there. */
    setFilesService: (body: FilesServiceBody) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('files', 'service'), body),
    /** Copies the files back where Wica runs, then keeps them there. */
    keepFilesHere: () =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('files', 'here')),
    stopMovingFiles: () =>
      call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('files', 'move')),
    /** Changes place although `missing` files were found nowhere. */
    changePlaceWithout: (missing: number) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('files', 'without'), {
        missing,
      }),
    /** Forgets the place left, where `alone` files are that no other place has. */
    leaveFilesService: (alone: number) =>
      call<InstanceSettingsView>('DELETE', apiPaths.instanceSettings('files', 'left'), { alone }),
    /** Leaves the S3 service in use, which stopped for good, with the `lost` files only it holds. */
    giveUpFilesService: (lost: number) =>
      call<InstanceSettingsView>('PUT', apiPaths.instanceSettings('files', 'given-up'), { lost }),
    /** Tries a setting as it is saved. */
    checkInstanceSetting: (setting: CheckedSetting) =>
      call<SettingCheckView>('POST', apiPaths.instanceSettings('check', setting)),
    /** Who may create an account on the instance, and the invited addresses (ADR 0036). */
    signUp: () => call<SignUpView>('GET', apiPaths.signUp()),
    setSignUpMode: (mode: SignUpView['mode']) => call('PUT', apiPaths.signUp(), { mode }, none),
    /** Lets the address create an account once, on an instance that creates them on invitation. */
    invite: (email: string) => call('POST', apiPaths.invitations(), { email }, none),
    withdrawInvitation: (email: string) =>
      call('DELETE', apiPaths.invitation(email), undefined, none),
    /** Where the guest stands with the account they may ask for (ADR 0097). */
    ownAccountRequest: () => call<OwnAccountRequestView>('GET', apiPaths.ownAccountRequest()),
    askForAccount: (email: string) =>
      call<OwnAccountRequestView>('PUT', apiPaths.ownAccountRequest(), { email }),
    /** The guests who wait for an account, for the administrators. */
    accountRequests: () => call<AccountRequestsView>('GET', apiPaths.accountRequests()),
    answerAccountRequest: (email: string, answer: 'accept' | 'refuse') =>
      call('POST', apiPaths.accountRequest(email, answer), undefined, none),

    /** Reads a stream from a position over HTTP, for a client that follows no socket. */
    read: (name: string, after: number | null) =>
      call<StreamRead>('GET', `${apiPaths.stream(name)}${after === null ? '' : `?after=${after}`}`),

    /** A stream followed over its WebSocket, shared by everything in the client that reads it. */
    stream,

    /** The person's agents, kept current. */
    agents: (personId: string): Collection<AgentRow, string> =>
      collectionOf<AgentRow>(
        indexStream(personId),
        INDEX_AGENT_PREFIX,
        (_key, value) => value as AgentRow,
        (row) => row.id,
      ),

    /** The person's conversations without agent, kept current. */
    conversations: (personId: string): Collection<ConversationRow, string> =>
      collectionOf<ConversationRow>(
        indexStream(personId),
        INDEX_CONVERSATION_PREFIX,
        (_key, value) => value as ConversationRow,
        (row) => row.id,
      ),

    /** The person's channels, conversations of two agents included, kept current (ADR 0057). */
    channels: (personId: string): Collection<ChannelRow, string> =>
      collectionOf<ChannelRow>(
        indexStream(personId),
        INDEX_CHANNEL_PREFIX,
        (_key, value) => value as ChannelRow,
        (row) => row.id,
      ),

    /** Where the journals of the agents of the person's channels are, kept current (ADR 0057). */
    seats: (personId: string): Collection<SeatRow, string> =>
      collectionOf<SeatRow>(
        indexStream(personId),
        INDEX_SEAT_PREFIX,
        (_key, value) => value as SeatRow,
        (row) => row.id,
      ),

    /** What the person has seen of each journal, on whichever device, kept current (ADR 0075). */
    seen: (personId: string): Collection<SeenRow, string> =>
      collectionOf<SeenRow>(
        indexStream(personId),
        INDEX_SEEN_PREFIX,
        (_key, value) => value as SeenRow,
        (row) => row.journal,
      ),

    /** The timers that wait, of every agent of the person, kept current. */
    planned: (personId: string): Collection<TimerRow, string> =>
      collectionOf<TimerRow>(
        indexStream(personId),
        INDEX_TIMER_PREFIX,
        (_key, value) => value as TimerRow,
        (row) => `${row.conversationId}/${row.id}`,
      ),

    /** The sheets on the walls of the person's rooms (ADR 0102), kept current. */
    sheets: (personId: string): Collection<SheetRow, string> =>
      collectionOf<SheetRow>(
        indexStream(personId),
        INDEX_SHEET_PREFIX,
        (_key, value) => value as SheetRow,
        (row) => row.conversationId,
      ),

    /** The checks of every agent of the person (ADR 0076), kept current. */
    watching: (personId: string): Collection<CheckRow, string> =>
      collectionOf<CheckRow>(
        indexStream(personId),
        INDEX_CHECK_PREFIX,
        (_key, value) => value as CheckRow,
        (row) => `${row.conversationId}/${row.id}`,
      ),

    /**
     * The items of a journal of a conversation, kept current; order them by `seq`. Name the
     * journal by the `journal` of the conversation's view or index entry.
     */
    conversation: (journal: string): Collection<ItemRow, string> =>
      collectionOf<ItemRow>(
        conversationStream(journal),
        '',
        (key, value) => ({ ...(value as ConversationEntry), id: key }),
        (row) => row.id,
      ),

    /** The stream of a journal of a conversation, for its live text and its status. */
    conversationStream: (journal: string) => stream(conversationStream(journal)),
  }
}
