// Guests as the tests need them: someone without an account, whom a link brought to a room.

import type { WicaPorts } from '../../src/options.ts'

type Send = (request: Request) => Response | Promise<Response>

/** Keeps a link of `madeBy` that opens the room, and gives what its address holds. */
export async function linkTo(
  { links }: Pick<WicaPorts, 'links'>,
  roomId: string,
  madeBy: string,
  { kind = 'agent', level = 'use' }: { kind?: 'agent' | 'channel'; level?: 'see' | 'use' } = {},
): Promise<{ readonly id: string; readonly token: string }> {
  const id = crypto.randomUUID()
  const token = `wica_open_${id}`
  const kept = await links.make({
    id,
    token,
    roomId,
    kind,
    level,
    madeBy,
    fromAccess: false,
    createdAt: new Date(),
  })
  if (!kept.ok) throw new Error(JSON.stringify(kept.failure))
  return { id, token }
}

/** Opens the link in a browser where nobody is signed in: the cookie of the guest it made. */
export async function guestThrough(send: Send, base: string, token: string): Promise<string> {
  const opened = await send(openLink(base, token))
  if (!opened.ok) throw new Error(`the link did not open: ${opened.status}`)
  return opened.headers.getSetCookie()[0]?.split(';')[0] ?? ''
}

export const openLink = (base: string, token: string, headers: Record<string, string> = {}) =>
  new Request(`${base}/auth/links`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base, ...headers },
    body: JSON.stringify({ token }),
  })
