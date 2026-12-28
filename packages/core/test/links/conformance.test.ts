import { linkStoreConformance } from '../../src/links/conformance.ts'
import { accessStore } from '../../src/authz/adapters/access.ts'
import { databases } from '../storage.ts'

linkStoreConformance(databases, accessStore)
