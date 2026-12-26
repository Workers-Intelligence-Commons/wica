// The text of the shelf as the person changes it (ADR 0073): the pieces they change in place, and
// the draft that loses no word whatever the order of the saves, the answers and what others write.

import { describe, expect, test } from 'bun:test'
import { mergeTexts, wordsOf } from '@workers-intelligence-commons/wica-client/merge'
import { blocksOf, enterAt, marked, sourcePlace, ticked, wrapped } from '../src/shelf/blocks.ts'
import { createDraft, type DraftPorts, type KeptDraft } from '../src/shelf/draft.ts'

describe('the blocks of a text', () => {
  test('are cut at empty lines, never inside a piece of code', () => {
    const text = '\n# A\n\nb\nc\n  \n```js\nx\n\ny\n```\nafter\n\n~~~\nopen\n\nend'
    expect(blocksOf(text).map(({ start, end }) => text.slice(start, end))).toEqual([
      '# A',
      'b\nc',
      '```js\nx\n\ny\n```\nafter',
      '~~~\nopen\n\nend',
    ])
    expect(blocksOf('')).toEqual([])
  })

  test('go on as what they are when the person presses Enter', () => {
    expect(enterAt('one two', 3)).toEqual({ text: 'one\n\n two', caret: 5 })
    expect(enterAt('- milk', 6)).toEqual({ text: '- milk\n- ', caret: 9 })
    expect(enterAt('9. milk', 7).text).toBe('9. milk\n10. ')
    expect(enterAt('- [x] milk', 10).text).toBe('- [x] milk\n- [ ] ')
    expect(enterAt('- milk\n- ', 9)).toEqual({ text: '- milk\n\n', caret: 8 })
    expect(enterAt('```\na\n```', 5).text).toBe('```\na\n\n```')
  })

  test('take a mark and lose it again', () => {
    expect(wrapped('a bold b', 2, 6, '**')).toEqual({ text: 'a **bold** b', from: 4, to: 8 })
    expect(wrapped('a **bold** b', 4, 8, '**').text).toBe('a bold b')
    expect(marked('milk\nbread', 0, 10, 'tasks').text).toBe('- [ ] milk\n- [ ] bread')
    expect(marked('- [ ] milk\n- [x] bread', 0, 22, 'tasks').text).toBe('milk\nbread')
    expect(marked('- milk', 3, 3, 'title').text).toBe('## milk')
    expect(ticked('- [ ] a\n- [x] b\n- [ ] c', 1)).toBe('- [ ] a\n- [ ] b\n- [ ] c')
    expect(ticked('- [ ] a\n- [x] b\n- [ ] c', 2)).toBe('- [ ] a\n- [x] b\n- [x] c')
  })

  test('open where the person clicked', () => {
    const source = '## The **big** day'
    expect(source.slice(sourcePlace(source, 'The bi'))).toBe('g** day')
    expect(sourcePlace(source, '')).toBe(0)
  })
})

/** A Wica that holds one text, merges like the real one, and loses answers when told to. */
function server(text: string) {
  let version = 1
  let last: 'person' | 'agent' = 'agent'
  let twice = false
  const taken = new Set<string>()
  const view = () => ({ text, version, by: { kind: last, id: 'x' } as const })
  const put = (next: string, by: typeof last) => {
    if (next === text) return
    text = next
    version += 1
    last = by
  }
  return {
    view,
    /** Whether a save ever met other words at the same place. */
    clashed: () => twice,
    save({ was, text: mine, action }: { was: string; text: string; action: string }) {
      if (taken.has(action)) return { ...view(), twice: false }
      taken.add(action)
      const merged = mergeTexts(was, mine, text)
      twice ||= merged.twice
      put(merged.text, 'person')
      return { ...view(), twice: merged.twice }
    },
    agent: (change: (text: string) => string) => put(change(text), 'agent'),
  }
}

/** A draft over `wica`, whose clock and network the test moves by hand. */
function driven(wica: ReturnType<typeof server>, kept: { at: KeptDraft | null }) {
  let ids = 0
  let open = true
  const tasks = new Map<number, () => void>()
  const calls: { go: (how: 'ok' | 'lost' | 'cut') => void }[] = []
  const call = <A>(run: () => A) =>
    new Promise<never>((resolve) => {
      calls.push({
        go(how) {
          const value = how === 'cut' ? null : run()
          resolve(
            (how === 'ok'
              ? { ok: true, value }
              : { ok: false, failure: { _tag: 'NetworkFailed', cause: how } }) as never,
          )
        },
      })
    })
  const ports: DraftPorts = {
    read: () => call(wica.view),
    save: (save) => call(() => wica.save(save)),
    keep: (draft) => {
      if (open) kept.at = draft
    },
    newId: () => `${Math.random()}-${++ids}`,
    later(task) {
      const id = ++ids
      tasks.set(id, task)
      return () => void tasks.delete(id)
    },
  }
  return {
    draft: createDraft(ports, wica.view(), kept.at),
    calls,
    async answer(how: 'ok' | 'lost' | 'cut') {
      calls.shift()?.go(how)
      await Bun.sleep(0)
    },
    async tick() {
      const [first] = tasks
      if (first === undefined) return
      tasks.delete(first[0])
      first[1]()
      await Bun.sleep(0)
    },
    /** The page closes: nothing of it runs any more. */
    close: () => void (open = false),
    idle: () => tasks.size === 0 && calls.length === 0,
  }
}

