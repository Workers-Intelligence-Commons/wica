import { serve } from '@hono/node-server'
import { composeHub } from './hub.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined) throw new Error('DATABASE_URL is not set')
const hub = composeHub(databaseUrl)
serve({ fetch: hub.fetch, port: Number(process.env.PORT ?? 3000) })
