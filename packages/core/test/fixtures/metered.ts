import type { ModelPort } from '@workers-intelligence-commons/harness'
import type { Conversation } from '../../src/agents/port.ts'
import { bankStore } from '../../src/banks/adapters/store.ts'
import { ok } from '../../src/result.ts'
import { spendingStore } from '../../src/spending/adapters/store.ts'
import { createLedger } from '../../src/spending/meter.ts'
import type { Guard, Line, PaidCall } from '../../src/spending/port.ts'
import type { SqliteDatabase } from '../../src/storage.ts'

let ids = 0

/** The meter over a real database, where Ada pays for her Wicamarade `a1`. */
export function metered(
  db: SqliteDatabase,
  options: {
    readonly guards?: () => readonly Guard[]
    readonly bankSpent?: () => Promise<void>
    readonly now?: () => Date
  } = {},
) {
  const store = spendingStore(db)
  const ledger = createLedger({
    store,
    spentFor: async () =>
      ok({ personId: 'ada', askedBy: 'ada', roomId: 'a1', budgetId: 'a1', usedFor: 'wicamarade' }),
    guards: async () => ok(options.guards?.() ?? []),
    bankRoom: bankStore(db).left,
    ...(options.bankSpent ? { bankSpent: options.bankSpent } : {}),
    sleep: async () => {},
    now: options.now ?? (() => new Date()),
    newId: () => `row${++ids}`,
  })
  const through = (
    port: ModelPort | ((line: Line, longest?: number) => ModelPort),
    call: Partial<PaidCall> = {},
  ): ModelPort => {
    const open = typeof port === 'function' ? port : () => port
    const bare = open({ through: (send) => send })
    return {
      ...bare,
      stream: ledger.meter(
        {
          agent: { id: 'a1', owner: 'ada' } as Conversation,
          payer: { kind: 'person', personId: 'ada' },
          bankId: null,
          provider: 'openai',
          model: 'openai/luna',
          prices: { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 0 },
          subscription: false,
          contextSize: 100_000,
          pricedBy: 'Ada can.',
          ...call,
        },
        open,
      ),
    }
  }
  return { store, ledger, through }
}
