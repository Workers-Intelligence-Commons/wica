// The messages that can be searched, whatever the database (ADR 0090).

import { fold } from '@workers-intelligence-commons/wica-client/said'
import { sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../result.ts'
import {
  chunks,
  listed,
  namesNothing,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import type { FoundMessage, SaidMessage, SaidStore, StorageUnavailable } from '../port.ts'

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, StorageUnavailable>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

/** Messages one statement writes: D1 binds at most 100 values, and each takes eight. */
const AT_ONCE = 11
/** Journals one statement names, with room for the words. */
const JOURNALS = 70
/** The words a search compares; more of them would leave a message no chance to hold them all. */
const WORDS = 20

type Row = {
  readonly room_id: string
  readonly journal: string
  readonly item: string
  readonly at: string
  readonly author: SaidMessage['by']
  readonly sender: string | null
  readonly words: string
}

export function saidStore(db: PostgresDatabase | SqliteDatabase): SaidStore {
  const position = 'run' in db ? sql`instr` : sql`strpos`
  return {
    readTo: (journals) =>
      attempt(async () => {
        const read = new Map<string, number>()
        for (const some of chunks(journals))
          for (const row of await rowsFrom<{ journal: string; up_to: number }>(
            db,
            sql`select journal, up_to from said_journals where journal in (${listed(some)})`,
          ))
            read.set(row.journal, Number(row.up_to))
        return read
      }),
    async keep({ room, journal, upTo, said, gone }) {
      const kept = await attempt(async () => {
        if (gone === 'all')
          await rowsFrom(
            db,
            sql`delete from said_messages where journal = ${journal} returning item`,
          )
        else
          for (const some of chunks(gone))
            await rowsFrom(
              db,
              sql`delete from said_messages
                where journal = ${journal} and item in (${listed(some)}) returning item`,
            )
        for (const some of chunks(said, AT_ONCE))
          await rowsFrom(
            db,
            sql`insert into said_messages
                (journal, item, room_id, at, author, sender, words, folded)
              values ${sql.join(
                some.map(
                  (it) =>
                    sql`(${journal}, ${it.item}, ${room}, ${it.at}, ${it.by}, ${it.sender}, ${it.text}, ${fold(it.text).folded})`,
                ),
                sql`, `,
              )}
              on conflict (journal, item) do update set at = excluded.at, author = excluded.author,
                sender = excluded.sender, words = excluded.words, folded = excluded.folded
              returning item`,
          )
        await rowsFrom(
          db,
          sql`insert into said_journals (journal, room_id, up_to)
            values (${journal}, ${room}, cast(${upTo} as integer))
            on conflict (journal) do update set up_to = excluded.up_to returning journal`,
        )
      })
      return !kept.ok && namesNothing(kept.failure.cause) ? ok(undefined) : kept
    },
    find: (journals, words, limit) =>
      attempt(async () => {
        const wanted = words
          .map((word) => fold(word).folded)
          .filter((word) => word !== '')
          .slice(0, WORDS)
        if (wanted.length === 0) return []
        const found: FoundMessage[] = []
        for (const some of chunks(journals, JOURNALS)) {
          const rows = await rowsFrom<Row>(
            db,
            sql`select room_id, journal, item, at, author, sender, words from said_messages
              where journal in (${listed(some)}) and ${sql.join(
                wanted.map((word) => sql`${position}(folded, ${word}) > 0`),
                sql` and `,
              )}
              order by at desc, item desc limit ${sql`cast(${limit} as integer)`}`,
          )
          found.push(
            ...rows.map((row) => ({
              room: row.room_id,
              journal: row.journal,
              item: row.item,
              at: row.at,
              by: row.author,
              sender: row.sender,
              text: row.words,
            })),
          )
        }
        return found.toSorted((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, limit)
      }),
  }
}
