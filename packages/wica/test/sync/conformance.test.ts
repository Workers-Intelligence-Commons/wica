import { PGlite } from '@electric-sql/pglite'
import { syncLogConformance, wakeConformance } from '../../src/sync/conformance.ts'
import { openDurableAgents } from '../durable-object/storage.ts'
import { databases } from '../storage.ts'

syncLogConformance(databases, { 'Durable Object': () => openDurableAgents() })

// PGlite is one Postgres session: both ends of the wake share it, as two listeners of one server.
wakeConformance(async () => {
  const client = new PGlite()
  return {
    pg: {
      listen: (channel, onPayload) => client.listen(channel, onPayload),
      notify: async (channel, payload) => {
        await client.query('select pg_notify($1, $2)', [channel, payload])
      },
    },
    close: () => client.close(),
  }
})
