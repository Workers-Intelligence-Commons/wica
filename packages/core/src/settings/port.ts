// The settings of the instance (ADR 0080), which its administrators change on the screen and which
// apply without a restart: the instance's own model, the providers offered, the clients registered
// for Connectors, email, search by meaning, limits, the directory of an SSO, the proxy in front of
// Wica, and where the files are kept.

import { type Language } from '@workers-intelligence-commons/wica-client/api'
import type { ScimSetting, SsoNote } from '../auth/port.ts'
import type { Result } from '../result.ts'

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** A setting as stored: its value as JSON text, without any secret. */
export type StoredSetting = {
  readonly name: string
  readonly value: string
  /** Changes at each write, so a reader sees that the value is another one. */
  readonly version: string
}

/** Where the settings are kept, one record for each. */
export interface SettingStore {
  all(): Promise<Result<readonly StoredSetting[], StorageUnavailable>>
  /**
   * Writes the setting under a new `version`, only while its version is still `expected`, `null`
   * for a setting that is not there yet. `false`, with nothing changed, when it is not: of two
   * changes at once, one is told.
   */
  put(setting: StoredSetting, expected: string | null): Promise<Result<boolean, StorageUnavailable>>
}

/** What a million tokens of each kind cost, in US dollars. */
export type Prices = {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
}

/** The instance's own model, served over the Open Responses API (ADR 0022). */
export type ModelSetting = {
  readonly baseUrl: string
  readonly model: string
  /** Absent, nobody said what it costs. */
  readonly prices?: Prices
  /** Sent as a bearer token; absent, requests carry no credential. */
  readonly apiKey?: string
}

/** The ways a provider opens only to a kind of application (ADR 0050). */
export const PROVIDER_WAYS = ['chatgpt-plan', 'opencode-go'] as const
export type ProviderWay = (typeof PROVIDER_WAYS)[number]

export type ProvidersSetting = {
  /** The providers this instance does not offer. */
  readonly off: readonly string[]
  /** The ways an administrator declared that this instance meets the condition of. */
  readonly ways: readonly ProviderWay[]
}

/** The official instance's registration for Anthropic's linked billing (ADR 0050). */
export type LinkedBillingSetting = {
  readonly clientId: string
  readonly federationRuleId: string
  readonly organizationId: string
  readonly serviceAccountId: string
  readonly workspaceId?: string
}

/** The client a vendor of Connectors issued, with its secret (ADR 0064), by vendor. */
export type ClientsSetting = Readonly<
  Record<string, { readonly clientId: string; readonly clientSecret: string }>
>

export const EMAIL_SECURITY = ['starttls', 'tls', 'none'] as const
export type EmailSecurity = (typeof EMAIL_SECURITY)[number]

/** How emails leave (ADR 0021): their address, and the SMTP server where the platform uses one. */
export type EmailSetting = {
  readonly from: string
  readonly smtp?: {
    readonly host: string
    readonly port: number
    readonly security: EmailSecurity
    readonly user?: string
    readonly password?: string
  }
}

/** The service that lets agents search their history by meaning (ADR 0014). */
export type SearchSetting = {
  readonly baseUrl: string
  readonly model: string
  /** What a million tokens cost, in US dollars; absent, nobody said. */
  readonly price?: number
  readonly apiKey?: string
}

export type LimitsSetting = {
  /** Wake-ups an agent may take a day when it has no limit of its own. */
  readonly dailyWakes: number
  /** Messages a guest may send a day (ADR 0040). */
  readonly guestDailyMessages: number
  /** The largest file kept, in megabytes. */
  readonly fileMaxMb: number
  /** What the files of one person may take together, in megabytes; absent, no limit (ADR 0110). */
  readonly personFilesMb?: number
}

/** A bucket of an S3 service. */
export type S3Setting = {
  readonly endpoint: string
  readonly bucket: string
  readonly region: string
  readonly accessKeyId: string
  readonly secretAccessKey: string
}

/** The place where Wica runs, which needs no setting (ADR 0080). */
export const HERE = 'here'

/**
 * Where the files are kept. A place has a name that each file records, so a file is always read
 * where its record says, whatever place is in use.
 */
export type FilesSetting = {
  /** The place new files go to: `HERE`, or one of `services`. */
  readonly use: string
  /** The place the files are being copied to before it is used; `null` when none is. */
  readonly next: string | null
  /** The places left, `HERE` included, until no file is there any more. */
  readonly former: readonly string[]
  /** The S3 services among those places. */
  readonly services: Readonly<Record<string, S3Setting>>
  /** When a place was last chosen or left, as an ISO 8601 date. */
  readonly since: string
  /** Why the last work on the files' places failed; `null` when it did not. */
  readonly problem: string | null
  /** How many files no server found whole in the place they are to be copied from. */
  readonly missing: number
  /** An administrator agreed to change place without the files that are missing. */
  readonly without: boolean
  /**
   * The key of a small object that is in each place, by place: a server that does not find it there
   * reaches another place under the same name. `HERE` has none until a server that sees the files
   * leaves it.
   */
  readonly marks: Readonly<Record<string, string>>
  /** Why Wica itself gave up the last change, told until the next one; `null` when it did not. */
  readonly gaveUp: string | null
  /** The servers that said they do not see the files of the place in use, by name. */
  readonly apart: Readonly<Record<string, ServerApart>>
  /** The services that were left although they had files, which a return to them finds again. */
  readonly left: readonly LeftService[]
}

