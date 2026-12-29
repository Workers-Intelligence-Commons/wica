import { bankConformance } from '../../src/banks/conformance.ts'
import { spendingStore } from '../../src/spending/adapters/store.ts'
import { databases } from '../storage.ts'

bankConformance(databases, spendingStore)
