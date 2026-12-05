import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import type { PostgresDatabase } from '../../../storage.ts'
import type { AccountsDatabase } from '../accounts/method.ts'
import { authAccounts, authPasskeys, authSessions, authUsers, authVerifications } from './schema.ts'

/** The storage of the hub's own accounts on Postgres. */
export function postgresAccountsDatabase(db: PostgresDatabase): AccountsDatabase {
  return drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      auth_users: authUsers,
      auth_sessions: authSessions,
      auth_accounts: authAccounts,
      auth_verifications: authVerifications,
      auth_passkeys: authPasskeys,
    },
  })
}
