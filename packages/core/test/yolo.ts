import type { PermissionStore } from '../src/permissions/port.ts'

/** Has the person let these actions go ahead without asking, or everything when none is named. */
export async function yolo(
  { permissions }: { readonly permissions: Pick<PermissionStore, 'set'> },
  personId: string,
  ...actions: readonly string[]
): Promise<void> {
  for (const on of actions.length === 0 ? [{}] : actions.map((action) => ({ action }))) {
    const set = await permissions.set({ kind: 'person', personId }, on, 'yolo')
    if (!set.ok) throw new Error('the permission was not kept')
  }
}
