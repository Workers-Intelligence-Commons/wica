// The settings of the instance turned into the adapters they choose (ADR 0080), the same on every
// platform. Each adapter is built when its setting is first used, and again only once the setting
// changed, so a change applies to the next use without a restart.

import type { Embeddings } from '../agents/port.ts'
import { countedEmbeddings } from '../spending/embeddings.ts'
import type { Ledger } from '../spending/meter.ts'
import type { SpentFor } from '../spending/port.ts'
import { openAiEmbeddings } from '../agents/adapters/openai-embeddings/embeddings.ts'
import {
  CLIENT_VENDORS,
  CONNECTOR_CATALOG,
  CONNECTOR_SUITES,
  type ConnectorClients,
  suiteOf,
} from '../connectors/catalog.ts'
import type { EmailSender } from '../email/port.ts'
import { s3Objects } from '../files/adapters/s3/store.ts'
import { checkObjects } from '../files/files.ts'
import { createFileMoves, type FileMoves } from '../files/moving.ts'
import type { FileStore, ObjectStore, Places } from '../files/port.ts'
import { holds, leaveWitness } from '../files/proof.ts'
import type { LinkedBillingApp } from '../models/adapters/linked-billing/sign-in.ts'
import type { InstanceModel, OfferedProvider } from '../models/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { sameAddress } from '../settings/places.ts'
import {
  type EmailSetting,
  HERE,
  type InstanceSettings,
  type LinkedBillingSetting,
  type NotWorking,
  type PlaceProof,
  PROVIDER_WAYS,
  type SearchSetting,
  type S3Setting,
  type SettingAdministration,
  type Settings,
  type Trial,
} from '../settings/port.ts'
import { defaultModel } from './models.ts'
import { everyProvider, offeredProviders, WAY_CONDITIONS } from './providers.ts'
import { sentence } from '../told.ts'

/** What a composition root gives the settings to choose from. */
export type InstancePlatform = {
  /** Where Wica runs keeps the files while no S3 service does (ADR 0072). */
  readonly here: ObjectStore
  /**
   * Whether several people share this Wica: a Wica of one person offers only the settings that
   * make sense for them.
   */
  readonly several: boolean
  /** How emails leave this platform; absent, it sends none. */
  readonly email?: {
    readonly kind: 'smtp' | 'platform'
    readonly sender: (setting: EmailSetting) => EmailSender
  }
  /** The official instance's app for linked billing, from its registration (ADR 0015, 0050). */
  readonly linkedBilling?: (setting: LinkedBillingSetting) => LinkedBillingApp
  /** A model the composition root brings, such as a demonstration's, used while none is set. */
  readonly model?: InstanceModel
  /** How many files one step of a change of place handles; all of them when absent. */
  readonly movedAtOnce?: number
  /** The name of this server, where each one may reach other places under the same name. */
  readonly server?: string
  /** Who sent a request, where a proxy that Wica does not know may stand in front of it. */
  readonly visitors?: NonNullable<SettingAdministration['visitors']>
  /** How long a service that is tried may stay silent. */
  readonly trialMs?: number
}

/** The adapters the settings choose now. */
export type LiveInstance = {
  readonly model: () => InstanceModel | null
  readonly providers: () => readonly OfferedProvider[]
  /** Those of a Wica that offers all of them, left out or not. */
  readonly knownProviders: () => readonly OfferedProvider[]
  readonly clients: () => ConnectorClients
  readonly email: () => EmailSender | null
  /** What turns texts into vectors now, counted for whoever they are searched for. */
  readonly embeddings: (spentFor: SpentForNow) => Embeddings | null
  readonly places: Places
  readonly moves: FileMoves
  readonly administration: SettingAdministration
}

/** `make` of a value, made again only once the value is another one. */
function kept<A, B>(make: (value: A) => B): (value: A) => B {
  let last: { readonly value: A; readonly made: B } | null = null
  return (value) => {
    if (last === null || last.value !== value) last = { value, made: make(value) }
    return last.made
  }
}

