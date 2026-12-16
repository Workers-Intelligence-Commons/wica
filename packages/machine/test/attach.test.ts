import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AttachedTools } from '../src/attach/attached.ts'
import { attachConformance, editorAllowed, type ProgramSide } from '../src/attach/conformance.ts'
import { type AttachServer, attachInProcess, attachOverSocket } from '../src/attach/routes.ts'
import { connectToMachine, listenForTools } from '../src/attach/socket.ts'

const created: string[] = []
const tempFolder = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wica-attach-'))
  created.push(folder)
  return folder
}
afterAll(async () => {
  for (const folder of created) await rm(folder, { recursive: true, force: true })
})

/** Waits until the machine offers `count` tools: over a socket, it takes them a moment later. */
async function offering(attached: AttachedTools, count: number) {
  for (let i = 0; i < 100; i++) {
    if ((await attached.listTools()).tools.length >= count) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('the machine never took the tools')
}

/** The program's side, attached through `route`, once the machine offers its tool. */
function attachWith(route: AttachServer, attached: AttachedTools) {
  let count = 0
  return async (server: Parameters<AttachServer>[0]): Promise<ProgramSide> => {
    const done = await route(server)
    if (!done.ok) throw new Error(done.failure.message)
    await offering(attached, ++count)
    return { close: () => server.close() }
  }
}

let inProcess = new AttachedTools(editorAllowed)
let overSocket = new AttachedTools(editorAllowed)

attachConformance({
  'in the same process': {
    attached: () => inProcess,
    open: async () => {
      inProcess = new AttachedTools(editorAllowed)
      return {
        attach: attachWith(attachInProcess(inProcess), inProcess),
        close: () => inProcess.detachAll(),
      }
    },
  },
  'over the socket': {
    attached: () => overSocket,
    open: async () => {
      overSocket = new AttachedTools(editorAllowed)
      const path = join(await tempFolder(), 'tools.sock')
      const listening = await listenForTools(path, overSocket)
      if (!listening.ok) throw new Error(listening.failure._tag)
      return {
        attach: attachWith(attachOverSocket(path), overSocket),
        close: async () => {
          await listening.value.close()
          await overSocket.detachAll()
        },
      }
    },
  },
})

test('a socket only the person can reach, which replaces one a dead machine left', async () => {
  const path = join(await tempFolder(), 'tools.sock')
  const first = await listenForTools(path, new AttachedTools(editorAllowed))
  if (!first.ok) throw new Error(first.failure._tag)
  expect((await stat(path)).mode & 0o777).toBe(0o600)

  // A second machine at the same socket is refused while the first one answers.
  const second = await listenForTools(path, new AttachedTools(editorAllowed))
  expect(second.ok ? null : second.failure._tag).toBe('AttachSocketInUse')
  await first.value.close()

  // A process killed while it listened leaves its socket file, which answers no one.
  const dead = Bun.spawn(
    [
      'bun',
      '-e',
      `require('node:net').createServer().listen(${JSON.stringify(path)}, () => console.log('up'))`,
    ],
    { stdout: 'pipe' },
  )
  await dead.stdout.getReader().read()
  dead.kill('SIGKILL')
  await dead.exited
  await stat(path)
  const third = await listenForTools(path, new AttachedTools(editorAllowed))
  expect(third.ok).toBe(true)
  if (third.ok) await third.value.close()
})

test('connecting where no machine runs fails', async () => {
  const path = join(await tempFolder(), 'tools.sock')
  const socket = await connectToMachine(path)
  expect(socket.ok ? null : socket.failure._tag).toBe('AttachFailed')
})
