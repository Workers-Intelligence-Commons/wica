// What was spent, invented, for the browser checks and the demonstration `scripts/spending-demo.ts`
// (ADR 0088, 0089): rows of the ledger for as many days as asked, on several keys.

import {
  type Held,
  nano,
  NO_TOKENS,
  type SpendingStore,
} from '../../../../packages/core/src/spending/port.ts'
import type { Owner } from '../../../../packages/core/src/secrets/port.ts'
import { inventedProviders } from './invented-providers.ts'
import { type Someone, startSeveral } from './several.ts'

const DAY_MS = 86_400_000

/** The same numbers at each run, so that a picture can be compared with the one before. */
function dice(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state / 2_147_483_648
  }
}

export type SpentOn = {
  readonly payer: Owner
  readonly provider: string
  readonly model: string
  readonly kind?: Held['kind']
  /** Calls on an ordinary day. */
  readonly calls: number
  /** Dollars for a call, about. */
  readonly each?: number
  readonly by: string
  readonly room?: string | null
  readonly bank?: string
  /** How many days before now it began, and ended. */
  readonly from: number
  readonly to?: number
}

async function onceSpent(
  store: SpendingStore,
  on: SpentOn,
  at: Date,
  amount: number,
  tokens: { readonly input: number; readonly output: number },
) {
  const id = crypto.randomUUID()
  const held = await store.hold(
    {
      id,
      at,
      payer: on.payer,
      bankId: on.bank ?? null,
      provider: on.provider,
      model: on.model,
      kind: on.kind ?? 'amount',
      amount,
      personId: on.by,
      askedBy: on.by,
      roomId: on.room ?? null,
      budgetId: on.room ?? null,
      usedFor: on.room == null ? 'question' : 'wicamarade',
    },
    [],
  )
  if (!held.ok) throw new Error(`the scene could not keep what was spent: ${held.failure._tag}`)
  await store.settle(id, { amount, tokens: { ...NO_TOKENS, ...tokens } })
}

let seed = 7
export async function wasSpent(store: SpendingStore, on: SpentOn) {
  const roll = dice(seed++)
  const now = Date.now()
  for (let ago = on.from; ago >= (on.to ?? 0); ago--) {
    const day = new Date(now - ago * DAY_MS)
    const weekend = [0, 6].includes(day.getDay())
    const calls = Math.round(on.calls * (weekend ? 0.3 : 1) * (0.3 + roll() * 1.4))
    for (let i = 0; i < calls; i++) {
      const amount = on.kind === undefined ? nano((on.each ?? 0.01) * (0.4 + roll() * 1.2)) : 0
      const at = new Date(Math.min(now, day.getTime() - Math.floor(roll() * 8 * 3_600_000)))
      // oxlint-disable-next-line no-await-in-loop -- A database in memory takes one write at a time.
      await onceSpent(store, on, at, amount, {
        input: 1_500 + Math.floor(roll() * 9_000),
        output: 200 + Math.floor(roll() * 1_200),
      })
    }
  }
}

/** Several people on a Wica whose models are all paid for, by keys of invented providers. */
export async function startSpending(
  options: {
    readonly port?: number
    readonly delayMs?: number
    readonly before?: (request: Request) => Promise<Response | null>
  } = {},
) {
  const providers = inventedProviders(options.delayMs)
  const wica = await startSeveral({
    ...options,
    bare: true,
    wica: {
      mute: true,
      modelFetch: providers.fetch,
      set: {
        providers: { off: [], ways: ['opencode-go'] },
      },
    },
  })
  const { people } = wica
  const key = (who: Someone, provider: string, organization?: string) =>
    people[who].call(
      'PUT',
      `/api/models/access/${organization === undefined ? 'person' : `organizations/${organization}`}/${provider}/key`,
      { key: `sk-invented-${provider}` },
    )
  return {
    ...wica,
    asked: providers.asked,
    key,
    bank: (who: Someone, name: string, amount: number, perPerson?: number) =>
      people[who].call('POST', '/api/banks', {
        name,
        provider: 'openai',
        amount,
        ...(perPerson === undefined ? {} : { perPerson }),
      }),
    lend: (who: Someone, bank: string, to: Someone) =>
      people[who].call('PUT', `/api/access/bank/${bank}`, {
        with: { kind: 'person', id: people[to].id },
        level: 'use',
      }),
    openBank: (who: Someone, bank: string) =>
      people[who].call<{ id: string; token: string }>('POST', `/api/access/bank/${bank}/links`, {
        level: 'use',
      }),
  }
}

