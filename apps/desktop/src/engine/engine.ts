// What runs the Wica of the application, whichever it is: the one on this computer, or the connection
// to one elsewhere.

import type { Ask, Confirm, MachineOffer } from '@workers-intelligence-commons/wica-machine'
import type { Link, Offer } from './port.ts'

/** A Wica that runs, or the connection to one. */
export type Engine = {
  readonly offer: () => MachineOffer | null
  readonly pair: () => void
  readonly stop: () => Promise<void>
}

/** How a running Wica speaks to the application. */
export type EngineOutput = {
  readonly log: (line: string) => void
  readonly ready: (at: { readonly launch: string | null; readonly copy: string | null }) => void
  readonly link: (link: Link, machineId: string | null) => void
  readonly offer: (offer: Offer | null) => void
  readonly notify: (message: unknown) => void
  readonly questions: { readonly confirm: Confirm; readonly ask: Ask }
}
