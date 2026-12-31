import { beforeAll } from 'bun:test'
import { bankConformance } from '../../src/banks/conformance.ts'
import { spendingStore } from '../../src/spending/adapters/store.ts'
import { databases, START_MS, started } from '../storage.ts'

beforeAll(started, START_MS)
bankConformance(databases, spendingStore)
