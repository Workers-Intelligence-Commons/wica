import { PGlite } from '@electric-sql/pglite'
import { machineLinksConformance } from '../src/machines/conformance.ts'
import { openDurableLinks } from './durable-object/links.ts'

// PGlite is one Postgres session: both processes of the links share it, as two listeners of one
// server. Each machine's Durable Object runs in Miniflare (ADR 0043).
machineLinksConformance(
  async () => {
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
  },
  { 'Durable Object in Miniflare': openDurableLinks },
)
