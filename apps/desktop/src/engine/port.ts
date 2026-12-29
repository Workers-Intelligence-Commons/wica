// What the application and its engine say to each other. The engine is the process that holds the
// Wica on this computer, or the connection of this computer to a Wica elsewhere, so that no window
// that stops answering stops an agent (ADR 0091).

import type {
  Answer,
  ComputerDriver,
  ComputerUse,
  OfferView,
  SettingsAddition,
} from '@workers-intelligence-commons/wica-machine'
import type { DatabaseFailure } from './database.ts'

export type EngineConfig = {
  /** The Wica the application serves: the one on this computer, or one at an address. */
  readonly wica:
    | { readonly kind: 'here'; readonly port: number }
    | { readonly kind: 'elsewhere'; readonly url: string }
  readonly home: string
  /** The variables that say where the files of this computer are. */
  readonly env: Readonly<Record<string, string | undefined>>
  /** Whether secrets may go to the system keychain; otherwise they stay in files. */
  readonly keychain: boolean
  /** What uses the applications of this computer, when the application carries it. */
  readonly computerDriver: Omit<ComputerDriver, 'folder'> | null
  readonly files: {
    readonly migrations: string
    readonly web: string
    /** The command of the process that runs one script of an agent. */
    readonly scripts: readonly string[]
  }
}

/** What this computer offers the agents, as the application's own page shows and changes it. */
export type OfferChange =
  | { readonly kind: 'open-folder'; readonly path: string; readonly write: boolean }
  | { readonly kind: 'close-folder'; readonly path: string }
  | { readonly kind: 'shell'; readonly open: boolean }
  | { readonly kind: 'computer'; readonly computer: ComputerUse }

export type Offer = OfferView

export type ToEngine =
  | { readonly t: 'start'; readonly config: EngineConfig }
  /** The person's answer to a question; `null` when nobody could answer. */
  | { readonly t: 'answer'; readonly id: string; readonly answer: Answer | null }
  | { readonly t: 'change'; readonly id: string; readonly change: OfferChange }
  /** Pairs this computer with the Wica elsewhere, again when it no longer knows it. */
  | { readonly t: 'pair' }
  | { readonly t: 'stop' }

/** What an agent asks of this computer that its settings leave to the person (ADR 0048). */
export type Question = {
  readonly id: string
  /** The words of the request. */
  readonly summary: string
  /** What each lasting answer would add to the settings; empty when only this time can be decided. */
  readonly always: readonly SettingsAddition[]
  readonly never: readonly SettingsAddition[]
}

export type EngineFailure =
  | DatabaseFailure
  /** The `wica` of the command line already runs a Wica on this computer. */
  | { readonly _tag: 'OtherRuns'; readonly pid: number }

/** Where the link between this computer and its Wica stands. */
export type Link =
  | { readonly state: 'connecting' }
  | { readonly state: 'connected' }
  /** `why`: the words to show. */
  | { readonly state: 'disconnected'; readonly why: string }
  /** The person approves `code` at `url`. */
  | { readonly state: 'code'; readonly code: string; readonly url: string }
  /** This computer is not one of the machines of that Wica. */
  | { readonly state: 'unpaired'; readonly why: string | null }

export type FromEngine =
  | {
      readonly t: 'ready'
      /** The address that signs the window in, for the Wica on this computer. */
      readonly launch: string | null
      /** Where the copy of an earlier database is, when this start made one. */
      readonly copy: string | null
    }
  | { readonly t: 'failed'; readonly failure: EngineFailure }
  | { readonly t: 'link'; readonly link: Link; readonly machineId: string | null }
  | { readonly t: 'offer'; readonly offer: Offer | null }
  | { readonly t: 'changed'; readonly id: string; readonly problem: string | null }
  | { readonly t: 'question'; readonly question: Question }
  /** The notifications Wica shows here or takes back, as it sent them. */
  | { readonly t: 'notify'; readonly message: unknown }
  | { readonly t: 'log'; readonly line: string }
  | { readonly t: 'stopped' }
