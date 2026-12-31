import { defaultSuite, type Suite } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { slhDsaSuite } from '@workers-intelligence-commons/wica-core/protocol/suites/node'

/** Every suite Bun or Node may run; one the runtime lacks answers that it is unavailable. */
export const SUITES: readonly Suite[] = [defaultSuite, slhDsaSuite]
