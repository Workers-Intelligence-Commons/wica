// A server on this computer that speaks the part of S3 that Wica uses, and checks each request as
// Amazon S3 does: its signature, its date, and the length of what is sent.

import { createHash, createHmac } from 'node:crypto'
import type { S3Options } from '../../src/files/adapters/s3/store.ts'

const BUCKET = 'wica-files'
const REGION = 'eu-test-1'
const ID = 'AKIDTEST'
const SECRET = 'a/secret+key'

const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest()

/** What Signature Version 4 asks of `request`, from what its `Authorization` says it signed. */
function signatureProblem(request: Request): string | null {
  const said =
    /^AWS4-HMAC-SHA256 Credential=([^,]+), ?SignedHeaders=([^,]+), ?Signature=(\w+)$/u.exec(
      request.headers.get('authorization') ?? '',
    )
  if (!said) return 'AccessDenied'
  const [, credential = '', names = '', signature] = said
  const [id, day = '', region = '', service = '', end = ''] = credential.split('/')
  if (id !== ID) return 'InvalidAccessKeyId'
  if (region !== REGION || service !== 's3' || end !== 'aws4_request')
    return 'AuthorizationHeaderMalformed'
  const at = request.headers.get('x-amz-date') ?? ''
  const [, y, mo, d, h, mi, s] = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/u.exec(at) ?? []
  const skew = Math.abs(Date.now() - Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`))
  if (!(skew < 900_000) || !at.startsWith(day)) return 'RequestTimeTooSkewed'
  const signed = names.split(';')
  if (!signed.includes('host') || !signed.includes('x-amz-content-sha256')) return 'AccessDenied'
  const url = new URL(request.url)
  const canonical = [
    request.method,
    url.pathname,
    url.searchParams.toString(),
    ...signed.map((name) => `${name}:${request.headers.get(name)?.trim()}`),
    '',
    names,
    request.headers.get('x-amz-content-sha256'),
  ].join('\n')
  const digest = createHash('sha256').update(canonical).digest('hex')
  const text = ['AWS4-HMAC-SHA256', at, `${day}/${region}/s3/aws4_request`, digest].join('\n')
  const key = hmac(hmac(hmac(hmac(`AWS4${SECRET}`, day), region), 's3'), 'aws4_request')
  return hmac(key, text).toString('hex') === signature ? null : 'SignatureDoesNotMatch'
}

const refused = (status: number, code: string) =>
  new Response(`<?xml version="1.0"?><Error><Code>${code}</Code></Error>`, { status })

/** Starts the server, with its one bucket. */
export function s3Server() {
  const objects = new Map<string, Uint8Array<ArrayBuffer>>()
  let stopped = false
  const answer = async (request: Request): Promise<Response> => {
    if (stopped) return refused(503, 'ServiceUnavailable')
    const problem = signatureProblem(request)
    if (problem !== null) return refused(403, problem)
    const [, bucket, key = ''] = new URL(request.url).pathname.split('/')
    if (bucket !== BUCKET) return refused(404, 'NoSuchBucket')
    if (request.method === 'PUT') {
      const length = request.headers.get('content-length')
      if (length === null) return refused(411, 'MissingContentLength')
      const body = new Uint8Array(await request.arrayBuffer())
      if (body.length !== Number(length)) return refused(400, 'IncompleteBody')
      objects.set(key, body)
      return new Response(null)
    }
    if (request.method === 'DELETE') {
      objects.delete(key)
      return new Response(null, { status: 204 })
    }
    const found = objects.get(key)
    return found ? new Response(found) : refused(404, 'NoSuchKey')
  }
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: answer })
  const settings: S3Options = {
    endpoint: `http://127.0.0.1:${server.port}`,
    bucket: BUCKET,
    region: REGION,
    accessKeyId: ID,
    secretAccessKey: SECRET,
  }
  return {
    settings,
    objects,
    /** Answers one request, for a server that stands at another address of this one. */
    answer,
    /** Whether the service is down: it keeps its objects and serves none. */
    stop: (down: boolean) => void (stopped = down),
    close: () => server.stop(true),
  }
}
