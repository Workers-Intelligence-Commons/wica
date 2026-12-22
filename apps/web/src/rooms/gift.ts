// Giving a tool to a Wicamarade (the wica-interface skill, "Play, not a display"): the person drags
// one of their tools onto the Wicamarade's door or onto the wall of its room, or clicks it. A
// Wicamarade uses the tools on its own list, and a change reaches it at the person's next message,
// which then costs more once, because its conversation is read again from its start (ADR 0033).
// Pure: the tray and the doors use it.

import type { AgentView, GrantKind } from '@workers-intelligence-commons/wica-client/api'

/** The attribute a door, a row or a wall carries when a tool can be dropped on it. */
export const GIFT_TO = 'data-gift-to'
/** The name of the Wicamarade it stands for, for the toast. */
export const GIFT_NAME = 'data-gift-name'

/** How far, in CSS pixels, the pointer moves before a press on a tool becomes a drag. */
export const DRAG_FROM = 6

/** Whether a pointer that went down at `from` and is now at `to` drags rather than clicks. */
export const drags = (
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
) => Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_FROM

/** The Wicamarade a tool dropped on `element` goes to, from the closest place that takes one. */
export function giftTargetOf(
  element: {
    closest(selector: string): { getAttribute(name: string): string | null } | null
  } | null,
): { readonly id: string; readonly name: string } | null {
  const place = element?.closest(`[${GIFT_TO}]`) ?? null
  const id = place?.getAttribute(GIFT_TO) ?? null
  if (place === null || id === null || id === '') return null
  return { id, name: place.getAttribute(GIFT_NAME) ?? '' }
}

/**
 * Whether a Wicamarade uses the resource at `at`, and until when if that ends by itself. What was
 * given or taken away for a while goes over its lists, the one that applies first.
 */
export function usesNow(
  agent: Pick<AgentView, 'connectors' | 'machines' | 'skills' | 'models' | 'temporary'>,
  kind: GrantKind,
  id: string,
  at: Date = new Date(),
): { readonly uses: boolean; readonly until: string | null } {
  const meanwhile = agent.temporary.find(
    (it) => it.kind === kind && it.id === id && new Date(it.until) > at,
  )
  const lasting = agent[`${kind}s`]
  return {
    uses: meanwhile?.given ?? (lasting === null || lasting.includes(id)),
    until: meanwhile?.until ?? null,
  }
}

/** What the toast says once the list of a Wicamarade changed, or did not need to. */
export function giftWords(
  change: 'given' | 'taken' | 'had' | 'lacked',
  wicamarade: string,
  tool: string,
): string {
  switch (change) {
    case 'given':
      return `${wicamarade} gets ${tool} from your next message, which costs a little more once.`
    case 'taken':
      return `${wicamarade} stops using ${tool} from your next message, which costs a little more once.`
    case 'had':
      return `${wicamarade} already uses ${tool}.`
    case 'lacked':
      return `${wicamarade} does not use ${tool}.`
  }
}

/** Whether a tool can work, and so be given: one of its accounts at least is signed in. */
export const usable = (connector: { readonly accounts: readonly { readonly status: string }[] }) =>
  connector.accounts.some((a) => a.status === 'ready')
