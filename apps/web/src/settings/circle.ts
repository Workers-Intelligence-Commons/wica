import type { SharedWithView, VisibilityView } from '@workers-intelligence-commons/wica-client/api'
import type { WicaClient } from '@workers-intelligence-commons/wica-client'

/** The one circle of people, besides those named one by one, whom a thing is shared with. */
const withOf = (visibility: VisibilityView): SharedWithView | null =>
  visibility.level === 'instance'
    ? { kind: 'everyone' }
    : visibility.level === 'organization'
      ? { kind: 'organization', id: visibility.organizationId }
      : null

const same = (a: SharedWithView, b: SharedWithView | null) =>
  b !== null && a.kind === b.kind && ('id' in a ? a.id : '') === ('id' in b ? b.id : '')

/**
 * Leaves `visibility` as the only circle that uses the thing. What it takes back goes first, so a
 * failure on the way leaves the thing with fewer people than asked, never more.
 */
export async function shareWithCircle(
  client: WicaClient,
  kind: 'connector' | 'machine' | 'skill',
  id: string,
  visibility: VisibilityView,
): ReturnType<WicaClient['giveAccess']> {
  const to = withOf(visibility)
  const read = await client.access(kind, id)
  if (!read.ok) return read
  const { access } = read.value
  // Several people may have shared it with one circle, which loses it once.
  const others = access
    .map((it) => it.with)
    .filter((other) => other.kind !== 'person' && !same(other, to))
  for (const [at, other] of others.entries()) {
    if (others.findIndex((it) => same(it, other)) !== at) continue
    const taken = await client.takeAccess(kind, id, { with: other })
    if (!taken.ok) return taken
  }
  if (to === null || access.some((it) => same(it.with, to) && it.level !== 'see'))
    return { ok: true, value: undefined }
  return client.giveAccess(kind, id, { with: to, level: 'use' })
}