/** What a server that does not see the files said. */
export type ServerApart = {
  readonly place: string
  /** Why it could not look, in a sentence; `null` when it looked and did not find them. */
  readonly problem: string | null
  /** When it last said so, as an ISO 8601 date. */
  readonly at: string
}

/** A service that stopped for good, without its secret key, which nothing uses any more. */
export type LeftService = Omit<S3Setting, 'secretAccessKey'> & {
  /** The name the records of its files still give. */
  readonly place: string
  /** The small object that tells it again, whatever its address is then. */
  readonly mark: string | null
}

/** A proxy in front of Wica, other than those it knows by itself, that says who sent each request. */
export type ProxySetting = {
  /** The header it writes the address of the visitor in, in lowercase. */
  readonly header: string
  /** Where that address is in the header, counted from its end: as many as proxies write in it. */
  readonly count: number
  /**
   * The addresses and ranges the proxy comes from. One on a private network needs none: Wica
   * believes no private address to be a visitor's anyway.
   */
  readonly from: readonly string[]
}

/** Who sent a request, as Wica sees it. */
export type Seen = {
  /** The address of the visitor; `null` when Wica cannot tell one from another. */
  readonly address: string | null
  /** What the request came through, when it was not the visitor themself; `null` when unknown. */
  readonly through: string | null
}

/** Every setting of the instance, with what applies where nobody set anything. */
export type Settings = {
  readonly model: ModelSetting | null
  readonly providers: ProvidersSetting
  readonly linkedBilling: LinkedBillingSetting | null
  readonly clients: ClientsSetting
  readonly email: EmailSetting | null
  readonly search: SearchSetting | null
  readonly limits: LimitsSetting
  readonly files: FilesSetting
  /** The directory of the SSO, which SCIM lets in (ADR 0081). */
  readonly scim: ScimSetting | null
  /** What this Wica saw of its SSO, which no administrator sets (ADR 0081). */
  readonly sso: SsoNote | null
  /** The proxy that says who sent each request (ADR 0081). */
  readonly proxy: ProxySetting | null
}
export type SettingName = keyof Settings

export type SettingFailure =
  | StorageUnavailable
  /** This Wica keeps no secret, and the setting has one. */
  | { readonly _tag: 'NoSecrets' }
  /** Someone else changed the setting meanwhile; nothing of this change was kept. */
  | { readonly _tag: 'SettingChanged' }

/** The settings as every part of Wica reads them while it runs. */
export interface InstanceSettings {
  /**
   * What was last read, which is never older than `refresh` allows. A secret that no master key
   * opens any more is an empty text: the setting stays, and needs that secret again.
   */
  current(): Settings
  /**
   * Reads the settings again when they were read more than a few seconds ago, so that a change made
   * in another process applies here soon. Called as each request, turn and timer starts. When the
   * storage does not answer, the last settings stay.
   */
  refresh(): Promise<void>
  /** Reads the settings now, for an administrator, who sees what was saved through any server. */
  reload(): Promise<Result<void, StorageUnavailable>>
  /**
   * Changes a setting from what the storage holds now, its secrets apart from the rest. It applies
   * here at once. `undefined` from `change` leaves everything as it is, and `null` removes a setting
   * that may be absent.
   */
  change<N extends SettingName>(
    name: N,
    change: (now: Settings[N]) => Settings[N] | undefined,
  ): Promise<Result<Settings[N], SettingFailure>>
}

// ---------------------------------------------------------------------------------------------
// What the administrators do with the settings

/** The setting does not work, told in a sentence for the administrator who gave it. */
export type NotWorking = { readonly _tag: 'NotWorking'; readonly reason: string }
export type Trial = Result<void, NotWorking>

/** A provider as the administrators see it. */
export type ProviderOffer = {
  readonly id: string
  readonly name: string
  readonly logo: string | null
}

/** A vendor whose Connectors need a client registered with it (ADR 0064). */
export type ClientVendor = {
  readonly id: string
  readonly name: string
  /** The Connectors its client opens. */
  readonly opens: readonly string[]
}

/** The files that only the place left has, and those that are still being sent there. */
export type FilesLeft = { readonly alone: number; readonly arriving: number }

