// Run by Node, which strips the types: prints the promises the SLH-DSA suite breaks, as JSON.
import { slhDsaSuite } from '../../src/protocol/suites/node.ts'
import { brokenPromises } from '../../src/protocol/suites/properties.ts'

console.log(JSON.stringify(await brokenPromises(slhDsaSuite)))
