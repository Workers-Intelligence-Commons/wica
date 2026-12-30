import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { rooms } from '../../../agents/adapters/sqlite/schema.ts'
import { connectors } from '../../../connectors/adapters/sqlite/schema.ts'
import { machineEndpoints, machines } from '../../../machines/adapters/sqlite/schema.ts'
import { modelConnections } from '../../../models/adapters/sqlite/schema.ts'
import { skills } from '../../../skills/adapters/sqlite/schema.ts'

/** The Wicamarade that is given something. */
const agent = () =>
  text('agent_id')
    .notNull()
    .references(() => rooms.id, { onDelete: 'cascade' })
const every = (name: string) => integer(name, { mode: 'boolean' }).notNull()

/**
 * The kinds of thing a Wicamarade has every one of that its person may use (ADR 0084), those to come
 * included, and whether anything was settled for it at all.
 */
export const agentEvery = sqliteTable('agent_every', {
  agentId: agent().primaryKey(),
  connectors: every('connectors'),
  machines: every('machines'),
  skills: every('skills'),
  models: every('models'),
})

export const agentConnectors = sqliteTable(
  'agent_connectors',
  {
    agentId: agent(),
    connectorId: text('connector_id')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.connectorId] })],
)

export const agentMachines = sqliteTable(
  'agent_machines',
  {
    agentId: agent(),
    machineId: text('machine_id')
      .notNull()
      .references(() => machines.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.machineId] })],
)

/** The computers it reaches by their address, which are given like machines. */
export const agentEndpoints = sqliteTable(
  'agent_endpoints',
  {
    agentId: agent(),
    endpointId: text('endpoint_id')
      .notNull()
      .references(() => machineEndpoints.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.endpointId] })],
)

export const agentSkills = sqliteTable(
  'agent_skills',
  {
    agentId: agent(),
    skillId: text('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'cascade' }),
    /**
     * What the person accepted of a skill someone else wrote, which the Wicamarade reads in place of
     * the skill (ADR 0082); `null` for any other skill, read as it is now.
     */
    acceptedName: text('accepted_name'),
    acceptedDescription: text('accepted_description'),
    acceptedBody: text('accepted_body'),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.skillId] })],
)

export const agentModels = sqliteTable(
  'agent_models',
  {
    agentId: agent(),
    connectionId: text('connection_id')
      .notNull()
      .references(() => modelConnections.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.connectionId] })],
)
