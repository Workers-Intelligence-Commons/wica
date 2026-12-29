// The sessions an editor opened, kept in one file per server so that an editor that opens a session
// again, in a later run, returns to the same conversation (ADR 0017).

import { isRecord, readJson, writeJson } from '../json-files/index.ts'
import type { InWords, SessionRecord } from './wica-sessions.ts'

/** The record of the sessions opened on `wica`, in the file at `path`. */
export function sessionFile(
  path: string,
  wica: string,
  inWords: InWords = (line) => line,
): SessionRecord {
  const all = async (): Promise<Record<string, Record<string, string>>> => {
    const read = await readJson(path)
    return read.ok && isRecord(read.value)
      ? (read.value as Record<string, Record<string, string>>)
      : {}
  }
  return {
    async get(sessionId) {
      const found = (await all())[wica]?.[sessionId]
      return typeof found === 'string' ? found : null
    },
    async set(sessionId, agentId) {
      const sessions = await all()
      sessions[wica] = { ...sessions[wica], [sessionId]: agentId }
      const written = await writeJson(path, sessions)
      // Without the record, the session still works in this run; only a later reopening fails.
      if (!written.ok) console.error(inWords(`Could not record the session in ${path}.`))
    },
  }
}
