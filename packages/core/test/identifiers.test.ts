// A column that holds an identifier references the row it names, on every database (ADR 0082). The
// few that cannot are written here with their reason, so a new one fails until it gets its key or
// its reason.

import type { Database } from 'bun:sqlite'
import { sql } from 'drizzle-orm'
import { expect, test } from 'bun:test'
import { rowsFrom } from '../src/storage.ts'
import { databases } from './storage.ts'

/** The names of columns that hold the identifier of something else. */
const NAMES = /(_id|_by|^by|^owner|^reader|^person|^agent|^room|^key|^stream|^journal|^place|_of)$/u

/** Several people may have asked, and one who is gone has no right left to lend. */
const WHO_ASKED = 'who asked for it, as a JSON list'

const WITHOUT_KEY: Readonly<Record<string, string>> = {
  'agent_embeddings.conversation_id': 'the name of a journal; room_id references its room',
  'agent_embeddings.item_id': 'an item inside the journal, which the harness stores as text',
  'agent_journals.conversation_id': 'the name of a journal; room_id references its room',
  'agent_journals.last_id': 'an item inside the journal, which the harness stores as text',
  'agent_queue.key': 'what makes one wake-up unique, such as a task and its place',
  'agent_timers.set_by': 'a word: the person or the agent',
  'connector_accounts.client_id': 'given by the service one signs in to',
  'connector_sign_ins.client_id': 'given by the service one signs in to',
  'connectors.catalog_id': 'the known services are in the code',
  'consent_events.consent_id': 'the texts to accept are in the code',
  'conversations.agent': 'a word: whether an agent, a channel or a seat',
  'conversations.place': 'who talks there, as JSON text',
  'conversations.stop_by': 'who asked for the stop, as JSON text',
  'files.place': 'a word: where the bytes are kept',
  'guest_counts.key': 'a fingerprint of where guests come from',
  'machine_background_calls.asked_by': WHO_ASKED,
  'machine_background_calls.call_id': 'given by the model that called',
  'machine_tasks.asked_by': WHO_ASKED,
  'machine_tasks.boot_id': 'given by the machine',
  'machine_tasks.task_id': 'given by the machine',
  'machines.boot_id': 'given by the machine',
  'model_installation.key': 'its own, the one row there is',
  'own_buttons.room': 'on Cloudflare a button and the room it writes to are in two databases',
  'notes.asked_by': WHO_ASKED,
  'people.deactivated_by': 'a word: what closed the account',
  'scim_users.external_id': 'given by the directory',
  'secrets.master_key_id': 'the master keys are in the environment',
  'said_journals.journal': 'the name of a journal; room_id references its room',
  'said_messages.journal': 'the name of a journal; room_id references its room',
  'seen_marks.journal': 'the name of a journal; room_id references its room',
  'service_calls.asked_by': WHO_ASKED,
  'service_calls.call_id': 'given by the model that called',
  'service_calls.check_id': 'on Cloudflare the calls and the checks are in two databases',
  'shelf_things.by': 'who wrote last, a person, an agent or nobody any more, as text',
  'shelf_things.file_id': 'on Cloudflare a shelf and the files are in two databases',
  'shelf_versions.by': 'who wrote it, a person, an agent or nobody any more, as text',
  'sign_in_tries.key': 'a fingerprint of who tries',
  'sync_changes.key': 'the name of an entry inside its stream',
  'sync_changes.stream': 'the name of a stream, such as the index of a person',
  'sync_entries.key': 'the name of an entry inside its stream',
  'sync_entries.stream': 'the name of a stream, such as the index of a person',
  'sync_streams.stream': 'the name of a stream, such as the index of a person',
  'usernames.key': 'the username as it is compared, so that two that look alike are one',
}

/** Those that are text on one database only. */
const TEXT_ONLY_ON = {
  sqlite: { 'shelf_things.asked_by': WHO_ASKED },
  postgres: {},
}

const columns = {
  async sqlite() {
    const { db, close } = await databases.sqlite()
    const client = (db as unknown as { readonly $client: Database }).$client
    const rows = client
      .query<{ name: string; keyed: number }, []>(
        `SELECT m.name || '.' || c.name AS name,
           c.name IN (SELECT f."from" FROM pragma_foreign_key_list(m.name) f) AS keyed
         FROM sqlite_master m JOIN pragma_table_info(m.name) c
         WHERE m.type = 'table' AND lower(c.type) = 'text' AND m.name NOT LIKE '\\_\\_%' ESCAPE '\\'`,
      )
      .all()
    await close()
    return rows
  },
  async postgres() {
    const { db, close } = await databases.postgres()
    const rows = await rowsFrom<{ name: string; keyed: boolean }>(
      db,
      sql`
        select t.relname || '.' || a.attname as name,
          exists (select 1 from pg_constraint k where k.contype = 'f' and k.conrelid = t.oid
            and a.attnum = any (k.conkey)) as keyed
        from pg_class t join pg_attribute a on a.attrelid = t.oid
        where t.relnamespace = 'public'::regnamespace and t.relkind = 'r' and a.attnum > 0
          and not a.attisdropped and a.atttypid = 'text'::regtype`,
    )
    await close()
    return rows
  },
}

for (const [dialect, read] of Object.entries(columns))
  test(`each column of ${dialect} that names something references it, or says why not`, async () => {
    const without = (await read())
      .filter(({ name, keyed }) => !keyed && NAMES.test(name.slice(name.indexOf('.') + 1)))
      .map(({ name }) => name)
    expect(without.toSorted()).toEqual(
      Object.keys({ ...WITHOUT_KEY, ...TEXT_ONLY_ON[dialect as keyof typeof columns] }).toSorted(),
    )
  })
