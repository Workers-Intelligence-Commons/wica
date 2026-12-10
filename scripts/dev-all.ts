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

if (!(await waitForServer())) {
  console.error(`The server did not answer on port ${port}, so the interface was not started.`)
  server.kill('SIGTERM')
  process.exit(1)
}

console.log(`\nThe server answers on http://127.0.0.1:${port}; the interface starts next.\n`)
const web = Bun.spawn(['bun', 'run', 'dev:web'], {
  cwd: root,
  stdio: ['inherit', 'inherit', 'inherit'],
  env: { ...process.env, WICA_SERVER_URL: `http://127.0.0.1:${port}` },
})

const stop = () => {
  web.kill('SIGTERM')
  server.kill('SIGTERM')
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
const code = await web.exited
stop()
process.exit(code)
