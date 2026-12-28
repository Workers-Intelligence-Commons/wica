// The live settings of the instance (ADR 0080). A setting is one record without its secrets, which
// are secrets of the instance (ADR 0013), each under a name the record holds. A new secret is
// written under a new name before the record that names it, so a change stopped half-way leaves the
// setting as it was. A secret that no master key opens any more is an empty text in the live setting,
// whose rest stays, until an administrator gives it again.

import { fail, ok } from '../result.ts'
import type { SecretRef, Secrets } from '../secrets/port.ts'
import {
  HERE,
  SETTINGS_KEPT_MS,
  type InstanceSettings,
  type SettingFailure,
  type SettingName,
  type Settings,
  type SettingStore,
  type StoredSetting,
} from './port.ts'

/** What applies until an administrator sets something. */
export const DEFAULT_SETTINGS: Settings = {
  model: null,
  providers: { off: [], ways: [] },
  linkedBilling: null,
  clients: {},
  email: null,
  search: null,
  limits: { dailyWakes: 100, guestDailyMessages: 20, fileMaxMb: 100 },
  files: {
    use: HERE,
    next: null,
    former: [],
    services: {},
    since: new Date(0).toISOString(),
    problem: null,
    missing: 0,
    without: false,
    marks: {},
    gaveUp: null,
    apart: {},
    left: [],
  },
  scim: null,
  sso: null,
  proxy: null,
}

const NAMES = Object.keys(DEFAULT_SETTINGS) as SettingName[]

/** The fields that hold a secret, wherever they are in a setting. */
const SECRET_FIELDS = new Set(['apiKey', 'clientSecret', 'password', 'secretAccessKey'])

/** What stands in a record for a secret: the name it is kept under. */
type Kept = { readonly secret: string }
const isKept = (value: unknown): value is Kept =>
  typeof value === 'object' && value !== null && typeof (value as Kept).secret === 'string'

/** `value` with each secret field replaced by what `each` gives for it and for where it is. */
async function withSecrets(
  value: unknown,
  each: (value: unknown, at: string) => Promise<unknown>,
  at = '',
): Promise<unknown> {
  if (typeof value !== 'object' || value === null) return value
  const entries = await Promise.all(
    Object.entries(value).map(async ([key, field]) => {
      const inside = `${at}/${key}`
      return [
        key,
        SECRET_FIELDS.has(key)
          ? await each(field, inside)
          : Array.isArray(field)
            ? field
            : await withSecrets(field, each, inside),
      ]
    }),
  )
  return Object.fromEntries(entries)
}

/** The names of the secrets a record holds. */
function namesIn(value: unknown): string[] {
  if (isKept(value)) return [value.secret]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(namesIn)
}

const unavailable = (cause: unknown) => ({ _tag: 'StorageUnavailable', cause }) as const

const refOf = (name: string): SecretRef => ({ owner: { kind: 'instance' }, name })

/** Ends a change whose secret could not be read or written. */
class Stopped extends Error {
  readonly failure: SettingFailure
  constructor(failure: SettingFailure) {
    super(failure._tag)
    this.failure = failure
  }
}

