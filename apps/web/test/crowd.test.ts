// The crabs around the pile, without a page: what they weigh, what they want and what a hand does to
// them, each alone, then a whole hall lived for a while (the wica-interface skill, "What waits is a
// pile of stories").

import { describe, expect, test } from 'bun:test'
import { bodyAt, isFlying, STEP, step, throwBody } from '../src/rooms/crowd/bodies.ts'
import { createCrowd, type Crowd } from '../src/rooms/crowd/crowd.ts'
import { bodyRadius, type Floor, sizeFor } from '../src/rooms/crowd/floor.ts'
import { press, reach, release } from '../src/rooms/crowd/hand.ts'
import { KNOCK_DOWN, type Mood, newMind, type Senses, think } from '../src/rooms/crowd/minds.ts'

/** The same numbers at every run, so that a hall that fails fails again. */
function numbers(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return state / 4_294_967_296
  }
}

const hall = (width: number, height: number, pile: number, count: number, full: number): Floor => {
  const place = {
    width,
    height,
    pile: {
      left: (width - pile) / 2,
      right: (width + pile) / 2,
      top: (height - 324) / 2,
      bottom: (height + 324) / 2,
    },
  }
  return { ...place, size: sizeFor(count, place, full) }
}
const WIDE = hall(1100, 760, 400, 6, 112)
const HALLS: readonly [string, Floor, number][] = [
  ['a wide hall', WIDE, 6],
  ['a phone with thirty crabs', hall(360, 640, 230, 30, 72), 30],
  ['a hall whose pile leaves no way around', hall(300, 640, 240, 8, 72), 8],
]

const names = (count: number) => Array.from({ length: count }, (_, i) => `crab ${i}`)
const crowdIn = (floor: Floor, count: number, calm = false, seed = 7): Crowd => {
  const crowd = createCrowd(floor, { calm: () => calm, random: numbers(seed) })
  crowd.have(names(count))
  return crowd
}
/** Lives `seconds`, sixty times a second, and calls `each` after every frame. */
const live = (crowd: Crowd, seconds: number, each: () => void = () => {}) => {
  for (let i = 0; i < seconds * 60; i++) {
    crowd.live(1 / 60)
    each()
  }
}
const bodyOf = (crowd: Crowd, id: string) => crowd.crabs().find((c) => c.body.id === id)!.body
const places = (crowd: Crowd) => crowd.crabs().map(({ body }) => [body.x, body.y])

describe('a crab', () => {
  test('never stands on the pile nor leaves the hall, however it is thrown or carried', () => {
    for (const [name, floor, count] of HALLS) {
      const random = numbers(count)
      const crowd = crowdIn(floor, count)
      const wrong: string[] = []
      for (let turn = 0; turn < 60; turn++) {
        const id = `crab ${Math.floor(random() * count)}`
        crowd.carry(id, { x: random() * floor.width, y: random() * floor.height })
        live(crowd, 0.2)
        crowd.letGo(id, { x: (random() - 0.5) * 9000, y: (random() - 0.5) * 9000 })
        live(crowd, 0.5, () => {
          for (const { body } of crowd.crabs()) {
            const { pile } = floor
            const onPile =
              body.x > pile.left && body.x < pile.right && body.y > pile.top && body.y < pile.bottom
            const half = floor.size / 2 - 0.01
            const outside =
              body.x < half ||
              body.y < half ||
              body.x > floor.width - half ||
              body.y > floor.height - half
            if (onPile || outside || !Number.isFinite(body.x + body.y + body.angle))
              wrong.push(`${name}: ${body.id} at ${body.x}, ${body.y}`)
          }
        })
      }
      expect(wrong).toEqual([])
    }
  })

  test('thrown at another one moves it and puts it on its back', () => {
    const [thrown, hit] = [bodyAt('thrown', { x: 100, y: 100 }), bodyAt('hit', { x: 300, y: 100 })]
    throwBody(thrown, { x: 1200, y: 0 })
    expect(isFlying(thrown)).toBe(true)
    let hardest = 0
    for (let t = 0; t < 1; t += STEP)
      for (const knock of step([thrown, hit], WIDE, []))
        if (knock.id === 'hit' && knock.by === 'thrown') hardest = Math.max(hardest, knock.speed)
    expect(hardest).toBeGreaterThan(KNOCK_DOWN)
    expect(hit.x).toBeGreaterThan(300 + bodyRadius(WIDE))
    expect(thrown.x).toBeLessThan(hit.x)
  })

  test('goes around the pile with the hand that carries it to the other side', () => {
    for (const calm of [false, true]) {
      const crowd = crowdIn(WIDE, 1, calm)
      const { pile } = WIDE
      const middle = (pile.top + pile.bottom) / 2
      crowd.carry('crab 0', { x: pile.right + 120, y: middle })
      live(crowd, 2)
      crowd.carry('crab 0', { x: pile.left - 120, y: middle })
      live(crowd, 1.5)
      expect(Math.abs(bodyOf(crowd, 'crab 0').x - (pile.left - 120))).toBeLessThan(3)
      expect(Math.abs(bodyOf(crowd, 'crab 0').y - middle)).toBeLessThan(3)
    }
  })

  test('under a pointer or the focus stays where it is, whoever is thrown at it', () => {
    const crowd = crowdIn(WIDE, 6)
    live(crowd, 3)
    crowd.plant(new Set(['crab 0']))
    live(crowd, 1)
    const { x, y } = bodyOf(crowd, 'crab 0')
    crowd.carry('crab 1', { x: x < 550 ? x + 150 : x - 150, y })
    live(crowd, 0.5)
    crowd.letGo('crab 1', { x: x < 550 ? -2400 : 2400, y: 0 })
    live(crowd, 3)
    expect([bodyOf(crowd, 'crab 0').x, bodyOf(crowd, 'crab 0').y]).toEqual([x, y])
  })
})

