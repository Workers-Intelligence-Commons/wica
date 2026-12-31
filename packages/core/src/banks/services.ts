// The banks as services (ADR 0056, 0089): the owner of a key says how much others may spend through
// it, sees who spent how much and adds credit in one click, and whoever has a bank has it pay for
// their own Wicamarades. A bank is money of its owner, so an agent only proposes to make one, to
// add credit or to raise a limit. No answer here holds a key.

import { type Language } from '@workers-intelligence-commons/wica-client/api'
import type {
  BankPageView,
  BanksView,
  BankView,
  CreditAskView,
  ModelAccessView,
  PayerView,
} from '@workers-intelligence-commons/wica-client/api'
import type { AccessStore, Rights } from '../authz/port.ts'
import type { Conversation } from '../agents/port.ts'
import type { Knowing } from '../contacts/port.ts'
import type { Result } from '../result.ts'
import {
  chosenBy,
  type Input,
  idOf,
  NOTHING,
  number,
  object,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import { dollars, nano } from '../spending/port.ts'
import { bankResource, type Payings } from './paying.ts'
import type { Bank, BankPerson, BankStore } from './port.ts'

const NAME_MAX = 80
/** The most one step puts in a bank, so that a slip of the keyboard is refused. */
const CREDIT_MAX = 10_000
const BANKS_MAX = 100
/** Under this part of its last credit, a bank no longer answers much: it is said to be empty. */
const LOW = 0.02

type Failed = { readonly _tag: string }

export type BankServicesOptions = {
  readonly store: BankStore
  readonly access: Pick<AccessStore, 'of' | 'sharedWith'>
  readonly rights: Rights
  readonly paying: Pick<Payings, 'lentTo' | 'bankOf'>
  readonly knows: Pick<Knowing, 'views'>
  /** The keys the person has now. */
  readonly keysOf: (personId: string) => Promise<Result<ModelAccessView, Failed>>
  /** The Wicamarade or the question a call names, once its caller manages it. */
  readonly managed: (call: ServiceCall, id: string) => Promise<Conversation | Refusal>
  /** Has work that stopped for want of credit go on. */
  readonly goOn: (roomId: string) => Promise<unknown>
  /** Tells the people named that what they have changed. */
  readonly tell: (people: readonly string[]) => Promise<void>
  readonly now: () => Date
  readonly newId: () => string
}

const unavailable = () => new Refusal('StorageUnavailable')
const money = (amount: number, language: Language) => {
  const digits = { minimumFractionDigits: amount % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 }
  return language === 'fr'
    ? `${amount.toLocaleString('fr-FR', digits)}\u00a0$`
    : `$${amount.toLocaleString('en-US', digits)}`
}

/** An amount of dollars a person gives, in billionths of a dollar; a refusal for anything else. */
function amountIn(value: unknown, zero = false): number | Refusal {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    (zero ? value >= 0 : value >= 0.01) &&
    value <= CREDIT_MAX
    ? nano(value)
    : new Refusal(
        'InvalidRequest',
        `Give an amount in dollars, from ${zero ? '$0' : '$0.01'} to $10,000.`,
      )
}

const BANK = text('The bank, from list_banks.')

type Keys = BanksView['keys']
/** The API keys of the person a bank can be on: never a subscription. */
const bankable = (found: ModelAccessView): Keys =>
  found.providers
    .filter(({ connection, apiKey, signIn }) =>
      connection?.kind === 'key'
        ? apiKey?.subscription !== true
        : connection?.kind === 'sign-in' && signIn?.key === true,
    )
    .map(({ id, name, logo }) => ({ id, name, logo }))

const providerOf = (found: ModelAccessView, id: string) => {
  const known = [...found.providers, ...found.withdrawn].find((it) => it.id === id)
  return { id, name: known?.name ?? id, logo: known?.logo ?? null }
}

/** What would let someone who waits go on: credit in the bank, or more for them alone. */
function askOf(bank: Bank, left: number, { personId, spent, extra, askedAt }: BankPerson) {
  if (personId === null || askedAt === null) return []
  const { perPerson, step } = bank
  // What stops them is their own part when it is less than what the bank has.
  const more = perPerson !== null && perPerson + extra - spent < left ? perPerson : 0
  return [
    {
      person: personId,
      since: askedAt.toISOString(),
      credit: dollars(more === 0 || left < more ? step : 0),
      more: dollars(more),
    } satisfies CreditAskView,
  ]
}

export function bankServices(options: BankServicesOptions): readonly Service[] {
  const { store, rights, access, knows, now } = options

  async function viewOf(
    bank: Bank,
    keys: ModelAccessView,
  ): Promise<{ readonly view: BankView; readonly people: readonly BankPerson[] } | null> {
    const [found, people] = await Promise.all([
      store.left(bank.id, null, now()),
      store.people(bank.id, now()),
    ])
    if (!found.ok || !people.ok || found.value === null) return null
    const { left, held } = found.value
    return {
      people: people.value,
      view: {
        id: bank.id,
        name: bank.name,
        provider: providerOf(keys, bank.provider),
        works: bankable(keys).some(({ id }) => id === bank.provider),
        amount: dollars(bank.amount),
        spent: dollars(people.value.reduce((sum, it) => sum + it.spent, 0)),
        left: dollars(left),
        held: dollars(held),
        perPerson: bank.perPerson === null ? null : dollars(bank.perPerson),
        step: dollars(bank.step),
        since: bank.createdAt.toISOString(),
        asks: people.value
          .flatMap((it) => askOf(bank, left, it))
          .toSorted((a, b) => (a.since < b.since ? -1 : 1)),
      },
    }
  }

  /** A bank the call names, once its caller may settle it: any other one looks unknown. */
  async function named({ principal }: ServiceCall, input: Input): Promise<Bank | Refusal> {
    const found = await store.get(idOf(input.bank))
    if (!found.ok) return unavailable()
    if (found.value === null) return new Refusal('UnknownBank')
    const may = await rights.may(principal, 'bank.manage', bankResource(found.value))
    if (may === null) return unavailable()
    return may ? found.value : new Refusal('UnknownBank')
  }
  const manages = async (call: ServiceCall, input: Input) => {
    const found = await named(call, input)
    return found instanceof Refusal ? found : null
  }

  /** Whoever a room belongs to pays for it, so nobody else learns or chooses what does. */
  const paidByCaller = async (call: ServiceCall, input: Input) => {
    const found = await options.managed(call, idOf(input.room))
    if (found instanceof Refusal) return found
    return found.owner === call.person ? null : new Refusal('Forbidden')
  }

  /** Those who had the bank, as they are told of what changes. */
  const having = async (bank: Bank): Promise<readonly string[]> => {
    const [given, people] = await Promise.all([
      access.of('bank', bank.id),
      store.people(bank.id, now()),
    ])
    return [
      ...new Set([
        bank.personId,
        ...(given.ok
          ? given.value.flatMap(({ to }) => (to.kind === 'person' ? [to.personId] : []))
          : []),
        ...(people.ok ? people.value.flatMap(({ personId }) => personId ?? []) : []),
      ]),
    ]
  }

  /** Has go on whoever waited for credit and has some now. */
  async function goOn(bank: Bank): Promise<void> {
    const waiting = await store.asking(bank.personId)
    if (!waiting.ok) return
    for (const { bankId, personId } of waiting.value) {
      if (bankId !== bank.id) continue
      const found = await store.left(bankId, personId, now())
      if (!found.ok || found.value === null || found.value.own <= bank.step * LOW) continue
      const answered = await store.answer(bankId, personId, 0)
      if (answered.ok && answered.value?.roomId != null) await options.goOn(answered.value.roomId)
    }
  }

  const read = async (call: ServiceCall, bank: Bank): Promise<BankPageView | Refusal> => {
    const keys = await options.keysOf(call.person)
    if (!keys.ok) return unavailable()
    const found = await viewOf(bank, keys.value)
    if (found === null) return unavailable()
    const spenders = found.people
      .filter(({ calls, extra }) => calls > 0 || extra > 0)
      .map(({ personId, spent, calls, extra }) => ({
        person: personId,
        spent: dollars(spent),
        calls,
        extra: dollars(extra),
      }))
    const people = await knows.views([
      ...new Set(found.people.flatMap(({ personId }) => personId ?? [])),
    ])
    return people === null
      ? unavailable()
      : { ...found.view, spenders, people: [...people.values()] }
  }

  return [
    {
      name: 'list_banks',
      kind: 'read',
      // A guest nobody pays for, or no longer, is told so rather than refused.
      right: ({ principal }) =>
        options.rights.denyOwn(
          principal,
          principal.kind === 'person' && principal.credential === 'guest'
            ? 'conversation.see'
            : 'settings.manage',
        ),
      description:
        'List the banks of the person: how much others may spend through one of their keys, what is left, and who waits for credit. Also the banks others let the person spend from, with what is left for them.',
      input: NOTHING,
      async run({ person }) {
        const [own, lent, keys] = await Promise.all([
          store.of(person),
          options.paying.lentTo(person),
          options.keysOf(person),
        ])
        if (!own.ok || !lent.ok || !keys.ok) return unavailable()
        const banks: BankView[] = []
        const people = new Set<string>()
        for (const bank of own.value) {
          const found = await viewOf(bank, keys.value)
          if (found === null) return unavailable()
          banks.push(found.view)
          for (const ask of found.view.asks) people.add(ask.person)
        }
        const others: BanksView['lent'][number][] = []
        for (const bank of lent.value) {
          if (bank.personId === person) continue
          const [found, waiting] = await Promise.all([
            store.left(bank.id, person, now()),
            store.people(bank.id, now()),
          ])
          if (!found.ok || !waiting.ok) return unavailable()
          if (found.value === null) continue
          people.add(bank.personId)
          others.push({
            id: bank.id,
            name: bank.name,
            owner: bank.personId,
            provider: providerOf(keys.value, bank.provider),
            left: dollars(found.value.own),
            asked: waiting.value.some((it) => it.personId === person && it.askedAt !== null),
          })
        }
        const seen = await knows.views([...people])
        if (seen === null) return unavailable()
        return {
          banks,
          lent: others,
          keys: bankable(keys.value),
          people: [...seen.values()],
        } satisfies BanksView
      },
    },
    {
      name: 'read_bank',
      kind: 'read',
      right: manages,
      description:
        'Read one bank of the person: what is left, who spent how much of it, and who waits for credit. What people wrote is never said.',
      input: object({ bank: BANK }, ['bank']),
      async run(call, input) {
        const bank = await named(call, input)
        return bank instanceof Refusal ? bank : read(call, bank)
      },
    },
    {
      name: 'make_bank',
      kind: 'permission',
      right: 'bank.manage',
      description:
        'Make a bank: an amount others may spend through an API key of the person, without having the key. It opens to nobody until it is shared, with give_access or make_link. A subscription cannot back one.',
      input: object(
        {
          name: text('Its name, such as For the family.'),
          provider: text('The provider whose key pays, from `keys` of list_banks.'),
          amount: number('How much may be spent through it, in US dollars.'),
          perPerson: {
            type: ['number', 'null'],
            description:
              'The most each person may spend of it, in US dollars; null for no such limit.',
          },
        },
        ['name', 'provider', 'amount'],
      ),
      async says(_call, input) {
        const amount = amountIn(input.amount)
        if (amount instanceof Refusal) return amount
        const perPerson = input.perPerson == null ? null : amountIn(input.perPerson)
        if (perPerson instanceof Refusal) return perPerson
        return (say, language) => {
          const bank = {
            name: quoted(idOf(input.name)),
            amount: money(dollars(amount), language),
            provider: idOf(input.provider),
          }
          return perPerson === null
            ? say('agreements', 'makeBank', bank)
            : say('agreements', 'makeBankEach', {
                ...bank,
                each: money(dollars(perPerson), language),
              })
        }
      },
      async run(call, input) {
        const { person } = call
        const name = idOf(input.name).trim()
        if (name === '' || name.length > NAME_MAX)
          return new Refusal('InvalidRequest', `A name has from 1 to ${NAME_MAX} characters.`)
        const amount = amountIn(input.amount)
        if (amount instanceof Refusal) return amount
        const perPerson = input.perPerson == null ? null : amountIn(input.perPerson)
        if (perPerson instanceof Refusal) return perPerson
        const [keys, own] = await Promise.all([options.keysOf(person), store.of(person)])
        if (!keys.ok || !own.ok) return unavailable()
        const provider = idOf(input.provider)
        if (!bankable(keys.value).some(({ id }) => id === provider))
          return new Refusal(
            'InvalidRequest',
            'A bank needs an API key of yours: a subscription cannot be shared, by the terms of its provider.',
          )
        if (own.value.length >= BANKS_MAX)
          return new Refusal('InvalidRequest', 'You have too many banks. Remove one first.')
        const bank: Bank = {
          id: options.newId(),
          personId: person,
          name,
          provider,
          amount,
          perPerson,
          step: amount,
          createdAt: now(),
        }
        const made = await store.make(bank)
        return made.ok ? read(call, bank) : unavailable()
      },
    },
    {
      name: 'change_bank',
      kind: 'permission',
      right: manages,
      description: 'Rename a bank, or change the most each person may spend of it.',
      input: object(
        {
          bank: BANK,
          name: text('Its new name.'),
          perPerson: {
            type: ['number', 'null'],
            description:
              'The most each person may spend of it, in US dollars; null for no such limit.',
          },
        },
        ['bank'],
      ),
      async says(call, input) {
        const bank = await named(call, input)
        if (bank instanceof Refusal) return bank
        const { name, perPerson } = input
        return (say, language) =>
          [
            say('agreements', 'changeBank', { name: quoted(bank.name) }),
            ...(typeof name === 'string'
              ? [say('agreements', 'nameBank', { name: quoted(name) })]
              : []),
            ...(perPerson === undefined
              ? []
              : perPerson === null
                ? [say('agreements', 'eachAll')]
                : [say('agreements', 'eachMost', { amount: money(Number(perPerson), language) })]),
          ].join(' ')
      },
      async run(call, input) {
        const bank = await named(call, input)
        if (bank instanceof Refusal) return bank
        const name = input.name === undefined ? undefined : idOf(input.name).trim()
        if (name !== undefined && (name === '' || name.length > NAME_MAX))
          return new Refusal('InvalidRequest', `A name has from 1 to ${NAME_MAX} characters.`)
        const perPerson = input.perPerson == null ? input.perPerson : amountIn(input.perPerson)
        if (perPerson instanceof Refusal) return perPerson
        const changed = await store.change(bank.id, {
          ...(name === undefined ? {} : { name }),
          ...(perPerson === undefined ? {} : { perPerson }),
        })
        if (!changed.ok) return unavailable()
        if (!changed.value) return new Refusal('UnknownBank')
        const after = await store.get(bank.id)
        if (!after.ok || after.value === null) return unavailable()
        await goOn(after.value)
        await options.tell(await having(bank))
        return read(call, after.value)
      },
    },
    {
      name: 'credit_bank',
      kind: 'permission',
      right: manages,
      description:
        'Put more credit in a bank of the person. Work that had stopped because it was empty goes on.',
      input: object({ bank: BANK, amount: number('How much to add, in US dollars.') }, [
        'bank',
        'amount',
      ]),
      async says(call, input) {
        const bank = await named(call, input)
        if (bank instanceof Refusal) return bank
        const amount = amountIn(input.amount)
        return amount instanceof Refusal
          ? amount
          : (say, language) =>
              say('agreements', 'fillBank', {
                amount: money(dollars(amount), language),
                name: quoted(bank.name),
              })
      },
      async run(call, input) {
        const bank = await named(call, input)
        if (bank instanceof Refusal) return bank
        const amount = amountIn(input.amount)
        if (amount instanceof Refusal) return amount
        const added = await store.credit(bank.id, amount)
        if (!added.ok) return unavailable()
        if (!added.value) return new Refusal('UnknownBank')
        const after = await store.get(bank.id)
        if (!after.ok || after.value === null) return unavailable()
        await goOn(after.value)
        await options.tell(await having(bank))
        return read(call, after.value)
      },
    },
    {
      name: 'answer_credit_request',
      kind: 'permission',
      right: manages,
      description:
        'Answer someone who waits for credit on a bank of the person, as `asks` of list_banks says: `credit` is put in the bank and `more` is added to what they may spend. With neither, they are told no.',
      input: object(
        {
          bank: BANK,
          person: text('Who asks, by their id.'),
          credit: number('What to put in the bank, in US dollars.'),
          more: number('What to add to the limit of this person alone, in US dollars.'),
        },
        ['bank', 'person'],
      ),
      async says(call, input) {
        const bank = await named(call, input)
        if (bank instanceof Refusal) return bank
        const seen = await knows.views([idOf(input.person)])
        if (seen === null) return unavailable()
        const username = seen.get(idOf(input.person))?.username
        const name = quoted(bank.name)
        const credit = Number(input.credit ?? 0)
        const more = Number(input.more ?? 0)
        return (say, language) => {
          const who = username ? `@${username}` : say('agreements', 'guestWhoAsks')
          if (credit === 0 && more === 0) return say('agreements', 'addNothing', { name, who })
          return [
            ...(credit > 0
              ? [say('agreements', 'addCredit', { amount: money(credit, language), name })]
              : []),
            ...(more > 0
              ? [say('agreements', 'spendMore', { who, amount: money(more, language) })]
              : []),
          ].join(' ')
        }
      },
      async run(call, input) {
        const bank = await named(call, input)
        if (bank instanceof Refusal) return bank
        const credit = input.credit == null ? 0 : amountIn(input.credit, true)
        if (credit instanceof Refusal) return credit
        const more = input.more == null ? 0 : amountIn(input.more, true)
        if (more instanceof Refusal) return more
        const personId = idOf(input.person)
        // Whoever answers first ends it: a second click, or a second window, adds nothing.
        const asked = await store.answer(bank.id, personId, more)
        if (!asked.ok) return unavailable()
        if (asked.value === null)
          return new Refusal('NotFound', 'They do not wait for credit any more.')
        if (credit > 0) {
          const added = await store.credit(bank.id, credit)
          if (!added.ok) return unavailable()
        }
        if ((credit > 0 || more > 0) && asked.value.roomId !== null)
          await options.goOn(asked.value.roomId)
        const after = await store.get(bank.id)
        if (!after.ok) return unavailable()
        if (after.value === null) return new Refusal('UnknownBank')
        if (credit > 0) await goOn(after.value)
        await options.tell(await having(bank))
        return read(call, after.value)
      },
    },
    {
      name: 'remove_bank',
      kind: 'erases',
      right: manages,
      description:
        'Remove a bank of the person: nobody spends from it any more, work under way included, and its links open nothing. What was spent stays in the spending of the person.',
      input: object({ bank: BANK }, ['bank']),
      async run(call, input) {
        const bank = await named(call, input)
        if (bank instanceof Refusal) return bank
        const had = await having(bank)
        const removed = await store.remove(bank.id)
        if (!removed.ok) return unavailable()
        await options.tell(had)
        return removed.value ? null : new Refusal('UnknownBank')
      },
    },
    {
      name: 'read_payer',
      kind: 'read',
      right: paidByCaller,
      description:
        'Read what pays for a Wicamarade or a quick question of the person: their own key, or a bank.',
      input: object({ room: text('The Wicamarade or the question, by its id.') }, ['room']),
      async run(call, input) {
        const room = await options.managed(call, idOf(input.room))
        if (room instanceof Refusal) return room
        const { askedBy: _asked, ...alone } = room
        const found = await options.paying.bankOf(alone)
        if (!found.ok)
          return found.failure._tag === 'BankGone'
            ? ({ bank: null, gone: true } satisfies PayerView)
            : unavailable()
        if (found.value === null) return { bank: null, gone: false } satisfies PayerView
        const { bank } = found.value
        const left = await store.left(bank.id, room.owner, now())
        if (!left.ok) return unavailable()
        return {
          bank: chosenBy(
            { id: bank.id, name: bank.name, left: dollars(left.value?.own ?? 0) },
            { owner: bank.personId },
          ),
          gone: false,
        } satisfies PayerView
      },
    },
    {
      name: 'choose_payer',
      kind: 'permission',
      right: paidByCaller,
      description:
        'Choose what pays for a Wicamarade or a quick question of the person: a bank they own or were given, from list_banks, or their own key with null.',
      input: object(
        {
          room: text('The Wicamarade or the question, by its id.'),
          bank: { type: ['string', 'null'], description: 'The bank, or null for their own key.' },
        },
        ['room', 'bank'],
      ),
      async says(call, input) {
        const room = await options.managed(call, idOf(input.room))
        if (room instanceof Refusal) return room
        const title = quoted(room.title)
        if (input.bank === null) return (say) => say('agreements', 'payOwn', { room: title })
        const bank = await store.get(idOf(input.bank))
        if (!bank.ok) return unavailable()
        const may =
          bank.value !== null &&
          (await rights.may(call.principal, 'bank.use', bankResource(bank.value)))
        if (may === null) return unavailable()
        const name = bank.value?.name
        return may && name !== undefined
          ? (say) => say('agreements', 'payBank', { bank: quoted(name), room: title })
          : new Refusal('UnknownBank')
      },
      async run(call, input) {
        const room = await options.managed(call, idOf(input.room))
        if (room instanceof Refusal) return room
        if (room.agent === 'channel' || room.place !== null)
          return new Refusal(
            'InvalidRequest',
            'Only a Wicamarade or a question of yours is paid so.',
          )
        if (room.organizationId !== null)
          return new Refusal('InvalidRequest', 'The organization it works for pays for it.')
        if (input.bank !== null && typeof input.bank !== 'string')
          return new Refusal('InvalidRequest')
        if (input.bank !== null) {
          const bank = await store.get(input.bank)
          if (!bank.ok) return unavailable()
          if (bank.value === null) return new Refusal('UnknownBank')
          const may = await rights.may(call.principal, 'bank.use', bankResource(bank.value))
          if (may === null) return unavailable()
          if (!may) return new Refusal('UnknownBank')
        }
        const set = await store.setPayer(
          room.id,
          input.bank === null ? null : { bankId: input.bank },
        )
        if (!set.ok) return unavailable()
        await options.tell([room.owner])
        return null
      },
    },
  ]
}
