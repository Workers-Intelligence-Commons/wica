// The settings of the hub on Compose, read from the environment once at start. A missing or
// malformed setting stops the start with a message naming it.

export type ComposeConfig = {
  readonly databaseUrl: string
  readonly port: number
  /** The hub's public address, as people reach it through the reverse proxy. */
  readonly publicUrl: string
  /** Better Auth's signing secret; absent, the hub's own accounts are off. */
  readonly accountsSecret: string | null
  readonly model: { readonly baseUrl: string; readonly model: string; readonly apiKey?: string }
  /** Wake-ups an agent may take per day when it has no limit of its own. */
  readonly dailyWakes: number
  /** The folder of the hub's Postgres migrations. */
  readonly migrations: string
  /**
   * Every setting of the deployment, from which the hub turns on its sign-in methods, SCIM, its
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
  const apiKey = env.WICA_API_KEY
  return {
    databaseUrl: required('DATABASE_URL'),
    port: number('PORT', 3000),
    publicUrl: required('WICA_URL'),
    accountsSecret: env.WICA_ACCOUNTS_SECRET || null,
    model: {
      baseUrl: required('WICA_MODEL_URL'),
      model: required('WICA_MODEL'),
      ...(apiKey ? { apiKey } : {}),
    },
    dailyWakes: number('WICA_DAILY_WAKES', 100),
    migrations: env.WICA_MIGRATIONS || '/app/migrations',
    settings: env,
  }
}
