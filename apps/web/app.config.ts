// The settings of `app.json`, with the two the web export takes from the environment:
//
// - the path the interface is served under (ADR 0041), `WICA_BASE_PATH`, such as `/space` for the
//   official instance, whose site holds the root of its domain; empty or absent, the interface is
//   at the root, as on every other Wica;
// - the address of the server it calls (ADR 0042), `WICA_SERVER_URL`, such as `https://api.wica.app`
//   for the official instance, where the server lives at another origin than the interface; empty
//   or absent, the origin that serves the page is the server.
//
// The base path is Expo's own setting; the server's address is written into the exported page by
// `scripts/server-address.ts`, which the interface reads from its `<meta>` tag.

import type { ConfigContext, ExpoConfig } from 'expo/config'

/** The base path, with one leading slash and none at the end; `''` for the root. */
export function basePathSetting(value: string | undefined): string {
  const trimmed = (value ?? '').trim().replace(/^\/+|\/+$/gu, '')
  if (trimmed === '') return ''
  if (!/^[a-z0-9-]+(\/[a-z0-9-]+)*$/u.test(trimmed))
    throw new Error(
      `WICA_BASE_PATH is a path of lowercase letters, digits and dashes, such as /space, not ${value}`,
    )
  return `/${trimmed}`
}

/** The server's origin, such as `https://api.wica.app`; `''` for the origin that serves the page. */
export function serverAddressSetting(value: string | undefined): string {
  const trimmed = (value ?? '').trim().replace(/\/+$/u, '')
  if (trimmed === '') return ''
  let url: URL | null = null
  try {
    url = new URL(trimmed)
  } catch {
    url = null
  }
  if (
    url === null ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== ''
  )
    throw new Error(
      `WICA_SERVER_URL is the server's origin, such as https://api.wica.app, not ${value}`,
    )
  return url.origin
}

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  experiments: { ...config.experiments, baseUrl: basePathSetting(process.env['WICA_BASE_PATH']) },
})
