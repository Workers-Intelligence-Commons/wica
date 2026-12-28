// What a stranger can do to someone who has an account, or to the whole of Wica, by trying again and
// again (ADR 0081): learn nothing, keep nobody out, and not make Wica work without end.

import { beforeEach, describe, expect, test } from 'bun:test'
import { hex } from '../../src/auth/tokens.ts'
import { boundedChecks, knownPlace, NOWHERE, TooBusy } from '../../src/auth/adapters/wica/checks.ts'
import { scryptPasswords } from '../../src/auth/adapters/wica/node/passwords.ts'
import type { PasswordHasher } from '../../src/auth/port.ts'
import { placeOf } from '../../src/auth/place.ts'
import { signInTries } from '../../src/auth/adapters/sqlite/schema.ts'
import { SoftDevice } from './soft-passkey.ts'
import { account, GOOD, MINUTE, open, type Open, OTHER } from './wica-server.ts'

const DAY = 24 * 60 * MINUTE
const [ADA, EVE, SCHOOL] = ['198.51.100.1', '203.0.113.9', '192.0.2.5']
const ada = 'ada@example.org'
/** An address of one line, which often has a /56: 256 places. */
const line = (i: number) => `2001:db8:1:${(0xab00 + (i % 256)).toString(16)}::1`

