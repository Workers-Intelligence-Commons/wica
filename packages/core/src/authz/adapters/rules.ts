// The rules of a level as their JSON text, which both dialects keep alike.

import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'

/** The rules a row holds; none for a row that holds no list. */
export function rulesOfText(text: string | undefined): readonly PermissionRule[] {
  if (text === undefined) return []
  const parsed: unknown = JSON.parse(text)
  return Array.isArray(parsed) ? (parsed as PermissionRule[]) : []
}
