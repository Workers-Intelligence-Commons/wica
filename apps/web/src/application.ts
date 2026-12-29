// Wica's application on a computer, when it shows this page (ADR 0091), and the way into it from a
// browser.

type Application = {
  /** Shows the settings of the application, in a window of its own. */
  readonly showSettings: () => void
  /** The identifier this Wica knows this computer by; `null` until it is connected. */
  readonly computer: () => Promise<unknown>
  /** Hears that this computer has just been connected to this Wica. */
  readonly connected: (hear: () => void) => void
}

/** The application this page is shown in; `null` in a browser. */
export const application = (): Application | null =>
  (globalThis as { wicaApplication?: Application }).wicaApplication ?? null

export async function computerHere(): Promise<string | null> {
  const id = await application()?.computer()
  return typeof id === 'string' ? id : null
}

/** The link that opens `address` in the application; `null` where there is none to open it in. */
export const inApplication = (address: string): string | null =>
  application() === null &&
  typeof navigator !== 'undefined' &&
  /Windows|Macintosh|Linux/u.test(navigator.userAgent) &&
  !/Android/u.test(navigator.userAgent) &&
  navigator.maxTouchPoints <= 1
    ? `wica://open?url=${encodeURIComponent(address)}`
    : null