describe('passwords tried by a stranger', () => {
  let t: Open
  let id: string
  beforeEach(async () => {
    t = await open({ emails: false, quick: true })
    const home = t.browser()
    await t.post(home, 'password/create', account(ada, 'Ada'), ADA)
    id = (await t.who(home)) ?? ''
  })
  const enter = (tab: ReturnType<Open['browser']>, password: string, from?: string) =>
    t.post(tab, 'password/enter', { email: ada, password }, from)

  const probe = async (email: string) => {
    const answers: number[] = []
    const guess = async (i: number) =>
      (await t.post(t.browser(), 'password/enter', { email, password: `guess ${i}` }, EVE)).status
    for (let i = 0; i < 4; i++) answers.push(await guess(i))
    const made = await t.post(t.browser(), 'password/create', account(email, 'Eve', OTHER), EVE)
    answers.push(made.status)
    const back = { email, password: OTHER }
    answers.push((await t.post(t.browser(), 'password/enter', back, EVE)).status)
    for (let i = 4; i < 14; i++) answers.push(await guess(i))
    return answers
  }

  for (const [where, from] of [
    ['from a place Wica knows', EVE],
    ['from a place it does not', undefined],
  ] as const)
    test(`coming in to an account of theirs gives no more tries at another, ${where}`, async () => {
      const [eve, device] = [t.browser(), new SoftDevice('https://wica.test')]
      await t.post(eve, 'password/create', account(ada, 'Eve', OTHER), from)
      expect((await t.passkey(eve, device)).status).toBe(201)
      let checked = 0
      for (let i = 0; i < 90; i++) {
        const answer = await enter(t.browser(), `guess ${i}`, from)
        if (answer.status === 401) checked++
        if (i % 3 === 0) await t.byPasskey(eve, device)
        if (i % 3 === 1) await enter(eve, OTHER, from)
      }
      expect(checked).toBeLessThanOrEqual(60)
      if (from !== undefined) expect(checked).toBeLessThanOrEqual(10)
      expect(checked).toBeGreaterThan(0)
    }, 60_000)

  test('an account made at an address says nothing of whether it had one', async () => {
    const known = await probe(ada)
    expect(await probe('nobody@example.org')).toEqual(known)
    expect(known.at(-1)).toBe(429)
  }, 60_000)

  test('nobody is kept out for long: elsewhere it still opens at once, and here once they stop', async () => {
    for (let i = 0; i < 40; i++) await enter(t.browser(), `guess number ${i}`, EVE)
    const back = t.browser()
    expect((await enter(back, GOOD, ADA)).status).toBe(204)
    expect(await t.who(back)).toBe(id)
    expect((await enter(t.browser(), GOOD, EVE)).status).toBe(429)
    t.later(16 * MINUTE)
    expect((await enter(t.browser(), GOOD, EVE)).status).toBe(204)
  }, 60_000)

  test('from many places at once, they keep nobody out of a browser they came in from', async () => {
    const [home, elsewhere] = [t.browser(), t.browser()]
    expect((await enter(home, GOOD, ADA)).status).toBe(204)
    for (let i = 0; i < 2100; i++)
      await enter(t.browser(), `guess number ${i}`, `203.0.${i % 250}.${i % 249}`)
    expect((await enter(elsewhere, GOOD, ADA)).status).toBe(429)
    expect((await enter(home, GOOD, ADA)).status).toBe(204)
    // The mark of a browser opens nothing, and says yes to its own person alone.
    const eve = t.browser()
    await t.post(eve, 'password/create', account('eve@example.org', 'Eve', OTHER), EVE)
    expect((await enter(eve, GOOD, EVE)).status).toBe(429)
    t.later(6 * MINUTE)
    expect((await enter(elsewhere, GOOD, ADA)).status).toBe(204)
  }, 60_000)

  test('from a few places for days, they keep nobody out who has a long password', async () => {
    for (let hour = 0; hour < 48; hour++) {
      t.later(60 * MINUTE)
      for (let place = 0; place < 8; place++)
        for (let i = 0; i < 6; i++) {
          const from = `203.0.113.${place}`
          await enter(t.browser(), `guess number ${hour} ${i}`, from)
          await enter(t.browser(), `short ${i}`, from)
        }
    }
    expect((await enter(t.browser(), GOOD, ADA)).status).toBe(204)
  }, 60_000)

  test('from every place of one line, they keep nobody out who comes from elsewhere', async () => {
    let checked = 0
    for (let i = 0; i < 2600; i++) {
      const answer = await enter(t.browser(), `guess number ${i}`, line(i))
      if (answer.status === 401) checked++
    }
    for (let i = 0; i < 100; i++) await enter(t.browser(), `short ${i}`, line(i))
    expect((await enter(t.browser(), GOOD, ADA)).status).toBe(204)
    expect((await enter(t.browser(), 'short', ADA)).status).toBe(401)
    expect((await enter(t.browser(), GOOD, '2001:db8:2:1::1')).status).toBe(204)
    expect(checked).toBeGreaterThan(9)
    expect(checked).toBeLessThan(60)
  }, 60_000)

  test('a short one of before stays hard to guess, and nothing says which kind an account has', async () => {
    const short = 'old one'
    const kept = await t.stores.passwords.ofAddress(ada)
    const personId = (kept.ok && kept.value[0]?.personId) || ''
    await t.stores.passwords.set(
      { personId, address: 'old@example.org', hash: `quick ${short}` },
      new Date('2026-12-20T10:00:00Z'),
    )
    const tries = async (email: string, words: string) => {
      const answers: number[] = []
      for (let i = 0; i < 100; i++)
        answers.push(
          (
            await t.post(
              t.browser(),
              'password/enter',
              { email, password: `${words} ${i}` },
              `203.0.113.${i}`,
            )
          ).status,
        )
      return answers
    }
    const guesses = await tries('old@example.org', 'guess')
    expect(guesses.filter((it) => it === 401)).toHaveLength(60)
    expect(await tries('nobody@example.org', 'guess')).toEqual(guesses)
    const long = await tries('old@example.org', 'a guess that is long')
    expect(await tries('someone@example.org', 'a guess that is long')).toEqual(long)
    expect(long).not.toContain(429)
  }, 60_000)

  test('a school behind one address comes in while one of it tries passwords', async () => {
    for (let i = 0; i < 40; i++)
      await t.post(
        t.browser(),
        'password/enter',
        { email: `x${i % 3}@example.org`, password: `guess ${i}` },
        SCHOOL,
      )
    for (let i = 0; i < 25; i++) {
      const pupil = account(`pupil${i}@example.org`, `Pupil ${i}`)
      expect((await t.post(t.browser(), 'password/create', pupil, SCHOOL)).status).toBe(204)
    }
    expect((await enter(t.browser(), GOOD, SCHOOL)).status).toBe(204)
  }, 60_000)

  test('what is counted names nobody, and is forgotten once it limits nothing', async () => {
    await enter(t.browser(), 'a guess', EVE)
    const rows = await t.db.select().from(signInTries)
    expect(rows.length).toBeGreaterThan(2)
    for (const { key } of rows) {
      expect(key).toMatch(/^[0-9a-f]{64}$/u)
      for (const text of [`password ${ada}`, `passwords from ${EVE}`, EVE])
        expect(key).not.toBe(
          hex(
            new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
          ),
        )
    }
    t.later(DAY / 24)
    await t.signIn?.tend?.()
    expect(await t.db.select().from(signInTries)).toEqual([])
  })
})

