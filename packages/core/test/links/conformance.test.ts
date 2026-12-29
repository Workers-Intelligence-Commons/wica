import { setDefaultTimeout } from 'bun:test'
import { linkStoreConformance } from '../../src/links/conformance.ts'
import { accessStore } from '../../src/authz/adapters/access.ts'
import { contactStore } from '../../src/contacts/adapters/store.ts'
import { databases } from '../storage.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

linkStoreConformance(databases, accessStore, contactStore)
