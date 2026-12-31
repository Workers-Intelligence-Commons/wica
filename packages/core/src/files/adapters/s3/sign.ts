// AWS Signature Version 4, which every service that speaks S3 checks.

const encoder = new TextEncoder()

const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')

async function hmac(key: Uint8Array<ArrayBuffer>, text: string): Promise<Uint8Array<ArrayBuffer>> {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const imported = await crypto.subtle.importKey('raw', key, algorithm, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, encoder.encode(text)))
}

export type S3Keys = {
  readonly region: string
  readonly accessKeyId: string
  readonly secretAccessKey: string
}

/**
 * The headers that sign a request without a query. The body is not signed: it passes as a stream,
 * whose digest is known only at its end.
 */
export async function signed(
  method: string,
  url: URL,
  { region, accessKeyId, secretAccessKey }: S3Keys,
  now: Date,
): Promise<Record<string, string>> {
  const at = now.toISOString().replaceAll(/[-:]|\.\d{3}/gu, '')
  const day = at.slice(0, 8)
  const headers = { 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'x-amz-date': at }
  const names = 'host;x-amz-content-sha256;x-amz-date'
  const request = [
    method,
    url.pathname,
    '',
    `host:${url.host}`,
    ...Object.entries(headers).map(([name, value]) => `${name}:${value}`),
    '',
    names,
    headers['x-amz-content-sha256'],
  ].join('\n')
  const scope = `${day}/${region}/s3/aws4_request`
  const digest = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(request))))
  let key = encoder.encode(`AWS4${secretAccessKey}`)
  for (const part of [day, region, 's3', 'aws4_request']) key = await hmac(key, part)
  const signature = hex(await hmac(key, ['AWS4-HMAC-SHA256', at, scope, digest].join('\n')))
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names}, Signature=${signature}`,
  }
}
