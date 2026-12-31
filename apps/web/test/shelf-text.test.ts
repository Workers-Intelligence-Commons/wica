// The text of the shelf as the person changes it (ADR 0073): the pieces they change in place, and
// the draft that loses no word whatever the order of the saves, the answers and what others write.

import { describe, expect, test } from 'bun:test'
import { blocksOf, mergeTexts, wordsOf } from '@workers-intelligence-commons/wica-client/merge'
import { enterAt, marked, sourcePlace, ticked, wrapped } from '../src/shelf/blocks.ts'
import { around } from '../src/shelf/piece.ts'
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

const sentencesIn = (text: string) => text.match(/[^.\n]+\./gu)?.map((it) => it.trim()) ?? []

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

  test('keeps what is added at the edges of the open paragraph in sight, and out of Backspace', async () => {
    for (const [added, expected] of [
      [
        (t: string) => t.replace('Rendez-vous', 'Important. Rendez-vous'),
        'Important. Rendez-vous samedi.',
      ],
      [(t: string) => t.replace('samedi.', 'samedi. Merci.'), 'Rendez-vous samedi. Merci.'],
      [(t: string) => t.replace('Bonjour.\n\n', 'Bonjour. '), 'Bonjour. Rendez-vous samedi.'],
    ] as const) {
      const wica = server('Bonjour.\n\nRendez-vous samedi.\n\nFin.')
      const it = driven(wica, { at: null })
      it.draft.open(10, 29, 0)
      wica.agent(added)
      it.draft.heard(2)
      await settle(it)
      const { text, open } = it.draft.state()
      expect(text.slice(open!.start, open!.end)).toBe(expected)
    }
    const wica = server('Bonjour.\n\nRendez-vous samedi.')
    const it = driven(wica, { at: null })
    it.draft.open(10, 29, 0)
    wica.agent((t) => t.replace('Rendez-vous', 'La cour est fermée.\n\nRendez-vous'))
    it.draft.heard(2)
    await settle(it)
    it.draft.join()
    expect(it.draft.state().text).toBe('Bonjour.\n\nLa cour est fermée.Rendez-vous samedi.')
    it.draft.undo()
    expect(it.draft.state().text).toBe('Bonjour.\n\nLa cour est fermée.\n\nRendez-vous samedi.')
  })

  test('puts what is written where a paragraph was removed in a paragraph of its own', async () => {
    const wica = server('Un.\n\nDeux.\n\n## Fin')
    const it = driven(wica, { at: null })
    it.draft.open(5, 10, 5)
    wica.agent((t) => t.replace('Deux.\n\n', ''))
    it.draft.heard(2)
    await settle(it)
    it.draft.write('Je dicte.', null)
    expect(it.draft.state().text).toBe('Un.\n\nJe dicte.\n\n## Fin')
  })

  test('undoes what the person did and leaves what others wrote since', async () => {
    const wica = server('Un.\n\nDeux.\n\nTrois.')
    const it = driven(wica, { at: null })
    it.draft.open(5, 10, 5)
    it.draft.write('', null)
    it.draft.shut()
    expect(it.draft.state().text).toBe('Un.\n\nTrois.')
    await settle(it)
    wica.agent((t) => `${t}\n\nQuatre.`)
    it.draft.heard(wica.view().version)
    await settle(it)
    expect(it.draft.undo()).toBe(true)
    expect(it.draft.state().text).toBe('Un.\n\nDeux.\n\nTrois.\n\nQuatre.')
    expect(it.draft.redo()).toBe(true)
    expect(it.draft.state().text).toBe('Un.\n\nTrois.\n\nQuatre.')
  })

  test('says it when the last change can no longer be undone, and undoes nothing older on that press', async () => {
    const wica = server('Un.\n\nDeux.')
    const it = driven(wica, { at: null })
    it.draft.open(0, 3, 3)
    it.draft.write('Un. Premier ajout.', null)
    it.draft.open(20, 25, 5)
    it.draft.write('Deux. Second ajout.', null)
    await settle(it)
    wica.agent((t) => t.replace('Second ajout', 'Second ajout corrige'))
    it.draft.heard(wica.view().version)
    await settle(it)
    const before = it.draft.state().text
    expect(it.draft.undo()).toBe(false)
    expect(it.draft.state()).toMatchObject({ text: before, stuck: 'undo' })
    expect(it.draft.undo()).toBe(true)
    expect(it.draft.state()).toMatchObject({
      text: 'Un.\n\nDeux. Second ajout corrige.',
      stuck: null,
      back: { before },
    })
    // Doing it again opens the paragraph it changes, wherever the person went meanwhile.
    it.draft.open(5, 10, 0)
    expect(it.draft.redo()).toBe(true)
    const { text, open } = it.draft.state()
    expect(text.slice(open!.start, open!.end)).toBe('Un. Premier ajout.')
    it.draft.write('Un. Autre.', null)
    expect(it.draft.state().back).toBeNull()
  })

  test('says that two versions follow each other when undo brings one back beside the other', async () => {
    const first = 'Bonjour.\n\nChacun apporte un plat pour la table.\n\nFin.'
    const wica = server(first)
    const it = driven(wica, { at: null })
    it.draft.open(10, 47, 0)
    it.draft.write('', null)
    it.draft.shut()
    await settle(it)
    expect(wica.view().text).toBe('Bonjour.\n\nFin.')
    wica.agent(
      () => 'Bonjour a tous.\n\nChacun apporte un plat et une chaise pour la table.\n\nFin.',
    )
    it.draft.heard(wica.view().version)
    await settle(it)
    expect(it.draft.state().twice).toBe(false)
    expect(it.draft.undo()).toBe(true)
    const { text, twice } = it.draft.state()
    expect(text).toContain('Chacun apporte un plat pour la table.')
    expect(text).toContain('Chacun apporte un plat et une chaise pour la table.')
    expect(twice).toBe(true)
  })

  test('loses, doubles, glues and hides no sentence, whatever several do at the edges of paragraphs', async () => {
    let doubled = 0
    for (let seed = 1; seed <= 3000; seed++) {
      let state = seed
      const next = (n: number) => {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
        return Math.floor((state / 2_147_483_648) * n)
      }
      const first = ['Premier dit bonjour.', 'Second parle du jardin.', 'Dernier salue.']
      const wica = server(first.join('\n\n'))
      const written = [...first]
      const removed = new Set<string>()
      const alone = new Set<string>()
      let count = 0
      const sentence = (who: string) => {
        const words = `${who}${++count} ecrit sa phrase ${count}.`
        written.push(words)
        return words
      }
      const forget = (text: string) => sentencesIn(text).forEach((it) => removed.add(it))
      const people = ['Ada', 'Bob'].map((name) => {
        const it = driven(wica, { at: null })
        let caret = 0
        it.draft.chooses(() => [caret, caret])
        return { name, it, place: (at: number) => (caret = at) }
      })
      /** What a person sees: the paragraphs around the open piece, and what is in its field. */
      const sees = (it: ReturnType<typeof driven>) => {
        const { text, open } = it.draft.state()
        const { before, after } = around(text, open)
        const drawn = (blocks: typeof before) => blocks.map((b) => text.slice(b.start, b.end))
        const field = open === null ? [] : [text.slice(open.start, open.end)]
        return [...drawn(before), ...field, ...drawn(after)].join('\n\n')
      }
      const steps: string[] = []
      const check = () => {
        for (const { name, it } of people) {
          const { text, open } = it.draft.state()
          const seen = sees(it)
          if (seen.replace(/\s/gu, '') !== text.replace(/\s/gu, ''))
            throw new Error(JSON.stringify({ seed, hidden: name, text, open, steps }))
          if (/\.\S/u.test(text))
            throw new Error(JSON.stringify({ seed, glued: name, text, steps }))
        }
      }
      for (let step = 0; step < 30; step++) {
        const { name, it, place } = people[next(2)]!
        const { text, open } = it.draft.state()
        const blocks = blocksOf(text)
        const act = next(11)
        steps.push(`${name} ${act}`)
        switch (act) {
          case 0:
          case 1: {
            const block = blocks[next(blocks.length)]
            if (block === undefined) break
            it.draft.open(block.start, block.end, 0)
            place(next(2) === 0 ? 0 : block.end - block.start)
            break
          }
          case 2:
            it.draft.open(text.trimEnd().length, text.trimEnd().length, 0)
            place(0)
            break
          case 3:
          case 4: {
            if (open === null) break
            const words = text.slice(open.start, open.end)
            const said = sentence(name)
            if (words.trim() === '') alone.add(said)
            const all =
              words.trim() === ''
                ? said
                : next(2) === 0
                  ? `${said} ${words}`
                  : `${words.trimEnd()} ${said}`
            it.draft.write(all, null)
            place(next(2) === 0 ? 0 : all.length)
            break
          }
          case 5: {
            if (open === null) break
            // Enter at the end of the piece, and the caret waits in the new paragraph.
            const words = `${text.slice(open.start, open.end).trimEnd()}\n\n`
            if (words.trim() === '') break
            it.draft.write(words, null)
            place(words.length)
            break
          }
          case 6: {
            if (open === null || next(2) === 0) break
            forget(text.slice(open.start, open.end))
            it.draft.write('', null)
            place(0)
            if (next(2) === 0) it.draft.shut()
            break
          }
          case 7: {
            if (open === null) break
            const before = around(text, open).before.at(-1)
            if (!it.draft.join() || before === undefined) break
            const { text: whole, open: now } = it.draft.state()
            const at = before.end - before.start
            const words = whole.slice(now!.start, now!.end)
            const rest = words.slice(at)
            sentencesIn(words).forEach((said) => alone.delete(said))
            it.draft.write(rest === '' ? words : `${words.slice(0, at)} ${rest}`, null)
            place(at)
            break
          }
          case 8: {
            // A Wicamarade adds at an edge, removes a paragraph, joins two or cuts one.
            wica.agent((whole) => {
              const parts = whole.split(/\n\s*\n/u).filter((part) => part.trim() !== '')
              const at = next(Math.max(1, parts.length))
              const part = parts[at] ?? ''
              switch (next(6)) {
                case 0:
                  parts[at] = `${sentence('Wica')} ${part}`.trimEnd()
                  break
                case 1:
                  parts[at] = `${part} ${sentence('Wica')}`.trimStart()
                  break
                case 2: {
                  const said = sentence('Wica')
                  alone.add(said)
                  parts.splice(at, 0, said)
                  break
                }
                case 3:
                  forget(part)
                  parts.splice(at, 1)
                  break
                case 4:
                  if (at + 1 >= parts.length) break
                  parts.splice(at, 2, `${part} ${parts[at + 1]}`)
                  sentencesIn(parts[at]!).forEach((said) => alone.delete(said))
                  break
                default:
                  parts[at] = part.replace('. ', '.\n\n')
              }
              return parts.join('\n\n')
            })
            for (const one of people) one.it.draft.heard(wica.view().version)
            break
          }
          case 9:
            await it.answer(next(4) === 0 ? 'lost' : 'ok')
            for (const one of people) one.it.draft.heard(wica.view().version)
            break
          default:
            await it.tick()
        }
        check()
      }
      for (let round = 0; round < 4; round++)
        for (const { it } of people) {
          it.draft.heard(wica.view().version)
          await settle(it)
          check()
        }
      const held = wica.view().text
      const kept = sentencesIn(held)
      // Two paragraphs written apart stay apart unless someone joined them.
      for (const { start, end } of blocksOf(held)) {
        const own = sentencesIn(held.slice(start, end)).filter((said) => alone.has(said))
        if (own.length > 1) throw new Error(JSON.stringify({ seed, own, held, steps }))
      }
      const twice = wica.clashed() || people.some(({ it }) => it.draft.state().twice)
      if (twice) doubled += 1
      for (const said of written) {
        const times = kept.filter((it) => it === said).length
        if ((times === 0 && !removed.has(said)) || (times > 1 && !twice))
          throw new Error(JSON.stringify({ seed, said, times, twice, held, steps }))
      }
    }
    // One removes a paragraph while two others write in it: only then does it come back twice, and
    // the person is told.
    expect(doubled).toBeLessThan(200)
  })
})
