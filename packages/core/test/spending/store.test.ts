import { beforeAll } from 'bun:test'
import { spendingConformance } from '../../src/spending/conformance.ts'
import { databases, START_MS, started } from '../storage.ts'

beforeAll(started, START_MS)
spendingConformance(databases)
