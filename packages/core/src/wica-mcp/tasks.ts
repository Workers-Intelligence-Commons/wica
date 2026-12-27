// The MCP task a message to an agent becomes (ADR 0017). A task holds no state of its own: its
// identifier names the agent and the place in the conversation where the message was sent.

/** What a task identifier names. */
export type TaskRef = {
  readonly agentId: string
  /** The last position of the conversation when the message was sent. */
  readonly after: number
  /** When the message was sent, as an ISO 8601 date. */
  readonly createdAt: string
}

const toBase64Url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')

const fromBase64Url = (text: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)),
  )

export const taskId = (ref: TaskRef): string =>
  toBase64Url(JSON.stringify([ref.agentId, ref.after, ref.createdAt]))

/** The task an identifier names, or `null` for one this server never gave. */
export function readTaskId(id: string): TaskRef | null {
  try {
    const value: unknown = JSON.parse(fromBase64Url(id))
    if (!Array.isArray(value) || value.length !== 3) return null
    const [agentId, after, createdAt] = value as unknown[]
    if (typeof agentId !== 'string' || typeof createdAt !== 'string') return null
    if (!Number.isSafeInteger(after) || (after as number) < 0) return null
    return { agentId, after: after as number, createdAt }
  } catch {
    return null
  }
}
