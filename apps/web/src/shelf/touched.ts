// The things of the shelf a turn wrote, changed or kept, from what its calls sent and received. Pure.

import type { Step } from '../conversation/turns.ts'

const TOUCH = new Set([
  'write_on_shelf',
  'edit_on_shelf',
  'bring_back_text',
  'keep_page_on_shelf',
  'change_kept_page',
  'keep_file_on_shelf',
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The tool of Wica a step used and what it gave it, when it reached it through another tool. */
function asked(step: { readonly tool: string; readonly input: unknown }) {
  const { tool, input } = step
  return isRecord(input) && typeof input['tool'] === 'string' && 'input' in input
    ? { tool: input['tool'], input: input['input'] }
    : { tool, input }
}

/** The identifiers of the things the calls of `steps` that went well touched. */
export function touchedBy(steps: readonly Step[]): ReadonlySet<string> {
  const touched = new Set<string>()
  for (const step of steps) {
    if (step.type !== 'tool' || step.state !== 'done') continue
    const { tool, input } = asked(step)
    if (!TOUCH.has(tool)) continue
    if (isRecord(input) && typeof input['thing'] === 'string') touched.add(input['thing'])
    for (const part of step.output ?? []) {
      const said = part.type === 'text' ? parsed(part.text) : null
      if (!isRecord(said)) continue
      if (typeof said['id'] === 'string') touched.add(said['id'])
      if (Array.isArray(said['things']))
        for (const thing of said['things'])
          if (isRecord(thing) && typeof thing['id'] === 'string') touched.add(thing['id'])
    }
  }
  return touched
}
