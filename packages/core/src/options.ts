// What a composition root gives Wica: the adapters it chose and the options of its platform.

import type { Voice } from './voice/voice.ts'
import type { NoteStore } from './notes/port.ts'
import type { Files, FileStore } from './files/port.ts'
import type { SaidSearch } from './said/search.ts'
import type { Shelf } from './shelf/port.ts'
import type { UpgradeWebSocket } from 'hono/ws'
import type { Scripts } from './scripts/port.ts'
import type { Agents } from './agents/port.ts'
import type { StreamServer } from './api/port.ts'
import type { PeopleOptions } from './people.ts'
import type { SyncLog } from './sync/port.ts'
import type { AuthStores } from './auth/port.ts'
import type { AuthPages } from './auth/pages.ts'
import type { AuthMode } from './auth/routes.ts'
import type { ScimSetting } from './auth/port.ts'
import type { ConsentStore } from './consent/port.ts'
import type { HealthStore } from './health/port.ts'
import type { Consents } from './consent/port.ts'
import type { OrgStore } from './orgs/port.ts'
import type { AccessServicesOptions } from './authz/access-services.ts'
import type { AccessStore, Authorization } from './authz/port.ts'
import type { GrantStore } from './grants/port.ts'
import type { PermissionStore } from './permissions/port.ts'
import type { QuotaStore } from './quotas/port.ts'
import type { SpendingStore } from './spending/port.ts'
import type { BankStore } from './banks/port.ts'
import type { Payings } from './banks/paying.ts'
import type { Secrets, SecretStore } from './secrets/port.ts'
import type { ConnectorClients } from './connectors/catalog.ts'
import type { ConnectorMachines, ConnectorStore } from './connectors/port.ts'
import type { PageServicesOptions } from './connectors/pages.ts'
import type { SkillStore } from './skills/port.ts'
import type { SettingAdministration, SettingStore } from './settings/port.ts'
import type { ContactStore } from './contacts/port.ts'
import type { LinkStore } from './links/port.ts'
import type { ButtonStore } from './buttons/port.ts'
import type { GiftStore } from './gifts/port.ts'
import type { CallStore, Services } from './services/port.ts'
import type { ModelAccess, ModelAccessStore } from './models/port.ts'
import type { MachineStore } from './machines/port.ts'
import type { MachinesRoutesOptions } from './machines/routes.ts'

/** The adapters a composition root chooses, one for each port Wica uses. */
export type WicaPorts = {
  readonly health: HealthStore
  readonly auth: AuthStores
  readonly orgs: OrgStore
  /** Decides every action of Wica, on the roles and administrators `orgs` stores. */
  readonly authorization: Authorization
  /** Who each thing is shared with (ADR 0082). */
  readonly access: AccessStore
  /** The usernames, the contacts and who blocked whom (ADR 0085). */
  readonly contacts: ContactStore
  /** The links that open a room to whoever has one (ADR 0085). */
  readonly links: LinkStore
  /** The buttons of people, each of which sends a request of theirs (ADR 0100). */
  readonly buttons: ButtonStore
  /** The links that give a copy of a Wicamarade (ADR 0109). */
  readonly gifts: GiftStore
  /** What may go ahead without asking a person (ADR 0084). */
  readonly permissions: PermissionStore
  /** What each agent is given of what its person may use (ADR 0084). */
  readonly grants: GrantStore
  /** The calls of agents and programs to the services, with the person's answers (ADR 0056). */
  readonly calls: CallStore
  readonly quotas: QuotaStore
  /** What each call that is paid for cost (ADR 0088). */
  readonly spending: SpendingStore
  /** What others may spend through a key of someone (ADR 0089). */
  readonly banks: BankStore
  readonly consent: ConsentStore
  readonly secrets: SecretStore
  readonly machines: MachineStore
  readonly connectors: ConnectorStore
  /** The sign-ins to providers of models in progress, and the warnings given (ADR 0022). */
  readonly models: ModelAccessStore
  readonly skills: SkillStore
  /** The notes of agents, people, organizations and the instance (ADR 0058). */
  readonly notes: NoteStore
  /** What Wica knows of each file it keeps (ADR 0072). */
  readonly files: FileStore
  /** The settings of the instance (ADR 0080). */
  readonly settings: SettingStore
}

/** How Wica reaches the Connectors people add (ADR 0017). */
export type ConnectorsOptions = {
  /** Which server addresses people may connect; only `https:` ones when absent. */
  readonly allow?: (url: URL) => boolean
  /** Reaches the servers and their authorization servers; the global `fetch` when absent. */
  readonly fetch?: typeof fetch
  /** Reaches the servers of the Connectors behind a machine (ADR 0047); absent, none is. */
  readonly machines?: ConnectorMachines
  /** What the pages of Connectors need (ADR 0059); absent, Wica shows no such page. */
  readonly pages?: Pick<PageServicesOptions, 'connectors' | 'decide' | 'isPublic'>
  /**
   * The clients registered with the vendors whose services accept only one, by vendor, as an
   * administrator set them (ADR 0064), read again at each use. A service whose only sign-in needs a missing client is not
   * offered.
   */
  readonly clients?: () => ConnectorClients
}

