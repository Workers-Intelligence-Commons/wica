// A demonstration of the settings of this Wica (ADR 0080), with invented French content: a Wica in
// memory, whose administrator set the email, a model and an S3 service, all pretend and on this
// computer, and a search service that stopped answering since. The demonstration model answers, no
// provider is called and no email leaves.
//
//   bun run build && PORT=4231 bun scripts/settings-demo.ts     # in apps/web
//
// The files are in the S3 service, which answers slowly, so that a change of place can be followed.
// A trial email is printed here.

import { createConnection, createServer } from 'node:net'
import { fakeSmtp } from '../../../packages/core/test/email/fake-smtp.ts'
import { s3Server } from '../../../packages/core/test/files/s3-server.ts'
import type { DemoScript } from '../test/e2e/demo-model.ts'
import { startDemoWica } from '../test/e2e/wica.ts'

const SLOW_MS = 400
/** The copies wait a minute before the place changes: the start goes over it by its clock. */
const GRACE_MS = 61_000

const script: DemoScript = (request) => {
  const said = JSON.stringify(request.view.findLast((entry) => entry.kind === 'message') ?? '')
  return /photos/iu.test(said)
    ? [{ type: 'text', text: 'J’ai rangé les photos de la fête : il y en a quarante.' }]
    : [{ type: 'text', text: 'C’est noté.' }]
}

const bucket = s3Server()
let slow = 0
/** The S3 service behind a slow line: every piece sent to it waits. */
const line = createServer((from) => {
  const to = createConnection(Number(new URL(bucket.settings.endpoint).port), '127.0.0.1')
  let sent = Promise.resolve()
  from.on('data', (piece) => {
    sent = sent.then(() => Bun.sleep(slow)).then(() => void to.write(piece))
  })
  to.on('data', (piece) => from.write(piece))
  for (const [one, other] of [
    [from, to],
    [to, from],
  ] as const) {
    one.on('close', () => other.destroy())
    one.on('error', () => other.destroy())
  }
})
await new Promise<void>((resolve) => line.listen(0, '127.0.0.1', resolve))
const endpoint = `http://127.0.0.1:${(line.address() as { port: number }).port}`

const mail = await fakeSmtp({ security: 'none' })
let told = 0
setInterval(() => {
  for (const { recipients, subject } of mail.delivered.slice(told))
    console.log(`Email for ${recipients.join(', ')}: ${subject}`)
  told = mail.delivered.length
}, 1000)

const models = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: () => Response.json({ data: [{ id: 'maison-7b', index: 0, embedding: [0.1, 0.2, 0.3] }] }),
})
const search = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: () => Response.json({ data: [{ id: 'sens-mini', index: 0, embedding: [0.1, 0.2, 0.3] }] }),
})

let ahead = 0
const wica = await startDemoWica('single-person', Number(process.env['PORT'] ?? 0), {
  delayMs: 25,
  script,
  now: () => new Date(Date.now() + ahead),
})
const opened = await fetch(wica.launch, { redirect: 'manual' })
const cookie = opened.headers
  .getSetCookie()
  .map((c) => c.split(';')[0])
  .join('; ')
const send = async <A>(method: string, path: string, body: BodyInit, type = 'application/json') => {
  const answer = await fetch(`${wica.url}${path}`, {
    method,
    headers: { cookie, origin: wica.url, 'content-type': type },
    body,
  })
  if (!answer.ok) throw new Error(`${path}: ${answer.status} ${await answer.text()}`)
  return (await answer.json().catch(() => ({}))) as A
}
const call = <A = unknown>(method: string, path: string, body: object) =>
  send<A>(method, path, JSON.stringify(body))
const set = (name: string, body: object) =>
  call('PUT', `/api/admin/instance/settings/${name}`, body)

await call('POST', '/api/me/setup', {})
const agent = (name: string) => call<{ id: string }>('POST', '/api/agents', { name })
const neighbours = await agent('Voisinage')
await agent('Jardin partagé')
await agent('Billets de train')
for (let photo = 1; photo <= 40; photo++)
  await send(
    'POST',
    `/api/conversations/${neighbours.id}/files?name=${encodeURIComponent(`Fête, photo ${photo}.svg`)}`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect width="80" height="60" fill="#e2a127"/><text x="28" y="38" font-size="20">${photo}</text></svg>`,
    'image/svg+xml',
  )
await call('POST', `/api/conversations/${neighbours.id}/messages`, {
  parts: [{ type: 'text', text: 'Range les photos de la fête' }],
})

await call('POST', '/api/admin/sign-up/invitations', { email: 'samira@example.org' })
await set('email', {
  from: 'Wica des voisins <wica@voisins.example>',
  host: mail.host,
  port: mail.port,
  security: 'none',
})
await set('model', { baseUrl: `http://127.0.0.1:${models.port}/v1`, model: 'maison-7b' })
await set('clients/google', { clientId: 'voisins', clientSecret: 'a-pretend-secret' })
await set('search', { baseUrl: `http://127.0.0.1:${search.port}/v1`, model: 'sens-mini' })
await search.stop(true)
await set('files/service', { ...bucket.settings, endpoint })
for (let step = 0; step < 6; step++) {
  await wica.moveFiles()
  ahead += GRACE_MS
}
slow = SLOW_MS
console.log(`S3: ${endpoint}, bucket ${bucket.settings.bucket}, region ${bucket.settings.region}`)
console.log(`Key: ${bucket.settings.accessKeyId}, secret: ${bucket.settings.secretAccessKey}`)
console.log(`READY ${wica.launch}`)
