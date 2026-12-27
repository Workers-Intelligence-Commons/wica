import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })

/** The calls agents and programs made to services, with the person's answers (ADR 0056). */
export const serviceCalls = sqliteTable(
  'service_calls',
  {
    /** `agent:<conversation>` or `program:<id>`. */
    caller: text('caller').notNull(),
    callId: text('call_id').notNull(),
    person: text('person').notNull(),
    /** What a program's credential gave it, as JSON text; `null` for an agent. */
    rights: text('rights'),
    service: text('service').notNull(),
    /** What the call would do, as JSON text; never a secret. */
    input: text('input').notNull(),
    status: text('status').notNull(),
    /** What it waits for, as JSON text. */
    wait: text('wait'),
    /** What the service kept to go on, as JSON text. */
    state: text('state'),
    /** Whether the person accepted the change of permission that goes with it. */
    joint: integer('joint', { mode: 'boolean' }).notNull().default(false),
    reason: text('reason'),
    /** The first result, as JSON text; never a secret. */
    result: text('result'),
    createdAt: at('created_at').notNull(),
    updatedAt: at('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.caller, t.callId] }),
    index('service_calls_person_status').on(t.person, t.status),
  ],
)
