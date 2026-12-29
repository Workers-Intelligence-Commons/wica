// The end-to-end suite of Wica on Docker Compose, run by `bun run e2e:docker`. It builds the images
// of packaging/docker, which carry the version of Wica as their tag and label, and of a computer with the
// `wica` command line, starts them as one Compose project, and plays what a person does: the
// person signs up, signs the command line in and approves it on the interface's page as the
// browser would, signs in a headless server of theirs by pasting a code, pairs the computer's machine and connects it, then an agent driven by the Test provider
// lists a folder of that computer. Then Wica restarts and the machine stops, a pairing stopped
// with Ctrl-C can no longer be approved, calls made at the same instant never spend more than a bank
// holds on this Postgres, and with Wica down behind Caddy every command says so.
// The project, its containers, network and volumes are removed at the end, even after a failure.

import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { COMPOSE_FILE, wicaVersion } from '../scripts/compose.ts'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const BASE = COMPOSE_FILE
const OVERRIDE = fileURLToPath(new URL('./compose.e2e.yml', import.meta.url))
const WICA = 'https://wica.internal'
const HOME = '/home/bun'
const MACHINE = 'e2e-machine'
const BROWSER = '/app/packaging/docker/e2e/browser.ts'
const AT_ONCE = '/app/packages/core/test/spending/at-once.ts'

const token = (bytes: number) => randomBytes(bytes).toString('hex')
const project = `wica-e2e-${token(4)}`
const VERSION = await wicaVersion()
const env = {
  ...process.env,
  // The images take it as their tag and their label, as `bun run compose` sets it.
  WICA_VERSION: VERSION,
  POSTGRES_PASSWORD: token(16),
  WICA_URL: WICA,
  WICA_MASTER_KEY: randomBytes(32).toString('base64'),
}

// Running commands

type Output = { readonly code: number; readonly stdout: string; readonly stderr: string }

class Failure extends Error {}

const children = new Set<Bun.Subprocess>()

