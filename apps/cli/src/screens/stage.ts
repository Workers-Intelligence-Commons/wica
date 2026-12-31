// One question on the screen at a time, answered with the keyboard or the mouse. A question put over
// another gives it back once it is answered.

import {
  BoxRenderable,
  type CliRenderer,
  InputRenderable,
  InputRenderableEvents,
  type KeyEvent,
  type Renderable,
  type RenderContext,
  RGBA,
  SelectRenderable,
  SelectRenderableEvents,
  TextAttributes,
  TextRenderable,
} from '@opentui/core'
import { say } from '../language/language.ts'

/** The person went back instead of answering. */
export const BACK = Symbol('back')
export type Back = typeof BACK

/** Lines that change while they are shown. */
export type Live = {
  readonly now: () => readonly string[]
  readonly watch: (changed: () => void) => () => void
}

type Shown = {
  readonly title: string
  readonly text: readonly string[] | Live
  /** What Escape does, such as `go back`; `null` when there is nothing to go back to. */
  readonly back: string | null
}

export type Choice<T> = { readonly name: string; readonly detail?: string; readonly value: T }

export type Stage = {
  readonly choose: <T>(
    shown: Shown & {
      readonly choices: readonly Choice<T>[]
      readonly start?: T
      /** For a question that comes by itself: a key meant for what it covers does not answer it. */
      readonly sudden?: boolean
    },
  ) => Promise<T | Back>
  readonly write: (
    shown: Shown & {
      readonly value: string
      readonly placeholder?: string
      /** What is wrong with what was written, or `null` to take it. */
      readonly check?: (written: string) => Promise<string | null>
    },
  ) => Promise<string | Back>
  /** Shows its text until `until` ends; going back calls `stop`, and `until` then has to end. */
  readonly wait: <T>(
    shown: Shown & { readonly until: Promise<T>; readonly stop: () => void },
  ) => Promise<T>
}

/** How long a sudden question takes no key. */
const SUDDEN_MS = 700
const RED = '#c62f26'
const PAPER = '#f2ead9'

