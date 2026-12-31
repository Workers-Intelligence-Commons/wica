// Talking hands-free in a real browser (ADR 0106), with an invented provider, an invented microphone
// and no sound: each thing said leaves after a silence and its answer is read, one press stops it and
// keeps what was being said, leaving the room releases the microphone, a request stops it, and a
// machine that hums is never taken for a voice.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords } from './everyday.ts'
import { atField, press } from './ready.ts'

setDefaultTimeout(120_000)

const asked: string[] = []
let words = 'Water the beans tomorrow'
/** The provider: nothing leaves this computer. */
const invented = (async (input: string | URL | Request, init?: RequestInit) => {
  const { url } = new Request(input, init)
  if (url.includes('/audio/voices')) return Response.json({ data: [{ id: 'anne' }] })
  if (url.endsWith('/audio/transcriptions')) {
    asked.push('dictation')
    return Response.json({ text: words })
  }
  if (url.endsWith('/audio/speech')) {
    asked.push('reading')
    return Response.json({ audio_data: btoa('sound') })
  }
  return Response.json({ data: [] })
}) as typeof fetch

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('talk', { modelFetch: invented })
})
afterAll(() => t?.stop())

/**
 * A microphone in a quiet room, where someone speaks for a second and a half every seven, or where a
 * machine `hums`, loud until the browser learns to remove it. A sound that is read is heard by nobody.
 */
const nothingReal = () => {
  const page = globalThis as { hums?: true; microphone?: MediaStreamTrack }
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      async getUserMedia() {
        const context = new AudioContext()
        const voice = context.createOscillator()
        const level = context.createGain()
        const out = context.createMediaStreamDestination()
        voice.frequency.value = 160
        const now = context.currentTime
        level.gain.setValueAtTime(0.0001, now)
        if (page.hums) {
          level.gain.setValueAtTime(0.1, now + 0.05)
          level.gain.setTargetAtTime(0.01, now + 0.25, 0.08)
        } else
          for (let turn = 0; turn < 20; turn++)
            for (let syllable = 0; syllable < 5; syllable++) {
              const at = now + 1 + turn * 7 + syllable * 0.3
              level.gain.setTargetAtTime(0.4, at, 0.03)
              level.gain.setTargetAtTime(0.0001, at + 0.2, 0.03)
            }
        voice.connect(level).connect(out)
        voice.start()
        page.microphone = out.stream.getTracks()[0]!
        return out.stream
      },
    },
  })
  class Silent extends EventTarget {
    timer: ReturnType<typeof setTimeout> | undefined
    async play() {
      this.timer = setTimeout(() => this.dispatchEvent(new Event('ended')), 800)
    }
    pause() {
      clearTimeout(this.timer)
    }
  }
  Object.assign(globalThis, { Audio: Silent })
}

// Each part takes the seconds a person would, so two sizes are enough for what sizes change.
for (const size of SIZES.slice(0, 2))
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    const field = () => page.getByRole('textbox', { name: 'Message', exact: true })
    const talk = () => page.getByRole('button', { name: 'Talk out loud', exact: true })
    const stop = () => page.getByRole('button', { name: 'Stop talking out loud', exact: true })
    const does = (what: string) => page.locator('.wica-talk').getByText(what, { exact: true })
    const said = async () => {
      const { items } = await api<{ items: { kind: string }[] }>(
        page,
        'GET',
        `/api/conversations/${room}/messages`,
      )
      return items.filter(({ kind }) => kind === 'message').length
    }
    const released = () =>
      page.evaluate(() => (globalThis as { microphone?: MediaStreamTrack }).microphone?.readyState)

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      await context.addInitScript(nothingReal)
      await api(page, 'PUT', '/api/models/access/person/mistral/key', { key: 'sk-invented' })
      room = (await api(page, 'POST', '/api/agents', { name: `Plot ${SIZES.indexOf(size) + 1}` }))
        .id
      await api(page, 'PATCH', `/api/agents/${room}`, { model: 'wica/demo' })
      await page.goto(`${t.wica.url}/a/${room}`)
      await atField(page)
      await talk().waitFor()
    })
    afterAll(() => context?.close())

    test('each thing said is answered out loud, and it listens again', async () => {
      const before = asked.length
      await talk().focus()
      await page.keyboard.press('Enter')
      await does('Listening').waitFor()
      expect(await t.problems(page, size, 'listening')).toEqual([])
      await does('Reading the answer').waitFor()
      expect(await t.problems(page, size, 'reading')).toEqual([])
      await does('Listening').waitFor()
      expect(asked.slice(before)).toEqual(['dictation', 'reading'])
      expect(await said()).toBe(1)
    })

    test('stopped in the middle of a sentence, its words wait in the field', async () => {
      await press(stop())
      await talk().waitFor()
      await page.waitForFunction(
        () => document.querySelector('.wica-talk [aria-busy=true]') === null,
      )
      await page.goto(`${t.wica.url}/a/${room}`)
      await atField(page)
      await talk().waitFor()
      await field().fill('')
      await press(talk())
      await does('Listening').waitFor()
      // Someone speaks from the first second to the third, and a silence of three ends it.
      await page.waitForTimeout(2200)
      await press(stop())
      await page.waitForFunction(() =>
        [...document.querySelectorAll('textarea')].some(({ value }) => value.includes('beans')),
      )
      expect(await said()).toBe(1)
      expect(await released()).toBe('ended')
      await field().fill('')
    })

    test('leaving the room releases the microphone', async () => {
      await press(talk())
      await does('Listening').waitFor()
      expect(await released()).toBe('live')
      await page.getByRole('link', { name: /Home/u }).filter({ visible: true }).first().click()
      await page.waitForFunction(
        () => (globalThis as { microphone?: MediaStreamTrack }).microphone?.readyState === 'ended',
      )
      await page.goto(`${t.wica.url}/a/${room}`)
      await atField(page)
      await talk().waitFor()
      await field().fill('')
    })

    test('a machine that hums says nothing', async () => {
      const before = asked.length
      await page.evaluate(() => Object.assign(globalThis, { hums: true }))
      await press(talk())
      await does('Listening').waitFor()
      await page.waitForTimeout(6000)
      expect(asked.length).toBe(before)
      await press(stop())
      await talk().waitFor()
      expect(asked.length).toBe(before)
      await page.evaluate(() => Object.assign(globalThis, { hums: undefined }))
    })

    test('a request stops it, and says where to answer', async () => {
      words = 'tool please'
      try {
        await press(talk())
        await page
          .getByText(/^No longer listening\. .* asks something/u)
          .first()
          .waitFor()
        await talk().waitFor()
        await page.getByRole('button', { name: 'Allow once' }).first().waitFor()
        expect(await released()).toBe('ended')
        expect(await t.problems(page, size, 'asks')).toEqual([])
      } finally {
        words = 'Water the beans tomorrow'
      }
    })
  })