type SpentForNow = Parameters<typeof countedEmbeddings>[2]['spentFor']

/** What a service that is tried is counted for: nobody's work. */
const TRIED: SpentFor = {
  personId: null,
  askedBy: null,
  roomId: null,
  budgetId: null,
  usedFor: 'trial',
}

const TRIAL_MS = 10_000

const VENDOR_NAMES: Readonly<Record<string, string>> = {
  google: 'Google',
  github: 'GitHub',
  asana: 'Asana',
}

/** What the client of each vendor opens: a suite by its name, or a Connector by its own. */
const vendors = CLIENT_VENDORS.map((id) => {
  const entries = CONNECTOR_CATALOG.filter((entry) => entry.registered?.vendor === id)
  const suites = CONNECTOR_SUITES.filter((suite) =>
    entries.some((entry) => suiteOf(entry.id) === suite),
  )
  const alone = entries.filter((entry) => suiteOf(entry.id) === undefined)
  return {
    id,
    name: VENDOR_NAMES[id] ?? id,
    opens: [...suites, ...alone].map(({ name }) => name),
  }
})

const placeName = (service: S3Setting | null | undefined) =>
  service ? `The bucket ${service.bucket}` : 'The folder where this Wica runs'

const needsKey = async () =>
  fail({ _tag: 'StorageUnavailable', cause: 'NeedsSecretAgain' } as const)

/** A bucket, or the store that says its secret key is needed again (ADR 0080). */
const bucketOf = (service: S3Setting, answerMs?: number): ObjectStore => {
  if (service.secretAccessKey !== '')
    return s3Objects({ ...service, ...(answerMs === undefined ? {} : { answerMs }) })
  return { put: needsKey, get: needsKey, remove: needsKey }
}

/** Tries what `work` does, which ends with the reason it failed, if it did. */
const tried = async (
  what: string,
  work: () => Promise<{ ok: true } | { ok: false; failure: { cause?: unknown } }>,
): Promise<Trial> => {
  const done = await work()
  return done.ok
    ? ok(undefined)
    : fail({ _tag: 'NotWorking', reason: sentence(what, done.failure.cause) })
}

