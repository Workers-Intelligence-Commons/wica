// The voice in a real browser (ADR 0103), with an invented provider, an invented microphone and no
// sound: the buttons show once someone's key can do it, what is said lands in the field, and an
// answer is read part after part until it is stopped.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, asksFromHome, everyday, SIZES, sizeWords, tells } from './everyday.ts'
import { press, ready } from './ready.ts'

setDefaultTimeout(120_000)

const asked: string[] = []
/** The provider: nothing leaves this computer. */
const invented = (async (input: string | URL | Request, init?: RequestInit) => {
  const { url } = new Request(input, init)
  if (url.includes('/audio/voices')) return Response.json({ data: [{ id: 'anne' }] })
  if (url.endsWith('/audio/transcriptions')) {
    asked.push('dictation')
    return Response.json({ text: 'Water the beans tomorrow' })
  }
  if (url.endsWith('/audio/speech')) {
    asked.push('reading')
    return Response.json({ audio_data: btoa('sound') })
  }
  return Response.json({ data: [] })
}) as typeof fetch

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('voice', { modelFetch: invented })
})
afterAll(() => t?.stop())

/** A microphone that hears one low note, and a sound that lasts a moment and is heard by nobody. */
const nothingReal = () => {
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      async getUserMedia() {
        if ((globalThis as { refuses?: true }).refuses) throw new Error('no')
        const context = new AudioContext()
        const note = context.createOscillator()
        const out = context.createMediaStreamDestination()
        note.connect(out)
        note.start()
        return out.stream
      },
    },
  })
  class Silent extends EventTarget {
    timer: ReturnType<typeof setTimeout> | undefined
    async play() {
      this.timer = setTimeout(() => this.dispatchEvent(new Event('ended')), 1500)
    }
    pause() {
      clearTimeout(this.timer)
    }
  }
  Object.assign(globalThis, { Audio: Silent })
}

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    const field = () => page.getByRole('textbox', { name: 'Message', exact: true })
    const dictate = () => page.getByRole('button', { name: 'Dictate', exact: true })
    const stop = () => page.getByRole('button', { name: 'Stop and write it down' })
    const listen = () => page.getByRole('button', { name: 'Listen to this answer' }).first()

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      await context.addInitScript(nothingReal)
      // The key of the size before would have the invented provider answer.
      await api(page, 'DELETE', '/api/models/access/person/mistral').catch(() => undefined)
      room = (await api(page, 'POST', '/api/agents', { name: `Plot ${SIZES.indexOf(size) + 1}` }))
        .id
      await tells(page, room, 'Good morning')
    })
    afterAll(() => context?.close())

    test('shows no button while nobody pays for a voice', async () => {
      await api(page, 'DELETE', '/api/models/access/person/mistral').catch(() => undefined)
      await page.goto(`${t.wica.url}/a/${room}`)
      await field().waitFor()
      await page.waitForTimeout(500)
      expect(await dictate().count()).toBe(0)
      expect(await listen().count()).toBe(0)
      await api(page, 'PUT', '/api/models/access/person/mistral/key', { key: 'sk-invented' })
      await page.reload()
      await dictate().waitFor()
      await listen().waitFor()
    })

    test('what is said lands after what was written, and is sent by the person alone', async () => {
      const before = asked.length
      await field().fill('For Monday:')
      await press(dictate())
      await stop().waitFor()
      expect(await t.problems(page, size, 'recording')).toEqual([])
      await page.waitForTimeout(700)
      await stop().click()
      await page.waitForFunction(() =>
        [...document.querySelectorAll('textarea')].some(({ value }) => value.includes('beans')),
      )
      expect(await field().inputValue()).toBe('For Monday: Water the beans tomorrow')
      expect(asked.length).toBe(before + 1)
      const { items } = await api<{ items: unknown[] }>(
        page,
        'GET',
        `/api/conversations/${room}/messages`,
      )
      expect(JSON.stringify(items)).not.toContain('beans')
      await field().fill('')
    })

    if (size.width < 768)
      test('the microphone of the folded field records at one press, and stays under it', async () => {
        await page.reload()
        await page.locator('.wica-folded').waitFor()
        await dictate().waitFor()
        await page.waitForTimeout(500)
        const at = async (button: ReturnType<typeof dictate>) => {
          const { x, y } = (await button.boundingBox())!
          return [Math.round(x), Math.round(y)]
        }
        const before = await at(dictate())
        await dictate().click()
        await stop().waitFor()
        await page.waitForTimeout(700)
        // A pixel is what rounding takes.
        const now = await at(stop())
        expect(now.map((one, i) => Math.abs(one - before[i]!) <= 1)).toEqual([true, true])
        expect(await page.locator('.wica-folded').count()).toBe(1)
        expect(await t.problems(page, size, 'recording-folded')).toEqual([])
        await stop().click()
        await page.getByRole('button', { name: 'Send', exact: true }).waitFor()
        expect(await field().inputValue()).toBe('Water the beans tomorrow')
        expect(await page.locator('.wica-folded').count()).toBe(0)
        await field().fill('')
      })

    test('Escape forgets it, and a refused microphone says what to do', async () => {
      const before = asked.length
      await ready(page)
      await dictate().focus()
      await page.keyboard.press('Enter')
      await stop().waitFor()
      await page.keyboard.press('Escape')
      await dictate().waitFor()
      await page.evaluate(() => Object.assign(globalThis, { refuses: true }))
      await dictate().click()
      await page.getByText('does not let Wica use the microphone').first().waitFor()
      await page.evaluate(() => Object.assign(globalThis, { refuses: undefined }))
      expect(await field().inputValue()).toBe('')
      expect(asked.length).toBe(before)
    })

    test('an answer is read aloud, and stopped, by the keyboard too', async () => {
      const before = asked.length
      await listen().click()
      const quiet = page.getByRole('button', { name: 'Stop reading it aloud' })
      await quiet.waitFor()
      await quiet.getByText('Stop').waitFor()
      expect(await t.problems(page, size, 'reading')).toEqual([])
      expect(asked.length).toBe(before + 1)
      await quiet.focus()
      await page.keyboard.press('Enter')
      await listen().waitFor()
      // Read to its end, it stops by itself.
      await page.keyboard.press('Enter')
      await quiet.waitFor()
      await listen().waitFor()
      expect(asked.length).toBe(before + 2)
    })

    test('dictates a question from Home', async () => {
      await asksFromHome(page, t.wica.url, size)
      await dictate().first().waitFor()
      await dictate().first().click()
      await stop().waitFor()
      await page.waitForTimeout(500)
      await stop().click()
      await page.waitForFunction(() =>
        [...document.querySelectorAll('textarea')].some(({ value }) => value.includes('beans')),
      )
      expect(await t.problems(page, size, 'home')).toEqual([])
      await page.locator('.wic-composer-field').first().fill('')
    })
  })
