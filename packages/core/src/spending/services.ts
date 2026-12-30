// What was spent, as services (ADR 0056, 0088): each person reads what their own keys spent, whoever
// runs an organization or this Wica what theirs did and for whom, and whoever a key belongs to says
// what a model costs when nobody else does. A conversation is never named to anyone but its owner.

import { type Say } from '../texts/port.ts'
import type {
  KeyCreditView,
  ModelAccessView,
  OwnSpendingView,
  SpendingLimitView,
} from '@workers-intelligence-commons/wica-client/api'
import type { PeopleStore } from '../auth/port.ts'
import { type Authorization, ownerResource, rightsOf } from '../authz/port.ts'
import { type Conversation, nameOfRoom } from '../agents/port.ts'
import type { BankLeft } from '../banks/port.ts'
import type { ModelPrices } from '../models/port.ts'
import { type OrgStore, ownerOf } from '../orgs/port.ts'
import { type Limit, monthOf, nextMonth, type QuotaPath, type Quotas } from '../quotas/port.ts'
import { ok, type Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import {
  chosenBy,
  idOf,
  type Input,
  isRecord,
  object,
  OWNER_INPUT,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import { dayText, periodOf } from './calendar.ts'
import { SEARCH_PROVIDER } from './embeddings.ts'
import { dollars, type Scope, type SpendingStore } from './port.ts'
import { reportOf } from './report.ts'

type Failed = { readonly _tag: string }

export type SpendingServicesOptions = {
  readonly authorization: Authorization
  readonly orgs: Pick<OrgStore, 'viewer' | 'organizations'>
  readonly people: Pick<PeopleStore, 'list' | 'get'>
  readonly store: Pick<SpendingStore, 'sums' | 'taken' | 'earlier'>
  readonly quotas: Pick<Quotas, 'limits'>
  /** The keys an owner has now, with the name of each provider. */
  readonly access: (owner: Owner) => Promise<Result<ModelAccessView, Failed>>
  /** The Wicamarades of the person, by their identifier. */
  readonly roomsOf: (personId: string) => Promise<Result<readonly Conversation[], Failed>>
  /** The banks others let the person spend from, with what is left for them. */
  readonly lentTo: (personId: string) => Promise<Result<readonly BankLeft[], Failed>>
  readonly setPrices: (
    owner: Owner,
    model: string,
    prices: ModelPrices | null,
  ) => Promise<Result<void, Failed>>
  readonly creditOf: (owner: Owner, provider: string) => Promise<Result<KeyCreditView, Failed>>
  /** What this Wica pays by itself is paid by its one person. */
  readonly alone: boolean
  readonly now: () => Date
}

const INSTANCE: Owner = { kind: 'instance' }
const unavailable = () => new Refusal('StorageUnavailable')

const PRICES = {
  type: ['object', 'null'],
  description:
    'What a million tokens cost, in US dollars: 0 for what costs nothing. cacheRead and cacheWrite are the price of input when left out. null forgets what was said.',
  properties: Object.fromEntries(
    ['input', 'output', 'cacheRead', 'cacheWrite'].map((it) => [it, { type: 'number' }]),
  ),
  required: ['input', 'output'],
  additionalProperties: false,
} as const

function pricesIn(value: unknown): ModelPrices | null | Refusal {
  if (value === null) return null
  const wrong = new Refusal('InvalidRequest', 'A price is a number of dollars, 0 or more.')
  if (!isRecord(value)) return wrong
  const { input, output, cacheRead = input, cacheWrite = input } = value
  const all = [input, output, cacheRead, cacheWrite]
  return all.every((it): it is number => typeof it === 'number' && Number.isFinite(it) && it >= 0)
    ? { input: all[0]!, output: all[1]!, cacheRead: all[2]!, cacheWrite: all[3]! }
    : wrong
}

const ownerIn = ({ person }: ServiceCall, { owner }: Input): Owner => {
  if (owner === 'instance') return INSTANCE
  if (!isRecord(owner)) return { kind: 'person', personId: person }
  if (owner.kind === 'organization') return ownerOf('organization', idOf(owner.id))
  return owner.kind === 'instance' ? INSTANCE : { kind: 'person', personId: person }
}

export function spendingServices(options: SpendingServicesOptions): readonly Service[] {
  const { store, orgs, quotas, now } = options
  const { deny } = rightsOf(options.authorization, orgs)

  /** The limits that hold for the person on the keys of others: what they may still spend there. */
  async function limitsOf(
    personId: string,
    organizationId: string | null,
  ): Promise<readonly SpendingLimitView[] | null> {
    const at = now()
    const since = monthOf(at)
    const payer: Owner =
      organizationId === null ? INSTANCE : { kind: 'organization', organizationId }
    const whole: QuotaPath =
      organizationId === null ? [] : [{ kind: 'organization', id: organizationId }]
    const [found, taken, named, banks] = await Promise.all([
      quotas.limits([whole, [...whole, { kind: 'person', id: personId }]]),
      store.taken(
        [
          { scope: { payer }, since },
          { scope: { payer, personId }, since },
        ],
        at,
      ),
      orgs.organizations(),
      organizationId === null ? options.lentTo(personId) : ok([]),
    ])
    if (!found.ok || !taken.ok || !named.ok || !banks.ok) return null
    const name =
      organizationId === null
        ? 'This Wica'
        : (named.value.find(({ id }) => id === organizationId)?.name ?? '')
    const view = (limit: Limit | undefined, i: number): SpendingLimitView[] => {
      // What everyone spent is said only where it says why the person can spend no more.
      const spent = dollars(taken.value[i]?.spent ?? 0)
      if (limit?.limit == null || (i === 0 && spent < limit.limit)) return []
      return [
        chosenBy(
          {
            kind: organizationId === null ? 'instance' : 'organization',
            id: organizationId,
            name,
            own: i === 1,
            spent,
            limit: limit.limit,
            again: nextMonth(at).toISOString(),
          },
          { owner: organizationId === null ? personId : null },
        ),
      ]
    }
    return [
      ...found.value.flatMap(view),
      ...banks.value.map(({ bank, own, spentByThem }): SpendingLimitView =>
        chosenBy(
          {
            kind: 'bank',
            id: bank.id,
            name: bank.name,
            own: true,
            spent: dollars(spentByThem),
            limit: dollars(spentByThem + own),
            again: null,
          },
          { owner: bank.personId },
        ),
      ),
    ]
  }

  return [
    {
      name: 'read_spending',
      kind: 'read',
      right: async (call, input) => {
        const { principal, person } = call
        const owner = ownerIn(call, input)
        return owner.kind === 'instance'
          ? deny(principal, 'instance.administer', { kind: 'instance' })
          : deny(principal, 'settings.manage', { kind: 'person', id: person })
      },
      description:
        "Read what was spent on models, in US dollars: this month in `spent`, and by key, model, Wicamarade and day for the days asked for, the month under way when none is. A subscription costs nothing more, and calls whose price nobody knows are counted in `unknown`, never as $0. With an organization, what its keys paid: everyone's for whoever sets its limits, and the person's own part for its members.",
      input: object({
        organization: text(
          'The organization whose keys paid; the person’s own keys when left out.',
        ),
        owner: {
          type: 'string',
          enum: ['person', 'instance'],
          description: 'instance: what this Wica itself paid, for its administrators.',
        },
        from: text('The first day, such as 2026-12-01.'),
        to: text('The last day; today when left out.'),
        zone: text('The time zone of the days, such as Europe/Paris; UTC when left out.'),
      }),
      async run(call, input) {
        const { person, principal } = call
        const period = periodOf(input, now())
        if (period instanceof Refusal) return period
        const organizationId =
          typeof input.organization === 'string' && input.organization !== ''
            ? input.organization
            : null
        let owner = ownerIn(call, input)
        let personId: string | undefined
        if (organizationId !== null) {
          owner = { kind: 'organization', organizationId }
          const viewer = await orgs.viewer(person)
          if (!viewer.ok) return unavailable()
          const all = await deny(principal, 'quota.set', {
            kind: 'organization',
            id: organizationId,
          })
          if (all !== null && !viewer.value.organizations.has(organizationId))
            return new Refusal('UnknownOrganization')
          if (all !== null) personId = person
        }
        const scopes: readonly Scope[] = [
          { payer: owner, ...(personId === undefined ? {} : { personId }) },
          ...(options.alone && owner.kind === 'person' ? [{ payer: INSTANCE }] : []),
        ]
        const at = now()
        const monthly = [period.month, new Date(at.getTime() + 1)]
        const [sums, month, earlier, access, rooms, limits] = await Promise.all([
          Promise.all(scopes.map((scope) => store.sums(scope, period.days, at))),
          Promise.all(scopes.map((scope) => store.sums(scope, monthly, at))),
          store.earlier(
            owner.kind === 'person'
              ? { personId: person }
              : { payer: owner, ...(personId === undefined ? {} : { personId }) },
          ),
          Promise.all(
            [owner, ...(owner.kind === 'instance' ? [] : [INSTANCE])].map(options.access),
          ),
          options.roomsOf(person),
          owner.kind === 'instance' ? [] : limitsOf(person, organizationId),
        ])
        if (!earlier.ok || !rooms.ok || limits === null) return unavailable()
        const rows = []
        for (const found of sums) {
          if (!found.ok) return unavailable()
          rows.push(...found.value)
        }
        let [spent, unknown] = [0, 0]
        for (const found of month) {
          if (!found.ok) return unavailable()
          for (const it of found.value) {
            spent += it.amount
            if (it.kind === 'unknown') unknown += it.calls
          }
        }
        const known = new Map([
          [SEARCH_PROVIDER, { name: 'Search by meaning', logo: null as string | null }],
          ['wica', { name: 'Wica', logo: null }],
        ])
        const connected: { provider: string; subscription: boolean }[] = []
        for (const [i, found] of access.entries()) {
          if (!found.ok) return unavailable()
          const { providers, servers, withdrawn } = found.value
          for (const it of withdrawn) known.set(it.id, it)
          for (const { id, name, logo } of providers) known.set(id, { name, logo })
          const of = i === 0 && owner.kind === 'person' ? owner.personId : null
          for (const { id, name } of servers)
            known.set(id, chosenBy({ name, logo: null }, { owner: of }))
          // A member is not told which keys the organization has: only those that paid for them.
          if (i > 0 || personId !== undefined) continue
          for (const { id, connection, signIn, apiKey } of providers)
            if (connection !== null && connection.kind !== 'always')
              connected.push({
                provider: id,
                subscription:
                  connection.kind === 'sign-in'
                    ? signIn?.subscription === true
                    : apiKey?.subscription === true,
              })
          for (const { id } of servers) connected.push({ provider: id, subscription: false })
        }
        const named = new Map<string, string>()
        const ids = new Set(rows.flatMap((row) => (row.personId === null ? [] : [row.personId])))
        // The people who came by a link are in no list of accounts.
        for (const id of ids) {
          const found = await options.people.get(id)
          if (!found.ok) return unavailable()
          if (found.value?.name) named.set(id, found.value.name)
        }
        const roomNames = new Map(rooms.value.map((room) => [room.id, nameOfRoom(room)]))
        return {
          since: period.month.toISOString(),
          spent: dollars(spent),
          unknown,
          from: dayText(period.first),
          to: dayText(period.last),
          keys: reportOf(rows, {
            first: period.first,
            reader: owner.kind === 'person' || personId !== undefined ? person : null,
            connected,
            names: {
              provider: (id) => ({ id, ...(known.get(id) ?? { name: id, logo: null }) }),
              rooms: new Map(rooms.value.map(({ id, title }) => [id, title])),
              people: named,
            },
          }).map((key) => ({
            ...key,
            uses: key.uses.map((use) => {
              const whose = roomNames.get(use.id)
              return whose === undefined ? use : chosenBy(use, whose)
            }),
            people: key.people.map((one) => chosenBy(one, { owner: one.id })),
          })),
          earlier: earlier.value,
          limits,
        } satisfies OwnSpendingView
      },
    },
    {
      name: 'read_key_credit',
      kind: 'read',
      right: (call, input) =>
        deny(call.principal, 'model.manage', ownerResource(ownerIn(call, input))),
      description:
        'Read the credit left behind one key of the person, of an organization or of this Wica, in US dollars, where its provider tells it; null where it does not.',
      input: object(
        { provider: text('The provider, from list_model_access.'), owner: OWNER_INPUT },
        ['provider'],
      ),
      async run(call, input) {
        const found = await options.creditOf(ownerIn(call, input), idOf(input.provider))
        return found.ok ? found.value : unavailable()
      },
    },
    {
      name: 'set_model_price',
      kind: 'permission',
      right: (call, input) =>
        deny(call.principal, 'model.manage', ownerResource(ownerIn(call, input))),
      description:
        'Say what a model costs on a key of the person, of an organization or of this Wica, when Wica does not know it or is wrong. It holds for the calls to come: those already made stay as they were counted.',
      input: object(
        {
          model: text('The model, as <provider>/<model>.'),
          prices: PRICES,
          owner: OWNER_INPUT,
        },
        ['model', 'prices'],
      ),
      async says(call, input) {
        const prices = pricesIn(input.prices)
        if (prices instanceof Refusal) return prices
        const model = quoted(idOf(input.model))
        const owner = ownerIn(call, input)
        const named = await orgs.organizations()
        if (!named.ok) return unavailable()
        const keysIn = (say: Say) =>
          owner.kind === 'person'
            ? say('agreements', 'yourKeys')
            : owner.kind === 'instance'
              ? say('agreements', 'wicaKeys')
              : say('agreements', 'keysOf', {
                  name: quoted(
                    named.value.find(({ id }) => id === owner.organizationId)?.name ??
                      owner.organizationId,
                  ),
                })
        if (prices === null)
          return (say) => say('agreements', 'forgetPrice', { model, keys: keysIn(say) })
        return (say, language) => {
          // Every digit of a price counts, however small it is.
          const each = (price: number) =>
            language === 'fr' ? String(price).replace('.', ',') : String(price)
          return say('agreements', 'countPrice', {
            model,
            keys: keysIn(say),
            read: each(prices.input),
            output: each(prices.output),
            cacheRead: each(prices.cacheRead),
            cacheWrite: each(prices.cacheWrite),
          })
        }
      },
      async run(call, input) {
        const model = idOf(input.model).trim()
        if (!/^[^/\s]+\/\S+$/u.test(model) || model.length > 400)
          return new Refusal('InvalidRequest', 'Name the model as <provider>/<model>.')
        const prices = pricesIn(input.prices)
        if (prices instanceof Refusal) return prices
        const set = await options.setPrices(ownerIn(call, input), model, prices)
        return set.ok ? null : unavailable()
      },
    },
  ]
}