export function liveInstance(options: {
  readonly settings: InstanceSettings
  readonly platform: InstancePlatform
  readonly records: FileStore
  readonly now: () => Date
  /** Reaches the providers' sign-ins. */
  readonly fetch: typeof fetch
  /** Counts what a search by meaning costs (ADR 0088). */
  readonly ledger: Ledger | null
  /** Keeps work going after a request answered. */
  readonly background: (work: Promise<unknown>) => void
}): LiveInstance {
  const { settings, platform, now, records } = options
  const current = () => settings.current()
  const trialMs = platform.trialMs ?? TRIAL_MS

  const modelOf = kept((setting: Settings['model']) =>
    setting ? defaultModel(setting) : (platform.model ?? null),
  )
  const senderOf = kept((setting: Settings['email']) =>
    setting && platform.email ? platform.email.sender(setting) : null,
  )
  const embeddingsOf = kept((setting: Settings['search']) =>
    setting ? openAiEmbeddings(setting) : null,
  )
  /** Counts what `base` costs, or gives nothing where nothing can count it. */
  const counted = (base: Embeddings | null, setting: SearchSetting, spentFor: SpentForNow) =>
    base === null || options.ledger === null
      ? null
      : countedEmbeddings(options.ledger, base, {
          model: setting.model,
          price: setting.price ?? null,
          spentFor,
        })
  // A client whose secret cannot be read any more signs nobody in, as one that is not set.
  const clientsOf = kept((clients: Settings['clients']) =>
    Object.fromEntries(Object.entries(clients).filter(([, client]) => client.clientSecret !== '')),
  )
  const billingOf = kept((setting: Settings['linkedBilling']) =>
    setting && platform.linkedBilling ? platform.linkedBilling(setting) : null,
  )
  const providersOf = kept((setting: Settings['providers']) =>
    kept((linkedBilling: LinkedBillingApp | null) =>
      offeredProviders({ setting, linkedBilling, fetch: options.fetch, now }),
    ),
  )
  const everyOne = everyProvider({
    setting: { off: [], ways: PROVIDER_WAYS },
    fetch: options.fetch,
    now,
  })
  const servicesOf = kept(
    (services: Settings['files']['services']) =>
      new Map(Object.entries(services).map(([place, service]) => [place, bucketOf(service)])),
  )
  const places: Places = {
    current: () => current().files.use,
    at: (place) =>
      place === HERE ? platform.here : (servicesOf(current().files.services).get(place) ?? null),
  }
  const moves = createFileMoves({
    records,
    places,
    settings,
    now,
    ...(platform.movedAtOnce === undefined ? {} : { atOnce: platform.movedAtOnce }),
    ...(platform.server === undefined ? {} : { server: platform.server }),
  })

  /** A place under trial, whose service answers soon or not at all. */
  const trialOf = (service: S3Setting | null | undefined): ObjectStore =>
    service ? bucketOf(service, trialMs) : platform.here

  /**
   * Tries `target`, then looks there for the mark of each place Wica uses or left: one that is there
   * tells the place, even when its former address no longer answers. Then it leaves a mark in
   * `target` and looks for it through each place in use. A place that does not answer proves
   * nothing, so nothing changes.
   */
  async function prove(target: S3Setting | null): Promise<Result<PlaceProof, NotWorking>> {
    const store = trialOf(target)
    const works = await tried(placeName(target), () => checkObjects(store))
    if (!works.ok) return works
    const { use, next, services, marks, left: behind } = current().files
    const used = next === null ? [use] : [use, next]
    const marked = async (mark: string | null | undefined) => {
      const seen = mark ? await holds(store, mark) : null
      return seen?.ok === true && seen.value
    }
    for (const place of used)
      if (await marked(marks[place])) return ok({ witness: null, same: place, returned: null })
    for (const { place, mark } of behind)
      if (await marked(mark)) return ok({ witness: mark, same: null, returned: place })
    const left = await leaveWitness(store)
    if (!left.ok) return not(sentence(placeName(target), left.failure.cause))
    const witness = left.value
    const withdrawn = async <A>(answer: A) => {
      await store.remove(witness)
      return answer
    }
    for (const place of used) {
      const known = services[place]
      const seen = await holds(trialOf(known), witness)
      const same = seen.ok
        ? seen.value
        : target !== null && known !== undefined && sameAddress(target, known)
      if (same) return withdrawn(ok({ witness: null, same: place, returned: null }))
      if (!seen.ok)
        return withdrawn(
          not(
            `${sentence(placeName(known), seen.failure.cause)} The files are there now, so Wica cannot tell whether this is the same place, nor copy them. Make it work first, or leave it if it is gone for good.`,
          ),
        )
    }
    return ok({ witness, same: null, returned: null })
  }

  return {
    model: () => modelOf(current().model),
    providers: () => providersOf(current().providers)(billingOf(current().linkedBilling)),
    knownProviders: () => everyOne,
    clients: () => clientsOf(current().clients),
    email: () => senderOf(current().email),
    embeddings: (spentFor) => {
      const setting = current().search
      const base = embeddingsOf(setting)
      return setting === null ? null : counted(base, setting, spentFor)
    },
    places,
    moves,
    administration: {
      settings,
      offers: {
        several: platform.several,
        email: platform.email?.kind ?? null,
        linkedBilling: platform.linkedBilling !== undefined,
      },
      visitors: platform.visitors ?? null,
      providers: everyOne.map(({ provider, logo }) => ({
        id: provider.id,
        name: provider.name,
        logo,
      })),
      ways: WAY_CONDITIONS,
      vendors,
      tries: {
        model: (setting) => tryModel(setting, trialMs),
        email: async (setting) =>
          tried(setting.smtp ? `The email server ${setting.smtp.host}` : 'The email service', () =>
            platform.email
              ? platform.email.sender(setting).check()
              : Promise.resolve({ ok: false, failure: { cause: 'this Wica sends no email' } }),
          ),
        search: (setting) =>
          tried(
            `The service at ${setting.baseUrl}`,
            () =>
              counted(
                openAiEmbeddings({
                  ...setting,
                  fetch: ((url: string, init: RequestInit) =>
                    fetch(url, {
                      ...init,
                      signal: AbortSignal.timeout(trialMs),
                    })) as unknown as typeof fetch,
                }),
                setting,
                async () => ok(TRIED),
              )?.embed(['Wica']) ??
              Promise.resolve({ ok: false, failure: { cause: 'nothing here can count it' } }),
          ),
        place(place) {
          const service = current().files.services[place]
          return tried(placeName(service), () => checkObjects(trialOf(service)))
        },
      },
      async sendTrial(to) {
        const setting = current().email
        const sender = senderOf(setting)
        if (setting === null || sender === null)
          return fail({ _tag: 'NotWorking', reason: 'This Wica sends no email yet.' })
        const sent = await sender.send({
          to,
          subject: 'A trial email from Wica',
          text: 'This email was sent from the settings of Wica to see that it arrives. It did, so there is nothing to do.',
        })
        if (sent.ok) return ok(undefined)
        return fail({
          _tag: 'NotWorking',
          reason:
            sent.failure._tag === 'InvalidRecipient'
              ? 'Give one email address, such as ada@example.org.'
              : sentence('The email server', sent.failure.cause),
        })
      },
      files: {
        async held(place) {
          const held = await records.held(place)
          return held.ok ? ok({ total: held.value.total, copied: held.value.whole }) : held
        },
        left: (place) => moves.left(place),
        prove,
        async withdraw(place, { witness, returned }) {
          if (witness !== null && returned === null) await trialOf(place).remove(witness)
        },
        counted: (place) => records.counted(place),
        follow: () => moves.follow(),
        look: () => moves.look(),
        move: () => options.background(moves.step()),
        leave: (without) => moves.leave(without),
      },
    },
  }
}

