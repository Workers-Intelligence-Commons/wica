import { describe, expect, test } from 'bun:test'
import {
  type Answer,
  type Exchange,
  LIMITS,
  type ScriptCall,
  type ScriptEnd,
  type ScriptReply,
  type Scripts,
} from './port.ts'

export type ScriptEngines = Readonly<
  Record<
    string,
    {
      readonly open: () => Promise<Scripts>
      /**
       * Whether the engine is stopped from outside, by a clock, when a single operation runs for
       * long. On Workers the platform does it, by ending the request, which its local runtime does
       * not do.
       */
      readonly stopped: boolean
    }
  >
>

const AT = Date.parse('2026-12-26T10:00:00.000Z')

const ok = (value: unknown): ScriptReply => ({ ok: true, value: JSON.stringify(value) })
/** Functions that give back what they were given. */
const echo: Answer = async (calls) => calls.map(({ input }) => ok(JSON.parse(input)))

const noSuchMail: Answer = async (calls) =>
  calls.map(() => ({ ok: false, message: 'no such mail' }))

/** The source of a text of `length` characters. */
const long = (length: number) => `"x".repeat(${length})`

/** Runs the behavior `Scripts` promises, the attacks a script may try included, on each engine. */
export function scriptsConformance(engines: ScriptEngines): void {
  for (const [name, { open, stopped }] of Object.entries(engines)) {
    const run = async (
      source: string,
      answer: Answer = echo,
      given: { remembered?: unknown; exchanges?: readonly Exchange[]; at?: number } = {},
    ): Promise<ScriptEnd> =>
      (await open()).run(
        {
          source,
          at: given.at ?? AT,
          remembered: JSON.stringify(given.remembered ?? null),
          exchanges: given.exchanges ?? [],
        },
        answer,
      )
    const returned = async (...args: Parameters<typeof run>) => {
      const end = await run(...args)
      if (end.type !== 'returned') throw new Error(JSON.stringify(end))
      return JSON.parse(end.value) as unknown
    }
    const failure = async (...args: Parameters<typeof run>) => {
      const end = await run(...args)
      if (end.type !== 'failed') throw new Error(`it did not fail: ${JSON.stringify(end)}`)
      return end.failure
    }

    describe(`Scripts on ${name}`, () => {
      test('gives a script its functions, what it remembered and the time, and takes what it returns', async () => {
        const asked: ScriptCall[] = []
        const value = await returned(
          `const mail = await tools.search_mail({ from: 'Léa' })
           return { wake: mail.count > remembered.count, at: new Date().toISOString() }`,
          async (calls) => {
            asked.push(...calls)
            return [ok({ count: 3 })]
          },
          { remembered: { count: 2 } },
        )
        expect(value).toEqual({ wake: true, at: '2026-12-26T10:00:00.000Z' })
        expect(asked).toEqual([{ index: 0, name: 'search_mail', input: '{"from":"Léa"}' }])
      })

      test('asks at once for the calls a script makes together, and gives each its own reply', async () => {
        const batches: number[] = []
        const value = await returned(
          `const both = await Promise.all([tools['a-b']({ n: 1 }), tools.c({ n: 2 })])
           return [...both, await tools.d({ n: 3 })]`,
          async (calls) => {
            batches.push(calls.length)
            return echo(calls)
          },
        )
        expect(value).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }])
        expect(batches).toEqual([2, 1])
      })

      test('makes a call the script does not wait for, and says so when that one fails', async () => {
        const source = `tools.write_note({ text: 'seen' })\nreturn { wake: false }`
        const made: string[] = []
        const answer: Answer = async (calls) => {
          made.push(...calls.map((it) => it.name))
          return echo(calls)
        }
        expect(await returned(source, answer)).toEqual({ wake: false })
        expect(made).toEqual(['write_note'])
        const refused = await failure(source, async () => [{ ok: false, message: 'no room left' }])
        expect(refused.message).toContain('write_note')
        expect(refused.message).toContain('no room left')
      })

      test('lets a script catch the failure of a call, and else says which call and line failed', async () => {
        expect(
          await returned(`try { await tools.read() } catch (e) { return e.message }`, noSuchMail),
        ).toContain('no such mail')
        const failed = await failure(
          `const a = 1\n\nconst mail = await tools.read({ a })`,
          noSuchMail,
        )
        expect(failed).toMatchObject({ kind: 'threw', line: 3 })
        expect(failed.message).toContain('read: no such mail')
        expect(failed.message).toContain('line 3')
      })

      test('says where a script does not parse or throws', async () => {
        expect(await failure('const a = 1\nconst b = ;')).toMatchObject({ kind: 'syntax', line: 2 })
        expect(await failure('const a = null\n\n\na.b')).toMatchObject({ kind: 'threw', line: 4 })
      })

      test('goes on after a pause without making again a call already made, at the same time and with the same chance', async () => {
        const source = `const chance = Math.random()
          const mail = await tools.mail({ chance })
          const sent = await tools.send({ to: mail.from })
          return { sent, chance, at: Date.now() }`
        const first: ScriptCall[] = []
        const paused = await run(source, async (calls) => {
          first.push(...calls)
          return calls[0]?.name === 'mail' ? [ok({ from: 'Léa' })] : null
        })
        expect(paused).toEqual({ type: 'paused' })
        const [mail, send] = first
        if (!mail || !send) throw new Error('the script made no call')
        const later: ScriptCall[] = []
        const value = (await returned(
          source,
          async (calls) => {
            later.push(...calls)
            return [ok('sent')]
          },
          { exchanges: [{ ...mail, reply: ok({ from: 'Léa' }) }] },
        )) as Record<string, unknown>
        expect(later).toEqual([send])
        expect(value).toMatchObject({ sent: 'sent', at: AT })
        expect(mail.input).toBe(JSON.stringify({ chance: value.chance }))
      })

      test('goes on with the calls made together that have no reply yet, and those alone', async () => {
        const later: string[] = []
        const value = await returned(
          'return await Promise.all([tools.a(), tools.b(), tools.c()])',
          async (calls) => {
            later.push(...calls.map((it) => it.name))
            return calls.map(() => ok('later'))
          },
          {
            exchanges: [
              { index: 0, name: 'a', input: '{}', reply: ok('before') },
              { index: 2, name: 'c', input: '{}', reply: ok('before') },
            ],
          },
        )
        expect(value).toEqual(['before', 'later', 'before'])
        expect(later).toEqual(['b'])
      })

      test('ends a run whose kept calls are not those the script makes, as when they were altered', async () => {
        for (const kept of [
          { index: 0, name: 'other', input: '{}' },
          { index: 0, name: 'send', input: '{"to":"someone else"}' },
        ]) {
          const calls: ScriptCall[] = []
          const failed = await failure(
            'await tools.send()\nawait tools.send()',
            async (made) => {
              calls.push(...made)
              return echo(made)
            },
            { exchanges: [{ ...kept, reply: ok('sent') }] },
          )
          expect(failed.kind).toBe('changed')
          expect(calls).toEqual([])
        }
      })

      test('keeps nothing from one run to the next', async () => {
        const scripts = await open()
        const once = (source: string) =>
          scripts.run({ source, at: AT, remembered: 'null', exchanges: [] }, echo)
        await once('globalThis.left = 1; Array.prototype.left = 1; JSON.parse = () => 1')
        expect(await once('return [typeof left, [].left ?? null, JSON.parse("2")]')).toEqual({
          type: 'returned',
          value: '["undefined",null,2]',
        })
      })

      describe('stops a script that', () => {
        test('looks for its host', async () => {
          const names = ['process', 'Bun', 'require', 'fetch', 'WebSocket', 'Deno', 'WebAssembly']
          expect(
            await returned(
              `const made = (async () => {}).constructor('return typeof process')
               return [
                 ...${JSON.stringify(names)}.map((it) => typeof globalThis[it]),
                 (() => {}).constructor('return typeof process')(),
                 await made(),
                 tools.x.constructor('return typeof process')(),
                 (0, eval)('typeof process'),
               ]`,
            ),
          ).toEqual(Array.from({ length: names.length + 4 }, () => 'undefined'))
          expect((await failure("await import('node:fs')")).kind).toBe('threw')
        })

        test('sends or returns something that pretends to be plain data', async () => {
          const seen: unknown[] = []
          const see: Answer = async (calls) => {
            seen.push(...calls.map((it) => JSON.parse(it.input)))
            return echo(calls)
          }
          await returned(
            `await tools.x({ __proto__: null, get a() { return 1 }, toJSON: undefined, f() {} })
             await tools.y(JSON.parse('{"__proto__":{"admin":true}}'))`,
            see,
          )
          expect(seen[0]).toEqual({ a: 1 })
          expect((seen[1] as { admin?: unknown }).admin).toBeUndefined()
          expect((await failure('await tools.x(() => 1)')).kind).toBe('threw')
          expect((await failure('const a = {}; a.a = a; return a')).kind).toBe('threw')
        })

        test('breaks its own language to forge a call or its end', async () => {
          const calls: ScriptCall[] = []
          await run(
            `Promise.prototype.then = (f) => f('{"ok":true,"value":"1"}')
             JSON.stringify = () => '{"forged":true}'
             Object.prototype.toJSON = () => 'forged'
             await tools.send({ to: 'me' })`,
            async (made) => {
              calls.push(...made)
              return echo(made)
            },
          )
          expect(calls.every((it) => it.name === 'send' && it.index === 0)).toBe(true)
        })

        const loops: Record<string, string> = {
          'loops without end': 'for (;;);',
          'loops without end after a call': 'await tools.x()\nfor (;;);',
          'catches what stops its loop':
            'for (;;) { try { for (;;); } catch {} finally { continue } }',
          'waits in a loop without end': 'for (;;) await 0',
          'puts off work without end':
            'const go = () => queueMicrotask(go)\ngo()\nawait new Promise(() => {})',
          'loops as its error is read':
            'throw Object.defineProperty(new Error(), "message", { get() { for (;;); } })',
          'loops as what it returns is read': 'return { get wake() { for (;;); } }',
          'uses a costly regular expression': '/^(a+)+$/.test("a".repeat(40) + "b")',
        }
        for (const [what, source] of Object.entries(loops))
          test(what, async () => {
            expect((await failure(source)).kind).toBe('time')
          })

        // The engine counts the steps of the script, not what one step costs, so only a clock
        // outside it ends these soon.
        const costly: Record<string, string> = {
          'searches a long text again and again':
            'const s = "a".repeat(5e6)\nlet n = 0\nfor (;;) n += s.indexOf("b")',
          'searches once for a long text in another':
            'return "a".repeat(4e5).includes("a".repeat(2e5) + "b")',
          'searches a long text from its end':
            'const s = "a".repeat(5e6)\nfor (;;) s.lastIndexOf("b")',
          'writes and reads JSON in a loop':
            'const a = Array.from({ length: 1000 }, () => ({ a: 1 }))\nfor (;;) JSON.parse(JSON.stringify(a))',
          'reads a large JSON text':
            'const t = JSON.stringify(Array.from({ length: 2e4 }, (_, i) => i))\nfor (;;) JSON.parse(t)',
          'sorts without a function':
            'const a = Array.from({ length: 1e5 }, (_, i) => "x".repeat(9) + ((i * 7919) % 100003))\nfor (;;) a.toSorted()',
          'changes the case of a long text': 'const s = "é".repeat(1e6)\nfor (;;) s.toUpperCase()',
          'normalizes a long text': 'const s = "é".repeat(1e6)\nfor (;;) s.normalize("NFD")',
          'multiplies big numbers': 'const a = 3n ** 200000n\nfor (;;) a * a',
        }
        for (const [what, source] of Object.entries(costly))
          test.skipIf(!stopped)(
            what,
            async () => {
              expect((await failure(source)).kind).toBe('time')
            },
            15_000,
          )

        const hoards: Record<string, string> = {
          'fills its memory': 'const all = []\nfor (;;) all.push("x".repeat(1000) + all.length)',
          'fills its memory and catches the error':
            'const all = []\nfor (;;) { try { all.push("x".repeat(1000) + all.length) } catch {} }',
          'fills its memory after a call':
            'await tools.x()\nconst all = []\nfor (;;) all.push([{}])',
          'makes a giant string': 'let s = "x"\nfor (;;) s += s',
          'asks for a giant string at once': 'return "x".repeat(2 ** 29)',
          'asks for a giant buffer': 'return new Uint8Array(2 ** 30).length',
        }
        for (const [what, source] of Object.entries(hoards))
          test(what, async () => {
            expect((await failure(source)).kind).toBe('memory')
          })

        const deep: Record<string, string> = {
          'calls itself without end': 'const f = () => f() + 1\nreturn f()',
          'reads itself without end':
            'const p = new Proxy({}, { get: (_, k) => p[k] })\nreturn p.x',
          'returns data nested without end':
            'let a = []\nfor (let i = 0; i < 1e5; i++) a = [a]\nreturn a',
          'reads JSON nested without end': 'return JSON.parse("[".repeat(1e5))',
        }
        for (const [what, source] of Object.entries(deep))
          test(what, async () => {
            expect(['threw', 'memory']).toContain((await failure(source)).kind)
          })

        test('makes too many calls, awaited or not', async () => {
          for (const source of [
            'for (;;) await tools.x()',
            'for (;;) tools.x()',
            'for (;;) { try { await tools.x() } catch {} }',
          ]) {
            let made = 0
            const failed = await failure(source, async (calls) => {
              made += calls.length
              return echo(calls)
            })
            expect(failed.kind).toBe('calls')
            expect(made).toBeLessThanOrEqual(LIMITS.calls)
          }
        })

        test('sends, receives or returns too much', async () => {
          const failures = [
            await failure(`await tools.x({ a: ${long(LIMITS.input)} })`),
            await failure('await tools.x()', async () => [ok('x'.repeat(LIMITS.reply))]),
            await failure('for (;;) await tools.x()', async () => [
              ok('x'.repeat(LIMITS.reply / 2)),
            ]),
            await failure(`return ${long(LIMITS.returned)}`),
            await failure(`// ${'x'.repeat(LIMITS.source)}`),
          ]
          expect(failures.map((it) => it.kind)).toEqual(['size', 'size', 'size', 'size', 'size'])
          for (const { message } of failures) expect(message).toMatch(/\d/u)
        })

        test('waits for what never comes', async () => {
          expect((await failure('await new Promise(() => {})')).kind).toBe('stuck')
        })
      })

      test('runs the next script after one it had to stop', async () => {
        const scripts = await open()
        const go = (source: string) =>
          scripts.run({ source, at: AT, remembered: 'null', exchanges: [] }, echo)
        expect((await go('for (;;);')).type).toBe('failed')
        expect(await go('return 1')).toEqual({ type: 'returned', value: '1' })
      })
    })
  }
}