export function stage(renderer: CliRenderer): Stage {
  // The renderer is its own context; only its types miss it under `exactOptionalPropertyTypes`.
  const context = renderer as unknown as RenderContext
  const ink = RGBA.defaultForeground()
  const clear = RGBA.fromValues(0, 0, 0, 0)
  const covered: { readonly box: Renderable; readonly focus: () => void }[] = []

  /** Puts a question on the screen, over the present one. */
  function put(shown: Shown, keys: string, onBack: () => void) {
    const box = new BoxRenderable(context, {
      width: '100%',
      height: '100%',
      maxWidth: 84,
      paddingX: 2,
      paddingY: 1,
      flexDirection: 'column',
      gap: 1,
    })
    box.add(
      new TextRenderable(context, {
        content: ` ${shown.title} `,
        fg: PAPER,
        bg: RED,
        attributes: TextAttributes.BOLD,
        alignSelf: 'flex-start',
        flexShrink: 0,
      }),
    )
    const { text } = shown
    const live = 'now' in text ? text : null
    const lines = () => (live ? live.now() : (text as readonly string[])).join('\n\n')
    const body = new TextRenderable(context, {
      content: lines(),
      fg: ink,
      wrapMode: 'word',
      flexShrink: 0,
      selectable: true,
    })
    box.add(body)
    const unwatch = live?.watch(() => {
      body.content = lines()
    })
    const help = [
      keys,
      shown.back === null ? '' : say('screens', 'keyBack', { what: shown.back }),
      say('screens', 'keyLeave'),
    ]
    const foot = new TextRenderable(context, {
      content: help.filter((it) => it !== '').join('   '),
      fg: ink,
      attributes: TextAttributes.DIM,
      flexShrink: 0,
    })
    const under = covered.at(-1)
    if (under) under.box.visible = false
    renderer.root.add(box)
    const escape = (key: KeyEvent) => {
      if (key.name === 'escape' && shown.back !== null && covered.at(-1)?.box === box) onBack()
    }
    renderer.keyInput.on('keypress', escape)
    return {
      box,
      foot,
      /** Shows it, with the keys going to what `focus` gives them to. */
      show(focus: () => void) {
        box.add(foot)
        covered.push({ box, focus })
        focus()
      },
      close() {
        unwatch?.()
        renderer.keyInput.off('keypress', escape)
        const top = covered.at(-1)?.box === box
        covered.splice(
          covered.findIndex((it) => it.box === box),
          1,
        )
        box.destroyRecursively()
        const back = covered.at(-1)
        if (!top || !back) return
        back.box.visible = true
        back.focus()
      },
    }
  }

  return {
    choose: ({ choices, start, sudden = false, ...shown }) =>
      new Promise((resolve) => {
        /** Whether it takes keys: they neither answer it nor move its choice before. */
        let ready = !sudden
        const end = (value: Parameters<typeof resolve>[0]) => {
          if (!ready) return
          question.close()
          resolve(value)
        }
        const question = put(shown, say('screens', 'keysChoose'), () => end(BACK))
        const detailed = choices.some((it) => it.detail !== undefined)
        const select = new SelectRenderable(context, {
          options: choices.map((it) => ({ name: it.name, description: it.detail ?? '' })),
          selectedIndex: Math.max(
            0,
            choices.findIndex((it) => it.value === start),
          ),
          showDescription: detailed,
          height: choices.length * (detailed ? 2 : 1),
          flexShrink: 1,
          showScrollIndicator: true,
          wrapSelection: true,
          backgroundColor: clear,
          focusedBackgroundColor: clear,
          textColor: ink,
          focusedTextColor: ink,
          descriptionColor: ink,
          selectedBackgroundColor: RED,
          selectedTextColor: PAPER,
          selectedDescriptionColor: PAPER,
          onMouseDown(event) {
            if (!ready) return
            const row = Math.floor((event.y - this.y) / (detailed ? 2 : 1))
            if (choices.length * (detailed ? 2 : 1) > this.height || !choices[row]) return
            this.setSelectedIndex(row)
            this.selectCurrent()
          },
        })
        select.on(SelectRenderableEvents.ITEM_SELECTED, (index: number) => {
          const chosen = choices[index]
          if (chosen) end(chosen.value)
        })
        question.box.add(select)
        question.box.focusable = true
        question.show(() => (ready ? select : question.box).focus())
        if (sudden)
          setTimeout(() => {
            ready = true
            if (covered.at(-1)?.box === question.box) select.focus()
          }, SUDDEN_MS)
      }),

    write: ({ value, placeholder = '', check, ...shown }) =>
      new Promise((resolve) => {
        const question = put(shown, say('screens', 'keysWrite'), () => {
          question.close()
          resolve(BACK)
        })
        const line = new BoxRenderable(context, {
          border: true,
          borderColor: ink,
          paddingX: 1,
          height: 3,
          flexShrink: 0,
        })
        const input = new InputRenderable(context, {
          value,
          placeholder,
          width: '100%',
          backgroundColor: clear,
          focusedBackgroundColor: clear,
          textColor: ink,
          focusedTextColor: ink,
        })
        line.add(input)
        question.box.add(line)
        const problem = new TextRenderable(context, {
          content: '',
          fg: ink,
          attributes: TextAttributes.BOLD,
          wrapMode: 'word',
          flexShrink: 0,
          visible: false,
        })
        question.box.add(problem)
        let checking = false
        input.on(InputRenderableEvents.ENTER, () => {
          if (checking) return
          const written = input.value.trim()
          checking = true
          problem.content = say('screens', 'moment')
          problem.visible = check !== undefined
          void (check?.(written) ?? Promise.resolve(null)).then((why) => {
            checking = false
            if (question.box.isDestroyed) return
            if (why === null) {
              question.close()
              return resolve(written)
            }
            problem.content = why
            problem.visible = true
          })
        })
        question.show(() => input.focus())
      }),

    async wait({ until, stop, ...shown }) {
      const question = put(shown, '', stop)
      // Nothing takes the keys of what it covers.
      question.box.focusable = true
      question.show(() => question.box.focus())
      try {
        return await until
      } finally {
        question.close()
      }
    },
  }
}