const not = (reason: string): { ok: false; failure: NotWorking } =>
  fail({ _tag: 'NotWorking', reason })

/**
 * Tries the instance's own model by listing the models of its server, which costs nothing. A
 * server that lists none, as some do not, is taken at its word.
 */
async function tryModel(setting: NonNullable<Settings['model']>, trialMs: number): Promise<Trial> {
  const what = `The model server at ${setting.baseUrl}`
  try {
    const response = await fetch(`${setting.baseUrl}/models`, {
      headers: setting.apiKey ? { authorization: `Bearer ${setting.apiKey}` } : {},
      signal: AbortSignal.timeout(trialMs),
    })
    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel()
      return not(
        setting.apiKey
          ? `${what} refuses this API key.`
          : `${what} asks for an API key. Give one, then save again.`,
      )
    }
    if (response.status >= 500) {
      await response.body?.cancel()
      return not(`${what} answers with the error ${response.status}. Try again once it works.`)
    }
    const body: unknown = await response.json().catch(() => null)
    const data = (body as { data?: unknown } | null)?.data
    const names = Array.isArray(data)
      ? data.flatMap((it: { id?: unknown } | null) => (typeof it?.id === 'string' ? [it.id] : []))
      : []
    if (!response.ok || names.length === 0 || names.includes(setting.model)) return ok(undefined)
    const some = names.slice(0, 5).join(', ')
    return not(
      `${what} has no model named ${setting.model}. It has ${some}${names.length > 5 ? ' and others' : ''}.`,
    )
  } catch (cause) {
    return not(sentence(what, cause))
  }
}
