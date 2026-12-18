// The Connectors in Settings: what the card of a Connector says of the way Wica reaches it.

import { describe, expect, test } from 'bun:test'
import type { ConnectorView, MachineView } from '@workers-intelligence-commons/wica-client'
// oxlint-disable-next-line import/no-unassigned-import
import './web-build.ts'

const { pathText } = await import('../src/settings/Connectors.tsx')

describe('the way to a Connector', () => {
  const notes = { id: 'c1', name: 'notes', machine: 'm1' } as unknown as ConnectorView
  const laptop = { id: 'm1', name: 'laptop', online: true } as unknown as MachineView

  test('says whether Wica reaches it directly or through which machine', () => {
    expect(pathText({ ...notes, machine: null }, [laptop])).toBe('Reached directly.')
    expect(pathText(notes, [laptop])).toBe('Reached through laptop.')
  })

  test('says when its machine is offline, and names no machine the person cannot use', () => {
    expect(pathText(notes, [{ ...laptop, online: false }])).toContain('laptop, which is offline')
    expect(pathText(notes, [])).toBe('Reached through a machine you cannot use.')
  })
})