/** What the machine endpoints need beyond storage: the platform's WebSocket and the suites. */
export type MachinesOptions = Omit<
  MachinesRoutesOptions,
  'store' | 'now' | 'authenticator' | 'entry'
>

export type WicaOptions = {
  readonly ports: WicaPorts
  /** How people prove who they are: a single-person instance, or the one way in it was given. */
  readonly auth: { readonly mode: AuthMode; readonly pages?: Partial<AuthPages> }
  /** Wica's clock. */
  readonly now: () => Date
  /** Absent, Wica serves no machine endpoint. */
  readonly machines?: MachinesOptions
  /**
   * Absent, Wica serves no agent endpoint: neither the agents' webhook addresses, nor the
   * public API under `/api`, nor the Wica MCP at `/mcp`.
   */
  readonly agents?: {
    readonly agents: Agents
    readonly newId: () => string
    /** Has a change of who a conversation is shared with hold at once (ADR 0082). */
    readonly accessChanged: (conversationId: string) => Promise<void>
    /** The files kept with the conversations (ADR 0072). */
    readonly files: Files
    /** What is kept on the shelf of each conversation (ADR 0073). */
    readonly shelf: Shelf
    /** The search in what was said (ADR 0099). */
    readonly said: SaidSearch
    /** The streams' log, which the API and the Wica MCP read. */
    readonly log: SyncLog
    /** Runs what an agent wrote apart from the rest of Wica; absent, no one searches the notes. */
    readonly scripts?: Scripts | undefined
    /** Absent, the API serves streams over HTTP only. */
    readonly sockets?: {
      readonly server: StreamServer
      readonly upgradeWebSocket: UpgradeWebSocket
    }
    /** The models the agents call and the access people connect to them (ADR 0022). */
    readonly models: ModelAccess
    /** What writes down what a person says, and says what an agent wrote (ADR 0103). */
    readonly voice: Voice
    /** Which bank pays for what (ADR 0089). */
    readonly paying: Payings
    /** Tells people, wherever they are, that what they have changed. */
    readonly tell: (people: readonly string[]) => Promise<void>
    /** What this Wica pays by itself is paid by its one person (ADR 0088). */
    readonly alone: boolean
  }
  /**
   * Where each person's agents live when they live apart from this server, which then authenticates
   * the agent endpoints' requests and forwards them there. Used only without `agents`.
   */
  readonly people?: PeopleOptions
  /** Finds a room or a folder that lives with another person's agents, apart from these (ADR 0082). */
  readonly sharedElsewhere?: AccessServicesOptions['thingOf']
  /**
   * Erases the conversations of a person whose agents may live apart from this server's, as when an
   * administrator deletes their account; those of `agents` when absent.
   */
  readonly eraseConversations?: Agents['eraseOwner']
  /**
   * Reads the settings of the instance again when they are older than a few seconds (ADR 0080), as
   * each request starts; absent, nothing here depends on them.
   */
  readonly refreshed?: () => Promise<void>
  /** What the administrators set about the directory of the SSO (ADR 0081), read at each request. */
  readonly scim?: () => ScimSetting | null
  /** Lets the administrators change the settings of the instance (ADR 0080). */
  readonly administration?: SettingAdministration
  /** The people's secrets, which the API writes and lists; absent, the API offers none. */
  readonly secrets?: Secrets
  /** The consents of an official instance; absent, Wica asks for none. */
  readonly consents?: Consents
  /**
   * Origins besides Wica's own whose pages may act with a person's cookie, such as the
   * interface's development server.
   */
  readonly origins?: readonly string[]
  /**
   * The interface's public address, its origin and base path, such as `https://wica.app/space`,
   * where Wica sends a browser to the interface's pages (ADR 0041); absent, the interface is at
   * the root of Wica's own origin.
   */
  readonly interfaceAddress?: string
  /**
   * Wica's own origin as its deployment configures it, or as the address its server is bound
   * on, such as `https://wica.app` or `http://127.0.0.1:3000`. A provider's sign-in sends the
   * browser back there, and ChatGPT's runs only when it is a loopback address (ADR 0050). Absent,
   * the origin the request names, which its `Host` header writes: a deployment people reach over
   * a network sets it.
   */
  readonly ownAddress?: (request: Request) => string
  /**
   * The network address a request came from, as the platform's proxy tells it, by which Wica counts
   * the tries and the guests of one place; absent, only what a try names counts.
   */
  readonly clientAddress?: (request: Request) => string | undefined
  /** How the API's Connector routes reach the servers, served with the agents. */
  readonly connectors?: ConnectorsOptions
  /** The services, when the agents already reach them; built from these options when absent. */
  readonly services?: Services
}
