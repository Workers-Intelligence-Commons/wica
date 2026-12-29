// Which bank pays for the work of an agent (ADR 0089). What was chosen for whoever asks comes first,
// then what was chosen for the room; with neither, the agent's person pays. A bank that was chosen
// and is gone pays nothing, and no key takes its place: nobody chose that key.

import { type AgentStore, type Conversation, isHouse, isNewcomer, selfOf } from '../agents/port.ts'
import {
  type AccessStore,
  asPerson,
  type Authorization,
  levelFor,
  type PaidBy,
  type PaidKind,
  PAID_KINDS,
  placed,
  type Resource,
  UNKNOWN_ASKER,
} from '../authz/port.ts'
import type { ContactStore } from '../contacts/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { type Bank, bankPlacement, type BankStore } from './port.ts'

type Failed = { readonly _tag: string }

/** Why no bank pays although one was chosen, or that it could not be known. */
export type NoBank = { readonly _tag: 'BankGone' } | { readonly _tag: 'StorageUnavailable' }

/** The bank that pays, and for whom, when it is for whoever asked rather than for the room. */
export type Paying = { readonly bank: Bank; readonly asker?: string }

export const bankResource = (bank: Pick<Bank, 'id' | 'personId'>): Resource =>
  placed('bank', bank.id, bankPlacement(bank))

export type PayingOptions = {
  readonly banks: Pick<BankStore, 'get' | 'among' | 'payerOf' | 'setPayer'>
  readonly access: Pick<AccessStore, 'of' | 'sharedWith'>
  readonly contacts: Pick<ContactStore, 'between'>
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly authorization: Pick<Authorization, 'may' | 'isGuest'>
  /** Whether a model answers the person by what they reach without a bank. */
  readonly hasModel: (personId: string) => Promise<Result<boolean, Failed>>
}

const unread = fail<NoBank>({ _tag: 'StorageUnavailable' })
const gone = fail<NoBank>({ _tag: 'BankGone' })

/** What pays for what someone asks in a room: a bank, or `key` for whoever the room belongs to. */
type Chosen = PaidBy | 'key'

/** One of the banks named, or that all of them are gone. */
const oneOf = (named: readonly PaidBy[]): PaidBy =>
  named.find(({ bankId }) => bankId !== null) ?? { bankId: null }

