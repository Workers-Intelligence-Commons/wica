// What every way of attaching a program's tools to a machine promises: Wica sees the tools
// through the machine's two fixed tools for as long as the program stays connected.

import { describe, expect, test } from 'bun:test'
import { Server } from '@modelcontextprotocol/server'
import { closedPolicy } from '../policy/policy.ts'
import { LocalServers } from '../tools/local-servers.ts'
import { Processes } from '../tools/processes.ts'
import { callMachineTool, type MachineServices } from '../tools/server.ts'
import { AttachedTools } from './attached.ts'

/** A program's side of an attachment, which it ends by closing. */
export type ProgramSide = { readonly close: () => Promise<void> }

/**
 * A way to attach: it connects `server`, as another program would, to the machine that holds
 * `attached`, and resolves once the machine holds its tools.
 */
export type AttachRoute = {
  readonly open: () => Promise<{
    readonly attach: (server: Server) => Promise<ProgramSide>
    readonly close: () => Promise<void>
  }>
  /** The attached tools the route's machine holds. */
  readonly attached: () => AttachedTools
}

/** A program that offers one tool, `echo`, which answers with its text and the program's name. */
function program(name: string): Server {
  const server = new Server({ name, version: '0.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler('tools/list', async () => ({
    tools: [
      {
        name: 'echo',
        description: 'Answers with its text.',
        inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
      },
    ],
  }))
  server.setRequestHandler('tools/call', async (request) => ({
    content: [{ type: 'text', text: `${name}: ${String(request.params.arguments?.text ?? '')}` }],
  }))
  return server
}

const listed = async (services: MachineServices) => {
  const result = await callMachineTool(services, 'list_local_tools', {})
  const text = (result.content[0] as { text: string }).text
  return (JSON.parse(text) as { tools: { name: string }[] }).tools.map((t) => t.name)
}

const called = async (services: MachineServices, tool: string, text: string) => {
  const result = await callMachineTool(services, 'call_local_tool', {
    tool,
    arguments: { text },
  })
  return { text: (result.content[0] as { text: string }).text, isError: result.isError === true }
}

/** Waits until `check` holds, for a change that travels through a connection. */
async function eventually(check: () => Promise<boolean>) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('the change never came')
}

const closed = { policy: closedPolicy, confirm: async () => false }

/**
 * The guard of a machine whose settings allow the program `editor` alone (ADR 0053), which every
 * route's `AttachedTools` takes.
 */
export const editorAllowed = {
  policy: { ...closedPolicy, programs: ['editor'] },
  confirm: async () => false,
}

const servicesOf = (attached: AttachedTools): MachineServices => ({
  guard: closed,
  processes: new Processes(closed),
  localServers: new LocalServers(closed, () => {
    throw new Error('no Local server runs in this suite')
  }),
  attached,
})

export function attachConformance(routes: Record<string, AttachRoute>): void {
  for (const [name, route] of Object.entries(routes)) {
    describe(`attaching tools ${name}`, () => {
      test("offers the program's tools through the machine's fixed tools", async () => {
        const opened = await route.open()
        try {
          const services = servicesOf(route.attached())
          await opened.attach(program('editor'))
          expect(await listed(services)).toEqual(['editor__echo'])
          expect(await called(services, 'editor__echo', 'hello')).toEqual({
            text: 'editor: hello',
            isError: false,
          })
        } finally {
          await opened.close()
        }
      })

      test('removes the tools once the program leaves', async () => {
        const opened = await route.open()
        try {
          const services = servicesOf(route.attached())
          const side = await opened.attach(program('editor'))
          await side.close()
          await eventually(async () => (await listed(services)).length === 0)
          const after = await called(services, 'editor__echo', 'hello')
          expect(after.isError).toBe(true)
        } finally {
          await opened.close()
        }
      })

      test('gives two programs of the same name distinct names', async () => {
        const opened = await route.open()
        try {
          const services = servicesOf(route.attached())
          await opened.attach(program('editor'))
          await opened.attach(program('editor'))
          expect((await listed(services)).toSorted()).toEqual(['editor-2__echo', 'editor__echo'])
          expect((await called(services, 'editor-2__echo', 'two')).text).toBe('editor: two')
        } finally {
          await opened.close()
        }
      })
    })
  }
}