/** A year of what several people spent, their keys, an organization, and banks lent by Ada. */
export async function spendingScene(options: Parameters<typeof startSpending>[0] = {}) {
  const wica = await startSpending(options)
  const { people, spending } = wica
  const of = (who: Someone): Owner => ({ kind: 'person', personId: people[who].id })
  for (const provider of ['openai', 'openrouter', 'anthropic', 'mistral', 'opencode-go'])
    // oxlint-disable-next-line no-await-in-loop -- One key after the other.
    await wica.key('ada', provider)
  await wica.key('mina', 'openai')
  for (const other of ['sam', 'mina', 'leo'] as const)
    // oxlint-disable-next-line no-await-in-loop -- One contact after the other.
    await wica.befriend(other, 'ada')

  const rooms = {
    voyages: await wica.agent('ada', 'Voyages'),
    maison: await wica.agent('ada', 'Carnet de maison'),
    potager: await wica.agent('ada', 'Potager'),
    trajets: await wica.agent('sam', 'Trajets'),
  }
  const ada = { payer: of('ada'), by: people.ada.id }
  const vacances = await wica.bank('ada', 'Vacances', 5, 3)
  const essais = await wica.bank('ada', 'Essais', 10, 1)
  await wica.lend('ada', vacances.id, 'sam')
  await wica.lend('ada', vacances.id, 'mina')
  const link = await wica.openBank('ada', essais.id)
  await people.sam.call('PUT', `/api/banks/payers/${rooms.trajets}`, { bank: vacances.id })

  const bySam: SpentOn = {
    ...ada,
    provider: 'openai',
    model: 'openai/gpt-6.1-terra',
    calls: 6,
    each: 0.045,
    by: people.sam.id,
    bank: vacances.id,
    room: rooms.trajets,
    from: 9,
    to: 1,
  }
  const spent: readonly SpentOn[] = [
    // A year, on one key then on others.
    {
      ...ada,
      provider: 'openai',
      model: 'openai/gpt-6.1-terra',
      calls: 5,
      each: 0.03,
      room: rooms.voyages,
      from: 364,
    },
    {
      ...ada,
      provider: 'openai',
      model: 'openai/gpt-6.1-luna',
      calls: 3,
      each: 0.006,
      room: rooms.maison,
      from: 200,
    },
    {
      ...ada,
      provider: 'anthropic',
      model: 'anthropic/claude-invented',
      calls: 2,
      each: 0.11,
      room: rooms.maison,
      from: 150,
      to: 3,
    },
    {
      ...ada,
      provider: 'openrouter',
      model: 'openrouter/mistralai/mistral-5-nano',
      calls: 9,
      each: 0.0009,
      room: rooms.potager,
      from: 90,
    },
    {
      ...ada,
      provider: 'openrouter',
      model: 'openrouter/invented/no-price',
      kind: 'unknown',
      calls: 1,
      from: 20,
    },
    {
      ...ada,
      provider: 'opencode-go',
      model: 'opencode-go/invented',
      kind: 'subscription',
      calls: 6,
      room: rooms.voyages,
      from: 120,
    },
    bySam,
    {
      ...ada,
      provider: 'openai',
      model: 'openai/gpt-6.1-terra',
      calls: 3,
      each: 0.02,
      by: people.mina.id,
      bank: vacances.id,
      from: 6,
      to: 1,
    },
    {
      payer: of('mina'),
      by: people.mina.id,
      provider: 'openai',
      model: 'openai/gpt-6.1-terra',
      calls: 8,
      each: 0.02,
      from: 0,
    },
  ]
  // oxlint-disable-next-line no-await-in-loop -- A database in memory takes one write at a time.
  for (const on of spent) await wasSpent(spending, on)

  // Sam spent all that the bank lets each person spend, and waits for more.
  const { spenders } = await people.ada.call<{ spenders: { person: string; spent: number }[] }>(
    'GET',
    `/api/banks/${vacances.id}`,
  )
  const already = spenders.find(({ person }) => person === people.sam.id)?.spent ?? 0
  await onceSpent(spending, bySam, new Date(Date.now() - 3_600_000), nano(3 - already), {
    input: 40_000,
    output: 9_000,
  })
  await people.sam.call('POST', `/api/conversations/${rooms.trajets}/messages`, {
    text: 'Trouve-moi un train pour Lyon samedi matin.',
  })

  // An organization, whose key several people spend.
  const nord = 'atelier-du-nord'
  await wica.orgs.createOrganization({ id: nord, name: 'Atelier du Nord', createdAt: new Date() })
  for (const [who, role] of [
    ['leo', 'owner'],
    ['ines', 'member'],
    ['samira', 'member'],
  ] as const) {
    // oxlint-disable-next-line no-await-in-loop -- As above.
    await wica.orgs.setMember(nord, { personId: people[who].id, role })
  }
  await wica.key('leo', 'openai', nord)
  await people.leo.call('PUT', `/api/admin/organizations/${nord}/members/${people.ines.id}/cap`, {
    cap: { kind: 'amount', amount: 10 },
  })
  for (const [who, calls] of [
    ['leo', 3],
    ['ines', 7],
    ['samira', 2],
  ] as const) {
    // oxlint-disable-next-line no-await-in-loop -- As above.
    await wasSpent(spending, {
      payer: { kind: 'organization', organizationId: nord },
      by: people[who].id,
      provider: 'openai',
      model: 'openai/gpt-6.1-terra',
      calls,
      each: 0.025,
      from: 70,
    })
  }

  // Someone who tried thirty providers.
  for (let i = 0; i < 30; i++)
    // oxlint-disable-next-line no-await-in-loop -- As above.
    await wasSpent(spending, {
      payer: of('joel'),
      by: people.joel.id,
      provider: `fournisseur-numero-${i + 1}`,
      model: `fournisseur-numero-${i + 1}/un-modele-au-nom-assez-long`,
      calls: 2,
      each: 0.002 * (i + 1),
      from: 40,
    })
  return { ...wica, rooms, link, banks: { vacances: vacances.id, essais: essais.id }, nord }
}