const took = async (hashes: readonly string[]) => {
  const start = process.cpuUsage()
  for (let i = 0; i < 4; i++) await scryptPasswords.verify('a guess', hashes)
  const { user, system } = process.cpuUsage(start)
  return user + system
}

describe('the time a check takes', () => {
  test('is the one of two salts, whoever shares the address', async () => {
    const [mine, theirs] = [await scryptPasswords.hash(GOOD), await scryptPasswords.hash(OTHER)]
    await took([])
    const [none, one, two] = [await took([]), await took([mine]), await took([mine, theirs])]
    for (const it of [none, one]) expect(it / two).toBeGreaterThan(0.7)
    for (const it of [none, one]) expect(it / two).toBeLessThan(1.4)
  })
})

describe('emails asked for by a stranger', () => {
  let t: Open
  beforeEach(async () => void (t = await open()))
  /** Asks for a link and waits until what follows the answer is over. */
  const ask = async (email: string, from?: string) => {
    const answer = await t.post(t.browser(), 'link', { email }, from)
    await Bun.sleep(20)
    return answer.status
  }
  const lefts = (to: string) => t.sent.filter((it) => it.to === to).length

  test('never leave someone without a link: one that serves, or a new one', async () => {
    await t.byLink(t.browser(), ada, 'Ada')
    t.sent.length = 0
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 8; i++) {
        t.later(MINUTE)
        await ask(ada, EVE)
      }
      // The last one that left serves no more, or it is one that lasts until the next day.
      t.later(31 * MINUTE)
      expect(await ask(ada, ADA)).toBe(202)
      const token = await t.linkTo(ada)
      expect((await t.post(t.browser(), 'link/enter', { token })).status).toBe(204)
      // Used, it serves no more either: another leaves, a minute later.
      t.later(MINUTE)
      const before = lefts(ada)
      await ask(ada, ADA)
      expect(lefts(ada)).toBe(before + 1)
    }
  })

  test('are few in a day for someone a stranger asks them for, who has one that serves all day', async () => {
    const own = t.browser()
    await t.byLink(own, ada, 'Ada')
    t.later(31 * MINUTE)
    t.sent.length = 0
    let without = 0
    for (let quarter = 0; quarter < 96; quarter++) {
      await ask(ada, EVE)
      const token = await t.linkTo(ada)
      const read = await t.post(t.browser(), 'link/read', { token })
      if (read.status !== 200) without += 1
      t.later(15 * MINUTE)
    }
    expect(without).toBe(0)
    expect(lefts(ada)).toBeLessThanOrEqual(14)
    // From a browser of theirs, which no stranger has, a new one leaves all the same.
    const before = lefts(ada)
    expect((await t.post(own, 'link', { email: ada }, ADA)).status).toBe(202)
    await Bun.sleep(20)
    expect(lefts(ada)).toBe(before + 1)
  })

  test('go to newcomers from places that ask little, whatever a few places used up', async () => {
    const asked = async (email: string, from: string) =>
      (await (await t.post(t.browser(), 'link', { email }, from)).json()) as { busy: boolean }
    const quiet = await asked('quiet@example.org', '192.0.2.7')
    expect(quiet).toEqual({ busy: false })
    expect(await t.turnedAway()).toBeNull()
    // Eight addresses, as in the attack: more emails than the hour has for people nobody knows.
    for (let i = 0; i < 400; i++) await asked(`someone${i}@example.org`, `198.51.${i % 8}.3`)
    await Bun.sleep(50)
    expect(t.sent.length).toBeLessThanOrEqual(201)
    expect(await asked('first@example.org', '203.0.113.9')).toEqual({ busy: true })
    await Bun.sleep(20)
    expect(lefts('first@example.org')).toBe(1)
    // The page says the same for everyone, those Wica knows included, and the administrator knows.
    await t.stores.people.create({
      id: 'cy',
      name: 'Cy',
      email: 'cy@example.org',
      at: new Date('2026-12-20T10:00:00Z'),
    })
    expect(await asked('cy@example.org', '198.51.1.3')).toEqual({ busy: true })
    expect(await t.turnedAway()).toBeInstanceOf(Date)
    t.later(26 * 60 * MINUTE)
    expect(await asked('last@example.org', '198.51.1.3')).toEqual({ busy: false })
    expect(await t.turnedAway()).toBeNull()
  }, 60_000)

  test('are few for people nobody knows, and the ones Wica knows still get theirs', async () => {
    await t.byLink(t.browser(), ada, 'Ada')
    t.later(31 * MINUTE)
    t.sent.length = 0
    const all = await Promise.all(
      Array.from({ length: 300 }, (_, i) =>
        t.post(t.browser(), 'link', { email: `someone${i}@example.org` }, EVE),
      ),
    )
    expect(new Set(all.map((it) => it.status))).toEqual(new Set([202]))
    await Bun.sleep(100)
    expect(t.sent.length).toBeLessThanOrEqual(60)
    for (let i = 0; i < 400; i++)
      await t.post(t.browser(), 'link', { email: `other${i}@example.org` }, `203.0.113.${i % 250}`)
    await Bun.sleep(50)
    expect(t.sent.length).toBeLessThanOrEqual(201)
    expect(await ask(ada, EVE)).toBe(202)
    expect(lefts(ada)).toBe(1)
  }, 60_000)

  test('leave a few at a time, those for the people Wica knows first', async () => {
    await t.byLink(t.browser(), ada, 'Ada')
    t.later(31 * MINUTE)
    t.sent.length = 0
    Object.assign(t.state, { takes: 20, most: 0 })
    const strangers = Array.from({ length: 60 }, (_, i) =>
      t.post(t.browser(), 'link', { email: `someone${i}@example.org` }, `203.0.${i}.1`),
    )
    await Promise.all(strangers)
    expect(await ask(ada, EVE)).toBe(202)
    while (t.sent.length < 61) await Bun.sleep(10)
    // A server of emails refuses who opens many connections at once, and their emails with it.
    expect(t.state.most).toBeLessThanOrEqual(5)
    expect(t.sent.findIndex((it) => it.to === ada)).toBeLessThan(40)
  })

  test('that did not leave count for nothing', async () => {
    await t.byLink(t.browser(), ada, 'Ada')
    t.later(31 * MINUTE)
    t.state.down = true
    // The same answer each time, and for an address without an account.
    for (let i = 0; i < 8; i++)
      for (const email of [ada, 'nobody@example.org']) expect(await ask(email)).toBe(503)
    t.state.down = false
    t.later(5000)
    t.sent.length = 0
    expect(await ask(ada)).toBe(202)
    expect(lefts(ada)).toBe(1)
    // It broke between the look and the email: the answer cannot say so, and the next one leaves.
    t.later(31 * MINUTE)
    await ask('first@example.org')
    t.state.down = true
    expect(await ask(ada)).toBe(202)
    t.state.down = false
    t.later(5000)
    expect(await ask(ada)).toBe(202)
    expect(lefts(ada)).toBe(2)
  })
})

