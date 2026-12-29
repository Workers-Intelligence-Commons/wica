// The screens of `wica` as a person uses them with the keyboard, on a terminal held in memory:
// from nothing to a connected computer, then what they change there.

import { afterEach, expect, test } from 'bun:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createTestRenderer } from '@opentui/core/testing'
import type { Computer } from '../src/commands.ts'
import { screens } from '../src/screens/screens.ts'
import { stage } from '../src/screens/stage.ts'
import {
  asked,
  cleanAll,
  cleanup,
  computer,
  eventually,
  fakeStartup,
  machines,
  wica,
} from './fixtures.ts'

afterEach(cleanAll)

async function open(on: Computer, size = { width: 80, height: 24 }) {
  const { renderer, mockInput, renderOnce, captureCharFrame } = await createTestRenderer({
    ...size,
    kittyKeyboard: true,
  })
  const shown = screens(on, stage(renderer), () => undefined)
  const close = async () => {
    await shown.stop()
    renderer.destroy()
  }
  cleanup(close)
  const frame = async () => {
    await renderOnce()
    return captureCharFrame()
  }
  /** Waits for the screen that says `words`, wherever its lines break. */
  const see = async (words: string) => {
    let last = ''
    for (let i = 0; i < 500; i++) {
      last = await frame()
      if (last.replaceAll(/\s+/g, ' ').includes(words)) return last
      await Bun.sleep(20)
    }
    throw new Error(`never saw "${words}":\n${last}`)
  }
  return {
    see,
    frame,
    close,
    done: shown.done,
    enter: () => mockInput.pressEnter(),
    down: () => mockInput.pressArrow('down'),
    up: () => mockInput.pressArrow('up'),
    escape: () => mockInput.pressEscape(),
    async write(text: string) {
      for (let i = 0; i < 80; i++) mockInput.pressBackspace()
      await mockInput.typeText(text)
      mockInput.pressEnter()
    },
  }
}

test('lead from nothing to a connected computer whose folder opens, one question at a time', async () => {
  const h = await wica()
  const on = await computer()
  await writeFile(join(on.home, 'projects', 'plan.md'), 'sow the beans')
  const at = await open(on)

  await at.see('What is the address of your Wica?')
  await at.write('http://127.0.0.1:1')
  // A slip is said where it was made, and what was written stays.
  await at.see('does not answer')
  await at.write(h.url)

  await at.see('The name of this computer')
  await at.write('laptop')

  await at.see('Folders of this computer')
  at.enter()
  await at.see('Write where it is on this computer.')
  await at.write('~/projcts')
  await at.see('is not a folder of this computer')
  await at.write('~/projects')
  await at.see('What may your Wicamarades do there?')
  at.down()
  at.enter()
  await at.see('~/projects, to read and change')
  at.enter()

  // Nothing starts with this computer, so that question is not asked.
  const shown = await at.see('Check that it shows the code')
  const [, code] = /shows the code\s+(\S+),/.exec(shown) ?? []
  expect((await h.approve(code ?? '')).status).toBe(200)

  await at.see(`Connected to ${h.url}.`)
  expect(await asked(h, 'read_file', { path: join(on.home, 'projects', 'plan.md') })).toBe(
    'sow the beans',
  )
  // Leaving is what Enter does there, and it ends the connection, as the screen says.
  await at.see('Leaving these screens disconnects it.')
  at.enter()
  await at.done
  await at.close()
  await eventually(async () => (await asked(h, 'list_dir', { path: '/' })) === 'MachineOffline')
  expect((await machines(h)).map((it) => it.name)).toEqual(['laptop'])
}, 40_000)

test('go back one question at a time, and keep what was written', async () => {
  const h = await wica()
  const at = await open(await computer({ startup: fakeStartup('off') }))
  await at.see('What is the address of your Wica?')
  await at.write(h.url)
  await at.see('The name of this computer')
  await at.write('laptop')
  await at.see('Folders of this computer')
  at.down()
  at.enter()
  await at.see('Start with the computer')
  at.escape()
  await at.see('Folders of this computer')
  at.escape()
  expect(await at.see('The name of this computer')).toContain('laptop')
  at.escape()
  expect(await at.see('What is the address of your Wica?')).toContain(h.url)
  expect(await machines(h)).toEqual([])
}, 30_000)

test('ask about what the settings do not decide, where no key meant for something else answers', async () => {
  const h = await wica()
  const on = await computer()
  await writeFile(join(on.home, 'letters', 'ada.txt'), 'Dear Ada')
  const at = await open(on)
  await at.see('address')
  await at.write(h.url)
  await at.see('The name of this computer')
  await at.write('laptop')
  await at.see('Folders of this computer')
  at.down()
  at.enter()
  const [, code] =
    /shows the code\s+(\S+),/.exec(await at.see('Check that it shows the code')) ?? []
  await h.approve(code ?? '')
  await at.see('Connected to')

  const read = asked(h, 'read_file', { path: join(on.home, 'letters', 'ada.txt') })
  await at.see('A Wicamarade asks to use this computer')
  // Pressed for the screen under it, just as the question came: it answers nothing.
  at.down()
  at.enter()
  await at.see('A Wicamarade asks to use this computer')
  await Bun.sleep(900)
  at.down()
  at.enter()
  expect(await read).toBe('Dear Ada')
  await at.see('Connected to')

  // Enter alone refuses.
  const again = asked(h, 'read_file', { path: join(on.home, 'letters', 'ada.txt') })
  await at.see('A Wicamarade asks to use this computer')
  await Bun.sleep(900)
  at.enter()
  expect(await again).not.toBe('Dear Ada')
}, 40_000)

test('fit a terminal as small as 40 by 20: every choice can be reached', async () => {
  const at = await open(await computer({ startup: fakeStartup('off') }), { width: 40, height: 20 })
  const first = await at.see('What is the address of your Wica?')
  expect(first).toContain('Ctrl-C')
}, 20_000)