/** What a trial of a place showed. */
export type PlaceProof = {
  /** The key of the object left there; `null` when the place is one Wica already uses. */
  readonly witness: string | null
  /** The name of the place it is, when Wica already uses it. */
  readonly same: string | null
  /** The name of the service it is, when Wica left it with files, which are then found again. */
  readonly returned: string | null
}

/** How far the copy of the files went. */
export type FilesHeld = { readonly total: number; readonly copied: number }

/**
 * The settings with what the platform makes of them: which ones it can use, how each is tried
 * before it is kept, and the work a change starts.
 */
export type SettingAdministration = {
  readonly settings: InstanceSettings
  /**
   * What this Wica can be set to. What a platform cannot do, or what makes no sense for a Wica of
   * one person, is refused and not shown.
   */
  readonly offers: {
    /** The instance's own model, its prices, a guest's messages and an S3 service. */
    readonly several: boolean
    /** Whether emails leave through an SMTP server, or through the platform's own service. */
    readonly email: 'smtp' | 'platform' | null
    readonly linkedBilling: boolean
  }
  /**
   * Who sent `request`, with the saved proxy or with `proxy`; `null` where the platform says it by
   * itself, and nothing is left to set.
   */
  readonly visitors: ((request: Request, proxy?: ProxySetting) => Promise<Seen>) | null
  readonly providers: readonly ProviderOffer[]
  readonly ways: Readonly<
    Record<ProviderWay, { readonly name: string; readonly condition: string }>
  >
  readonly vendors: readonly ClientVendor[]
  /** Tries a setting, with no effect that stays: no model of a provider is called, no email sent. */
  readonly tries: {
    model(setting: ModelSetting): Promise<Trial>
    email(setting: EmailSetting): Promise<Trial>
    search(setting: SearchSetting): Promise<Trial>
    /** Tries the place the files are in now. */
    place(place: string): Promise<Trial>
  }
  /** Sends one email through the saved setting. */
  sendTrial(to: string, language: Language): Promise<Trial>
  readonly files: {
    held(place: string): Promise<Result<FilesHeld, StorageUnavailable>>
    /** What the place left still holds alone. */
    left(place: string): Promise<Result<FilesLeft, StorageUnavailable>>
    /**
     * Tries a place, `null` for where Wica runs, and proves whether it is one Wica already keeps
     * files in, whatever its address. The small object it leaves there is the witness of a change.
     */
    prove(place: S3Setting | null): Promise<Result<PlaceProof, NotWorking>>
    /** Takes back the witness of a change that did not begin. */
    withdraw(place: S3Setting | null, proof: PlaceProof): Promise<void>
    /** The files only `place` has, and those that were lost with it. */
    counted(
      place: string,
    ): Promise<Result<{ readonly alone: number; readonly lost: number }, StorageUnavailable>>
    /** Has the records follow a service that was left, or one that is used again. */
    follow(): Promise<Result<void, StorageUnavailable>>
    /** Looks whether this server sees the files of the place in use, and says it when it does not. */
    look(): Promise<void>
    /** Goes on with the change of place, after the answer. */
    move(): void
    /**
     * Forgets the places left, with the copies that are still there. Refused, with how many, when
     * they hold alone another number of files than `without`, the one an administrator agreed to.
     */
    leave(
      without: number,
    ): Promise<
      Result<
        void,
        | StorageUnavailable
        | { readonly _tag: 'HeldAlone'; readonly count: number }
        | { readonly _tag: 'TooSoon' }
      >
    >
  }
}

/** The setting once the next place is the one in use, and the one before is to be emptied. */
export const switched = (setting: FilesSetting, next: string, at: Date): FilesSetting => ({
  ...setting,
  use: next,
  next: null,
  former: [...setting.former, setting.use],
  since: at.toISOString(),
  problem: null,
  without: false,
})

/** The setting once the change under way is given up: the place in use stays, the copies go. */
export const stopped = (setting: FilesSetting, at: Date): FilesSetting | undefined =>
  setting.next === null
    ? undefined
    : {
        ...setting,
        next: null,
        former: [...setting.former, setting.next],
        since: at.toISOString(),
        problem: null,
        missing: 0,
        without: false,
      }

/** How often a server that does not see the files says it again, and how long it is heard. */
export const APART_AGAIN_MS = 300_000
export const APART_HEARD_MS = 900_000

/** The servers that do not see the files of the place in use, as far as is known at `at`. */
export const serversApart = ({ use, apart }: FilesSetting, at: Date) =>
  Object.entries(apart).flatMap(([server, it]) =>
    it.place === use && at.getTime() - new Date(it.at).getTime() < APART_HEARD_MS
      ? [{ server, problem: it.problem }]
      : [],
  )

/** How long settings are used before they are read again, and so how late another process sees them. */
export const SETTINGS_KEPT_MS = 5_000