export function createInstanceSettings(options: {
  readonly store: SettingStore
  /** Absent, a setting with a secret is refused. */
  readonly secrets?: Pick<Secrets, 'write' | 'remove' | 'material'> | null
  readonly now: () => Date
  readonly newId?: () => string
  /** What applies here until an administrator sets something, where it is not what does elsewhere. */
  readonly defaults?: Partial<Settings>
}): InstanceSettings {
  const { store, secrets, now } = options
  const newId = options.newId ?? (() => crypto.randomUUID())
  const defaults: Settings = { ...DEFAULT_SETTINGS, ...options.defaults }
  let current = defaults
  /** The version each setting was opened at, so that a secret is decrypted once. */
  const versions = new Map<SettingName, string>()
  let readAt = Number.NEGATIVE_INFINITY
  let reading: Promise<boolean> | null = null
  /** How many changes were made here, so that a reading they overtook is dropped. */
  let changes = 0

  /** The secret a record names: an empty text when it cannot be read, with why when it may be later. */
  async function secretOf(
    name: string,
  ): Promise<{ readonly secret: string; readonly later?: SettingFailure }> {
    if (!secrets) return { secret: '' }
    const found = await secrets.material(refOf(name))
    if (found.ok) return { secret: found.value.kind === 'key' ? found.value.key : '' }
    const { failure } = found
    const lost = failure._tag === 'SecretNotFound' || failure._tag === 'SecretUnreadable'
    return { secret: '', ...(lost ? {} : { later: unavailable(failure) }) }
  }

  /** A setting with its secrets, each also under where it is, and why one may only be read later. */
  async function opened<N extends SettingName>(
    name: N,
    record: StoredSetting | undefined,
  ): Promise<{
    readonly value: Settings[N]
    readonly secrets: ReadonlyMap<string, { readonly secret: string; readonly kept: Kept }>
    readonly later: SettingFailure | null
  }> {
    const found = new Map<string, { secret: string; kept: Kept }>()
    if (record === undefined) return { value: defaults[name], secrets: found, later: null }
    let later: SettingFailure | null = null
    const value = await withSecrets(JSON.parse(record.value), async (kept, at) => {
      if (!isKept(kept)) return kept
      const { secret, later: why } = await secretOf(kept.secret)
      later = why ?? later
      found.set(at, { secret, kept })
      return secret
    })
    return { value: value as Settings[N], secrets: found, later }
  }

  function use<N extends SettingName>(name: N, value: Settings[N], version: string | null) {
    current = { ...current, [name]: value }
    if (version === null) versions.delete(name)
    else versions.set(name, version)
  }

  /** Reads the settings; whether they could be. */
  async function read(): Promise<boolean> {
    const before = changes
    const found = await store.all()
    if (!found.ok) {
      console.error('could not read the settings of the instance', found.failure)
      return false
    }
    const records = new Map(found.value.map((record) => [record.name, record]))
    for (const name of NAMES) {
      const record = records.get(name)
      if (versions.get(name) === record?.version) continue
      const { value, secrets: held, later } = await opened(name, record)
      if (record && [...held.values()].some(({ secret }) => secret === '')) {
        // It is lost, unless another server replaced it since the record was read.
        const again = await store.all()
        if (!again.ok) return false
        if (again.value.find((it) => it.name === name)?.version !== record.version) return true
      }
      if (changes !== before) return true
      if (later === null) use(name, value, record?.version ?? null)
      else {
        console.error(`could not read the secrets of the setting ${name}`, later)
        // Until they can be, what was read before stays; at a start, the rest of the setting is told.
        if (!versions.has(name)) current = { ...current, [name]: value }
      }
    }
    readAt = now().getTime()
    return true
  }

  /** Removes secrets no record names any more. */
  const forget = async (names: readonly string[]) => {
    for (const old of names) await secrets?.remove(refOf(old))
  }

  return {
    current: () => current,
    async refresh() {
      if (now().getTime() - readAt < SETTINGS_KEPT_MS) return
      reading ??= read().finally(() => (reading = null))
      await reading
    },
    async reload() {
      // A reading that began before may hold what a change made since has replaced.
      await reading
      reading ??= read().finally(() => (reading = null))
      return (await reading)
        ? ok(undefined)
        : fail({ _tag: 'StorageUnavailable', cause: 'the settings could not be read' })
    },
    async change(name, change) {
      const written: string[] = []
      try {
        const found = await store.all()
        if (!found.ok) return found
        const record = found.value.find((it) => it.name === name)
        const before = record === undefined ? null : (JSON.parse(record.value) as unknown)
        const was = await opened(name, record)
        if (was.later !== null) return fail(was.later)
        const next = change(was.value)
        if (next === undefined) {
          changes += 1
          use(name, was.value, record?.version ?? null)
          return ok(was.value)
        }
        const kept = await withSecrets(next, async (secret, at) => {
          if (secret === undefined) return undefined
          // One that stays keeps its name, so that one Wica cannot read is still there if it can again.
          const same = was.secrets.get(at)
          if (same?.secret === secret) return same.kept
          if (!secrets) throw new Stopped({ _tag: 'NoSecrets' })
          const as = `setting:${name}:${newId()}`
          written.push(as)
          const put = await secrets.write(refOf(as), { kind: 'key', key: String(secret) })
          if (!put.ok) throw new Stopped({ _tag: 'StorageUnavailable', cause: put.failure })
          return { secret: as } satisfies Kept
        })
        const version = newId()
        const put = await store.put(
          { name, value: JSON.stringify(kept), version },
          record?.version ?? null,
        )
        if (!put.ok || !put.value) {
          await forget(written)
          return put.ok ? fail({ _tag: 'SettingChanged' }) : put
        }
        changes += 1
        use(name, next, version)
        const still = new Set(namesIn(kept))
        await forget(namesIn(before).filter((it) => !still.has(it)))
        return ok(next)
      } catch (cause) {
        await forget(written)
        if (cause instanceof Stopped) return fail(cause.failure)
        throw cause
      }
    },
  } satisfies InstanceSettings
}
