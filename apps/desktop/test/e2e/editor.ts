// An editor connected by `wica acp`, through each of the two programs of a computer (ADR 0090): the
// application, which it starts when it does not run, and the command line, once signed in.

import { join } from 'node:path'
import * as acp from '@agentclientprotocol/sdk'
import { pressLast, programOf, startApplication } from './application.ts'
import { check, type Scenario, type Stage } from './check.ts'
import { otherWica, type OtherWica } from './other-wica.ts'

const cli = join(import.meta.dir, '../../../cli/src/main.ts')

/** What an editor reads after it asked for `words` in a new session of `command`. */
async function answered(
  { screen }: Stage,
  command: readonly string[],
  words: string,
): Promise<string> {
  const program = Bun.spawn([...command], {
    env: { ...screen.env, WICA_KEYCHAIN: 'file' },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
    timeout: 90_000,
  })
  const toProgram = new WritableStream<Uint8Array>({
    write: async (bytes) => {
      program.stdin.write(bytes)
      await program.stdin.flush()
    },
  })
  let said = ''
  try {
    await acp
      .client()
      .onNotification('session/update', ({ params: { update } }) => {
        if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text')
          said += update.content.text
      })
      .connectWith(acp.ndJsonStream(toProgram, program.stdout), async (editor) => {
        await editor.request('initialize', {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: {},
        })
        const { sessionId } = await editor.request('session/new', {
          cwd: screen.home,
          mcpServers: [],
        })
        const { stopReason } = await editor.request('session/prompt', {
          sessionId,
          prompt: [{ type: 'text', text: words }],
        })
        check(stopReason === 'end_turn', `the turn ended: ${stopReason}`)
      })
  } finally {
    program.kill()
    await program.exited
  }
  return said
}

/** Signs `command` in to `other`, whose person allows it in their browser and pastes the code. */
async function signIn({ screen }: Stage, command: readonly string[], other: OtherWica) {
  // One of the programs speaks on standard error, which an editor leaves to it.
  const login = ['sh', '-c', 'exec "$@" 2>&1', 'login', ...command, 'login', other.url]
  const program = Bun.spawn([...login, '--no-browser'], {
    env: { ...screen.env, WICA_KEYCHAIN: 'file' },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
    timeout: 60_000,
  })
  let said = ''
  for await (const part of program.stdout.pipeThrough(new TextDecoderStream())) {
    said += part
    const address = /^ {2}(http\S+)$/m.exec(said)?.[1]
    if (address === undefined) continue
    program.stdin.write(`${await other.allows(address)}\n`)
    program.stdin.end()
    break
  }
  check((await program.exited) === 0, `it signed in: ${said}`)
}

export const editor: Scenario = async (stage) => {
  const { screen, step } = stage
  await step('an editor reaches the Wica of the application, which it starts', async () => {
    const app = await startApplication(screen)
    const choose = await app.page('choose')
    await pressLast(choose.getByRole('button', { name: 'Use this computer' }))
    await app.wica()
    process.kill(app.pid, 'SIGTERM')
    await app.ended()
    const said = await answered(stage, [...programOf(), 'acp'], 'Hello from an editor')
    check(said.includes('try Wica before you connect a provider'), said)
    check((await screen.tray()) !== null, 'the application runs')
    await screen.chooseInTray('Quit Wica')
  })
  const other = await otherWica()
  try {
    for (const [name, command] of [
      ['the application', programOf()],
      ['the command line', [process.execPath, cli]],
    ] as const)
      await step(`an editor reaches another Wica through ${name}, once signed in`, async () => {
        await signIn(stage, command, other)
        const said = await answered(
          stage,
          [...command, 'acp', '--server', other.url],
          'Hello from an editor',
        )
        check(said.length > 0, 'it answers')
      })
  } finally {
    await other.stop()
  }
}