const slow = () => {
  let running = 0
  let most = 0
  return {
    most: () => most,
    hasher: {
      hash: async () => '',
      outdated: () => false,
      verify: async () => {
        most = Math.max(most, ++running)
        await Bun.sleep(5)
        running--
        return [true]
      },
    },
  }
}

describe('checks of passwords', () => {
  test('a crowd from one place makes nobody else wait behind it', async () => {
    const { hasher, most } = slow()
    const checks = boundedChecks(hasher, { atOnce: 2, waiting: 40, fromOne: 8 })
    const order: string[] = []
    const crowd = Array.from({ length: 400 }, () =>
      checks.verify(EVE, '', []).then(
        () => order.push('eve'),
        (cause: unknown) => {
          expect(cause).toBeInstanceOf(TooBusy)
          return 0
        },
      ),
    )
    const one = checks.verify(ADA, '', []).then(() => order.push('ada'))
    await Promise.all([...crowd, one])
    expect(order.indexOf('ada')).toBeLessThan(5)
    expect(order).toHaveLength(11)
    expect(most()).toBe(2)
  })

  test('a crowd from many places leaves room for someone Wica knows', async () => {
    const { hasher } = slow()
    const checks = boundedChecks(hasher, { atOnce: 2, waiting: 40, fromOne: 8 })
    const crowd = Array.from({ length: 400 }, (_, i) => checks.verify(`place ${i}`, '', []))
    let done = 0
    for (const it of crowd) it.then(() => done++).catch(() => {})
    const all = Promise.allSettled(crowd)
    expect(await checks.verify(knownPlace('ada'), '', [])).toEqual([true])
    // Those Wica knows and the others are served in turn, so she waits for a few and not for all.
    expect(done).toBeLessThan(6)
    const refused = (await all).filter((it) => it.status === 'rejected')
    expect(refused).toHaveLength(400 - 42)
  })

  test('a crowd of people Wica knows waits in a line that has an end too', async () => {
    const { hasher } = slow()
    const checks = boundedChecks(hasher, { atOnce: 2, waiting: 40, fromOne: 8 })
    const crowd = Array.from({ length: 400 }, (_, i) => checks.verify(knownPlace(`${i}`), '', []))
    const refused = (await Promise.allSettled(crowd)).filter((it) => it.status === 'rejected')
    expect(refused).toHaveLength(400 - 42)
  })

  test('a full line leaves room for who has nothing in it, at the cost of who has the most', async () => {
    const { hasher } = slow()
    const checks = boundedChecks(hasher, { atOnce: 2, waiting: 40, fromOne: 8 })
    const crowd = Promise.allSettled(
      Array.from({ length: 80 }, (_, i) => checks.verify(knownPlace(`eve ${i % 8}`), '', [])),
    )
    expect(await checks.verify(knownPlace('ada'), '', [])).toEqual([true])
    const refused = (await crowd).filter((it) => it.status === 'rejected')
    expect(refused.length).toBeGreaterThan(80 - 42)
    for (const it of refused) expect(it).toMatchObject({ reason: expect.any(TooBusy) })
  })

  for (const [where, crowded, mine] of [
    ['from as many places', (i: number) => `place ${i}`, ADA],
    ['from places Wica cannot tell apart', () => NOWHERE, NOWHERE],
    ['of people Wica knows', (i: number) => knownPlace(`${i}`), knownPlace('ada')],
    ['from the same place', () => SCHOOL, SCHOOL],
  ] as const)
    test(`a full line ${where} lets one more in, and one of those who wait goes out, at random`, async () => {
      const out = new Set<number>()
      for (let round = 0; round < 12; round++) {
        const { hasher } = slow()
        const checks = boundedChecks(hasher, { atOnce: 2, waiting: 8, fromOne: 8 })
        const crowd = Promise.allSettled(
          Array.from({ length: 10 }, (_, i) => checks.verify(crowded(i), '', [])),
        )
        expect(await checks.verify(mine, '', [])).toEqual([true])
        const refused = (await crowd).flatMap((it, i) => (it.status === 'rejected' ? [i] : []))
        expect(refused).toHaveLength(1)
        out.add(refused[0]!)
      }
      expect(out.size).toBeGreaterThan(1)
    })
})

