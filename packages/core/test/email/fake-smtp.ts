// An SMTP server in place of a provider, on the loopback address: it speaks enough of RFC 5321 for
// a client to sign in, upgrade to TLS and hand over messages, and decodes each message it takes
// on its own, so a test reads what a recipient would read. Its certificate, for `localhost`, is
// in `fixtures/`.

import { readFileSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { TLSSocket, createServer as createTlsServer } from 'node:tls'
import type { Delivered } from '../../src/email/conformance.ts'

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8')
export const SMTP_CA = fixture('smtp.crt')
const KEY = fixture('smtp.key')

export type FakeSmtpOptions = {
  /** `starttls`: offers STARTTLS; `tls`: TLS from the first byte; `none`: clear only. */
  readonly security: 'starttls' | 'tls' | 'none'
  /** The account a client must sign in with; absent, the server takes mail from anyone. */
  readonly account?: { readonly user: string; readonly password: string }
}

export type FakeSmtp = {
  readonly host: string
  readonly port: number
  /** The messages the server accepted, decoded, in order. */
  readonly delivered: Delivered[]
  /** Whether each connection that handed over a message was encrypted at that point. */
  readonly encrypted: boolean[]
  /** The server answers the next message with a permanent refusal. */
  refuseNext(): void
  /** How many connections are open. */
  open(): number
  close(): Promise<void>
}

/** Starts one; `take` hears of each message as it is accepted. */
export async function fakeSmtp(
  options: FakeSmtpOptions,
  take: (message: Delivered) => void = () => {},
): Promise<FakeSmtp> {
  const delivered: Delivered[] = []
  const encrypted: boolean[] = []
  let refuse = false
  const sockets = new Set<Socket>()

  const serve = (raw: Socket, secure: boolean) => {
    sockets.add(raw)
    raw.on('close', () => sockets.delete(raw))
    raw.on('error', () => undefined)
    let socket: Socket = raw
    let tls = secure
    let signedIn = options.account === undefined
    let buffer = ''
    let envelope: { from: string; to: string[] } | null = null
    let data: string[] | null = null
    let login: 'user' | 'password' | null = null
    let loginUser = ''
    const reply = (line: string) => socket.write(`${line}\r\n`)

    const credentials = (user: string, password: string) =>
      options.account !== undefined &&
      user === options.account.user &&
      password === options.account.password

    const onLine = (line: string) => {
      if (data !== null) {
        if (line === '.') {
          const message = data.join('\r\n')
          data = null
          if (refuse) {
            refuse = false
            return reply('554 5.7.1 Message refused')
          }
          const received = decode(message, envelope?.to ?? [])
          delivered.push(received)
          take(received)
          encrypted.push(tls)
          envelope = null
          return reply('250 2.0.0 Accepted')
        }
        data.push(line.startsWith('.') ? line.slice(1) : line)
        return
      }
      if (login !== null) {
        const decoded = atob(line)
        if (login === 'user') {
          loginUser = decoded
          login = 'password'
          return reply(`334 ${btoa('Password:')}`)
        }
        login = null
        signedIn = credentials(loginUser, decoded)
        return reply(signedIn ? '235 2.7.0 Authenticated' : '535 5.7.8 Bad credentials')
      }
      const [verb = '', ...rest] = line.split(' ')
      const argument = rest.join(' ')
      switch (verb.toUpperCase()) {
        case 'EHLO':
        case 'HELO': {
          const lines = ['fake.test']
          if (options.security === 'starttls' && !tls) lines.push('STARTTLS')
          // Credentials go only over an encrypted connection, as real servers require.
          if (options.account !== undefined && (tls || options.security === 'none'))
            lines.push('AUTH PLAIN LOGIN')
          lines.push('8BITMIME', 'SMTPUTF8')
          lines.forEach((l, i) => reply(`250${i === lines.length - 1 ? ' ' : '-'}${l}`))
          return
        }
        case 'STARTTLS': {
          if (options.security !== 'starttls' || tls) return reply('502 5.5.1 Not offered')
          reply('220 2.0.0 Ready to start TLS')
          raw.removeAllListeners('data')
          const upgraded = new TLSSocket(raw, { isServer: true, key: KEY, cert: SMTP_CA })
          upgraded.on('error', () => undefined)
          upgraded.on('data', onData)
          socket = upgraded
          tls = true
          signedIn = options.account === undefined
          buffer = ''
          return
        }
        case 'AUTH': {
          const [mechanism = '', initial] = argument.split(' ')
          if (mechanism.toUpperCase() === 'PLAIN') {
            const [, user = '', password = ''] = atob(initial ?? '').split('\0')
            signedIn = credentials(user, password)
            return reply(signedIn ? '235 2.7.0 Authenticated' : '535 5.7.8 Bad credentials')
          }
          if (mechanism.toUpperCase() === 'LOGIN') {
            login = 'user'
            return reply(`334 ${btoa('Username:')}`)
          }
          return reply('504 5.5.4 Unknown mechanism')
        }
        case 'MAIL':
          if (!signedIn) return reply('530 5.7.0 Authentication required')
          envelope = { from: angle(argument), to: [] }
          return reply('250 2.1.0 OK')
        case 'RCPT':
          if (envelope === null) return reply('503 5.5.1 MAIL first')
          envelope.to.push(angle(argument))
          return reply('250 2.1.5 OK')
        case 'DATA':
          if (envelope === null || envelope.to.length === 0) return reply('503 5.5.1 RCPT first')
          data = []
          return reply('354 End data with <CR><LF>.<CR><LF>')
        case 'RSET':
          envelope = null
          return reply('250 2.0.0 OK')
        case 'NOOP':
          return reply('250 2.0.0 OK')
        case 'QUIT':
          reply('221 2.0.0 Bye')
          socket.end()
          return
        default:
          return reply('500 5.5.2 Unknown command')
      }
    }

    function onData(chunk: Buffer) {
      buffer += chunk.toString('utf8')
      let end = buffer.indexOf('\r\n')
      while (end !== -1) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        onLine(line)
        end = buffer.indexOf('\r\n')
      }
    }

    socket.on('data', onData)
    reply('220 fake.test ESMTP')
  }

  const server: Server =
    options.security === 'tls'
      ? createTlsServer({ key: KEY, cert: SMTP_CA }, (socket) => serve(socket, true))
      : createServer((socket) => serve(socket, false))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('no port')

  return {
    host: 'localhost',
    port: address.port,
    delivered,
    encrypted,
    open: () => sockets.size,
    refuseNext: () => {
      refuse = true
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}

/** The address inside `FROM:<a@b>` or `TO:<a@b>`. */
const angle = (argument: string) => argument.match(/<([^>]*)>/u)?.[1] ?? ''

/** A message as its recipient reads it: its sender, subject and text, decoded. */
function decode(message: string, recipients: readonly string[]): Delivered {
  const split = message.indexOf('\r\n\r\n')
  const head = message.slice(0, split)
  const body = message.slice(split + 4)
  const headers = new Map<string, string>()
  for (const line of head.replace(/\r\n[ \t]+/gu, ' ').split('\r\n')) {
    const colon = line.indexOf(':')
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim())
  }
  const type = headers.get('content-type') ?? 'text/plain'
  if (!type.toLowerCase().startsWith('text/plain'))
    throw new Error(`the fake server reads only text/plain, not ${type}`)
  const encoding = (headers.get('content-transfer-encoding') ?? '7bit').toLowerCase()
  const bytes =
    encoding === 'base64'
      ? Uint8Array.from(atob(body.replace(/\s+/gu, '')), (c) => c.charCodeAt(0))
      : encoding === 'quoted-printable'
        ? quotedPrintable(body)
        : new TextEncoder().encode(body)
  return {
    from: headers.get('from') ?? '',
    to: headers.get('to') ?? '',
    recipients: [...recipients],
    subject: encodedWords(headers.get('subject') ?? ''),
    text: new TextDecoder().decode(bytes).replace(/\r\n/gu, '\n'),
  }
}

function quotedPrintable(body: string): Uint8Array {
  const joined = body.replace(/=\r\n/gu, '')
  const bytes: number[] = []
  const encoder = new TextEncoder()
  for (let i = 0; i < joined.length; i++) {
    const c = joined[i] ?? ''
    if (c === '=' && /^[0-9A-Fa-f]{2}$/u.test(joined.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(joined.slice(i + 1, i + 3), 16))
      i += 2
    } else bytes.push(...encoder.encode(c))
  }
  return Uint8Array.from(bytes)
}

/**
 * A header with RFC 2047 encoded words, decoded. Adjacent encoded words join without the space
 * between them, and their bytes are decoded together, since a character may span two words.
 */
function encodedWords(value: string): string {
  const word = /=\?[^?]+\?([BbQq])\?([^?]*)\?=/gu
  const runs = value.replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/gu, '$1')
  return runs.replace(/(?:=\?[^?]+\?[BbQq]\?[^?]*\?=)+/gu, (run) => {
    const bytes: number[] = []
    for (const [, kind = '', text = ''] of run.matchAll(word))
      bytes.push(
        ...(kind.toUpperCase() === 'B'
          ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
          : quotedPrintable(text.replace(/_/gu, ' '))),
      )
    return new TextDecoder().decode(Uint8Array.from(bytes))
  })
}