async function run(argv: readonly string[], input?: string): Promise<Output> {
  const child = Bun.spawn([...argv], {
    cwd: ROOT,
    env,
    stdin: input === undefined ? 'ignore' : new Blob([input]),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  children.add(child)
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  children.delete(child)
  return { code, stdout, stderr }
}

async function must(argv: readonly string[], input?: string): Promise<string> {
  const out = await run(argv, input)
  if (out.code !== 0)
    throw new Failure(`${argv.join(' ')} exited with ${out.code}:\n${out.stderr || out.stdout}`)
  return out.stdout
}

const compose = (...args: string[]) => [
  'docker',
  'compose',
  '-p',
  project,
  '-f',
  BASE,
  '-f',
  OVERRIDE,
  ...args,
]
const inCli = (...argv: string[]) => compose('exec', '-T', 'cli', ...argv)
const inServer = (...argv: string[]) => compose('exec', '-T', 'server', ...argv)
const shell = (script: string, input?: string) => must(inCli('sh', '-c', script), input)

/**
 * A command of a computer that runs on while the suite reads what it says, and may type into it.
 * `on` gives the full command to run, `inCli` by default.
 */
function started(argv: string[], on: (...argv: string[]) => string[] = inCli) {
  const child = Bun.spawn(on(...argv), {
    cwd: ROOT,
    env,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  children.add(child)
  let said = ''
  const read = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder()
    for await (const chunk of stream) said += decoder.decode(chunk)
  }
  const reading = Promise.all([read(child.stdout), read(child.stderr)])
  return {
    said: () => said,
    /** Types `line` and Enter into the command. */
    type: (line: string) => {
      child.stdin.write(`${line}\n`)
      child.stdin.flush()
    },
    /** The first match of `pattern` in what the command said. */
    waitFor: (pattern: RegExp, what: string) =>
      eventually(what, async () => pattern.exec(said), 60_000),
    /** The command's exit code, once it ended. */
    ended: async () => {
      child.stdin.end()
      const code = await child.exited
      await reading
      children.delete(child)
      return code
    },
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** The first value of `attempt` that is neither null nor false, tried until `timeoutMs`. */
async function eventually<A>(
  what: string,
  attempt: () => Promise<A | null | false | undefined>,
  timeoutMs = 60_000,
): Promise<A> {
  const until = Date.now() + timeoutMs
  let last: unknown = null
  for (;;) {
    try {
      const value = await attempt()
      if (value !== null && value !== false && value !== undefined) return value
    } catch (error) {
      last = error
    }
    if (Date.now() > until)
      throw new Failure(`gave up waiting for ${what}${last ? `: ${String(last)}` : ''}`)
    await sleep(500)
  }
}

// The person's browser, inside the computer

type Answer = { readonly status: number; readonly location: string | null; readonly body: any }

async function browser(
  method: string,
  url: string,
  body?: unknown,
  headers: readonly string[] = [],
): Promise<Answer> {
  const address = url.startsWith('/') ? `${WICA}${url}` : url
  const sent = body === undefined ? '' : JSON.stringify(body)
  const out = await must(inCli('bun', BROWSER, method, address, sent, ...headers))
  return JSON.parse(out.trim().split('\n').at(-1) ?? '{}') as Answer
}

function expectStatus(answer: Answer, status: number, what: string): Answer {
  if (answer.status !== status)
    throw new Failure(
      `${what}: expected ${status}, got ${answer.status} ${JSON.stringify(answer.body)}`,
    )
  return answer
}

// Reporting

const detail = (line: string) => console.log(`    ${line}`)
const results: { name: string; seconds: number; ok: boolean }[] = []

async function scenario(name: string, body: () => Promise<void>) {
  console.log(`\n▶ ${name}`)
  const start = performance.now()
  try {
    await body()
    const seconds = (performance.now() - start) / 1000
    results.push({ name, seconds, ok: true })
    console.log(`  PASS (${seconds.toFixed(1)} s)`)
  } catch (error) {
    const seconds = (performance.now() - start) / 1000
    results.push({ name, seconds, ok: false })
    console.log(
      `  FAIL (${seconds.toFixed(1)} s): ${error instanceof Error ? error.message : error}`,
    )
    throw error
  }
}

// The machine as Wica and its agent see it

async function machineOnline(): Promise<boolean | null> {
  const answer = expectStatus(await browser('GET', '/machines'), 200, 'the list of machines')
  const found = (answer.body.machines as { name: string; online: boolean }[]).find(
    (m) => m.name === MACHINE,
  )
  return found === undefined ? null : found.online
}

type Row = Record<string, unknown> & { kind?: unknown }

/** Every item of the conversation's stream, in the order the stream gives them. */
async function items(journal: string): Promise<Row[]> {
  const answer = expectStatus(
    await browser('GET', `/api/streams/${encodeURIComponent(`conversation:${journal}`)}`),
    200,
    'the conversation',
  )
  const found: Row[] = []
  const walk = (value: unknown) => {
    if (Array.isArray(value)) for (const v of value) walk(v)
    else if (typeof value === 'object' && value !== null) {
      const row = value as Row
      if (typeof row.kind === 'string' && typeof row.id === 'string') found.push(row)
      else for (const v of Object.values(row)) walk(v)
    }
  }
  walk(answer.body)
  return found
}

/**
 * Sends the agent a message naming the tool the Test provider calls, allows the call as the
 * person would, and gives the agent's reply.
 */
async function agentCalls(
  agent: { id: string; journal: string },
  tool: string,
  input: Record<string, unknown>,
): Promise<string> {
  // The stream's snapshot is not in the order of the conversation: what is new is what was not there.
  const before = new Set((await items(agent.journal)).map((r) => r.id))
  expectStatus(
    await browser('POST', `/api/conversations/${agent.id}/messages`, {
      parts: [{ type: 'text', text: JSON.stringify({ tool, input }) }],
    }),
    200,
    'sending the message',
  )
  const allowed = new Set<string>()
  return eventually(`the agent's reply after calling ${tool}`, async () => {
    const fresh = (await items(agent.journal)).filter((r) => !before.has(r.id))
    for (const row of fresh) {
      if (row.kind !== 'permission' || row.answer !== 'pending') continue
      const callId = String(row.callId)
      if (allowed.has(callId)) continue
      if (
        fresh.some((r) => r.kind === 'permission' && r.callId === callId && r.answer !== 'pending')
      )
        continue
      expectStatus(
        await browser('POST', `/api/conversations/${agent.id}/decisions`, {
          callId,
          decision: { answer: 'allow' },
        }),
        204,
        'allowing the call',
      )
      allowed.add(callId)
      detail(`the person allowed the call ${callId}`)
    }
    const failed = fresh.find((r) => r.kind === 'model_failed')
    if (failed) throw new Failure(`the model call failed: ${String(failed.error)}`)
    const called = fresh.some((r) => r.kind === 'tool_call' && r.tool === tool)
    const reply = fresh.find(
      (r) => r.kind === 'text' && String(r.text).startsWith('The tool answered'),
    )
    if (!called || reply === undefined) return null
    return String(reply.text)
  })
}

// The suite

async function cleanUp() {
  for (const child of children) child.kill()
  console.log(`\nRemoving the project ${project}: its containers, network and volumes.`)
  const out = await run(compose('down', '--volumes', '--remove-orphans', '--timeout', '5'))
  if (out.code !== 0) console.log(out.stderr)
}

let cleaning: Promise<void> | null = null
const cleanOnce = () => (cleaning ??= cleanUp())
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`\n${signal}: stopping.`)
    void cleanOnce().then(() => process.exit(130))
  })
}

async function suite() {
  console.log(`Project ${project}`)
  const building = performance.now()
  const built = await run(compose('build'))
  if (built.code !== 0) throw new Failure(`the images did not build:\n${built.stderr.slice(-4000)}`)
  console.log(`Images built in ${((performance.now() - building) / 1000).toFixed(1)} s`)
  for (const image of [`wica-e2e/wica:${VERSION}`, `wica-e2e/proxy:${VERSION}`]) {
    const label = (
      await must([
        'docker',
        'image',
        'inspect',
        '--format',
        '{{index .Config.Labels "org.opencontainers.image.version"}}',
        image,
      ])
    ).trim()
    if (label !== VERSION)
      throw new Failure(`${image} is labelled with the version ${label}, not ${VERSION}`)
  }
  console.log(`Both images are tagged and labelled ${VERSION}`)

  await scenario('1. The server starts from its image with Postgres and Caddy', async () => {
    const up = await run(
      compose('up', '--detach', '--no-build', '--wait', 'db', 'wica', 'proxy', 'cli', 'server'),
    )
    if (up.code !== 0) {
      const hint = /operation not supported|host <=> sandbox/.test(up.stderr)
        ? '\nDocker cannot create a bridge network here: when the running kernel lacks its modules in /lib/modules, restart the computer.'
        : ''
      throw new Failure(`the project did not start:\n${up.stderr.slice(-4000)}${hint}`)
    }
    const root = await eventually('the root certificate of Caddy', async () => {
      const out = await run(
        compose('exec', '-T', 'proxy', 'cat', '/data/caddy/pki/authorities/local/root.crt'),
      )
      return out.code === 0 && out.stdout.includes('BEGIN CERTIFICATE') ? out.stdout : null
    })
    await shell(`cat > ${HOME}/caddy-root.crt`, root)
    await must(inServer('sh', '-c', `cat > ${HOME}/caddy-root.crt`), root)
    detail('both computers trust the local authority of Caddy')
    const version = (await must(inCli('wica', '--version'))).trim()
    detail(`the computers run the compiled program: ${version}`)
    const health = await eventually('the health route', async () => {
      const answer = await browser('GET', '/health').catch(() => null)
      return answer?.status === 200 ? answer : null
    })
    detail(`GET ${WICA}/health through Caddy: ${health.status} ${JSON.stringify(health.body)}`)
  })

  const password = token(12)
  await scenario('2. A person signs up, and `wica login` signs the command line in', async () => {
    const address = { email: 'ada@wica.internal', password }
    const signedUp = await browser('POST', '/auth/wica/password/create', {
      ...address,
      name: 'Ada',
    })
    expectStatus(signedUp, 204, 'the sign-up')
    expectStatus(await browser('DELETE', '/auth/session'), 204, 'the sign-out')
    expectStatus(await browser('POST', '/auth/wica/password/enter', address), 204, 'the sign-in')
    const session = expectStatus(await browser('GET', '/auth/session'), 200, 'the session')
    const personId = String(session.body.principal?.personId)
    detail(`the person Ada exists and has a browser session (${personId})`)

    // A fresh Wica prints a setup token in its log, which makes whoever gives it its administrator
    // (ADR 0040).
    const before = expectStatus(await browser('GET', '/api/me'), 200, 'the account')
    if (before.body.administrator !== false)
      throw new Failure('the first person administers this Wica before giving the setup token')
    const setupToken = await eventually('the setup token in the log of Wica', async () => {
      const out = await run(compose('logs', '--no-color', 'wica'))
      const tokens = [...out.stdout.matchAll(/give this code when Wica asks for it: (\S+)/g)]
      return tokens.at(-1)?.[1] ?? null
    })
    detail('the log of Wica holds a setup token')
    expectStatus(
      await browser('POST', '/api/admin/setup', { token: 'wica-setup-wrong' }),
      403,
      'a wrong setup token',
    )
    expectStatus(
      await browser('POST', '/api/admin/setup', { token: setupToken }),
      204,
      'the setup token',
    )
    expectStatus(
      await browser('POST', '/api/admin/setup', { token: setupToken }),
      403,
      'the setup token given a second time',
    )
    const after = expectStatus(await browser('GET', '/api/me'), 200, 'the account')
    if (after.body.administrator !== true)
      throw new Failure('the setup token did not make Ada an administrator')
    detail('the setup token made Ada the administrator once, and works no more')
    const granted = await must(
      compose('exec', '-T', 'wica', 'node', 'main.js', 'admin', 'grant', personId),
    )
    if (!granted.includes('now administers this Wica'))
      throw new Failure(`the recovery command answered: ${granted}`)
    detail(`the recovery command on the server answers: ${granted.trim()}`)

    // Whoever runs the server lets anyone in, without any email (ADR 0081).
    const given = await must(
      compose('exec', '-T', 'wica', 'node', 'main.js', 'sign-in', 'link', address.email),
    )
    const link = /\/enter#(\S+)/.exec(given)?.[1]
    if (link === undefined) throw new Failure(`the command of a link answered: ${given}`)
    expectStatus(await browser('DELETE', '/auth/session'), 204, 'the sign-out')
    const enter = () =>
      browser('POST', '/auth/wica/link/enter', { token: decodeURIComponent(link) })
    expectStatus(await enter(), 204, 'the link given on the server')
    expectStatus(await enter(), 404, 'the same link a second time')
    const letIn = expectStatus(await browser('GET', '/auth/session'), 200, 'the session')
    if (letIn.body.principal?.personId !== personId)
      throw new Failure('the link given on the server let in someone else')
    detail('a link given on the server let Ada in, once')

    // A display, so that the command line takes the browser of this computer.
    const login = started(['env', 'DISPLAY=:0', 'wica', 'login', WICA])
    const [, authorize] = await login.waitFor(/If none does, open: (\S+)/, 'the sign-in address')
    detail('wica login printed the address to open')
    const toConsent = await browser('GET', authorize as string)
    expectStatus(toConsent, 302, 'the authorization request')
    const consentPage = new URL(String(toConsent.location), WICA)
    const request = consentPage.searchParams.get('request')
    if (request === null)
      throw new Failure(`the consent page names no request: ${toConsent.location}`)
    // The page Wica sends the browser to is the interface's, served by Caddy, not a 404 of Wica.
    const page = expectStatus(await browser('GET', consentPage.href), 200, 'the consent page')
    const home = expectStatus(await browser('GET', '/'), 200, "the interface's home")
    if (
      typeof page.body !== 'string' ||
      !page.body.includes('<title>Wica</title>') ||
      page.body !== home.body
    )
      throw new Failure(
        `${consentPage.pathname} is not the interface: ${JSON.stringify(page.body).slice(0, 200)}`,
      )
    detail(`${consentPage.pathname} is the interface's page, as Caddy serves it`)
    const icon = expectStatus(await browser('GET', '/favicon.svg'), 200, "the interface's icon")
    if (typeof icon.body !== 'string' || !icon.body.startsWith('<svg'))
      throw new Failure(`/favicon.svg is not the icon: ${JSON.stringify(icon.body).slice(0, 120)}`)
    if (!page.body.includes('href="/favicon.svg"')) throw new Failure('the interface names no icon')
    detail('the page names the icon of Wica, and Caddy serves it')
    const asked = expectStatus(
      await browser('GET', `/oauth/requests/${request}`),
      200,
      'the request the consent page reads',
    )
    detail(`the consent page asks for "${asked.body.client?.name}"`)
    const approved = expectStatus(
      await browser('POST', `/oauth/requests/${request}`, { approve: true }),
      200,
      'the approval',
    )
    const back = await browser('GET', String(approved.body.redirect))
    expectStatus(back, 200, "the command line's local address")
    detail('the browser came back to the command line on 127.0.0.1')
    const code = await login.ended()
    if (code !== 0) throw new Failure(`wica login exited with ${code}:\n${login.said()}`)
    detail(login.said().trim().split('\n').at(-1) ?? '')

    const credentials = JSON.parse(await shell(`cat ${HOME}/.local/state/wica/credentials.json`))
    const access = credentials[WICA]?.accessToken as string | undefined
    if (access === undefined) throw new Failure('the credentials hold no token for the server')
    const asCli = await browser('GET', '/auth/session', undefined, [
      `authorization: Bearer ${access}`,
    ])
    expectStatus(asCli, 200, "the command line's token")
    if (asCli.body.principal?.personId !== personId)
      throw new Failure(`the token acts for ${JSON.stringify(asCli.body.principal)}, not Ada`)
    detail("the command line's token acts for Ada")
  })

  await scenario(
    '2b. On a headless server over SSH, `wica login` shows an address and takes the code back',
    async () => {
      const login = started(['wica', 'login', WICA], inServer)
      await login.waitFor(/this is an SSH session/, 'the switch to pasting a code')
      const [, authorize] = await login.waitFor(/^ {2}(https:\S+)$/m, 'the address to open')
      detail('wica login on the server printed an address to open in any browser')
      // The person opens it in the browser of their own computer, signed in to Wica.
      const toConsent = expectStatus(await browser('GET', authorize as string), 302, 'the request')
      const request = new URL(String(toConsent.location), WICA).searchParams.get('request')
      const approved = expectStatus(
        await browser('POST', `/oauth/requests/${request}`, { approve: true }),
        200,
        'the approval',
      )
      const shown = new URL(String(approved.body.redirect))
      if (shown.origin !== WICA || shown.pathname !== '/sign-in/code')
        throw new Failure(`the browser was sent to ${shown.href}, not to Wica's page of the code`)
      const page = expectStatus(await browser('GET', shown.href), 200, 'the page of the code')
      if (typeof page.body !== 'string' || !page.body.includes('<title>Wica</title>'))
        throw new Failure('the page of the code is not the interface')
      detail("the browser landed on Wica's own page that shows the code")
      await login.waitFor(/paste here the code/, 'the question for the code')
      login.type(shown.searchParams.get('code') ?? '')
      const code = await login.ended()
      if (code !== 0) throw new Failure(`wica login exited with ${code}:\n${login.said()}`)
      detail(login.said().trim().split('\n').at(-1) ?? '')
      const saved = await must(
        inServer('sh', '-c', `cat ${HOME}/.local/state/wica/credentials.json`),
      )
      if (!JSON.parse(saved)[WICA]?.accessToken)
        throw new Failure('the server holds no token after the sign-in')
    },
  )

  const markers = [`first-${token(6)}.txt`, `second-${token(6)}.txt`]
  await scenario(
    '3. `wica pair` pairs the machine, and `wica machine` connects and stays connected',
    async () => {
      const settings = JSON.stringify({ folders: [`${HOME}/work`] })
      await shell(
        `mkdir -p ${HOME}/.config/wica ${HOME}/work && cat > ${HOME}/.config/wica/settings.json && touch ${HOME}/work/${markers[0]}`,
        settings,
      )
      detail(`the machine's policy exposes ${HOME}/work, which holds ${markers[0]}`)
      const pairing = started(['wica', 'pair', WICA, '--name', MACHINE, '--no-browser'])
      const [, code] = await pairing.waitFor(/Approve the code (\S+) at:/, 'the pairing code')
      const [expiry] = await pairing.waitFor(/The code expires in .*/, 'when the code expires')
      detail(`wica pair printed the code ${code}. ${expiry}`)
      const approved = expectStatus(
        await browser('POST', '/machines/pairings/approve', { code }),
        200,
        'the pairing approval',
      )
      detail(`the person approved the machine ${approved.body.machine?.name}`)
      const exit = await pairing.ended()
      if (exit !== 0) throw new Failure(`wica pair exited with ${exit}:\n${pairing.said()}`)

      const state = JSON.parse(await shell(`cat ${HOME}/.local/state/wica/state.json`))
      const key = JSON.stringify(state.key ?? state)
      const mode = (await shell(`stat -c %a ${HOME}/.local/state/wica/keys/*.key`)).trim()
      detail(
        `the key is kept in a file readable by its owner only (${mode}); state.json names ${key}`,
      )
      if (mode !== '600') throw new Failure(`the key file has the mode ${mode}`)

      await must(
        compose(
          'exec',
          '--detach',
          'cli',
          'sh',
          '-c',
          'echo $$ > /tmp/machine.pid; exec wica machine >> /tmp/machine.log 2>&1',
        ),
      )
      await eventually('the machine to connect', async () =>
        (await shell('cat /tmp/machine.log')).includes(`Connected to ${WICA}.`),
      )
      await eventually(
        'Wica to list the machine online',
        async () => (await machineOnline()) === true,
      )
      detail(`wica machine says "Connected to ${WICA}.", and Wica lists it online`)
      // Wica checks a machine's socket every 15 seconds.
      await sleep(20_000)
      const log = await shell('cat /tmp/machine.log')
      if (log.includes('Disconnected') || (await machineOnline()) !== true)
        throw new Failure(`the machine did not stay connected:\n${log}`)
      detail('20 s later it is still online, and never disconnected')
    },
  )

  let agent = { id: '', journal: '' }
  await scenario('4. An agent on the server lists a folder of the machine', async () => {
    const created = expectStatus(
      await browser('POST', '/api/agents', {
        name: 'Wicamarade',
        model: 'test/tools',
        toolMode: 'fixed',
      }),
      201,
      'creating the agent',
    )
    agent = { id: String(created.body.id), journal: String(created.body.journal) }
    detail(`the agent ${created.body.name} calls the Test provider's model ${created.body.model}`)
    const reply = await agentCalls(agent, 'machines__list_dir', {
      machine: MACHINE,
      path: `${HOME}/work`,
    })
    detail(`the agent's reply: ${reply.replaceAll('\n', ' ').slice(0, 200)}`)
    if (!reply.includes(markers[0] as string))
      throw new Failure(`the reply does not name ${markers[0]}, which only the machine holds`)
  })

  await scenario(
    '5. Wica restarts and the machine comes back; the machine stops and the agent sees it offline',
    async () => {
      const connections = async () =>
        (await shell('cat /tmp/machine.log')).split(`Connected to ${WICA}.`).length - 1
      const before = await connections()
      await must(compose('restart', 'wica'))
      detail('the wica container restarted')
      await eventually(
        'the machine to connect again',
        async () => (await connections()) > before,
        90_000,
      )
      await eventually(
        'Wica to list the machine online again',
        async () => (await machineOnline()) === true,
      )
      const log = await shell('cat /tmp/machine.log')
      detail(
        `the machine reconnected by itself: ${
          log
            .split('\n')
            .filter((l) => l.startsWith('Disconnected'))
            .at(-1) ?? ''
        }`,
      )
      await shell(`touch ${HOME}/work/${markers[1]}`)
      const again = await agentCalls(agent, 'machines__list_dir', {
        machine: MACHINE,
        path: `${HOME}/work`,
      })
      if (!again.includes(markers[1] as string))
        throw new Failure(`after the restart, the reply does not name ${markers[1]}: ${again}`)
      detail(`after the restart, the agent lists ${markers[1]} on the machine`)

      await shell('kill -TERM "$(cat /tmp/machine.pid)"')
      await eventually(
        'the machine process to end',
        async () => (await run(inCli('sh', '-c', 'kill -0 "$(cat /tmp/machine.pid)"'))).code !== 0,
      )
      detail('the machine process stopped')
      await eventually(
        'Wica to list the machine offline',
        async () => (await machineOnline()) === false,
      )
      detail('Wica lists the machine offline')
      const offline = await agentCalls(agent, 'machines__list_dir', {
        machine: MACHINE,
        path: `${HOME}/work`,
      })
      detail(`the agent's reply: ${offline}`)
      if (!offline.includes('offline'))
        throw new Failure('the agent was not told that the machine is offline')
    },
  )

  await scenario('6. A pairing stopped with Ctrl-C can no longer be approved', async () => {
    const pairing = started(
      ['sh', '-c', `echo $$ > /tmp/pair.pid; exec wica pair ${WICA} --name stopped --no-browser`],
      inServer,
    )
    const [, code] = await pairing.waitFor(/Approve the code (\S+) at:/, 'the pairing code')
    await must(inServer('sh', '-c', 'kill -INT "$(cat /tmp/pair.pid)"'))
    const exit = await pairing.ended()
    const last = pairing.said().trim().split('\n').at(-1) ?? ''
    if (exit !== 1 || last !== `The pairing stopped, and ${WICA} no longer accepts its code.`)
      throw new Failure(`wica pair did not stop as expected (${exit}):\n${pairing.said()}`)
    detail(`Ctrl-C: ${last}`)
    const late = await browser('POST', '/machines/pairings/approve', { code })
    expectStatus(late, 410, 'approving the stopped code')
    detail(`approving ${code} afterwards: ${late.status} ${JSON.stringify(late.body)}`)
  })

  await scenario('7. Calls of the same instant never spend more than a bank holds', async () => {
    const address = `postgresql://wica:${env.POSTGRES_PASSWORD}@db:5432/wica?sslmode=disable`
    detail((await must(inCli('bun', AT_ONCE, address))).trim())
  })

  await scenario('8. With Wica down behind Caddy, each command says so in a sentence', async () => {
    await must(compose('stop', 'wica'))
    const down = expectStatus(await browser('GET', '/health'), 502, 'Caddy without Wica')
    detail(`Caddy answers ${down.status} while Wica is stopped`)
    const said = async (argv: string[]) => {
      const out = await run(inCli(...argv))
      if (out.code !== 1) throw new Failure(`${argv.join(' ')} exited with ${out.code}`)
      if (/TypeError|\n\s+at /.test(out.stderr))
        throw new Failure(`${argv.join(' ')} printed a stack:\n${out.stderr}`)
      return out.stderr.trim().split('\n').at(-1) ?? ''
    }
    const notWica = (what: string) =>
      `${WICA} answered ${what} with status 502, which is not an answer of Wica: the server may be down, a proxy in front of it may not reach it, or the address may be wrong.`
    const loggedIn = await said(['wica', 'login', WICA, '--no-browser'])
    if (loggedIn !== notWica('the registration of the command line'))
      throw new Failure(`wica login said: ${loggedIn}`)
    detail(`wica login: ${loggedIn}`)
    const paired = await said(['wica', 'pair', WICA, '--no-browser'])
    if (paired !== notWica('the pairing request to /machines/suites'))
      throw new Failure(`wica pair said: ${paired}`)
    detail(`wica pair: ${paired}`)
  })
}

const started_at = performance.now()
let failed = false
try {
  await suite()
} catch (error) {
  failed = true
  if (!(error instanceof Failure)) console.error(error)
  const logs = await run(compose('logs', '--no-color', '--tail', '40'))
  console.log(`\nThe last lines of each container:\n${logs.stdout}`)
  const machineLog = await run(inCli('cat', '/tmp/machine.log'))
  if (machineLog.code === 0) console.log(`The machine's log:\n${machineLog.stdout}`)
} finally {
  await cleanOnce()
}
console.log('\nSummary')
for (const r of results)
  console.log(`  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name} (${r.seconds.toFixed(1)} s)`)
console.log(`  Total ${((performance.now() - started_at) / 1000).toFixed(1)} s`)
process.exit(failed ? 1 : 0)
