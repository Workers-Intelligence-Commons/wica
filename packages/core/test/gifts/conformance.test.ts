import { setDefaultTimeout } from 'bun:test'
import { giftStoreConformance } from '../../src/gifts/conformance.ts'
import { databases } from '../storage.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

giftStoreConformance(databases)
