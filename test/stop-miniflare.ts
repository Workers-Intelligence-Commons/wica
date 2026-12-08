// Preloaded by `bun test`: once the last test of the run ended, the Miniflare instances the tests
// started stop, with their workerd processes.

import { afterAll } from 'bun:test'
import { stopMiniflares } from '../packages/wica/test/miniflare.ts'

afterAll(stopMiniflares)
