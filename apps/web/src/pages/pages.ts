// The pages a conversation shows (ADR 0059), from its journal: those its Connectors' calls brought,
// and those its Wicamarade wrote, each with the latest data the Wicamarade gave it. Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { isAgentPageData, isAgentPageDisplay } from '@workers-intelligence-commons/wica-client/api'

/** A tool as MCP Apps gives it to a page. */
type PageTool = { readonly name: string; readonly inputSchema: Record<string, unknown> }

/** The result a page receives, as MCP gives a tool's. */
export type PageResult = {
  readonly content: readonly unknown[]
  readonly structuredContent?: Record<string, unknown>
  readonly isError?: boolean
}

export type ShownPage =
  /** A page a Connector's call brought, which Wica reads from its server to show. */
  | {
      readonly kind: 'connector'
      readonly callId: string
      readonly tool: PageTool
      readonly input: Record<string, unknown>
      readonly result: PageResult
    }
  /** A page the Wicamarade wrote, with the data it gave it last. */
  | {
      readonly kind: 'agent'
      readonly callId: string
      readonly html: string
      readonly data: Record<string, unknown> | null
    }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The display of a Connector's call that has a page, as the SDK keeps it. */
function connectorPage(callId: string, display: unknown): ShownPage | null {
  if (!isRecord(display) || display['type'] !== 'mcp_app') return null
  const { tool, input, result } = display
  if (!isRecord(tool) || typeof tool['name'] !== 'string' || !isRecord(result)) return null
  return {
    kind: 'connector',
    callId,
    tool: {
      name: tool['name'],
      inputSchema: isRecord(tool['inputSchema']) ? tool['inputSchema'] : {},
    },
    input: isRecord(input) ? input : {},
    result: {
      content: Array.isArray(result['content']) ? result['content'] : [],
      ...(isRecord(result['structuredContent'])
        ? { structuredContent: result['structuredContent'] }
        : {}),
      ...(result['isError'] === true ? { isError: true } : {}),
    },
  }
}

/** The pages of `items`, by the call that showed each. */
export function pagesIn(items: readonly Item[]): ReadonlyMap<string, ShownPage> {
  const pages = new Map<string, ShownPage>()
  for (const item of items) {
    if (item.kind !== 'tool_result' && item.kind !== 'tool_outcome') continue
    const { display, callId } = item
    if (isAgentPageDisplay(display))
      pages.set(callId, { kind: 'agent', callId, html: display.html, data: display.data ?? null })
    else if (isAgentPageData(display)) {
      const shown = pages.get(display.page)
      if (shown?.kind === 'agent') pages.set(display.page, { ...shown, data: display.data })
    } else {
      const page = connectorPage(callId, display)
      if (page) pages.set(callId, page)
    }
  }
  return pages
}