export function createPaying(options: PayingOptions) {
  const { banks, access, contacts, orgs, authorization } = options

  const audienceOf = async (personId: string) => {
    const [viewer, guest] = await Promise.all([
      orgs.viewer(personId),
      authorization.isGuest(personId),
    ])
    return viewer.ok && guest.ok
      ? { personId, guest: guest.value, organizations: viewer.value.organizations }
      : null
  }

  /** What pays for what `asker` asks of the agent; `null` when nothing was read. */
  async function chosenFor(agent: Conversation, asker: string): Promise<Chosen | null> {
    const who = asker === UNKNOWN_ASKER ? null : await audienceOf(asker)
    if (who === null && asker !== UNKNOWN_ASKER) return null
    const seat = agent.place?.kind === 'seat' ? agent.place : null
    const rooms: readonly (readonly [PaidKind, string])[] = [
      ['agent', selfOf(agent)],
      ...(seat === null ? [] : [['channel', seat.channel] as const]),
    ]
    const banked: PaidBy[] = []
    let keyed = false
    for (const [kind, id] of rooms) {
      const given = await access.of(kind, id)
      if (!given.ok) return null
      for (const { paidBy, givenBy, ...it } of given.value) {
        // Nobody knows who asked: they may be any of those whom a bank pays for.
        const level = who === null ? it.level : levelFor(who, it)
        if (level === null || level === 'see') continue
        // Only whoever pays for the agent says that a bank does.
        if (paidBy !== undefined && givenBy === agent.owner) banked.push(paidBy)
        else keyed = true
      }
    }
    if (who === null) return banked.length > 0 ? oneOf(banked) : 'key'
    if (keyed) return 'key'
    if (banked.length > 0) return oneOf(banked)
    // They asked it of another agent, or of another room, which passed it on.
    const shared = await access.sharedWith(
      { personId: asker, organizationIds: [...who.organizations.keys()] },
      PAID_KINDS,
    )
    if (!shared.ok) return null
    const passed = shared.value.flatMap(({ paidBy, givenBy, ...it }) => {
      const level = levelFor(who, it)
      return paidBy !== undefined && givenBy === agent.owner && level !== null && level !== 'see'
        ? [paidBy]
        : []
    })
    return passed.length > 0 ? oneOf(passed) : 'key'
  }

  const bankOf = async (agent: Conversation): Promise<Result<Paying | null, NoBank>> => {
    if (isHouse(agent) || agent.organizationId !== null) return ok(null)
    const askers = (agent.begunBy ?? agent.askedBy ?? []).filter((it) => it !== agent.owner)
    // Of several people whose words a turn follows, one a bank pays for stays held to it.
    for (const asker of askers.toReversed()) {
      const chosen = await chosenFor(agent, asker)
      if (chosen === null) return unread
      if (chosen === 'key') continue
      if (chosen.bankId === null) return gone
      // Someone apart from the owner spends nothing of theirs, whoever else the room is shared with.
      const between = await contacts.between(agent.owner, asker)
      if (!between.ok) return unread
      if (between.value.blocks || between.value.blocked) return gone
      const found = await banks.get(chosen.bankId)
      if (!found.ok) return unread
      // A bank pays with the key of whoever the agent belongs to, or not at all.
      return found.value === null || found.value.personId !== agent.owner
        ? gone
        : ok({ bank: found.value, asker })
    }
    const payer = await banks.payerOf(selfOf(agent))
    if (!payer.ok) return unread
    if (payer.value === null) return ok(null)
    if (payer.value.bankId === null) return gone
    const found = await banks.get(payer.value.bankId)
    if (!found.ok) return unread
    if (found.value === null) return gone
    const may = await authorization.may(
      asPerson(agent.owner),
      'bank.use',
      bankResource(found.value),
    )
    if (!may.ok) return unread
    return may.value ? ok({ bank: found.value }) : gone
  }

  /** The banks others let the person spend from, the last one given first. */
  async function lentTo(personId: string): Promise<Result<readonly Bank[], NoBank>> {
    const shared = await access.sharedWith({ personId, organizationIds: [] }, ['bank'])
    if (!shared.ok) return unread
    const found = await banks.among(shared.value.map(({ id }) => id))
    if (!found.ok) return unread
    const usable: Bank[] = []
    for (const bank of found.value.toReversed()) {
      const may = await authorization.may(asPerson(personId), 'bank.use', bankResource(bank))
      if (!may.ok) return unread
      if (may.value) usable.push(bank)
    }
    return ok(usable)
  }

  /**
   * The bank that pays for a new Wicamarade or a new question of the person: one they were given,
   * where nothing else of theirs would answer them. A guest has nothing else.
   */
  async function bankForNew(personId: string): Promise<Result<Bank | null, NoBank>> {
    const lent = await lentTo(personId)
    if (!lent.ok) return lent
    const [first] = lent.value
    if (first === undefined) return ok(null)
    const guest = await authorization.isGuest(personId)
    if (!guest.ok) return unread
    if (guest.value) return ok(first)
    const has = await options.hasModel(personId)
    if (!has.ok) return unread
    return ok(has.value ? null : first)
  }

  /**
   * `store`, where what pays for a conversation is written before it exists: what an agent makes is
   * paid as the agent is, and what a person makes as `bankForNew` says.
   */
  const withPayers = (store: AgentStore): AgentStore => ({
    ...store,
    async createConversation(conversation, first) {
      const { id, owner, organizationId, agent, place, madeBy } = conversation
      if (
        organizationId !== null ||
        agent === 'channel' ||
        place?.kind === 'seat' ||
        isHouse(conversation)
      )
        return store.createConversation(conversation, first)
      let bankId: string | null | undefined
      if (madeBy !== null) {
        const maker = await store.conversation(madeBy)
        if (!maker.ok) return maker
        const paid = await banks.payerOf(
          maker.value === null || isNewcomer(maker.value) ? madeBy : selfOf(maker.value),
        )
        if (!paid.ok) return paid
        bankId = paid.value === null ? undefined : paid.value.bankId
      } else {
        const bank = await bankForNew(owner)
        if (!bank.ok)
          return fail({ _tag: 'StorageUnavailable', cause: 'the banks could not be read' })
        bankId = bank.value?.id
      }
      if (bankId !== undefined) {
        const room = await store.openRoom(id, owner)
        if (!room.ok) return room
        const set = await banks.setPayer(id, { bankId })
        if (!set.ok) return set
      }
      return store.createConversation(conversation, first)
    },
  })

  return { bankOf, bankForNew, lentTo, withPayers }
}
export type Payings = ReturnType<typeof createPaying>
