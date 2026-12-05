import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import type { SqliteDatabase } from '../../../storage.ts'
import type { AccountsDatabase } from '../accounts/method.ts'
import { authAccounts, authPasskeys, authSessions, authUsers, authVerifications } from './schema.ts'

/** The storage of the hub's own accounts on SQLite. */
export function sqliteAccountsDatabase(db: SqliteDatabase): AccountsDatabase {
  return drizzleAdapter(db, {
    provider: 'sqlite',
    schema: {
      auth_users: authUsers,
      auth_sessions: authSessions,
      auth_accounts: authAccounts,
      auth_verifications: authVerifications,
      auth_passkeys: authPasskeys,
    },
  })
}
