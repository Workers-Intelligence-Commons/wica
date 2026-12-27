// The settings of Wica's Node entry, read from the environment once at start. A missing or
// malformed setting stops the start with a message naming it.

import {
  dailyWakesSetting,
  defaultChoiceSetting,
  defaultModelSetting,
  fileMaxSetting,
  type FilesPlace,
  filesSetting,
} from '@workers-intelligence-commons/wica-core/platform/settings'

export type NodeConfig = {
  readonly databaseUrl: string
  readonly port: number
  /** Where the files are kept, and the largest one kept, in bytes (ADR 0072). */
  readonly files: { readonly place: FilesPlace; readonly maxBytes: number }
  /** Wica's public address, as people reach it through the reverse proxy. */
  readonly publicUrl: string
  /** Better Auth's signing secret; absent, Wica's own accounts are off. */
  readonly accountsSecret: string | null
  /** The instance's own model, which the instance's access reaches; `null` for none. */
  readonly model: {
    readonly baseUrl: string
    readonly model: string
    readonly apiKey?: string
  } | null
  /** The model the instance uses by default (ADR 0065); absent when it sets none. */
  readonly defaultChoice?: NonNullable<ReturnType<typeof defaultChoiceSetting>>
  /** Wake-ups an agent may take per day when it has no limit of its own. */
  readonly dailyWakes: number
  /** The folder of Wica's Postgres migrations. */
  readonly migrations: string
  /**
   * `WICA_TEST_MODE=1`, which only a test harness sets, such as the end-to-end suite: the Test
   * provider then calls the tool a message names, so a test picks it. Never documented for people.
   */
  readonly testMode: boolean
  /**
   * Every setting of the deployment, from which Wica turns on its sign-in methods, SCIM, its
   * notification channels, its secrets and the official instance (`platform/settings`).
   */
  readonly settings: Readonly<Record<string, string | undefined>>
}

export function readConfig(env: Record<string, string | undefined>): NodeConfig {
  const required = (name: string) => {
    const value = env[name]
    if (value === undefined || value === '') throw new Error(`${name} is not set`)
    return value
  }
  const number = (name: string, fallback: number) => {
    const value = env[name]
    if (value === undefined || value === '') return fallback
    const parsed = Number(value)
    if (!Number.isSafeInteger(parsed) || parsed < 0)
      throw new Error(`${name} must be a whole number`)
    return parsed
  }
  const choice = defaultChoiceSetting(env)
  return {
    databaseUrl: required('DATABASE_URL'),
    port: number('PORT', 3000),
    files: { place: filesSetting(env), maxBytes: fileMaxSetting(env) },
    publicUrl: required('WICA_URL'),
    accountsSecret: env.WICA_ACCOUNTS_SECRET || null,
    model: defaultModelSetting(env),
    ...(choice ? { defaultChoice: choice } : {}),
    dailyWakes: dailyWakesSetting(env),
    migrations: env.WICA_MIGRATIONS || '/app/migrations',
    testMode: env.WICA_TEST_MODE === '1',
    settings: env,
  }
}
