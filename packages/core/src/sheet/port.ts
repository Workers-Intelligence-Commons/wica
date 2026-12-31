// The sheet of a long errand (ADR 0102) as the other modules hold it: it is kept with the
// conversation of its room.

import type { SheetView } from '@workers-intelligence-commons/wica-client/api'
import { writtenBy } from '../services/port.ts'

/** The sheet as it is kept. `revision` grows at each change, and a write names the one it read. */
export type Sheet = SheetView & {
  readonly revision: number
  /** When it was taken down, an ISO 8601 date; `null` while it is on the wall. */
  readonly takenAt: string | null
}

/** What everyone who sees the room sees of it; `null` with no sheet on the wall. */
export const sheetView = (sheet: Sheet | null): SheetView | null =>
  sheet === null || sheet.takenAt !== null ? null : { title: sheet.title, steps: sheet.steps }

/** `sheet`, each step with the person who wrote it; one of a Wicamarade does not say who asked it. */
export const sheetSeen = (sheet: SheetView): SheetView => ({
  ...sheet,
  steps: sheet.steps.map((step) =>
    writtenBy(step, step.by.kind === 'person' ? [step.by.id] : [], ['description']),
  ),
})
