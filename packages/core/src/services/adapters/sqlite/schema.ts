import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { apiKeys, oauthClients, people } from '../../../auth/adapters/sqlite/schema.ts'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'
import { distinct } from '../../../storage.ts'

const at = (name: string) => integer(name, { mode: 'timestamp_ms' })

/** The calls agents and programs made to services, with the person's answers (ADR 0056). */
export const serviceCalls = sqliteTable(
  'service_calls',
  {
    /**
     * Who calls for the person: a conversation, or one of its checks, whose name is kept beside
     * the conversation, or a program they connected, by its API key or its OAuth client. A program
     * that has neither any more has none of them.
     */
    agentId: text('agent_id').references(() => rooms.id, { onDelete: 'cascade' }),
    checkId: text('check_id'),
    apiKeyId: text('api_key_id').references(() => apiKeys.id, { onDelete: 'cascade' }),
    oauthClientId: text('oauth_client_id').references(() => oauthClients.id, {
      onDelete: 'cascade',
    }),
    callId: text('call_id').notNull(),
    person: text('person')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    /** What a program's credential gave it, as JSON text; `null` for an agent. */
    rights: text('rights'),
    /** Who asked an agent for it besides its owner, as JSON text (ADR 0082). */
    askedBy: text('asked_by'),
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
    uniqueIndex('service_calls_one').on(
      ...distinct(t.agentId, t.checkId, t.apiKeyId, t.oauthClientId),
      t.person,
      t.callId,
    ),
    index('service_calls_agent').on(t.agentId),
    index('service_calls_person_status').on(t.person, t.status),
  ],
)
