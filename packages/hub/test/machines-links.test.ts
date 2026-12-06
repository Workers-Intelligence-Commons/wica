import { PGlite } from '@electric-sql/pglite'
import { machineLinksConformance } from '../src/machines/conformance.ts'

// PGlite is one Postgres session: both processes of the links share it, as two listeners of one
// server.
machineLinksConformance(async () => {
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
