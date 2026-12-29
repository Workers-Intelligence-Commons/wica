import { setDefaultTimeout } from 'bun:test'
import { saidStoreConformance } from '../../src/said/conformance.ts'
import { openDurableAgents } from '../durable-object/storage.ts'
import { databases } from '../storage.ts'

// The first test of D1 starts its server, which a busy computer takes long to do.
setDefaultTimeout(60_000)
saidStoreConformance(databases, { 'Durable Object': () => openDurableAgents() })
