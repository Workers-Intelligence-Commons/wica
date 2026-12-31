import { setDefaultTimeout } from 'bun:test'
import { contactStoreConformance } from '../../src/contacts/conformance.ts'
import { databases } from '../storage.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

contactStoreConformance(databases)
