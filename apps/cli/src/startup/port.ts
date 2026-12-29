// Whether this computer connects to its Wica by itself when it starts. Each system has its own way,
// and all of them start `wica machine` and start it again when it stops.

export type StartupResult =
  /** `note`: what the person still has to do for it to hold, when there is something. */
  { readonly ok: true; readonly note: string | null } | { readonly ok: false; readonly why: string }

export type Startup = {
  readonly state: () => Promise<'on' | 'off' | 'unavailable'>
  /** Starts the connection now, and with the computer. */
  readonly on: () => Promise<StartupResult>
  /** Stops the connection, and no longer starts it with the computer. */
  readonly off: () => Promise<StartupResult>
}

/** Runs a command of the system: whether it succeeded, and what it said. */
export type Run = (command: string, ...args: string[]) => Promise<{ ok: boolean; said: string }>
