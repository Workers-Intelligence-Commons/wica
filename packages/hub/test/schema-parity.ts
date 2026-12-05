import { is } from 'drizzle-orm'
import { getTableConfig as postgresConfig, PgTable } from 'drizzle-orm/pg-core'
import { getTableConfig as sqliteConfig, SQLiteTable } from 'drizzle-orm/sqlite-core'

type Dialect = 'postgres' | 'sqlite'

/** What two dialects must agree on for a column. Drizzle gives `dataType` in both dialects. */
type ColumnShape = { dataType: string; notNull: boolean; primary: boolean }

export type SchemaDifference =
  | { kind: 'table-on-one-side'; table: string; side: Dialect }
  | { kind: 'column-on-one-side'; table: string; column: string; side: Dialect }
  | {
      kind: 'column-mismatch'
      table: string
      column: string
      postgres: ColumnShape
      sqlite: ColumnShape
    }

type Shape = Map<string, Map<string, ColumnShape>>

type TableConfig = { name: string; columns: readonly (ColumnShape & { name: string })[] }

function shape(tables: readonly TableConfig[]): Shape {
  const result: Shape = new Map()
  for (const table of tables) {
    result.set(
      table.name,
      new Map(
        table.columns.map((c) => [
          c.name,
          { dataType: c.dataType, notNull: c.notNull, primary: c.primary },
        ]),
      ),
    )
  }
  return result
}

/** Every difference between the Postgres tables and the SQLite tables, by table and column name. */
export function schemaDifferences(
  postgres: readonly PgTable[],
  sqlite: readonly SQLiteTable[],
): SchemaDifference[] {
  const sides = {
    postgres: shape(postgres.map(postgresConfig)),
    sqlite: shape(sqlite.map(sqliteConfig)),
  }
  const differences: SchemaDifference[] = []
  const names = [...new Set([...sides.postgres.keys(), ...sides.sqlite.keys()])].toSorted()
  for (const table of names) {
    const pg = sides.postgres.get(table)
    const lite = sides.sqlite.get(table)
    if (pg === undefined || lite === undefined) {
      differences.push({ kind: 'table-on-one-side', table, side: pg ? 'postgres' : 'sqlite' })
      continue
    }
    for (const column of [...new Set([...pg.keys(), ...lite.keys()])].toSorted()) {
      const a = pg.get(column)
      const b = lite.get(column)
      if (a === undefined || b === undefined) {
        differences.push({
          kind: 'column-on-one-side',
          table,
          column,
          side: a ? 'postgres' : 'sqlite',
        })
      } else if (a.dataType !== b.dataType || a.notNull !== b.notNull || a.primary !== b.primary) {
        differences.push({ kind: 'column-mismatch', table, column, postgres: a, sqlite: b })
      }
    }
  }
  return differences
}

/** The Drizzle tables exported by the schema files matching `patterns`, from the hub's folder. */
export async function loadTables(
  patterns: readonly string[],
): Promise<{ postgres: PgTable[]; sqlite: SQLiteTable[] }> {
  const root = new URL('..', import.meta.url).pathname
  const postgres: PgTable[] = []
  const sqlite: SQLiteTable[] = []
  for (const pattern of patterns) {
    for await (const file of new Bun.Glob(pattern).scan({ cwd: root, absolute: true })) {
      for (const value of Object.values(await import(file))) {
        if (is(value, PgTable)) postgres.push(value)
        else if (is(value, SQLiteTable)) sqlite.push(value)
      }
    }
  }
  return { postgres, sqlite }
}
