// The search of notes for a regular expression that an agent wrote (ADR 0058). Some expressions take
// longer than anyone can wait, and nothing stops one that runs among the rest of Wica. The search
// therefore runs in the engine of the agents' scripts, apart and within its limits (ADR 0076).

import type { ScriptFailure, Scripts } from '../scripts/port.ts'

/** Receives what to look for and some lines, and answers the places of those that match. */
const SOURCE = `const { pattern, flags, lines, most } = remembered
const looked = new RegExp(pattern, flags)
const found = []
for (let i = 0; i < lines.length && found.length < most; i++) if (looked.test(lines[i])) found.push(i)
return found`

/** Characters of the lines one run receives, which its memory holds with room to spare. */
const BATCH = 500_000

export type SearchedLine = { readonly path: string; readonly line: number; readonly text: string }

export type Searched =
  | { readonly ok: true; readonly found: readonly SearchedLine[] }
  | { readonly ok: false; readonly failure: ScriptFailure }

/** The first `most` lines that match, in the order given. It reads no further than it needs. */
export async function searchLines(
  scripts: Scripts,
  wanted: { readonly pattern: string; readonly flags: string; readonly most: number },
  notes: AsyncIterable<readonly SearchedLine[]>,
): Promise<Searched> {
  const found: SearchedLine[] = []
  let batch: SearchedLine[] = []
  let size = 0
  const look = async (): Promise<ScriptFailure | null> => {
    const lines = batch
    batch = []
    size = 0
    if (lines.length === 0) return null
    const end = await scripts.run(
      {
        source: SOURCE,
        at: 0,
        remembered: JSON.stringify({
          pattern: wanted.pattern,
          flags: wanted.flags,
          most: wanted.most - found.length,
          lines: lines.map(({ text }) => text),
        }),
        exchanges: [],
      },
      async () => null,
    )
    if (end.type === 'failed') return end.failure
    if (end.type === 'paused') return { kind: 'engine', message: 'the search made a call' }
    for (const place of JSON.parse(end.value) as number[]) {
      const line = lines[place]
      if (line !== undefined) found.push(line)
    }
    return null
  }
  for await (const lines of notes)
    for (const line of lines) {
      batch.push(line)
      size += line.text.length + 1
      if (size < BATCH) continue
      const failure = await look()
      if (failure !== null) return { ok: false, failure }
      if (found.length >= wanted.most) return { ok: true, found }
    }
  const failure = await look()
  return failure === null ? { ok: true, found } : { ok: false, failure }
}