test('someone with many marks of a known browser makes nobody else wait behind them', async () => {
  const waited: string[] = []
  const passwords: PasswordHasher = {
    hash: async (password) => `quick ${password}`,
    outdated: () => false,
    verify: async (password, hashes) => {
      await Bun.sleep(5)
      waited.push(password)
      return hashes.map((hash) => hash === `quick ${password}`)
    },
  }
  const t = await open({ emails: false, passwords })
  await t.post(t.browser(), 'password/create', account(ada, 'Ada'), ADA)
  const [eve, device] = [t.browser(), new SoftDevice('https://wica.test')]
  await t.post(eve, 'password/create', account('eve@example.org', 'Eve', OTHER), EVE)
  expect((await t.passkey(eve, device)).status).toBe(201)
  // Each entry by passkey from a browser without a cookie marks one more browser as known.
  const marked = await Promise.all(
    Array.from({ length: 40 }, async () => {
      const tab = t.browser()
      await t.byPasskey(tab, device)
      return tab
    }),
  )
  waited.length = 0
  const crowd = marked.flatMap((tab) =>
    Array.from({ length: 5 }, (_, i) =>
      t.post(tab, 'password/enter', { email: 'eve@example.org', password: `guess ${i}` }, EVE),
    ),
  )
  const mine = await t.post(t.browser(), 'password/enter', { email: ada, password: GOOD }, ADA)
  expect(mine.status).toBe(204)
  expect(waited.indexOf(GOOD)).toBeLessThan(8)
  await Promise.all(crowd)
  expect(waited.length).toBeLessThan(20)
})

test('a place on the network is one address, or the block one subscriber has', () => {
  expect(placeOf('::ffff:192.0.2.1')).toBe('192.0.2.1')
  expect(placeOf(' 192.0.2.1 ')).toBe('192.0.2.1')
  expect(placeOf('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2')
  expect(placeOf('2001:db8:1:2::9')).toBe('2001:db8:1:2')
  expect(placeOf('2001:DB8::9%eth0')).toBe('2001:db8:0:0')
  for (const none of [undefined, '', 'unknown', '1.2.3', 'a:b']) expect(placeOf(none)).toBeNull()
})
