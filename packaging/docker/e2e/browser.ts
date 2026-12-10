// The person's browser in the end-to-end suite, run inside the command line's container as
// `bun browser.ts <method> <url> [json body] [name: value]...`. It sends one request with the
// cookies it kept, keeps the cookies the answer sets, follows no redirect, so the suite sees each
// step of a sign-in, and prints the answer as one line of JSON.

import { readFile, writeFile } from 'node:fs/promises'

const JAR = '/tmp/browser-cookies.json'

const [method, url, body, ...headerLines] = process.argv.slice(2)
if (method === undefined || url === undefined) {
  console.error('usage: bun browser.ts <method> <url> [json body] [name: value]...')
  process.exit(2)
}

const jar: Record<string, string> = JSON.parse(await readFile(JAR, 'utf8').catch(() => '{}'))
const headers = new Headers()
for (const line of headerLines) {
  const at = line.indexOf(':')
  headers.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
}
const cookies = Object.entries(jar).map(([name, value]) => `${name}=${value}`)
if (cookies.length > 0) headers.set('cookie', cookies.join('; '))
if (body !== undefined && body !== '') headers.set('content-type', 'application/json')

const response = await fetch(url, {
  method,
  headers,
  redirect: 'manual',
  ...(body !== undefined && body !== '' ? { body } : {}),
})
for (const line of response.headers.getSetCookie()) {
  const [pair = '', ...attributes] = line.split(';')
  const at = pair.indexOf('=')
  const name = pair.slice(0, at).trim()
  const value = pair.slice(at + 1).trim()
  const expired = attributes.some((a) => /^\s*max-age\s*=\s*0\s*$/i.test(a))
  if (expired || value === '') delete jar[name]
  else jar[name] = value
}
await writeFile(JAR, JSON.stringify(jar))

const text = await response.text()
let parsed: unknown = text
try {
  parsed = JSON.parse(text)
} catch {
  // The answer is not JSON; it is printed as text.
}
console.log(
  JSON.stringify({
    status: response.status,
    location: response.headers.get('location'),
    body: parsed,
  }),
)
