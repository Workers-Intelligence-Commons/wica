// The server and the interface with fast refresh, together: `dev:server` in the background, then
// `dev:web` in front of it. Ctrl+C stops both.
//
//   bun run dev:all
//
// Open the address Expo prints. It calls the Wica that `dev:server` runs, so a change to the
// interface shows up without rebuilding, and a change to the server restarts it alone.

import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const port = process.env['PORT'] ?? '3000'
const record = join(root, '.dev', 'state', 'wica', 'local-server.json')
const server = Bun.spawn(['bun', 'run', 'dev:server'], {
  cwd: root,
  stdio: ['inherit', 'inherit', 'inherit'],
  env: { ...process.env, PORT: port },
})

/** Waits for the server to answer, so that the interface never opens against nothing. */
async function waitForServer(): Promise<boolean> {
  const until = Date.now() + 60_000
  while (Date.now() < until) {
    if (server.exitCode !== null) return false
    // The page answers without a session; the API refuses one it does not know.
    const answer = await fetch(`http://127.0.0.1:${port}/`, {
      headers: { accept: 'text/html' },
    }).catch(() => null)
    if (answer !== null && answer.ok) return true
    await Bun.sleep(300)
  }
  return false
}

if (!(await waitForServer()) || server.exitCode !== null) {
  console.error(`The server did not start on port ${port}, so the interface was not started.`)
  server.kill('SIGTERM')
  process.exit(1)
}

console.log(`\nThe server answers on http://localhost:${port}; the interface starts next.\n`)
const web = Bun.spawn(['bun', 'run', 'dev:web'], {
  cwd: root,
  stdio: ['inherit', 'inherit', 'inherit'],
  env: { ...process.env, WICA_SERVER_URL: `http://localhost:${port}` },
})

/**
 * Opens the address that signs the person in, once Expo answers: the launch link on the server
 * redirects to the interface's own address, which is the one with fast refresh. Expo is told
 * `BROWSER=none`, so it opens nothing by itself, and the system's own browser opens this.
 */
async function openWhenReady(): Promise<void> {
  const until = Date.now() + 120_000
  while (Date.now() < until) {
    const answer = await fetch('http://localhost:8081/').catch(() => null)
    if (answer !== null) break
    if (web.exitCode !== null) return
    await Bun.sleep(500)
  }
  const read = await Bun.file(record)
    .json()
    .catch(() => null)
  if (read === null) return
  // The session's cookie belongs to the name the browser opens, so the launch link uses
  // `localhost`, the name Expo answers to and the one the interface calls the server by.
  const at = new URL(read.url)
  at.hostname = 'localhost'
  const launch = `${at.origin}/auth/launch?token=${read.launchToken}`
  console.log(`\nOpen ${launch}\n`)
  Bun.spawn(['xdg-open', launch], { stdio: ['ignore', 'ignore', 'ignore'] })
}

void openWhenReady()

const stop = () => {
  web.kill('SIGTERM')
  server.kill('SIGTERM')
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
const code = await web.exited
stop()
process.exit(code)
