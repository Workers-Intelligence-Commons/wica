// The live settings of the instance (ADR 0080). A setting is one record without its secrets, which
// are secrets of the instance (ADR 0013), each under a name the record holds. A new secret is
// written under a new name before the record that names it, so a change stopped half-way leaves the
// setting as it was.

import { fail, ok } from '../result.ts'
import type { SecretRef, Secrets } from '../secrets/port.ts'
import {
  HERE,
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
  },
}

/** How long settings are used before they are read again, and so how late another process sees them. */
export const SETTINGS_KEPT_MS = 5_000

const NAMES = Object.keys(DEFAULT_SETTINGS) as SettingName[]

/** The fields that hold a secret, wherever they are in a setting. */
const SECRET_FIELDS = new Set(['apiKey', 'clientSecret', 'password', 'secretAccessKey'])

/** What stands in a record for a secret: the name it is kept under. */
type Kept = { readonly secret: string }
const isKept = (value: unknown): value is Kept =>
  typeof value === 'object' && value !== null && typeof (value as Kept).secret === 'string'

/** `value` with each secret field replaced by what `each` gives for it. */
async function withSecrets(
  value: unknown,
  each: (value: unknown) => Promise<unknown>,
): Promise<unknown> {
  if (Array.isArray(value)) return Promise.all(value.map((item) => withSecrets(item, each)))
  if (typeof value !== 'object' || value === null) return value
  const entries = await Promise.all(
    Object.entries(value).map(async ([key, field]) => [
      key,
      SECRET_FIELDS.has(key) ? await each(field) : await withSecrets(field, each),
    ]),
  )
  return Object.fromEntries(entries)
}

/** The names of the secrets a record holds. */
function namesIn(value: unknown): string[] {
  if (isKept(value)) return [value.secret]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(namesIn)
}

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
  let reading: Promise<void> | null = null
  /** How many changes were made here, so that a reading they overtook is dropped. */
  let changes = 0

  async function secretOf(kept: unknown): Promise<unknown> {
    if (!isKept(kept)) return kept
    if (!secrets) throw new Stopped({ _tag: 'NoSecrets' })
    const found = await secrets.material(refOf(kept.secret))
    if (!found.ok) throw new Stopped({ _tag: 'StorageUnavailable', cause: found.failure })
    return found.value.kind === 'key' ? found.value.key : undefined
  }

  const opened = async <N extends SettingName>(
    name: N,
    record: StoredSetting | undefined,
  ): Promise<Settings[N]> =>
    record === undefined
      ? defaults[name]
      : ((await withSecrets(JSON.parse(record.value), secretOf)) as Settings[N])

  function use<N extends SettingName>(name: N, value: Settings[N], version: string | null) {
    current = { ...current, [name]: value }
    if (version === null) versions.delete(name)
    else versions.set(name, version)
  }

  async function read(): Promise<void> {
    const before = changes
    const found = await store.all()
    if (!found.ok) {
      console.error('could not read the settings of the instance', found.failure)
      return
    }
    const records = new Map(found.value.map((record) => [record.name, record]))
    for (const name of NAMES) {
      const record = records.get(name)
      if (versions.get(name) === record?.version) continue
      try {
        const value = await opened(name, record)
        if (changes !== before) return
        use(name, value, record?.version ?? null)
      } catch (cause) {
        // One setting that cannot be read leaves the others, and is tried again.
        console.error(`could not read the setting ${name}`, cause)
      }
    }
    readAt = now().getTime()
  }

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
    async change(name, change) {
      const written: string[] = []
      try {
        const found = await store.all()
        if (!found.ok) return found
        const record = found.value.find((it) => it.name === name)
        const before = record === undefined ? null : (JSON.parse(record.value) as unknown)
        const next = change(await opened(name, record))
        if (next === undefined) return ok(current[name])
        const kept = await withSecrets(next, async (secret) => {
          if (secret === undefined) return undefined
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
        await forget(namesIn(before))
        return ok(next)
      } catch (cause) {
        await forget(written)
        if (cause instanceof Stopped) return fail(cause.failure)
        throw cause
      }
    },
  } satisfies InstanceSettings
}
