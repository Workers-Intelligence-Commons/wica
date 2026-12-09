// The settings of `app.json`, with the path the web export is served under (ADR 0041):
// `WICA_BASE_PATH`, such as `/space` for the official instance, whose site holds the root of its
// domain; empty or absent, the interface is at the root, as on every other Wica.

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

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  experiments: { ...config.experiments, baseUrl: basePathSetting(process.env['WICA_BASE_PATH']) },
})
