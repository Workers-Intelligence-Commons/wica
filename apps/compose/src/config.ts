// The settings of Wica on Compose, read from the environment once at start. A missing or
// malformed setting stops the start with a message naming it.

import {
  dailyWakesSetting,
  defaultModelSetting,
} from '@workers-intelligence-commons/wica/platform/settings'

export type ComposeConfig = {
  readonly databaseUrl: string
  readonly port: number
  /** Wica's public address, as people reach it through the reverse proxy. */
  readonly publicUrl: string
  /** Better Auth's signing secret; absent, Wica's own accounts are off. */
  readonly accountsSecret: string | null
  /** The model of every agent that names none; absent, such an agent calls the Test provider. */
  readonly model: {
    readonly baseUrl: string
    readonly model: string
    readonly apiKey?: string
  } | null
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

export function readConfig(env: Record<string, string | undefined>): ComposeConfig {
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
  return {
    databaseUrl: required('DATABASE_URL'),
    port: number('PORT', 3000),
    publicUrl: required('WICA_URL'),
    accountsSecret: env.WICA_ACCOUNTS_SECRET || null,
    model: defaultModelSetting(env),
    dailyWakes: dailyWakesSetting(env),
    migrations: env.WICA_MIGRATIONS || '/app/migrations',
    testMode: env.WICA_TEST_MODE === '1',
    settings: env,
  }
}
