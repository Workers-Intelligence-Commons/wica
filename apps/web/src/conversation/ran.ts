// The note a rewrite leaves of the calls that ran in the part it cut (ADR 0033, 0061), read back
// as calls, so that the conversation says them in words like any other step instead of as the
// model reads them.

/** One call that ran before the person's change. */
export type RanCall = {
  readonly tool: string
  /** What it was given; `undefined` when the note kept only a part of it. */
  readonly input: unknown
  /** How it ended: it did what it was asked, it failed, or it goes on in the background. */
  readonly state: 'done' | 'error' | 'elsewhere'
}

/** What closes a line of the note: how the call ended, then its outcome. */
const ENDING = / (returned|failed): | still running in the background$/u

/**
 * The calls the note lists, one on each line after its first: `- <tool> <arguments> <outcome>`.
 * A line that does not read so is left out, as the note never promised more than the model needs.
 */
export function ranCallsOf(note: string): readonly RanCall[] {
  const [, ...lines] = note.split('\n')
  return lines.flatMap((line): RanCall[] => {
    const found = /^- (\S+) (.*)$/u.exec(line)
    if (found === null) return []
    const [, tool = '', rest = ''] = found
    const ending = ENDING.exec(rest)
    if (ending === null) return []
    const state = ending[1] === undefined ? 'elsewhere' : ending[1] === 'failed' ? 'error' : 'done'
    let input: unknown
    try {
      input = JSON.parse(rest.slice(0, ending.index))
    } catch {
      // The note keeps a call's first 200 characters only.
    }
    return [{ tool, input, state }]
  })
}
