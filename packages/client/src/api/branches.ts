// The branches of a conversation (ADR 0061): each edit of a message or new reply keeps the earlier
// version as a branch, and the person switches between the versions of a message. Shared by Wica,
// which checks a switch, and by its interface, which shows where a message has versions. Pure.

/**
 * A journal a rewrite made: it holds the journal `parent` up to the `at`-th message sent there,
 * counted from 0, then a new version of that message.
 */
export type BranchRecord = {
  readonly journal: number
  readonly parent: number
  readonly at: number
}

/** The versions of one message as a journal shows it: which journals, and which one is shown. */
export type Versions = {
  /** The message, as the `at`-th one sent in the conversation, counted from 0. */
  readonly at: number
  /** The journals that hold a version of it, oldest first. */
  readonly journals: readonly number[]
  /** The position, in `journals`, of the version the journal shows. */
  readonly index: number
}

const recordOf = (branches: readonly BranchRecord[], journal: number) =>
  branches.find((b) => b.journal === journal)

/** The journals from `journal` up to the one that began its conversation, `journal` first. */
export function lineOf(branches: readonly BranchRecord[], journal: number): number[] {
  const line = [journal]
  for (let record = recordOf(branches, journal); record !== undefined;) {
    // A record that names itself again would loop; the line stops there.
    if (line.includes(record.parent)) break
    line.push(record.parent)
    record = recordOf(branches, record.parent)
  }
  return line
}

/** The journal that began the conversation `journal` is a branch of. */
export const rootOf = (branches: readonly BranchRecord[], journal: number): number =>
  lineOf(branches, journal).at(-1) as number

/** Whether `a` and `b` are branches of the same conversation of the thread. */
export const sameConversation = (branches: readonly BranchRecord[], a: number, b: number) =>
  rootOf(branches, a) === rootOf(branches, b)

/**
 * Where `journal` shows a message that has several versions, by the position of the message,
 * first message first.
 */
export function versionsOf(branches: readonly BranchRecord[], journal: number): Versions[] {
  const line = lineOf(branches, journal)
  const forkAt = (j: number) => recordOf(branches, j)?.at
  /** The journal of the line whose own version of message `at` the line shows. */
  const provider = (at: number) =>
    line.find((j) => {
      const fork = forkAt(j)
      return fork === undefined || at >= fork
    }) as number
  const points = new Set(
    branches.filter((b) => line.includes(b.parent) || line.includes(b.journal)).map((b) => b.at),
  )
  const found: Versions[] = []
  for (const at of [...points].toSorted((a, b) => a - b)) {
    let base = provider(at)
    for (let record = recordOf(branches, base); record?.at === at;) {
      base = record.parent
      record = recordOf(branches, base)
    }
    const members = [base]
    for (let i = 0; i < members.length; i++)
      for (const b of branches)
        if (b.parent === members[i] && b.at === at && !members.includes(b.journal))
          members.push(b.journal)
    if (members.length < 2) continue
    const journals = members.toSorted((a, b) => a - b)
    const shown = line.find((j) => journals.includes(j)) ?? base
    found.push({ at, journals, index: journals.indexOf(shown) })
  }
  return found
}