describe('the crowd', () => {
  test('keeps every crab as big as a finger needs, however many there are on a phone', () => {
    expect(hall(360, 640, 230, 30, 72).size).toBeGreaterThanOrEqual(44)
    expect(hall(300, 420, 240, 30, 72).size).toBeGreaterThanOrEqual(44)
  })

  test('comes to the pile, and fights over the best place there', () => {
    const crowd = crowdIn(WIDE, 6)
    const { pile, size } = WIDE
    // Everyone is taken to the same corner, far from the pile.
    for (const id of names(6)) crowd.carry(id, { x: 60, y: 60 })
    live(crowd, 2)
    for (const id of names(6)) crowd.letGo(id, null)
    const moods = new Set<Mood>()
    live(crowd, 30, () => {
      for (const { mind } of crowd.crabs()) moods.add(mind.mood)
    })
    const far = ({ x, y }: { x: number; y: number }) =>
      Math.hypot(
        Math.max(pile.left - x, 0, x - pile.right),
        Math.max(pile.top - y, 0, y - pile.bottom),
      )
    const near = crowd.crabs().filter(({ body }) => far(body) < 1.5 * size)
    expect(near.length).toBeGreaterThanOrEqual(5)
    expect(moods.has('shoved')).toBe(true)
    expect(moods.has('cross')).toBe(true)
  })

  test('gets up after a throw: it flies, lies on its back, turns round, then wants its place again', () => {
    const crowd = crowdIn(WIDE, 1)
    crowd.carry('crab 0', { x: 100, y: 100 })
    live(crowd, 1)
    crowd.letGo('crab 0', { x: 0, y: 900 })
    const moods: Mood[] = []
    live(crowd, 8, () => {
      const mood = crowd.moodOf('crab 0')!
      if (moods.at(-1) !== mood) moods.push(mood)
    })
    expect(moods).toEqual(['flying', 'down', 'dizzy', 'eager'])
    expect(Math.abs(bodyOf(crowd, 'crab 0').angle)).toBeLessThan(0.1)
  })

  test('moves by itself in nothing for a person who asked for less motion', () => {
    const crowd = crowdIn(WIDE, 6, true)
    const before = places(crowd)
    live(crowd, 10)
    expect(places(crowd)).toEqual(before)
    // They still carry a crab, which stays where they put it, whatever the speed of their hand.
    crowd.carry('crab 0', { x: 80, y: 80 })
    live(crowd, 2)
    crowd.letGo('crab 0', { x: 2000, y: 0 })
    const put = places(crowd)
    live(crowd, 5)
    expect(places(crowd)).toEqual(put)
    expect(Math.hypot(put[0]![0]! - 80, put[0]![1]! - 80)).toBeLessThan(2)
  })
})

describe('what a crab wants', () => {
  const calm: Senses = {
    grip: 'free',
    flying: false,
    knock: null,
    place: { way: { x: 1, y: 0 }, far: 4 },
    nearest: null,
    rival: null,
    time: 0,
  }
  const eager = { ...newMind(() => 0.5), breath: 9 }
  const mood = (senses: Partial<Senses>, from = eager) =>
    think(from, { ...calm, ...senses }, 1 / 60, () => 0.4).mind.mood

  test('is its place at the pile, until something happens to it', () => {
    const { mind, tries } = think(eager, calm, 1 / 60, () => 0.4)
    expect(mind.mood).toBe('eager')
    expect(tries.walk).toEqual({ x: 1, y: 0 })
    expect(mood({ knock: { by: 'b', speed: 200 } })).toBe('shoved')
    expect(mood({ knock: { by: 'b', speed: 900 } })).toBe('down')
    // The pile and the edges only stop it, unless it hits them hard.
    expect(mood({ knock: { by: null, speed: 200 } })).toBe('eager')
    expect(mood({ grip: 'carried' })).toBe('carried')
    expect(mood({ grip: 'planted' })).toBe('planted')
  })

  test('is its own back on the one who shoved it, once', () => {
    const rival = { id: 'b', way: { x: 0, y: 1 }, far: 1.2 }
    const cross = { mood: 'cross', left: 2, rival: 'b', breath: 0 } as const
    const { mind, tries } = think(cross, { ...calm, rival }, 1 / 60, () => 0.4)
    expect(tries.leap?.y).toBeGreaterThan(0)
    expect(mind).toMatchObject({ mood: 'eager', rival: null })
  })
})

/** A hand that goes to each point in turn, one every 10 milliseconds. */
const goes = (...points: [number, number][]) =>
  points.reduce((hand, [x, y], i) => reach(hand, { x, y }, 10 * i), press({ x: 0, y: 0 }))

describe('a hand on a crab', () => {
  test('that slips a little as it clicks does not catch it', () => {
    // What a hand that shakes moves as it clicks.
    const slip = 12
    expect(goes([slip, 0], [0, slip], [-slip, 0]).caught).toBe(false)
    expect(release(goes([slip, 0], [0, 0]), 10)).toBeNull()
    expect(goes([24, 0]).caught).toBe(true)
  })

  test('throws it with its speed, and puts it down when it stopped first', () => {
    const hand = goes([0, 0], [20, 0], [40, 0], [60, 0])
    const speed = release(hand, 30)!
    expect(speed.x).toBeCloseTo(2000)
    expect(speed.y).toBeCloseTo(0)
    expect(release(hand, 300)).toBeNull()
  })
})
