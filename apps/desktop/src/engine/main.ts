// The process of the engine, which the application starts and starts again (ADR 0091).

import type { ToEngine } from './port.ts'
import { runEngine } from './run.ts'

const port = process.parentPort
runEngine(
  {
    send: (message) => port.postMessage(message),
    receive: (each) => port.on('message', (event) => each(event.data as ToEngine)),
  },
  // What was said last leaves first.
  () => setTimeout(() => process.exit(0), 20),
)
