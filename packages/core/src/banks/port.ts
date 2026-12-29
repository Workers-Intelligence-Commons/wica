// The contract of the banks (ADR 0089): what others may spend through a key of a person, without ever
// having the key. A bank says how much may be spent through it; what was spent is in the ledger.

import type { Result } from '../result.ts'
import type { Placement } from '../orgs/port.ts'
import { quoted } from '../services/port.ts'
import type { Say } from '../texts/port.ts'

export type Bank = {
  readonly id: string
  /** Whose key pays. */
  readonly personId: string
  readonly name: string
  /** The provider whose key of the person pays. */
  readonly provider: string
  /** Everything put in it, in billionths of a dollar. */
  readonly amount: number
  /** The most each person may spend of it; `null` for no such limit. */
  readonly perPerson: number | null
  /** What was put in it last, which one click puts in it again. */
  readonly step: number
  readonly createdAt: Date
}

/** A bank as someone who spends from it finds it. */
export type BankLeft = {
  readonly bank: Bank
  /** What the bank still has: calls under way took none of it yet. */
  readonly left: number
  /** What this person may still spend of it: never more than what it has. */
  readonly own: number
  /** What they spent of it. */
  readonly spentByThem: number
  /** What calls under way may take of it, those of this person among them. */
  readonly held: number
  readonly heldByThem: number
}

/** Someone who spent from a bank, or asks for credit. */
export type BankPerson = {
  readonly personId: string | null
  readonly spent: number
  readonly calls: number
  /** What was added to the limit of each person for this one. */
  readonly extra: number
  readonly askedAt: Date | null
  readonly roomId: string | null
}

/** Someone who waits for credit, and the bank they wait on. */
export type CreditRequest = {
  readonly bankId: string
  readonly personId: string
  readonly roomId: string | null
  readonly askedAt: Date
}

/**
 * What pays for the work of a room: the key of whoever it belongs to when absent, else a bank, which
 * is `null` once it is gone. A bank that is gone never leaves the key to pay in its place.
 */
export type PaidByBank = { readonly bankId: string | null }

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

export interface BankStore {
  make(bank: Bank): Promise<Result<void, StorageUnavailable>>
  get(id: string): Promise<Result<Bank | null, StorageUnavailable>>
  /** The banks of these identifiers that are still there. */
  among(ids: readonly string[]): Promise<Result<readonly Bank[], StorageUnavailable>>
  /** The banks of a person, oldest first. */
  of(personId: string): Promise<Result<readonly Bank[], StorageUnavailable>>
  change(
    id: string,
    change: { readonly name?: string; readonly perPerson?: number | null },
  ): Promise<Result<boolean, StorageUnavailable>>
  /** Puts `amount` in the bank, as one step. */
  credit(id: string, amount: number): Promise<Result<boolean, StorageUnavailable>>
  /** Removes it, with every access to it. What was spent stays for whoever paid. */
  remove(id: string): Promise<Result<boolean, StorageUnavailable>>
  left(
    id: string,
    personId: string | null,
    now: Date,
  ): Promise<Result<BankLeft | null, StorageUnavailable>>
  /** Who spent from the bank or asks for credit, whoever spent the most first. */
  people(id: string, now: Date): Promise<Result<readonly BankPerson[], StorageUnavailable>>
  /** Gives a person what someone else spent of banks, and what was added for them. */
  handOver(from: string, to: string): Promise<Result<void, StorageUnavailable>>
  /** The bank that pays for a room, when one was chosen. */
  payerOf(roomId: string): Promise<Result<PaidByBank | null, StorageUnavailable>>
  /** Has a bank pay for the room, or its person's own key with `null`. */
  setPayer(roomId: string, payer: PaidByBank | null): Promise<Result<void, StorageUnavailable>>
  /** Says that someone's work waits for credit; whether they were not waiting already. */
  ask(request: CreditRequest): Promise<Result<boolean, StorageUnavailable>>
  /** Those who wait for credit on the banks of a person, the first who asked first. */
  asking(ownerId: string): Promise<Result<readonly CreditRequest[], StorageUnavailable>>
  /** Ends what someone asks, with `extra` more for them; what they asked, if they still did. */
  answer(
    id: string,
    personId: string,
    extra: number,
  ): Promise<Result<CreditRequest | null, StorageUnavailable>>
}

/** A bank as the authorization sees it: its owner's, and whoever's it is shared with. */
export const bankPlacement = (bank: Pick<Bank, 'personId'>): Placement => ({
  owner: { kind: 'person', personId: bank.personId },
  visibility: { level: 'private' },
})

/** The input of a tool that shares, by which a bank pays for what the others ask. */
export const PAID_BY = {
  type: ['string', 'null'],
  description:
    'What pays for what they ask there: the id of a bank of the person, from list_banks, or null for the key of the person. Left out, nothing changes, and for someone new it is the key.',
} as const

/** Said once what pays was chosen. */
export const paidWords = (say: Say, bank: Bank | null | undefined): readonly string[] =>
  bank === undefined
    ? []
    : [
        bank === null
          ? say('agreements', 'ownKeyPays')
          : say('agreements', 'bankPays', { name: quoted(bank.name) }),
      ]
