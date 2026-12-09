// Giving a tool to a Wicamarade (the wica-interface skill, "Play, not a display"): the person drags
// one of their tools onto the Wicamarade's door or onto the wall of its room, or clicks it. A
// Wicamarade uses the tools on its own list, and a change reaches it at the person's next message,
// which then costs more once, because its conversation is read again from its start (ADR 0033).
// Pure: the tray and the doors use it.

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

/** The list of tools with `tool` added, or `null` when the Wicamarade already has it. */
export const withTool = (tools: readonly string[], tool: string): string[] | null =>
  tools.includes(tool) ? null : [...tools, tool]

/** The list of tools without `tool`, or `null` when the Wicamarade does not have it. */
export const withoutTool = (tools: readonly string[], tool: string): string[] | null =>
  tools.includes(tool) ? tools.filter((t) => t !== tool) : null

/** What the toast says once the list of a Wicamarade changed, or did not need to. */
export function giftWords(
  change: 'given' | 'taken' | 'had' | 'lacked',
  wicamarade: string,
  tool: string,
): string {
  switch (change) {
    case 'given':
      return `${wicamarade} gets ${tool} at your next message, which rereads the whole conversation once.`
    case 'taken':
      return `${wicamarade} stops using ${tool} at your next message, which rereads the whole conversation once.`
    case 'had':
      return `${wicamarade} already uses ${tool}.`
    case 'lacked':
      return `${wicamarade} does not use ${tool}.`
  }
}

/** Whether a tool can work, and so be given: one of its accounts at least is signed in. */
export const usable = (connector: { readonly accounts: readonly { readonly status: string }[] }) =>
  connector.accounts.some((a) => a.status === 'ready')

/**
 * The list a press on `id` leaves: `null` means every resource of the kind, so taking one back
 * lists all the others.
 */
export function toggled(
  granted: readonly string[] | null,
  all: readonly { readonly id: string }[],
  id: string,
): readonly string[] {
  const now = granted ?? all.map((r) => r.id)
  return now.includes(id) ? now.filter((x) => x !== id) : [...now, id]
}
