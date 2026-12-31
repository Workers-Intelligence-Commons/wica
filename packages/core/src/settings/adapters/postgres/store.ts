import { and, eq } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { SettingStore, StorageUnavailable } from '../../port.ts'
import { settings } from './schema.ts'

const tried = async <A>(work: () => Promise<A>): Promise<Result<A, StorageUnavailable>> => {
  try {
    return ok(await work())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

export function postgresSettingStore(db: PostgresDatabase): SettingStore {
  return {
    all: () => tried(async () => db.select().from(settings)),
    put: (setting, expected) =>
      tried(async () => {
        const { name, value, version } = setting
        const written =
          expected === null
            ? await db
                .insert(settings)
                .values({ name, value, version })
                .onConflictDoNothing()
                .returning({ name: settings.name })
            : await db
                .update(settings)
                .set({ value, version })
                .where(and(eq(settings.name, name), eq(settings.version, expected)))
                .returning({ name: settings.name })
        return written.length > 0
      }),
  }
}
