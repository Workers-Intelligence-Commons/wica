import type { Acceptance } from './port.ts'

export type ConsentEvent = {
  readonly consentId: string
  readonly version: string
  readonly at: Date
}

/** The acceptances in force after `events`, given in the order they were recorded. */
export function acceptancesAfter(events: readonly ConsentEvent[]): Acceptance[] {
  const current = new Map<string, Acceptance>()
  for (const event of events) {
    // Accepting again the version in force keeps the time of the first acceptance.
    if (current.get(event.consentId)?.version !== event.version)
      current.set(event.consentId, {
        consentId: event.consentId,
        version: event.version,
        acceptedAt: event.at,
      })
  }
  return [...current.values()].toSorted((a, b) => (a.consentId < b.consentId ? -1 : 1))
}