const settle = async (it: ReturnType<typeof driven>) => {
  await Bun.sleep(0)
  for (let i = 0; i < 100 && !it.idle(); i++) {
    await it.answer('ok')
    await it.tick()
  }
}

describe('the draft of a text', () => {
  test('sends a save that got no answer again as it was, so nothing is written twice', async () => {
    const wica = server('one')
    const it = driven(wica, { at: null })
    it.draft.type('one two')
    await it.tick()
    it.draft.type('one two three')
    await it.answer('lost')
    expect(it.draft.state().saving).toBe('waiting')
    await settle(it)
    expect(wica.view().text).toBe('one two three')
    expect(it.draft.state()).toMatchObject({ text: 'one two three', saving: 'saved', others: null })
  })

  test('shows what a Wicamarade changed apart from what the person typed', async () => {
    const wica = server('We meet on Monday.\n\nBring cups.')
    const it = driven(wica, { at: null })
    it.draft.type('We all meet on Monday.\n\nBring cups.')
    wica.agent((text) => text.replace('cups', 'plates'))
    it.draft.heard(2)
    await settle(it)
    expect(it.draft.state().text).toBe('We all meet on Monday.\n\nBring plates.')
    expect(it.draft.state().others).toMatchObject({
      before: 'We all meet on Monday.\n\nBring cups.',
      by: { kind: 'agent' },
    })
    it.draft.type('We all meet on Tuesday.\n\nBring plates.')
    expect(it.draft.state().others?.before).toBe('We all meet on Tuesday.\n\nBring cups.')
    it.draft.seen()
    expect(it.draft.state().others).toBeNull()
  })

  test('is kept on this device until Wica took it, and goes on after the page was closed', async () => {
    const wica = server('one')
    const kept: { at: KeptDraft | null } = { at: null }
    const before = driven(wica, kept)
    before.draft.type('one two')
    await before.tick()
    before.draft.type('one two three')
    // The save reaches Wica, the page closes before its answer.
    wica.save(kept.at!.save!)
    wica.agent((text) => `zero ${text}`)
    const after = driven(wica, kept)
    await settle(after)
    expect(wica.view().text).toBe('zero one two three')
    expect(kept.at).toBeNull()
  })

  test('keeps what was typed when Wica refuses it', async () => {
    const it = driven(server('one'), { at: null })
    it.draft.type('one two')
    await it.tick()
    // The next save is refused for good.
    it.calls.length = 0
    const refused = createDraft(
      {
        read: async () => ({ ok: false, failure: { _tag: 'Forbidden' } }) as never,
        save: async () => ({ ok: false, failure: { _tag: 'Forbidden' } }) as never,
        keep: () => {},
        newId: () => 'a',
        later: () => () => {},
      },
      { text: 'one', version: 1, by: { kind: 'person', id: 'x' } },
    )
    refused.type('one two')
    refused.flush()
    await Bun.sleep(0)
    expect(refused.state()).toMatchObject({ text: 'one two', refused: { _tag: 'Forbidden' } })
  })

  test('loses no word, whatever comes in whatever order', async () => {
    for (let seed = 1; seed <= 2000; seed++) {
      let state = seed
      const next = (n: number) => {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
        return Math.floor((state / 2_147_483_648) * n)
      }
      const wica = server('alpha beta\n\ngamma delta\n\nepsilon')
      const kept: { at: KeptDraft | null } = { at: null }
      let it = driven(wica, kept)
      const written: string[] = []
      let twice = false
      const put = (text: string, word: string) => {
        const places = [...text.matchAll(/\s|$/gu)].map((m) => m.index)
        const at = places[next(places.length)]!
        return `${text.slice(0, at)} ${word}${text.slice(at)}`
      }
      for (let step = 0; step < 40; step++) {
        const word = `w${step}x`
        switch (next(7)) {
          case 0:
          case 1:
            written.push(word)
            it.draft.type(put(it.draft.state().text, word))
            break
          case 2:
            written.push(word)
            wica.agent((text) => put(text, word))
            it.draft.heard(wica.view().version)
            break
          case 3:
            await it.answer(next(3) === 0 ? 'cut' : next(2) === 0 ? 'lost' : 'ok')
            break
          case 4:
            await it.tick()
            break
          case 5:
            it.draft.flush()
            break
          default:
            // The page is closed and opened again.
            if (next(4) !== 0) break
            it.close()
            it = driven(wica, kept)
        }
        twice ||= it.draft.state().twice
      }
      it.draft.heard(wica.view().version)
      await settle(it)
      const held = wica.view().text
      const words = wordsOf(held)
      expect({ seed, text: it.draft.state().text }).toEqual({ seed, text: held })
      twice ||= it.draft.state().twice || wica.clashed()
      // A word is there twice only when both rewrote the same words.
      for (const word of written) {
        const times = words.filter((w) => w === word).length
        expect([seed, word, twice ? times > 0 : times === 1]).toEqual([seed, word, true])
      }
    }
  })
})
