import type { WicaPorts } from '../../src/options.ts'

/** Makes these people contacts of each other, so that they share with each other at once. */
export async function acquainted(
  { contacts }: Pick<WicaPorts, 'contacts'>,
  ...ids: readonly string[]
): Promise<void> {
  const at = new Date(0)
  for (const [i, one] of ids.entries())
    for (const other of ids.slice(i + 1)) {
      const asked = await contacts.ask(other, one, at, at)
      const accepted = await contacts.accept(one, other, at)
      if (!asked.ok || !accepted.ok) throw new Error('they are not contacts')
    }
}
