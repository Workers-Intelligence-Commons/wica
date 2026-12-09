// The toasts of a page (the wica-interface skill, "Toasts, unless the person must act"): the way to
// show one stays the same function whatever the queue holds, so that an effect that shows a toast
// when an action failed shows it once, and a toast that offers an action waits for the person.

import { describe, expect, test } from 'bun:test'
import { createNotices, staysOpen } from '../src/notices.tsx'

const at = () => new Date('2026-12-09T10:00:00.000Z')

describe('the toasts of a page', () => {
  test('are shown and closed by functions that stay the same while the queue changes', () => {
    const notices = createNotices(() => '/a/papers', at)
    const { show, close } = notices
    // An effect that depends on `show`, as a failed action's does, runs again only when it changes.
    let runs = 0
    let seen = notices.show
    const effect = () => {
      if (notices.show !== seen) {
        seen = notices.show
        runs += 1
        notices.show({ text: 'The model failed.', warn: true })
      }
    }
    notices.show({ text: 'The model failed.', warn: true })
    for (let i = 0; i < 5; i += 1) effect()
    expect(runs).toBe(0)
    expect(notices.show).toBe(show)
    expect(notices.close).toBe(close)
    expect(notices.snapshot().queue).toHaveLength(1)
  })

  test('keep each toast in the log of its place, and close one by its id', () => {
    const notices = createNotices(() => '/a/papers', at)
    const seen: number[] = []
    const stop = notices.subscribe(() => seen.push(notices.snapshot().queue.length))
    notices.show({ text: 'One.' })
    notices.show({ text: 'Two.' })
    notices.close(notices.snapshot().queue[0]!.id)
    notices.show(null)
    stop()
    notices.show({ text: 'Three.' })
    expect(seen).toEqual([1, 2, 1, 0])
    expect(notices.snapshot().log.map((n) => [n.text, n.place, n.at])).toEqual([
      ['One.', '/a/papers', '2026-12-09T10:00:00.000Z'],
      ['Two.', '/a/papers', '2026-12-09T10:00:00.000Z'],
      ['Three.', '/a/papers', '2026-12-09T10:00:00.000Z'],
    ])
  })

  test('leave after their time even with an Undo, which the trash still offers; only an offer found nowhere else waits', () => {
    expect(staysOpen({ text: 'Gone.', action: { label: 'Undo', run: () => {} } })).toBe(false)
    expect(staysOpen({ text: 'Moved.', stays: true })).toBe(true)
    expect(staysOpen({ text: 'Saved.' })).toBe(false)
  })
})
