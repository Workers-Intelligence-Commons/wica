import { sql } from 'drizzle-orm'
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'
import { apiKeys, oauthClients, people } from '../../../auth/adapters/sqlite/schema.ts'
import { connectors } from '../../../connectors/adapters/sqlite/schema.ts'
import { machineEndpoints, machines } from '../../../machines/adapters/sqlite/schema.ts'
import { organizations } from '../../../orgs/adapters/sqlite/schema.ts'
import { distinct, oneAtMost } from '../../../storage.ts'

/**
 * What may go ahead without asking (ADR 0084). Who a row is for is a person, with one of their
 * programs or none, an organization or a Wicamarade, or everyone on this Wica when none is named.
 * What it is for is a Connector or a machine, an action, both, or everything when none is named.
 */
export const permissions = sqliteTable(
  'permissions',
  {
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    apiKeyId: text('api_key_id').references(() => apiKeys.id, { onDelete: 'cascade' }),
    oauthClientId: text('oauth_client_id').references(() => oauthClients.id, {
      onDelete: 'cascade',
    }),
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    agentId: text('agent_id').references(() => rooms.id, { onDelete: 'cascade' }),
    connectorId: text('connector_id').references(() => connectors.id, { onDelete: 'cascade' }),
    machineId: text('machine_id').references(() => machines.id, { onDelete: 'cascade' }),
    /** The machine, when Wica reaches it at an address. */
    endpointId: text('endpoint_id').references(() => machineEndpoints.id, { onDelete: 'cascade' }),
    /** The name of an action of Wica, or of a tool of the Connector or the machine. */
    action: text('action'),
    answer: text('answer', { enum: ['no', 'ask', 'yolo'] }).notNull(),
  },
  (t) => [
    uniqueIndex('permissions_one').on(
      ...distinct(
        t.personId,
        t.apiKeyId,
        t.oauthClientId,
        t.organizationId,
        t.agentId,
        t.connectorId,
        t.machineId,
        t.endpointId,
        t.action,
      ),
    ),
    index('permissions_agent').on(t.agentId),
    index('permissions_connector').on(t.connectorId),
    index('permissions_machine').on(t.machineId),
    index('permissions_endpoint').on(t.endpointId),
    check('permissions_level', oneAtMost(t.personId, t.organizationId, t.agentId)),
    check('permissions_program', oneAtMost(t.apiKeyId, t.oauthClientId)),
    check(
      'permissions_program_of',
      sql`${sql.identifier(t.personId.name)} is not null or (${sql.identifier(t.apiKeyId.name)} is null and ${sql.identifier(t.oauthClientId.name)} is null)`,
    ),
    check('permissions_place', oneAtMost(t.connectorId, t.machineId, t.endpointId)),
    check('permissions_answer', sql`${sql.identifier(t.answer.name)} in ('no', 'ask', 'yolo')`),
  ],
)

/** Who was told what YOLO means, once, as they first turned it on (ADR 0084). */
export const yoloWarnings = sqliteTable('yolo_warnings', {
  personId: text('person_id')
    .primaryKey()
    .references(() => people.id, { onDelete: 'cascade' }),
  warnedAt: integer('warned_at', { mode: 'timestamp_ms' }).notNull(),
})
